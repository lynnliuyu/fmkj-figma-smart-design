import { sql } from '@payloadcms/db-postgres'
import { APIError, type Payload, type PayloadRequest } from 'payload'

import { lockRow, withPostgresTransaction } from '@/lib/pg-row-lock'

/** 写一条积分流水要用的字段（与 `ai-credit-ledger` 集合一致）。 */
export type CreditChargeData = {
  /** 成员 id（本仓库主键是 uuid，所以是字符串） */
  user: string
  /** 负数 = 扣费，正数 = 发放 */
  delta: number
  reason: string
  model?: string | null
  /** 对应消息 id */
  message?: string | null
}

async function writeCredit(
  payload: Payload,
  data: CreditChargeData,
  req?: Partial<PayloadRequest>,
) {
  if (!Number.isSafeInteger(data.delta) || data.delta === 0) {
    throw new APIError('积分变动必须是非零安全整数', 400)
  }
  const entry = await payload.create({
    collection: 'ai-credit-ledger',
    data: { ...data, reason: data.reason.slice(0, 120) },
    overrideAccess: true,
    depth: 0,
    req,
  })
  return entry.balanceAfter ?? null
}

export async function withPrepaidAi<T>(
  payload: Payload,
  data: CreditChargeData,
  run: () => Promise<T>,
) {
  if (!Number.isSafeInteger(data.delta) || data.delta >= 0) {
    throw new APIError('预扣积分必须是负安全整数', 400)
  }
  const balance = await writeCredit(payload, data)
  try {
    return { result: await run(), balance }
  } catch (error) {
    await writeCredit(payload, {
      user: data.user,
      delta: -data.delta,
      reason: '失败退款 · ' + data.reason,
    })
    throw error
  }
}

const billing = globalThis as typeof globalThis & { __fmkjAiUsageInFlight?: Set<string> }
const activeUsage = (billing.__fmkjAiUsageInFlight ??= new Set())

/** 预扣至少 1 积分；最终调整在余额行锁内进行。上传和对话共用成员并发限制。 */
export async function reserveAiUsage(payload: Payload, user: string, reason: string) {
  if (activeUsage.has(user)) throw new APIError('当前有 AI 请求正在处理，请稍后再试', 429)
  activeUsage.add(user)
  try {
    await writeCredit(payload, { user, delta: -1, reason: reason + ' · 预扣' })
  } catch (error) {
    activeUsage.delete(user)
    throw error
  }

  let settled: Promise<{ charged: number; balance: number | null }> | undefined
  return (cost: number, details?: Pick<CreditChargeData, 'model' | 'message'>) => {
    if (!Number.isSafeInteger(cost) || cost < 0) {
      activeUsage.delete(user)
      return Promise.reject(new APIError('结算积分必须是非负安全整数', 400))
    }
    return (settled ??= withPostgresTransaction(payload, async (req) => {
      const [row] = await lockRow(
        payload,
        req.transactionID,
        sql`SELECT ai_credits FROM users WHERE id = ${user} FOR UPDATE`,
      )
      if (!row) throw new APIError('成员不存在', 404)
      const current = Number(row.ai_credits ?? 0)
      const charged = Math.min(cost, current + 1)
      const delta = 1 - charged
      const balance = delta
        ? await writeCredit(
            payload,
            { user, delta, reason: reason + (delta > 0 ? ' · 退款' : ' · 补扣'), ...details },
            req,
          )
        : current
      return { charged, balance }
    }).finally(() => activeUsage.delete(user)))
  }
}

export type SettleAiUsage = Awaited<ReturnType<typeof reserveAiUsage>>

/**
 * 4xx 是**确定性业务拒绝**（402 积分不足、400 参数非法……）：重试不会变好，
 * 必须原样抛给调用方，让用户看到拒绝、让请求失败。
 * 只有 5xx / 连接中断 / 超时 / 序列化冲突（40001）这类基础设施故障才值得重试。
 */
export function isBusinessRejection(error: unknown): error is Error & { status: number } {
  const status = (error as { status?: unknown } | null | undefined)?.status
  return typeof status === 'number' && status >= 400 && status < 500
}

/**
 * 写一条积分流水。
 *
 * 两类失败必须分开处理：
 * - **业务拒绝（4xx）**：积分不足 / 参数非法等确定性结果，直接抛出，不重试、不吞掉。
 *   调用方应把拒绝告诉用户，本次请求不成功。
 * - **基础设施故障（连接中断、超时、序列化冲突等）**：AI 已经产出、用户也已经等到结果，
 *   记账失败不判请求失败；但要留下能追溯的结构化记录（哪个用户、多少钱、哪次调用、什么错），
 *   并**重试一次**。两次都失败时返回 `null`（= 本次未记账）。
 *
 * 结构化日志用 `[ai-billing]` 前缀、单行 JSON，便于日志系统按 userId / delta 聚合。
 *
 * 重试的前提是 `payload.create` 抛错即事务回滚、流水不会半写；只有当「提交成功但响应丢失」时
 * 才可能重复记一笔，这种歧义窗口无法靠重试本身消除。
 */
export async function chargeAiCredits(
  payload: Payload,
  data: CreditChargeData,
): Promise<number | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await writeCredit(payload, {
        user: data.user,
        delta: data.delta,
        reason: data.reason,
        ...(data.model ? { model: data.model } : {}),
        ...(data.message !== null && data.message !== undefined ? { message: data.message } : {}),
      })
    } catch (error) {
      // 确定性业务拒绝：只尝试一次，交给调用方。
      if (isBusinessRejection(error)) throw error

      const detail = {
        userId: String(data.user),
        delta: data.delta,
        reason: data.reason,
        model: data.model ?? null,
        messageId:
          data.message !== null && data.message !== undefined ? String(data.message) : null,
        attempt,
        error: error instanceof Error ? error.message : String(error),
      }
      if (attempt < 2) {
        console.error('[ai-billing] 积分记账基础设施故障，重试一次', JSON.stringify(detail))
      } else {
        console.error(
          '[ai-billing] 积分记账两次均失败，本次未记账（用户请求照常返回）',
          JSON.stringify(detail),
        )
      }
    }
  }
  return null
}
