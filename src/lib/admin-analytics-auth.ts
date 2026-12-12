import { appAuth } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'

export type StrictAdminAuthResult =
  | { ok: true; adminId: string; email: string }
  | { ok: false; status: 401 | 403; error: string }

export type StrictAdminAuthDeps = {
  authPayload?: (
    headers: Headers,
  ) => Promise<{ user: { id?: string; collection?: string; email?: string | null } | null }>
  getAppUser?: () => Promise<{ id?: string; collection?: string; email?: string | null } | null>
}

/**
 * `/api/admin/analytics/**` 严格管理员鉴权边界：
 * - 仅 Payload `admins` 集合已认证会话放行（`200`）；
 * - 普通工作台成员（`users` 集合 JWT 或 `app-session` / `mp-web-session`）一律拒绝并返回 `403`；
 * - 完全未登录请求一律返回 `401`。
 */
export async function requireCmsAdminSession(
  request: Request,
  deps: StrictAdminAuthDeps = {},
): Promise<StrictAdminAuthResult> {
  const authRes = deps.authPayload
    ? await deps.authPayload(request.headers).catch(() => ({ user: null }))
    : await (
        await getPayloadClient()
      )
        .auth({ headers: request.headers })
        .catch(() => ({ user: null }))

  const payloadUser = authRes?.user as {
    id?: string
    collection?: string
    email?: string | null
  } | null

  if (payloadUser?.collection === 'admins' && payloadUser.id) {
    return {
      ok: true,
      adminId: String(payloadUser.id),
      email: payloadUser.email ?? '',
    }
  }

  if (payloadUser?.collection === 'users') {
    return { ok: false, status: 403, error: '仅系统管理员（admins）可访问运营驾驶舱' }
  }

  const appUser = deps.getAppUser
    ? await deps.getAppUser().catch(() => null)
    : await appAuth.getCurrentUser(false).catch(() => null)

  if (appUser) {
    return { ok: false, status: 403, error: '普通成员无权访问管理员运营驾驶舱' }
  }

  return { ok: false, status: 401, error: '请先登录 Payload 管理后台' }
}
