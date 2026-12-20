import { appAuth } from '@/lib/app-auth'
import {
  createInstallOrderForOwner,
  listOwnerInstallOrders,
} from '@/lib/install-marketplace-server'
import { rejectCrossOrigin } from '@/lib/same-origin'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' } as const

export async function GET(): Promise<Response> {
  const user = await appAuth.getCurrentUser()
  if (!user)
    return Response.json({ ok: false, error: '请先登录' }, { status: 401, headers: HEADERS })
  const orders = await listOwnerInstallOrders(user)
  return Response.json({ ok: true, orders }, { headers: HEADERS })
}

export async function POST(request: Request): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user)
    return Response.json({ ok: false, error: '请先登录' }, { status: 401, headers: HEADERS })
  const body = await request.json().catch(() => null)
  const outcome = await createInstallOrderForOwner(user, body)
  if (!outcome.ok) {
    return Response.json(
      { ok: false, error: outcome.error },
      { status: outcome.status, headers: HEADERS },
    )
  }
  return Response.json(
    { ok: true, order: outcome.data },
    { status: outcome.status, headers: HEADERS },
  )
}
