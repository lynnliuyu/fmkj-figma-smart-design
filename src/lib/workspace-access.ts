import { isDesktopClient } from '@/lib/desktop-client'
import { safeRedirectPath } from '@/lib/safe-redirect'

export type WorkspaceAccessInput = {
  userAgent?: string | null
  allowWebWorkspace?: string | null
}

export const DESKTOP_ONLY_ERROR = '工作台仅支持 Eevee 桌面客户端'

/** 将站内路径先去除 query/hash、安全解码再做 POSIX 段归一化，防止 `/express/../projects` 或 `/express/%2e%2e/projects` 绕过门禁。 */
function normalizeExpressCandidatePath(pathname: unknown): string | null {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname.startsWith('//')) {
    return null
  }
  if (/[\\\u0000-\u001f\u007f]/.test(pathname)) return null
  const rawPath = pathname.split(/[?#]/)[0] || '/'

  let decoded: string
  try {
    decoded = decodeURIComponent(rawPath)
  } catch {
    return null
  }
  if (!decoded.startsWith('/') || decoded.startsWith('//')) return null
  if (/[\\\u0000-\u001f\u007f]/.test(decoded)) return null

  const segments: string[] = []
  for (const seg of decoded.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      segments.pop()
      continue
    }
    // 拒绝双重 URL 编码夹带的路径穿越/分隔符（如 %252e%252e 或 %252f）
    if (seg.includes('%')) {
      try {
        const nested = decodeURIComponent(seg)
        if (nested === '.' || nested === '..' || nested.includes('/') || nested.includes('\\')) {
          return null
        }
      } catch {
        return null
      }
    }
    segments.push(seg)
  }
  return `/${segments.join('/')}`
}

/** 判断路径是否属于网页极速全自动出方案入口（`/express` 及 `/express/*`）。 */
export function isExpressRoutePath(pathname: unknown): boolean {
  const normalized = normalizeExpressCandidatePath(pathname)
  if (!normalized) return false
  return normalized === '/express' || normalized.startsWith('/express/')
}

/** 判断路径是否属于公开安装调试撮合市场入口（`/partners`、`/install-hall` 及其子路径）。 */
export function isMarketplaceRoutePath(pathname: unknown): boolean {
  const normalized = normalizeExpressCandidatePath(pathname)
  if (!normalized) return false
  return (
    normalized === '/partners' ||
    normalized.startsWith('/partners/') ||
    normalized === '/install-hall' ||
    normalized.startsWith('/install-hall/')
  )
}

/** 判断路径是否允许普通网页端直接登录/注册后跳回（严格限定极速方案与公开接单市场）。 */
export function isPublicWebLoginPath(pathname: unknown): boolean {
  return isExpressRoutePath(pathname) || isMarketplaceRoutePath(pathname)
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

/** 从 URL search 参数判断登录/注册后的目标是否为允许网页登录的公开路径。 */
export function hasPublicWebLoginTarget(search?: string | URLSearchParams | null): boolean {
  if (!search) return false
  const params =
    typeof search === 'string'
      ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
      : search
  const candidate = safeRedirectPath(params.get('from') ?? params.get('next'), '')
  return isPublicWebLoginPath(candidate)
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
  '/install-orders',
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
 * - 自 Issue #790 起全面放开普通电脑与手机浏览器直进完整业主工作台；
 * - 繁梦空间桌面客户端（`FanmengSpaceDesktop/<X.Y.Z>`）始终放行；
 * - 仅当运维显式设置 `EEVEE_ALLOW_WEB_WORKSPACE === '0'` 时应急回退为仅桌面端访问。
 */
export function canAccessWorkspace({
  userAgent,
  allowWebWorkspace,
}: WorkspaceAccessInput): boolean {
  if (allowWebWorkspace === '0') return isDesktopClient(userAgent)
  return true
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
  if (isPublicWebLoginPath(cleanPath)) return false
  if (cleanPath === '/login' || cleanPath === '/auth/login') {
    return !hasPublicWebLoginTarget(search)
  }
  return WORKSPACE_PAGE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
  )
}
