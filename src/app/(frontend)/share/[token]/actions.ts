'use server'

import { isIP } from 'node:net'
import { headers } from 'next/headers'

import { parseShareConfig, shareLinkState } from '@/lib/project-access'
import { consumeRateLimit } from '@/lib/rate-limit'
import { findProjectByShareToken } from '@/lib/share-link'
import { checkShareUnlocked, setShareUnlockedCookie } from '@/lib/share-unlock'
import {
  submitClientFeedback,
  type ClientFeedbackInput,
  type ClientFeedbackResult,
} from '@/lib/services/client-feedback-service'

const SHARE_UNLOCK_WINDOW_MS = 10 * 60 * 1000
const SHARE_UNLOCK_IP_LIMIT = 20
const SHARE_UNLOCK_TOKEN_LIMIT = 10

async function actionClientIp(): Promise<string> {
  const hdrs = await headers().catch(() => null)
  if (!hdrs) return 'unknown'
  const forwarded = hdrs.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? ''
  const real = hdrs.get('x-real-ip')?.trim() ?? ''
  return isIP(forwarded) ? forwarded : isIP(real) ? real : 'unknown'
}

/** 业主在分享页提交意向：校验、解锁验证、金额计算与凭证核对都在服务端完成（见 client-feedback-service） */
export async function submitIntent(
  shareToken: string,
  input: ClientFeedbackInput,
): Promise<ClientFeedbackResult> {
  return submitClientFeedback(shareToken, input)
}

/** 该 token 是否已经通过密码校验（供服务端页面与导出接口调用）。 */
export async function isShareUnlocked(
  token: string,
  passwordHash: string | null | undefined,
): Promise<boolean> {
  return checkShareUnlocked(token, passwordHash)
}

/**
 * 校验业主输入的访问密码，通过则写一个 httpOnly 的签名 cookie。
 *
 * 安全要点：
 * - 接入双维度内存限流（按 IP 20 次/10 分钟、按 token 10 次/10 分钟），防止暴力撞库；
 * - 走 `projects.shareToken` 顶层索引 O(1) 直查，彻底消除全表扫上限；
 * - 明文密码不落库、不回显；通过 `crypto.timingSafeEqual` 恒定时间比对 sha256 摘要；
 * - cookie 值经过 HMAC 签名且绑定当前 `passwordHash`——对接人改密码后旧 cookie 立即失效。
 */
export async function unlockShareLink(
  token: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const trimmed = typeof token === 'string' ? token.trim() : ''
  if (!trimmed || typeof password !== 'string' || !password) {
    return { ok: false, error: '请输入访问密码' }
  }

  const ip = await actionClientIp()
  const ipLimit = consumeRateLimit(
    `share-unlock:ip:${ip}`,
    SHARE_UNLOCK_IP_LIMIT,
    SHARE_UNLOCK_WINDOW_MS,
  )
  if (!ipLimit.ok) {
    return { ok: false, error: '密码尝试过于频繁，请稍后再试' }
  }
  const tokenLimit = consumeRateLimit(
    `share-unlock:token:${trimmed.slice(0, 32)}`,
    SHARE_UNLOCK_TOKEN_LIMIT,
    SHARE_UNLOCK_WINDOW_MS,
  )
  if (!tokenLimit.ok) {
    return { ok: false, error: '密码尝试过于频繁，请稍后再试' }
  }

  const matched = await findProjectByShareToken(trimmed)
  if (!matched || shareLinkState(matched.shareConfig, trimmed, password).status !== 'ok') {
    // 不区分「链接不存在」与「密码错误」，避免被用来探测 token 是否有效
    return { ok: false, error: '密码不正确，请向对接人确认后重试' }
  }

  const cfg = parseShareConfig(matched.shareConfig)
  await setShareUnlockedCookie(trimmed, cfg.passwordHash)
  return { ok: true }
}
