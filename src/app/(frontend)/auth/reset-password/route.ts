import { appAuth } from '@/lib/app-auth'
import { withDirectResponseCookies } from '@/lib/mp/response-cookies'
import { authRateLimit } from '@/lib/rate-limit'
import { verifyAndConsumeEmailOtp } from '@/lib/email-otp'
import { getPayloadClient } from '@/lib/payload'
import { DESKTOP_ONLY_ERROR } from '@/lib/workspace-access'
import { isAuthRequestAllowed } from '@/lib/workspace-access-server'

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    email?: unknown
    code?: unknown
    password?: unknown
    redirectTo?: unknown
  }
  if (!(await isAuthRequestAllowed(request, body.redirectTo))) {
    return Response.json(
      { ok: false, error: DESKTOP_ONLY_ERROR },
      { status: 403, headers: { 'Cache-Control': 'private, no-store', Vary: 'User-Agent' } },
    )
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const limited = authRateLimit(request, 'reset', email)
  if (limited) return limited

  if (!email) return Response.json({ error: '请输入注册邮箱' }, { status: 400 })
  if (!password || password.length < 8) {
    return Response.json({ error: '新密码长度至少为 8 位' }, { status: 400 })
  }

  const verified = await verifyAndConsumeEmailOtp(email, 'reset', code)
  if (!verified.ok) {
    return Response.json({ error: verified.error }, { status: 400 })
  }

  const payload = await getPayloadClient()
  const found = await payload
    .find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)
  const user = found?.docs[0]
  if (!user) {
    return Response.json({ error: '找不到该邮箱对应的账号' }, { status: 404 })
  }

  await payload.update({
    collection: 'users',
    id: user.id,
    data: { password, lockUntil: null, loginAttempts: 0 } as never,
    overrideAccess: true,
    depth: 0,
  })

  const loginRes = await withDirectResponseCookies(() => appAuth.login(email, password))
  if (!loginRes.ok) {
    return Response.json(
      { error: loginRes.error },
      { status: loginRes.status ?? 500, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }
  const resHeaders = new Headers({ 'Cache-Control': 'private, no-store' })
  for (const setCookie of loginRes.setCookies ?? []) {
    resHeaders.append('Set-Cookie', setCookie)
  }
  return Response.json({ ok: true }, { headers: resHeaders })
}
