import { appAuth } from '@/lib/app-auth'
import { createMcpKey, listMcpKeys, revokeMcpKey } from '@/lib/mcp-keys'
import { isMcpSameOrigin } from '@/lib/mcp-origin'
import { getPayloadClient } from '@/lib/payload'
import { consumeRateLimit } from '@/lib/rate-limit'

const respond = (body: object, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

async function mutate(request: Request, action: 'create' | 'revoke') {
  const user = await appAuth.getCurrentUser(false)
  if (!user) return respond({ error: '请重新登录' }, 401)
  if (!isMcpSameOrigin(request)) return respond({ error: '请求来源无效' }, 403)
  const input: unknown = await request.json().catch(() => null)
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 1) {
    return respond({ error: '请求参数无效' }, 400)
  }
  try {
    const payload = await getPayloadClient()
    if (action === 'create') {
      const scope = 'scope' in input ? input.scope : null
      if (scope !== 'read' && scope !== 'read_write')
        return respond({ error: '请选择有效的密钥权限' }, 400)
      if (!consumeRateLimit('mcp-create:' + user.id, 10, 60_000).ok) {
        return respond({ error: '创建过于频繁，请稍后再试' }, 429)
      }
      return respond(await createMcpKey(payload, user, scope), 201)
    }
    const id = 'id' in input ? input.id : null
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
      return respond({ error: '密钥 ID 无效' }, 400)
    }
    const key = await revokeMcpKey(payload, user, id)
    return key ? respond({ key }) : respond({ error: '密钥不存在' }, 404)
  } catch {
    return respond({ error: '暂时无法保存密钥，请重试' }, 500)
  }
}

export async function GET() {
  const user = await appAuth.getCurrentUser(false)
  if (!user) return respond({ error: '请重新登录' }, 401)
  try {
    return respond({ keys: await listMcpKeys(await getPayloadClient(), user) })
  } catch {
    return respond({ error: '暂时无法加载密钥' }, 500)
  }
}

export const POST = (request: Request) => mutate(request, 'create')
export const DELETE = (request: Request) => mutate(request, 'revoke')
