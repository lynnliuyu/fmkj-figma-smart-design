import { createHmac } from 'node:crypto'
import { cookies, headers } from 'next/headers'

import { constantTimeEqual } from '@/lib/project-access'

/** 记住「这份分享链接已通过密码校验」的 cookie 名（每份链接一个，剔除非安全 Cookie 名字符，互不影响）。 */
export const unlockCookieName = (token: string) =>
  `fmkj-share-ok-${String(token ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 24)}`

function ownerSecret(): string {
  return process.env.PAYLOAD_SECRET || 'dev-local-secret-key-please-change'
}

/**
 * 给 cookie 值签名，防止有人手工伪造一个 `fmkj-share-ok-xxx=1` 就绕过密码。
 * 用项目自身的 PAYLOAD_SECRET 做密钥；对 token 做 trim 与长度前缀编码，彻底消除冒号分隔符碰撞；
 * 绑定当前 passwordHash——改密码后旧 cookie 自动失效。
 */
export function signShareUnlock(token: string, passwordHash: string | null | undefined): string {
  const cleanToken = String(token ?? '').trim()
  const hash = passwordHash ?? ''
  return createHmac('sha256', ownerSecret())
    .update(`${cleanToken.length}:${cleanToken}:${hash}`)
    .digest('hex')
}

const LOCAL_HOST_RE = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i

async function shouldUseSecureUnlockCookie(): Promise<boolean> {
  const h = await headers().catch(() => null)
  const host = (h?.get('x-forwarded-host') || h?.get('host') || '').split(',')[0]?.trim() ?? ''
  const proto = h?.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  const origin = h?.get('origin') || h?.get('referer') || ''
  const isLocalHttp =
    LOCAL_HOST_RE.test(host) && proto !== 'https' && !origin.startsWith('https://')
  if (proto) return proto === 'https'
  if (origin) return origin.startsWith('https://')
  if (isLocalHttp) return false
  return Boolean(process.env.PUBLIC_URL?.startsWith('https://'))
}

/** 该 token 是否已经通过密码校验（供服务端页面、API 与 Server Action 共用）。 */
export async function checkShareUnlocked(
  token: string,
  passwordHash: string | null | undefined,
): Promise<boolean> {
  const trimmed = typeof token === 'string' ? token.trim() : ''
  if (!trimmed) return false
  const jar = await cookies()
  const got = jar.get(unlockCookieName(trimmed))?.value
  if (!got) return false
  return constantTimeEqual(got, signShareUnlock(trimmed, passwordHash))
}

/** 写入 httpOnly + sameSite=lax 签名解锁 Cookie（按真实 HTTPS 协议决定 Secure，避免自托管 HTTP 死循环）。 */
export async function setShareUnlockedCookie(
  token: string,
  passwordHash: string | null | undefined,
): Promise<void> {
  const trimmed = typeof token === 'string' ? token.trim() : ''
  if (!trimmed) return
  const jar = await cookies()
  const secure = await shouldUseSecureUnlockCookie()
  jar.set(unlockCookieName(trimmed), signShareUnlock(trimmed, passwordHash), {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  })
}
