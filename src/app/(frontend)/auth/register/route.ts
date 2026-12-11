import { appAuth } from '@/lib/app-auth'
import { withDirectResponseCookies } from '@/lib/mp/response-cookies'
import { authRateLimit } from '@/lib/rate-limit'
import { emailOtpConfigured, verifyAndConsumeEmailOtp } from '@/lib/email-otp'
import { redeemCodeForUser } from '@/lib/services/membership-service'
import { DESKTOP_ONLY_ERROR } from '@/lib/workspace-access'
import { isAuthRequestAllowed } from '@/lib/workspace-access-server'

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    name?: unknown
    email?: unknown
    code?: unknown
    password?: unknown
    phone?: unknown
    redeemCode?: unknown
    redirectTo?: unknown
  }
  if (!(await isAuthRequestAllowed(request, body.redirectTo))) {
    return Response.json(
      { ok: false, error: DESKTOP_ONLY_ERROR },
      { status: 403, headers: { 'Cache-Control': 'private, no-store', Vary: 'User-Agent' } },
    )
  }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const limited = authRateLimit(request, 'register', email)
  if (limited) return limited
  const phone = typeof body.phone === 'string' ? body.phone.trim() : ''
  const redeemCode = typeof body.redeemCode === 'string' ? body.redeemCode.trim().toUpperCase() : ''

  if (emailOtpConfigured()) {
    const verified = await verifyAndConsumeEmailOtp(email, 'register', code)
    if (!verified.ok) {
      return Response.json({ error: verified.error }, { status: 400 })
    }
  }

  const result = await withDirectResponseCookies(() =>
    appAuth.register({ name, email, password, phone }),
  )
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.status ?? 400, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  if (redeemCode) {
    await redeemCodeForUser(result.user, redeemCode).catch(() => null)
  }

  const resHeaders = new Headers({ 'Cache-Control': 'private, no-store' })
  for (const setCookie of result.setCookies ?? []) {
    resHeaders.append('Set-Cookie', setCookie)
  }
  return Response.json({ ok: true }, { headers: resHeaders })
}
