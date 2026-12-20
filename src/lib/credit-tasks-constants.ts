/**
 * 新老用户赠送积分常量与纯函数（客户端与服务端均可安全引用，零服务端依赖）。
 *
 * 规则与互斥设计（Issue #786）：
 * - 新用户注册欢迎礼：`welcome_bonus_100`（幂等键 `task:welcome_bonus_100:<userId>`，发放 +20 积分，
 *   叠加真实邮箱绑定 +10 或微信首次绑定 +10 = 总初始 30 积分，精准覆盖 1 次免费 3D 实景体验）；
 * - 历史存量老用户曾领过 `新用户注册赠送 +100 积分` 或 `宣传上线回馈 · 赠送 +100 积分`：
 *   流水前缀 `新用户注册赠送` 与 `launch_existing_bonus_100` 严格互斥，严禁扣减老用户余额，也绝不给老用户重复发放。
 */

export const WELCOME_BONUS_CREDITS = 20
export const NEW_USER_INITIAL_TOTAL_CREDITS = 30
export const WELCOME_BONUS_TASK_ID = 'welcome_bonus_100' as const
export const WELCOME_BONUS_LEDGER_REASON_PREFIX = '新用户注册赠送'
export const LEGACY_WELCOME_BONUS_LEDGER_REASON = '新用户注册赠送 +100 积分'
export const WELCOME_BONUS_LEDGER_REASON = '新用户注册赠送 +20 积分'

export const LAUNCH_EXISTING_BONUS_CREDITS = 100
export const LAUNCH_EXISTING_BONUS_ID = 'launch_existing_bonus_100' as const
export const LAUNCH_EXISTING_BONUS_PROMO_KEY = 'promo:launch_20261214_bonus_100' as const
export const LAUNCH_EXISTING_BONUS_LEDGER_REASON = '宣传上线回馈 · 赠送 +100 积分'

export type LaunchBonusKind = typeof WELCOME_BONUS_TASK_ID | typeof LAUNCH_EXISTING_BONUS_ID

export const LAUNCH_BONUS_LEDGER_REASONS = [
  WELCOME_BONUS_LEDGER_REASON,
  LEGACY_WELCOME_BONUS_LEDGER_REASON,
  LAUNCH_EXISTING_BONUS_LEDGER_REASON,
] as const

/** 生成新用户欢迎礼的幂等去重键 */
export function welcomeBonusIdempotencyKey(userId: string): string {
  return `task:${WELCOME_BONUS_TASK_ID}:${userId}`
}

/** 生成存量老用户宣传上线回馈的幂等去重键 */
export function launchExistingBonusIdempotencyKey(userId: string): string {
  return `${LAUNCH_EXISTING_BONUS_PROMO_KEY}:${userId}`
}

export function getLaunchBonusSpec(kind: LaunchBonusKind, userId: string) {
  if (kind === WELCOME_BONUS_TASK_ID) {
    return {
      kind,
      credits: WELCOME_BONUS_CREDITS,
      ledgerReason: WELCOME_BONUS_LEDGER_REASON,
      idempotencyKey: welcomeBonusIdempotencyKey(userId),
    }
  }
  return {
    kind,
    credits: LAUNCH_EXISTING_BONUS_CREDITS,
    ledgerReason: LAUNCH_EXISTING_BONUS_LEDGER_REASON,
    idempotencyKey: launchExistingBonusIdempotencyKey(userId),
  }
}

/** 识别流水说明是否属于新老用户赠送积分（兼容历史 +100 与当前 +20，用于幂等去重与前台展示标记） */
export function classifyLaunchBonusReason(
  reason: string | null | undefined,
): LaunchBonusKind | null {
  if (!reason) return null
  const trimmed = reason.trim()
  if (trimmed.startsWith(WELCOME_BONUS_LEDGER_REASON_PREFIX)) return WELCOME_BONUS_TASK_ID
  if (trimmed.startsWith(LAUNCH_EXISTING_BONUS_LEDGER_REASON)) return LAUNCH_EXISTING_BONUS_ID
  return null
}
