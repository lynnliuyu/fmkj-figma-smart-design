import { headers } from 'next/headers'

import { canAccessWorkspace, DESKTOP_ONLY_ERROR } from '@/lib/workspace-access'

/**
 * 在服务端组件、Route Handler 或 Server Action 中读取 User-Agent 与环境变量，
 * 判定当前请求是否允许访问工作台（桌面客户端 UA 或显式 `EEVEE_ALLOW_WEB_WORKSPACE=1`）。
 */
export async function isWorkspaceRequestAllowed(request?: Request): Promise<boolean> {
  const userAgent = request
    ? request.headers.get('user-agent')
    : (await headers()).get('user-agent')
  return canAccessWorkspace({
    userAgent,
    allowWebWorkspace: process.env.EEVEE_ALLOW_WEB_WORKSPACE,
  })
}

export const canRequestAccessWorkspace = isWorkspaceRequestAllowed

/** 结构化工作台准入校验（供返回 `{ ok, error }` 的 Server Action 纵深兜底使用）。 */
export async function checkWorkspaceAccess(
  request?: Request,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (await isWorkspaceRequestAllowed(request)) {
    return { ok: true }
  }
  return { ok: false, error: DESKTOP_ONLY_ERROR }
}

/** 强制校验工作台准入：非桌面端请求直接抛错中止执行。 */
export async function assertWorkspaceAccess(request?: Request): Promise<void> {
  if (!(await isWorkspaceRequestAllowed(request))) {
    throw new Error(DESKTOP_ONLY_ERROR)
  }
}
