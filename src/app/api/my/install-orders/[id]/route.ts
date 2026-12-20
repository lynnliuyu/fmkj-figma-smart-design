import { appAuth } from '@/lib/app-auth'
import { getOwnerInstallOrderById, updateOwnerInstallOrder } from '@/lib/install-marketplace-server'
import { rejectCrossOrigin } from '@/lib/same-origin'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' } as const

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const user = await appAuth.getCurrentUser()
  if (!user)
    return Response.json({ ok: false, error: '请先登录' }, { status: 401, headers: HEADERS })
  const { id } = await context.params
  const outcome = await getOwnerInstallOrderById(user, String(id ?? '').trim())
  if (!outcome.ok) {
    return Response.json(
      { ok: false, error: outcome.error },
      { status: outcome.status, headers: HEADERS },
    )
  }
  return Response.json({ ok: true, order: outcome.data }, { headers: HEADERS })
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user)
    return Response.json({ ok: false, error: '请先登录' }, { status: 401, headers: HEADERS })
  const { id } = await context.params
  const body = await request.json().catch(() => null)
  const outcome = await updateOwnerInstallOrder(user, String(id ?? '').trim(), body)
  if (!outcome.ok) {
    return Response.json(
      { ok: false, error: outcome.error },
      { status: outcome.status, headers: HEADERS },
    )
  }
  return Response.json({ ok: true, order: outcome.data }, { headers: HEADERS })
}
