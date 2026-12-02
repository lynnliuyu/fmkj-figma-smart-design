import type { PayloadRequest } from 'payload'

export const MCP_FLOOR_PREFIX = 'mcp-floor-'
export const MCP_FLOOR_MAX_BYTES = 10 * 1024 * 1024
export const MCP_FLOOR_MAX_BASE64 = Math.ceil(MCP_FLOOR_MAX_BYTES / 3) * 4
export const MCP_FLOOR_PROJECT_CONTEXT = 'mcpFloorProjectId'
export const mcpFloorFilenameProject = (filename: string) =>
  /^mcp-floor-([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})-/i.exec(filename)?.[1] ?? null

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
