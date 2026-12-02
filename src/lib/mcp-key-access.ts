// Payload shares its config across Next.js route bundles. A JSON request cannot supply this symbol.
const capability = Symbol.for('fmkj.mcp-key-access')

type Operation = 'manage' | 'authenticate' | 'touch'

export function mcpKeyContext(
  operation: Operation,
  target?: { userId: string } | { hash: string },
) {
  return { mcpKeyAccess: capability, mcpKeyOperation: operation, mcpKeyTarget: target }
}

export function isMcpKeyOperation(
  context: Record<string, unknown> | undefined,
  operation: Operation,
) {
  return context?.mcpKeyAccess === capability && context.mcpKeyOperation === operation
}
