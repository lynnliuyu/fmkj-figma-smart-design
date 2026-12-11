import { appAuth } from '@/lib/app-auth'
import { withDirectResponseCookies } from '@/lib/mp/response-cookies'
import { authRateLimit } from '@/lib/rate-limit'
import { DESKTOP_ONLY_ERROR } from '@/lib/workspace-access'
import { isAuthRequestAllowed } from '@/lib/workspace-access-server'

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    email?: unknown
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
  const password = typeof body.password === 'string' ? body.password : ''
  const limited = authRateLimit(request, 'password', email)
  if (limited) return limited
  if (!email || !password) {
    return Response.json(
      { error: '请输入邮箱和密码' },
      { status: 400, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  const result = await withDirectResponseCookies(() => appAuth.login(email, password))
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.status ?? 401, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }
  const resHeaders = new Headers({ 'Cache-Control': 'private, no-store' })
  for (const setCookie of result.setCookies ?? []) {
    resHeaders.append('Set-Cookie', setCookie)
  }
  return Response.json({ ok: true }, { headers: resHeaders })
}
