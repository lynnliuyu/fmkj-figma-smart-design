import { isShareUnlocked } from '@/app/(frontend)/share/[token]/actions'
import { getPayloadClient } from '@/lib/payload'
import { parseShareConfig, shareLinkState, type ShareLinkState } from '@/lib/project-access'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })
const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 业主免登录分享 3D 载荷接口（严格白名单校验 + 敏感字段脱敏）：
 * - 校验证件：链接开关、有效期、访问密码（cookie）；
 * - 严禁返回 costPrice / cost / customerPhone / notes / needSummary / shareConfig / entityBindings。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const trimmed = token.trim()
  if (!trimmed || trimmed.length < 4 || trimmed.length > 80) {
    return fail(404, '分享链接无效')
  }

  const payload = await getPayloadClient()
  let targetProjectId: string | number | null = null
  let state: ShareLinkState = { status: 'ok' }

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
    const candidates = (res.docs as Array<{ id: string | number; shareConfig?: unknown }>).map(
      (p) => ({
        project: p,
        st: shareLinkState(p.shareConfig, trimmed),
      }),
    )
    const hit = candidates.find((c) => c.st.status !== 'invalid')
    if (!hit) return fail(404, '分享链接无效或已关闭')
    state = hit.st

    if (state.status === 'expired') {
      return fail(403, '分享链接已过期')
    }
    if (state.status === 'password-required') {
      const cfg = parseShareConfig(hit.project.shareConfig)
      const unlocked = await isShareUnlocked(trimmed, cfg.passwordHash)
      if (!unlocked) {
        return fail(401, '需要输入访问密码')
      }
    }
    targetProjectId = hit.project.id
  }

  if (!targetProjectId) return fail(404, '分享链接无效')

  // 仅读取分享所需的公开展示字段，不查询 customerPhone / notes / needSummary / shareConfig / owner / collaborators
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

  if (!project) return fail(404, '分享方案不存在')

  const safePayload = await assembleProjectTwinPayload({
    project: {
      id: String(project.id),
      name: project.name,
      community: project.community,
      platform: project.platform,
      pointMap: project.pointMap,
      defaultProducts: project.defaultProducts,
      finalQuote: project.finalQuote,
      twin3d: (project as unknown as { twin3d?: unknown }).twin3d ?? null,
    },
    redactForShare: true,
  })

  if (!safePayload) return fail(404, '该方案未配置 3D 空间')

  return Response.json({ ok: true, project: safePayload }, { headers: NO_STORE })
}
