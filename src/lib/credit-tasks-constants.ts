/**
 * 新老用户全通道 +100 赠送积分常量与纯函数（客户端与服务端均可安全引用，零服务端依赖）。
 *
 * 互斥设计：
 * - 新用户注册欢迎礼：`welcome_bonus_100`（幂等键 `task:welcome_bonus_100:<userId>`，流水文案「新用户注册赠送 +100 积分」）
 * - 存量老用户宣传上线回馈：`launch_existing_bonus_100`（幂等键 `promo:launch_20261214_bonus_100:<userId>`，流水文案「宣传上线回馈 · 赠送 +100 积分」）
 * 二者在账号维度严格互斥，确保任何账号终生最多只领一次 +100 宣传欢迎/回馈积分，绝不新老叠加双领 200。
 */

export const WELCOME_BONUS_CREDITS = 100
export const WELCOME_BONUS_TASK_ID = 'welcome_bonus_100' as const
export const WELCOME_BONUS_LEDGER_REASON = '新用户注册赠送 +100 积分'

export const LAUNCH_EXISTING_BONUS_CREDITS = 100
export const LAUNCH_EXISTING_BONUS_ID = 'launch_existing_bonus_100' as const
export const LAUNCH_EXISTING_BONUS_PROMO_KEY = 'promo:launch_20261214_bonus_100' as const
export const LAUNCH_EXISTING_BONUS_LEDGER_REASON = '宣传上线回馈 · 赠送 +100 积分'

export type LaunchBonusKind = typeof WELCOME_BONUS_TASK_ID | typeof LAUNCH_EXISTING_BONUS_ID

export const LAUNCH_BONUS_LEDGER_REASONS = [
  WELCOME_BONUS_LEDGER_REASON,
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

/** 识别流水说明是否属于新老用户 +100 赠送积分（用于幂等去重与前台展示标记） */
export function classifyLaunchBonusReason(
  reason: string | null | undefined,
): LaunchBonusKind | null {
  if (!reason) return null
  const trimmed = reason.trim()
  if (trimmed.startsWith(WELCOME_BONUS_LEDGER_REASON)) return WELCOME_BONUS_TASK_ID
  if (trimmed.startsWith(LAUNCH_EXISTING_BONUS_LEDGER_REASON)) return LAUNCH_EXISTING_BONUS_ID
  return null
}
