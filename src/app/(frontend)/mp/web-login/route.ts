import { relId } from '@/lib/access'
import { appAuth } from '@/lib/app-auth'
import {
  issueToken,
  loadActiveUser,
  MP_WEB_VIEW_CLIENT,
  readToken,
  revokeToken,
} from '@/lib/mp/auth'

/** web-view 入口：一次性票据 → 网页会话 Cookie → 跳转到打印页。票据无效时提示回到小程序重试。 */
export async function GET(request: Request) {
  const rawTicket = new URL(request.url).searchParams.get('ticket')
  const htmlHeaders = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
  }
  const invalidResponse = () =>
    new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font:16px/1.6 sans-serif;padding:24px">链接已失效，请返回小程序重新打开。</p>',
      { status: 401, headers: htmlHeaders },
    )
  const switchErrorResponse = () =>
    new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font:16px/1.6 sans-serif;padding:24px">登录状态切换失败，请返回小程序重试。</p>',
      { status: 500, headers: htmlHeaders },
    )

  const peek = await readToken(rawTicket, 'web-ticket', { client: MP_WEB_VIEW_CLIENT })
  const peekUser = peek ? await loadActiveUser(relId(peek.user)) : null
  const peekTarget = peek?.redirect && peek.redirect.startsWith('/print/') ? peek.redirect : null
  if (!peekUser || !peekTarget) {
    return invalidResponse()
  }

  // 先撤销旧微信会话，失败则直接中止，绝不在 DB 中新建/泄漏新会话
  let staleMpCount = 0
  try {
    const stale = await appAuth.revokeStaleMpWebSessions()
    staleMpCount = stale.staleMpCount
  } catch {
    return switchErrorResponse()
  }

  let ticket: Awaited<ReturnType<typeof readToken>>
  try {
    ticket = await readToken(rawTicket, 'web-ticket', {
      consume: true,
      client: MP_WEB_VIEW_CLIENT,
    })
  } catch {
    return switchErrorResponse()
  }
  const user = ticket ? await loadActiveUser(relId(ticket.user)) : null
  const target = ticket?.redirect && ticket.redirect.startsWith('/print/') ? ticket.redirect : null
  if (!user || !target) {
    return invalidResponse()
  }

  const { token, expiresAt } = await issueToken('web', {
    userId: String(user.id),
    client: MP_WEB_VIEW_CLIENT,
  })
  let setCookies: string[] = []
  try {
    const started = await appAuth.startMpWebSession(token, expiresAt, {
      writeToJar: false,
      skipRevoke: true,
      hadStaleMp: staleMpCount > 0,
    })
    setCookies = started?.setCookies ?? []
  } catch {
    await revokeToken(token).catch(() => null)
    return switchErrorResponse()
  }
  const sep = target.includes('?') ? '&' : '?'
  const resHeaders = new Headers({
    location: `${target}${sep}mp=1`,
    'Cache-Control': 'private, no-store',
  })
  for (const setCookie of setCookies) {
    resHeaders.append('Set-Cookie', setCookie)
  }
  return new Response(null, {
    status: 303,
    headers: resHeaders,
  })
}
