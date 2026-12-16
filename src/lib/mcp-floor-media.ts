import type { PayloadRequest } from 'payload'

export const MCP_FLOOR_PREFIX = 'mcp-floor-'
export const MCP_FLOOR_MAX_BYTES = 10 * 1024 * 1024
export const MCP_FLOOR_MAX_BASE64 = Math.ceil(MCP_FLOOR_MAX_BYTES / 3) * 4
export const MCP_FLOOR_PROJECT_CONTEXT = 'mcpFloorProjectId'

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const HTTP_SCHEME_RE = /^https?:\/\//i
const PERCENT_ENCODED_RE = /%[0-9a-f]{2}/i
const MAX_URL_DECODE_ROUNDS = 3

/** 合并路径内重复斜杠（对齐反向代理 merge_slashes），防止 `https://host//api/media/file/...` 绕过前缀校验。 */
export const collapseUrlSlashes = (pathname: string) => pathname.replace(/\/{2,}/g, '/')

function isUnsafeFilenameLayer(candidate: string): boolean {
  return (
    !candidate ||
    candidate.includes('/') ||
    candidate.includes('\\') ||
    CONTROL_CHAR_RE.test(candidate) ||
    candidate === '.' ||
    candidate === '..' ||
    candidate.includes('..')
  )
}

/**
 * 从指定路径前缀（如 `/api/media/file/` 或 `/demo-plans/`）安全提取单一文件名：
 * - 拒绝协议相对 `//`、空文件名、多段路径与 ASCII 控制字符；
 * - 连续解码最多 3 轮，每一轮均校验路径穿越（`..`/`/`/`\`）与控制字符，彻底阻断 `%252e%252e%252f` 等多层嵌套编码绕过。
 */
export function extractSingleSafeFilename(
  rawUrl: string | null | undefined,
  prefix: string,
): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.startsWith('//')) return null
  let pathname = trimmed
  if (HTTP_SCHEME_RE.test(trimmed)) {
    try {
      pathname = collapseUrlSlashes(new URL(trimmed).pathname)
    } catch {
      return null
    }
  } else {
    pathname = collapseUrlSlashes(trimmed.split(/[?#]/, 1)[0] ?? '')
  }
  if (!pathname.toLowerCase().startsWith(prefix.toLowerCase())) return null
  const encoded = pathname.slice(prefix.length)
  if (isUnsafeFilenameLayer(encoded)) return null

  let current = encoded
  let firstDecoded: string | null = null
  for (let round = 0; round < MAX_URL_DECODE_ROUNDS; round++) {
    try {
      current = decodeURIComponent(current)
    } catch {
      return null
    }
    if (isUnsafeFilenameLayer(current)) return null
    if (round === 0) firstDecoded = current
    if (!PERCENT_ENCODED_RE.test(current)) return firstDecoded
  }
  // 经过 3 轮解码仍残留百分号编码，拒绝多层嵌套混淆载荷
  return null
}

export const mcpFloorFilenameProject = (filename: string) =>
  /^mcp-floor-([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})-/i.exec(filename)?.[1] ?? null

/**
 * 校验文件名是否满足本项目私有底图归属规则（复用 `Media` 的 `mcp-floor-<projectId>-*` 归属约定）：
 * - 非 `mcp-floor-*` 公开媒体返回 true（仍须通过调用方的项目引用白名单校验）；
 * - `mcp-floor-*` 私有图纸必须解析出合法项目 UUID 且严格等于当前项目 ID，阻断跨项目引用越权。
 */
export function isMcpFloorMediaOwnedByProject(
  filename: string,
  projectId: string | number | null | undefined,
): boolean {
  if (!filename.toLowerCase().startsWith(MCP_FLOOR_PREFIX)) return true
  if (projectId == null) return false
  const ownerId = mcpFloorFilenameProject(filename)
  return Boolean(ownerId && ownerId.toLowerCase() === String(projectId).trim().toLowerCase())
}

export async function canReadMcpFloorFile(req: PayloadRequest, projectId: string) {
  const { isCmsAdmin, isMember } = await import('@/lib/access')
  if (isCmsAdmin(req)) return true
  const user = isMember(req)
    ? req.user
    : req.headers.has('authorization')
      ? await import('@/lib/mcp-keys').then(
          async ({ authenticateMcpKey }) =>
            (await authenticateMcpKey(req.payload, req.headers))?.user,
        )
      : await import('@/lib/app-auth').then(({ appAuth }) => appAuth.getCurrentUser())
  if (!user) return false
  const project = await req.payload.findByID({
    collection: 'projects',
    id: projectId,
    user,
    overrideAccess: false,
    depth: 0,
    select: { name: true },
    disableErrors: true,
  })
  return Boolean(project)
}
