import { describe, expect, it } from 'vitest'

import { mcpClientConfig } from './mcp-client-config'

const origin = 'https://example.com'
const token = 'fm_mcp_synthetic'
const url = `${origin}/api/mcp`
const authorization = `Bearer ${token}`

describe('个人 MCP 配置', () => {
  it('Claude Desktop 遵循 mcp-remote 的 Windows 兼容示例', () => {
    const {
      mcpServers: { fmkj },
    } = JSON.parse(mcpClientConfig('Claude Desktop', origin, token))
    expect(fmkj).toEqual({
      command: 'npx',
      args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${FMKJ_MCP_AUTH_HEADER}'],
      env: { FMKJ_MCP_AUTH_HEADER: authorization },
    })
    expect(fmkj.args.every((arg: string) => !/\s/.test(arg))).toBe(true)
  })

  it('Cursor 保留 JSON HTTP 直连配置', () => {
    expect(mcpClientConfig('Cursor', origin, token)).toBe(
      JSON.stringify(
        {
          mcpServers: { fmkj: { url, headers: { Authorization: authorization } } },
        },
        null,
        2,
      ),
    )
  })

  it('Codex 保留 TOML HTTP 直连配置', () => {
    expect(mcpClientConfig('Codex', origin, token)).toBe(
      `[mcp_servers.fmkj]\nurl = "${url}"\nhttp_headers = { Authorization = "${authorization}" }\n`,
    )
  })
})
