import { failJson, jsonNoStore, pickTwinProjectFields } from '@/app/api/_shared/route-helpers'
import { isShareUnlocked } from '@/app/(frontend)/share/[token]/actions'
import { getPayloadClient } from '@/lib/payload'
import { parseShareConfig, shareLinkState } from '@/lib/project-access'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'

/** 业主免登录分享 3D 载荷接口（白名单校验 + 敏感字段脱敏） */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const trimmed = (await params).token.trim()
  if (trimmed.length < 4 || trimmed.length > 80) return failJson(404, '分享链接无效')

  const payload = await getPayloadClient()
  let targetProjectId: string | number | null = null

  if (trimmed === 'demo') {
    const demoRes = await payload.find({
      collection: 'projects',
      where: { isDemoTemplate: { equals: true } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      select: { name: true },
    })
    targetProjectId = demoRes.docs[0]?.id ?? null
  } else {
    const res = await payload.find({
      collection: 'projects',
      limit: 1000,
      depth: 0,
      overrideAccess: true,
      select: { shareConfig: true },
    })
    const hit = (res.docs as Array<{ id: string | number; shareConfig?: unknown }>)
      .map((project) => ({ project, st: shareLinkState(project.shareConfig, trimmed) }))
      .find((c) => c.st.status !== 'invalid')
    if (!hit) return failJson(404, '分享链接无效或已关闭')
    if (hit.st.status === 'expired') return failJson(403, '分享链接已过期')
    if (hit.st.status === 'password-required') {
      const cfg = parseShareConfig(hit.project.shareConfig)
      if (!(await isShareUnlocked(trimmed, cfg.passwordHash))) {
        return failJson(401, '需要输入访问密码')
      }
    }
    targetProjectId = hit.project.id
  }

  if (!targetProjectId) return failJson(404, '分享链接无效')

  const project = await payload
    .findByID({
      collection: 'projects',
      id: targetProjectId,
      depth: 0,
      overrideAccess: true,
      select: {
        name: true,
        community: true,
        platform: true,
        pointMap: true,
        defaultProducts: true,
        finalQuote: true,
        twin3d: true,
      },
    })
    .catch(() => null)
  if (!project) return failJson(404, '分享方案不存在')

  const safePayload = await assembleProjectTwinPayload({
    project: pickTwinProjectFields(project as Parameters<typeof pickTwinProjectFields>[0]),
    redactForShare: true,
  })
  if (!safePayload) return failJson(404, '该方案未配置 3D 空间')

  return jsonNoStore({ ok: true, project: safePayload })
}
