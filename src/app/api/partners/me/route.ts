import { appAuth } from '@/lib/app-auth'
import {
  getPartnerProfileForUser,
  upsertPartnerApplication,
} from '@/lib/install-marketplace-server'
import { rejectCrossOrigin } from '@/lib/same-origin'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' } as const

export async function GET(): Promise<Response> {
  const user = await appAuth.getCurrentUser()
  if (!user)
    return Response.json({ ok: false, error: '请先登录' }, { status: 401, headers: HEADERS })
  const partner = await getPartnerProfileForUser(String(user.id))
  return Response.json({ ok: true, partner }, { headers: HEADERS })
}

async function handleUpsert(request: Request): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user)
    return Response.json({ ok: false, error: '请先登录' }, { status: 401, headers: HEADERS })
  const body = await request.json().catch(() => null)
  const outcome = await upsertPartnerApplication(user, body)
  if (!outcome.ok) {
    return Response.json(
      { ok: false, error: outcome.error },
      { status: outcome.status, headers: HEADERS },
    )
  }
  return Response.json(
    { ok: true, partner: outcome.data },
    { status: outcome.status, headers: HEADERS },
  )
}

export const POST = handleUpsert
export const PATCH = handleUpsert
