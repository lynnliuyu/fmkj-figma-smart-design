export const MCP_CLIENTS = ['Claude Desktop', 'Cursor', 'Codex'] as const

export function mcpClientConfig(
  client: (typeof MCP_CLIENTS)[number],
  origin: string,
  token: string,
) {
  const url = new URL('/api/mcp', origin).href
  const authorization = 'Bearer ' + token
  if (client === 'Codex') {
    return (
      '[mcp_servers.fmkj]\nurl = ' +
      JSON.stringify(url) +
      '\nhttp_headers = { Authorization = ' +
      JSON.stringify(authorization) +
      ' }\n'
    )
  }
  const server =
    client === 'Claude Desktop'
      ? {
          command: 'npx',
          // Claude Desktop on Windows can split arguments that contain spaces.
          args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${FMKJ_MCP_AUTH_HEADER}'],
          env: { FMKJ_MCP_AUTH_HEADER: authorization },
        }
      : { url, headers: { Authorization: authorization } }
  return JSON.stringify({ mcpServers: { fmkj: server } }, null, 2)
}
