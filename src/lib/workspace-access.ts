import { isDesktopClient } from '@/lib/desktop-client'
import { safeRedirectPath } from '@/lib/safe-redirect'

export type WorkspaceAccessInput = {
  userAgent?: string | null
  allowWebWorkspace?: string | null
}

export const DESKTOP_ONLY_ERROR = '工作台仅支持 Eevee 桌面客户端'

/** 判断路径是否属于网页极速全自动出方案入口（`/express` 及 `/express/*`）。 */
export function isExpressRoutePath(pathname: unknown): boolean {
  if (typeof pathname !== 'string') return false
  const cleanPath = pathname.split(/[?#]/)[0] || '/'
  return cleanPath === '/express' || cleanPath.startsWith('/express/')
}

/** 从 URL search 参数判断登录/注册后的目标是否为站内极速方案路由（防开放重定向及工作台越权）。 */
export function hasExpressLoginTarget(search?: string | URLSearchParams | null): boolean {
  if (!search) return false
  const params =
    typeof search === 'string'
      ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
      : search
  const candidate = safeRedirectPath(params.get('from') ?? params.get('next'), '')
  return isExpressRoutePath(candidate)
}

const WORKSPACE_PAGE_PREFIXES = [
  '/projects',
  '/products',
  '/capabilities',
  '/membership',
  '/settings',
  '/ai',
  '/quotes',
  '/smart-home',
] as const

const WORKSPACE_API_EXACT = new Set([
  '/ai/chat',
  '/ai/upload',
  '/ai/conversations',
  '/membership/redeem',
  '/settings/company',
  '/settings/mcp/keys',
])

const WORKSPACE_PROJECT_API_RE =
  /^\/projects\/[^/]+\/(?:share|point-map\/(?:data|sheets|dwg|defaults|auto-defaults))$/

/**
 * 判断请求是否允许访问工作台前端页面及工作台内部写/数据接口：
 * - 繁梦空间桌面客户端（`FanmengSpaceDesktop/<X.Y.Z>` 严格末尾标记）允许访问；
 * - 仅当显式环境变量 `EEVEE_ALLOW_WEB_WORKSPACE === '1'`（本地开发/测试开关）时放行网页端。
 */
export function canAccessWorkspace({
  userAgent,
  allowWebWorkspace,
}: WorkspaceAccessInput): boolean {
  if (allowWebWorkspace === '1') return true
  return isDesktopClient(userAgent)
}

/**
 * 识别属于 `(workspace)` 页面组的 UI 路由路径（GET/HEAD 内部重写到桌面端引导页），
 * 同时把挂载在这些路径前缀下的 JSON/文件接口 Handler（如 `/ai/chat`、`/projects/[id]/point-map/data` 等）区分开来。
 */
export function isWorkspacePagePath(pathname: string): boolean {
  const cleanPath = pathname.split('?')[0] || '/'
  const inGroup = WORKSPACE_PAGE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
  )
  if (!inGroup) return false

  if (WORKSPACE_API_EXACT.has(cleanPath)) return false
  if (cleanPath.startsWith('/ai/conversations/')) return false
  if (WORKSPACE_PROJECT_API_RE.test(cleanPath)) return false

  return true
}

/**
 * 识别所有受桌面端门禁保护的路径（包含 `(workspace)` 全量路由 + `/login` + `/auth/login`），
 * 仅当明确跳转到 `/express`（或 `/express/*`）时放行网页登录流程；
 * 绝不误命中 `/api/*`、`/mp/*`、`/admin`、`/share/*`、`/showcase`、`/download`、`/twin-3d/*`、`/print/*`、`/express/*` 或 `/` 等路由。
 */
export function isWorkspaceProtectedPath(
  pathname: string,
  search?: string | URLSearchParams | null,
): boolean {
  const cleanPath = pathname.split('?')[0] || '/'
  if (isExpressRoutePath(cleanPath)) return false
  if (cleanPath === '/login' || cleanPath === '/auth/login') {
    return !hasExpressLoginTarget(search)
  }
  return WORKSPACE_PAGE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
  )
}
