import { isDesktopClient } from '@/lib/desktop-client'

export type WorkspaceAccessInput = {
  userAgent?: string | null
  allowWebWorkspace?: string | null
}

export const DESKTOP_ONLY_ERROR = '工作台仅支持 Eevee 桌面客户端'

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
 * 绝不误命中 `/api/*`、`/mp/*`、`/admin`、`/share/*`、`/showcase`、`/download`、`/twin-3d/*`、`/print/*` 或 `/` 等公开及外部链路。
 */
export function isWorkspaceProtectedPath(pathname: string): boolean {
  const cleanPath = pathname.split('?')[0] || '/'
  if (cleanPath === '/login' || cleanPath === '/auth/login') return true
  return WORKSPACE_PAGE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
  )
}
