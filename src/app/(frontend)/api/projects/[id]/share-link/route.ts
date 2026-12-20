import { randomBytes } from 'node:crypto'

import { appAuth } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'
import { canManageProject, isShareExpired, type ShareConfig } from '@/lib/project-access'
import { withProjectLock } from '@/lib/project-lock'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const

function generateFreshShareToken(previousToken: string | null): string {
  let token = randomBytes(16).toString('base64url')
  if (previousToken && token === previousToken) {
    token = randomBytes(16).toString('base64url')
  }
  return token
}

/**
 * 为「¥20 专家 1 对 1 审方案」弹窗一键开启项目只读分享链接并返回 token。
 * 安全约束（#786 r2）：
 * - 未登录一律返回 401 JSON；
 * - 仅允许项目负责人（`role === 'owner'`，拒绝 `edit` / `read` 协作者及非成员，403）且非归档项目调用；
 * - 仅当原配置 `enabled === true` 且 `role === 'read'` 且存在有效未过期 token 时才复用原链接；
 *   若曾主动关闭（`enabled === false`）或原权限非 `'read'`，强制轮换全新 token 并锁定 `role: 'read'`。
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json(
      { ok: false, error: '请先登录后再开启分享链接' },
      { status: 401, headers: NO_STORE_HEADERS },
    )
  }

  const { id } = await context.params
  const projectId = String(id ?? '').trim()
  if (!projectId) {
    return Response.json(
      { ok: false, error: '无效的项目标识' },
      { status: 400, headers: NO_STORE_HEADERS },
    )
  }

  try {
    const payload = await getPayloadClient()
    return await withProjectLock(payload, projectId, async (req) => {
      const doc = await payload
        .findByID({
          collection: 'projects',
          id: projectId,
          depth: 0,
          overrideAccess: true,
          req,
          select: { owner: true, collaborators: true, status: true, shareConfig: true },
        })
        .catch(() => null)

      if (!doc) {
        return Response.json(
          { ok: false, error: '项目不存在' },
          { status: 404, headers: NO_STORE_HEADERS },
        )
      }

      if (!canManageProject(doc as never, user.id)) {
        return Response.json(
          { ok: false, error: '只有项目负责人可以开启分享链接' },
          { status: 403, headers: NO_STORE_HEADERS },
        )
      }

      if ((doc as { status?: string | null }).status === 'archived') {
        return Response.json(
          { ok: false, error: '已归档项目无法开启分享链接' },
          { status: 403, headers: NO_STORE_HEADERS },
        )
      }

      const raw = (doc as unknown as { shareConfig?: unknown }).shareConfig
      const rec =
        raw && typeof raw === 'object' && !Array.isArray(raw)
          ? (raw as Record<string, unknown>)
          : null
      const prevToken =
        typeof rec?.token === 'string' && rec.token.trim().length >= 12 ? rec.token.trim() : null
      const prevExpiresAt =
        typeof rec?.expiresAt === 'string' && rec.expiresAt.trim() ? rec.expiresAt.trim() : null
      const prevPasswordHash =
        typeof rec?.passwordHash === 'string' && rec.passwordHash.trim()
          ? rec.passwordHash.trim()
          : null
      const expired = isShareExpired({ expiresAt: prevExpiresAt })

      if (rec?.enabled === true && rec.role === 'read' && prevToken && !expired) {
        return Response.json({ ok: true, token: prevToken }, { headers: NO_STORE_HEADERS })
      }

      const next: ShareConfig = {
        enabled: true,
        token: generateFreshShareToken(prevToken),
        role: 'read',
        expiresAt: expired ? null : prevExpiresAt,
        passwordHash: prevPasswordHash,
      }
      await payload.update({
        collection: 'projects',
        id: projectId,
        data: { shareConfig: next } as never,
        user,
        overrideAccess: true,
        depth: 0,
        req,
      })
      return Response.json({ ok: true, token: next.token }, { headers: NO_STORE_HEADERS })
    })
  } catch (error) {
    console.error('[projects] share-link enable failed', error)
    return Response.json(
      { ok: false, error: '开启分享链接失败，请稍后重试' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
}
