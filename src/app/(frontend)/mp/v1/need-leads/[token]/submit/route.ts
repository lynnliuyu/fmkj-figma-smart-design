import { getPayloadClient } from '@/lib/payload'
import { fail, mpPublicRoute, ok, readJson, text } from '@/lib/mp/http'
import { relId } from '@/lib/access'
import { needAnswers, needRevision, withNeedDraft } from '@/lib/services/need-draft'
import { syncNeedProject } from '@/lib/services/need-project'
import { buildNeedResult, needSummary } from '@/lib/services/need-service'
import type { NeedLead } from '@/payload-types'

/** 已提交过的需求单：用上次存下的快照直接回话，不重算也不重写（重试与「返回修改再提交」都走这里）。 */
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
  const payload = await getPayloadClient()
  const url = new URL(request.url)
  const token = decodeURIComponent(url.pathname.split('/').slice(-2)[0] ?? '')
  const body = await readJson<{ phone?: string; community?: string; revision?: string }>(request)
  const phone = text(body.phone, 30)
  const community = text(body.community, 80)
  if (/\d(?:[\s-]*\d){6}/.test(community)) {
    return fail(400, '小区名称请勿填写联系电话')
  }

  return withNeedDraft(payload, token, async (lead, req) => {
    if (!lead) return fail(404, '需求单不存在或已过期')

    // 首次提交的响应在网络里丢了：客户端会用同一个 revision 重发。此时需求单已转换、
    // 项目已建好，再报 DRAFT_CHANGED 会把业主挡在「已提交」门外（#233）。直接回既有项目。
    const existingProjectId = lead.status === 'converted' ? relId(lead.project) : null
    if (existingProjectId) {
      const projectExists = await payload
        .findByID({
          collection: 'projects',
          id: existingProjectId,
          depth: 0,
          overrideAccess: true,
          req,
        })
        .catch(() => null)
      if (projectExists) return alreadySubmitted(lead, existingProjectId)
    }

    if (body.revision !== needRevision(lead)) {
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
      phone || null,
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
        ...(phone ? { phone } : {}),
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
