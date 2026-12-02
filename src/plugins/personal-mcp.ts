import { mcpPlugin } from '@payloadcms/plugin-mcp'
import { APIError, definePlugin, type PayloadRequest } from 'payload'

import { isMember } from '@/lib/access'
import { MCP_FLOOR_MAX_BASE64 } from '@/lib/mcp-floor-media'
import { authenticateMcpKey, markMcpKeyUsed, type McpKeyScope } from '@/lib/mcp-keys'
import { isMcpSameOrigin } from '@/lib/mcp-origin'
import { consumeRateLimit } from '@/lib/rate-limit'
import { getMcpBusinessTools, type McpBusinessTool } from '@/plugins/personal-mcp-tools'

const identities = new WeakMap<PayloadRequest, { id: string; scope: McpKeyScope }>()
const noStore = { 'Cache-Control': 'no-store' }
const unauthorized = () =>
  Response.json(
    { error: '未授权' },
    {
      status: 401,
      headers: { ...noStore, 'WWW-Authenticate': 'Bearer' },
    },
  )
const toolResult = (value: unknown, isError = false) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
})

async function callTool(
  tool: McpBusinessTool,
  input: Record<string, unknown>,
  req: PayloadRequest,
) {
  const key = identities.get(req)
  if (!key || !req.user || !isMember(req)) return toolResult({ error: '未授权' }, true)
  if (!tool.readOnly && key.scope !== 'read_write') {
    return toolResult({ error: '此密钥为只读，写入操作需要读写密钥' }, true)
  }
  if (tool.usesVision?.(input)) {
    const rate = consumeRateLimit('mcp-vision:' + key.id, 6, 5 * 60_000)
    if (!rate.ok)
      return toolResult(
        { error: '视觉调用过于频繁', retryAfterSeconds: rate.retryAfterSeconds },
        true,
      )
  }
  try {
    const result = await tool.run(
      input,
      req,
      req.user as Extract<typeof req.user, { collection: 'users' }>,
    )
    return toolResult(result, Boolean(result && typeof result === 'object' && 'error' in result))
  } catch {
    return toolResult({ error: '工具执行失败' }, true)
  }
}

export function personalMcpPlugin() {
  const tools = getMcpBusinessTools()
  return mcpPlugin({
    mcp: {
      serverOptions: { serverInfo: { name: 'fmkj-mcp', version: '1.0.0' } },
      maxRequestBodySize: MCP_FLOOR_MAX_BASE64 + 64 * 1024,
    },
    tools: Object.fromEntries(
      Object.entries(tools).map(([name, tool]) => [
        name,
        {
          description: tool.description,
          input: tool.input,
          annotations: { readOnlyHint: tool.readOnly, destructiveHint: tool.destructive },
          handler: ({ input, req }) => callTool(tool, input, req),
        },
      ]),
    ),
    overrideGetAuthorizedMCP: ({ req, pluginConfig }) => {
      if (!identities.has(req) || !isMember(req)) throw new APIError('未授权', 401)
      return {
        items: pluginConfig.items.filter(
          (item) => item.type === 'tool' && Object.hasOwn(tools, item.configKey),
        ),
        overrideAccess: false,
      }
    },
  })
}

type EndpointHandler = (req: PayloadRequest) => Response | Promise<Response>

function withPersonalKey(handler: EndpointHandler): EndpointHandler {
  return async (req) => {
    try {
      const identity = await authenticateMcpKey(req.payload, req.headers)
      if (!identity) return unauthorized()
      if (req.headers.has('origin') && !isMcpSameOrigin(req)) {
        return Response.json({ error: '不允许的 Origin' }, { status: 403, headers: noStore })
      }
      if (req.url && new URL(req.url).searchParams.has('overrideAccess')) {
        return Response.json({ error: '不支持覆盖访问权限' }, { status: 400, headers: noStore })
      }
      const { key, user } = identity
      const rate = consumeRateLimit('mcp-key:' + key.id, 30, 60_000)
      if (!rate.ok) {
        return Response.json(
          { error: '请求过于频繁' },
          {
            status: 429,
            headers: { ...noStore, 'Retry-After': String(rate.retryAfterSeconds) },
          },
        )
      }
      if (!(await markMcpKeyUsed(req.payload, key, user))) return unauthorized()
      req.user = user
      identities.set(req, { id: key.id, scope: key.scope })
      const response = await handler(req)
      response.headers.set('Cache-Control', 'no-store')
      return response
    } catch {
      return Response.json({ error: 'MCP 服务暂不可用' }, { status: 500, headers: noStore })
    }
  }
}

// The official plugin installs the stateless Streamable HTTP handlers at order 10.
export const protectPersonalMcpEndpoint = definePlugin({
  slug: 'fmkj-personal-mcp',
  order: 11,
  plugin: ({ config }) => ({
    ...config,
    endpoints: [
      ...(config.endpoints ?? []).map((endpoint) =>
        endpoint.path === '/mcp'
          ? { ...endpoint, handler: withPersonalKey(endpoint.handler) }
          : endpoint,
      ),
      {
        path: '/mcp',
        method: 'delete',
        handler: withPersonalKey(
          () => new Response(null, { status: 405, headers: { Allow: 'POST' } }),
        ),
      },
    ],
  }),
})
