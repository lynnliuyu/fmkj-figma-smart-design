import { isDesktopClient } from '@/lib/desktop-client'

export type WorkspaceAccessInput = {
  userAgent?: string | null
  allowWebWorkspace?: string | null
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
 * 判断请求是否允许访问工作台前端页面：
 * - 繁梦空间桌面客户端（`FanmengSpaceDesktop/<version>`）允许访问；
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
 * 识别属于 `(workspace)` 页面组的 UI 路由路径（用于代理层按 UA 拦截并内部重写到桌面端引导页），
 * 同时放行挂载在这些路径前缀下的 JSON/文件接口 Handler（如 `/ai/chat`、`/projects/[id]/point-map/data` 等）。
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
