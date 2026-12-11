import { NextResponse } from 'next/server'

import { isHarnessMcpEnabled, lookupIdentityByKey } from '@/plugins/harness-mcp/config'
import { RESERVED_PROJECT_ARG } from '@/plugins/harness-mcp/runner'
import { handleToolCall, whitelistTools } from '@/plugins/harness-mcp/server'

export const dynamic = 'force-dynamic'

const METHOD_NOT_SUPPORTED = -32601
const INVALID_REQUEST = -32600

const rpcOk = (id: unknown, result: unknown) =>
  NextResponse.json({ jsonrpc: '2.0', id: id ?? null, result }, { status: 200 })

const rpcErr = (id: unknown, code: number, message: string) =>
  NextResponse.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { status: 200 })

const reject = (message: string, status: number) =>
  NextResponse.json({ ok: false, error: message }, { status })

/** MCP-3 Streamable HTTP JSON-RPC endpoint（initialize / tools/list / tools/call） */
export async function POST(request: Request) {
  if (!isHarnessMcpEnabled()) return reject('未启用', 404)
  const auth = request.headers.get('authorization') ?? ''
  const identity = lookupIdentityByKey(auth.startsWith('Bearer ') ? auth.slice(7).trim() : '')
  if (!identity) return reject('未授权', 401)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return rpcErr(null, INVALID_REQUEST, '请求体必须是 JSON')
  }
  if (!body || typeof body !== 'object') {
    return rpcErr(null, INVALID_REQUEST, '请求体必须是对象')
  }
  const req = body as Record<string, unknown>
  const id = req.id ?? null
  const params = (req.params ?? {}) as Record<string, unknown>
  if (typeof req.method !== 'string') return rpcErr(id, INVALID_REQUEST, '缺少 method')

  switch (req.method) {
    case 'initialize':
      return rpcOk(id, {
        protocolVersion:
          typeof params.protocolVersion === 'string' ? params.protocolVersion : undefined,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'fmkj-harness-mcp', version: '0.1.0' },
      })
    case 'tools/list':
      return rpcOk(id, {
        tools: whitelistTools().map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: {
            type: 'object',
            properties: t.parameters?.properties ?? {},
            ...(t.parameters?.required ? { required: t.parameters.required } : {}),
          },
        })),
      })
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : ''
      if (!name) return rpcErr(id, INVALID_REQUEST, 'tools/call 缺少 name')
      const rawArgs =
        typeof params.arguments === 'string' ||
        (params.arguments && typeof params.arguments === 'object')
          ? (params.arguments as string | Record<string, unknown>)
          : {}
      const out = await handleToolCall({ userId: identity.userId }, name, rawArgs)
      const specifiedProject =
        typeof rawArgs === 'object' &&
        rawArgs !== null &&
        typeof (rawArgs as Record<string, unknown>)[RESERVED_PROJECT_ARG] === 'string'
      const text =
        (typeof out.content === 'string' ? out.content : JSON.stringify(out.content ?? {})) +
        (out.ok && specifiedProject
          ? `（目标项目已由保留参数 ${RESERVED_PROJECT_ARG} 指定并生效）`
          : '')
      return rpcOk(id, { content: [{ type: 'text', text }], isError: !out.ok })
    }
    default:
      return rpcErr(id, METHOD_NOT_SUPPORTED, `不支持的方法：${req.method}`)
  }
}

export async function GET() {
  return reject('not found', 404)
}
