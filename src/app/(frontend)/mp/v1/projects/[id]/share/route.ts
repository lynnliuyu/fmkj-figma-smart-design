import { fail, mpRoute, ok } from '@/lib/mp/http'
import { getPayloadClient } from '@/lib/payload'
import {
  getProjectRole,
  isShareExpired,
  parseShareConfig,
  type CollaboratorItem,
  type ShareConfig,
} from '@/lib/project-access'
import { withProjectLock } from '@/lib/project-lock'

/**
 * 小程序一键开启 / 复用业主只读分享链接：
 * - 严格校验当前登录用户为项目负责人（owner），越权返回 403，项目不存在返回 404；
 * - 已有有效 token 时幂等复用，避免每次点分享重置已发出的链接；
 * - 严格脱敏：只返回 enabled / token / path / hasPassword / expiresAt / expired，绝不泄露 passwordHash。
 */
export const POST = mpRoute<{ id: string }>(async ({ user, params }) => {
  const payload = await getPayloadClient()
  return withProjectLock(payload, params.id, async (req) => {
    const project = await payload
      .findByID({
        collection: 'projects',
        id: params.id,
        depth: 0,
        req,
        overrideAccess: true,
        select: { id: true, owner: true, collaborators: true, shareConfig: true } as never,
      })
      .catch(() => null)
    if (!project) return fail(404, '项目不存在或已被删除')

    const rawProj = project as unknown as {
      id: string | number
      owner?: unknown
      collaborators?: CollaboratorItem[] | null
      shareConfig?: unknown
    }
    if (
      getProjectRole(
        { owner: rawProj.owner as never, collaborators: rawProj.collaborators },
        user.id,
      ) !== 'owner'
    ) {
      return fail(403, '只有项目负责人可以开启或分享业主链接')
    }

    const rawShare = rawProj.shareConfig
    const hasPersistedToken = Boolean(
      rawShare &&
      typeof rawShare === 'object' &&
      !Array.isArray(rawShare) &&
      typeof (rawShare as { token?: unknown }).token === 'string' &&
      (rawShare as { token: string }).token.trim().length >= 12,
    )
    const current = parseShareConfig(rawShare)
    if (isShareExpired(current)) {
      return fail(400, '分享链接已过期，请前往 Eevee 桌面端调整有效期后再分享')
    }

    const nextConfig: ShareConfig = {
      ...current,
      enabled: true,
    }

    if (!hasPersistedToken || !current.enabled) {
      await payload.update({
        collection: 'projects',
        id: rawProj.id,
        req,
        data: { shareConfig: nextConfig } as never,
        user,
        overrideAccess: true,
        depth: 0,
      })
    }

    return ok(
      {
        share: {
          enabled: true,
          token: nextConfig.token,
          path: `/share/${encodeURIComponent(nextConfig.token)}`,
          hasPassword: Boolean(nextConfig.passwordHash),
          expiresAt: nextConfig.expiresAt ?? null,
          expired: false,
          canManage: true,
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  }).catch((error: unknown) => {
    if ((error as { status?: number })?.status === 404) return fail(404, '项目不存在或已被删除')
    throw error
  })
})
