import { getPayloadClient } from '@/lib/payload'
import { fail, mpPublicRoute, ok, readJson, text } from '@/lib/mp/http'
import { relId } from '@/lib/access'
import { needAnswers, needRevision, withNeedDraft } from '@/lib/services/need-draft'
import { syncNeedProject } from '@/lib/services/need-project'
import { decideNeedSubmit } from '@/lib/services/need-submit-decision'
import { buildNeedResult, needSummary } from '@/lib/services/need-service'
import type { NeedLead } from '@/payload-types'

/** 响应丢失后的重试：用上次存下的快照直接回话，不重算也不重写。 */
function alreadySubmitted(lead: NeedLead, projectId: string) {
  const pricing = (lead.pricing ?? {}) as { totals?: { total?: number }; pendingPrice?: unknown[] }
  return ok({
    projectId,
    total: Number(pricing.totals?.total) || 0,
    pendingPrice: Array.isArray(pricing.pendingPrice) ? pricing.pendingPrice.length : 0,
    revision: needRevision(lead),
  })
}

/** 提交后仍可再次提交：同一需求单更新同一个项目，不重复建。 */
export const POST = mpPublicRoute(async (request) => {
  const url = new URL(request.url)
  const token = decodeURIComponent(url.pathname.split('/').slice(-2)[0] ?? '')
  const body = await readJson<{ phone?: unknown; community?: string; revision?: string }>(request)
  const phone = typeof body.phone === 'string' ? body.phone.trim().replace(/^\+86\s*/, '') : ''
  if (!/^1[3-9]\d{9}$/.test(phone)) return fail(400, '请输入有效的 11 位手机号')
  const community = text(body.community, 80)
  if (/\d(?:[\s-]*\d){6}/.test(community)) {
    return fail(400, '小区名称请勿填写联系电话')
  }

  const payload = await getPayloadClient()
  return withNeedDraft(payload, token, async (lead, req) => {
    if (!lead) return fail(404, '需求单不存在或已过期')

    const currentRevision = needRevision(lead)
    const revisionMatches = body.revision === currentRevision
    const existingProjectId = lead.status === 'converted' ? relId(lead.project) : null
    const projectExists = existingProjectId
      ? Boolean(
          await payload
            .findByID({
              collection: 'projects',
              id: existingProjectId,
              depth: 0,
              overrideAccess: true,
              req,
            })
            .catch(() => null),
        )
      : false

    // 边界见 need-submit-decision.ts：只有「converted + 旧 revision + 项目还在」才是重试。
    // revision 匹配（改答案后重提，见 #230）必须继续往下走，真的更新项目。
    const action = decideNeedSubmit({ status: lead.status, revisionMatches, projectExists })
    if (action === 'already-submitted' && existingProjectId) {
      return alreadySubmitted(lead, existingProjectId)
    }
    if (action === 'stale') {
      return fail(409, '答案已更新，请重新生成清单再提交', 'DRAFT_CHANGED')
    }

    const result = await buildNeedResult(needAnswers(lead), req)
    const { pricing } = result
    const projectId = await syncNeedProject(
      payload,
      lead,
      result,
      needSummary(result),
      req,
      phone,
      community,
    )

    const saved = await payload.update({
      collection: 'need-leads',
      id: lead.id,
      data: {
        status: 'converted',
        structured: result.structured,
        pricing: { ...pricing, at: new Date().toISOString() },
        project: projectId,
        phone,
      },
      overrideAccess: true,
      req,
    })

    return ok({
      projectId,
      total: pricing.totals.total,
      pendingPrice: pricing.pendingPrice.length,
      // 提交会改变需求单状态，版本号随之变化；返回新版本，客户端返回修改后可直接继续保存。
      revision: needRevision(saved),
    })
  })
})
