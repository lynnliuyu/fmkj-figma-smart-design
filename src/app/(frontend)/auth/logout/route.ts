import { appAuth } from '@/lib/app-auth'
import { withDirectResponseCookies } from '@/lib/mp/response-cookies'

export async function POST() {
  const result = await withDirectResponseCookies(() => appAuth.logout())
  if (!result.ok) {
    return Response.json(
      { ok: false, error: result.error },
      { status: 500, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }
  const headers = new Headers({
    location: '/login?switch=1',
    'Cache-Control': 'private, no-store',
  })
  for (const setCookie of result.setCookies ?? []) {
    headers.append('Set-Cookie', setCookie)
  }
  // 用相对路径跳转，避免拼出沙箱内部地址
  return new Response(null, { status: 303, headers })
}
