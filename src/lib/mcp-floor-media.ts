import type { PayloadRequest } from 'payload'

export const MCP_FLOOR_PREFIX = 'mcp-floor-'
export const MCP_FLOOR_MAX_BYTES = 10 * 1024 * 1024
export const MCP_FLOOR_MAX_BASE64 = Math.ceil(MCP_FLOOR_MAX_BYTES / 3) * 4
export const MCP_FLOOR_PROJECT_CONTEXT = 'mcpFloorProjectId'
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
