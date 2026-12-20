import { sql } from '@payloadcms/db-postgres'
import type { Payload, PayloadRequest } from 'payload'

import { getProjectPipelineLock } from '@/lib/ai-pipeline-guard'
import {
  FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON,
  FLOORPLAN_STANDARDIZE_REASON,
  getFloorplanStandardizeCost,
} from '@/lib/floorplan-backdrop'
import { lockRow, withPostgresTransaction } from '@/lib/pg-row-lock'

const activeFirstFreeUsers = getProjectPipelineLock('__fmkjFloorplanStandardizeFirstFreeUsers')

function supportsPostgresTransactions(payload: Payload): boolean {
  return (
    typeof payload.db?.beginTransaction === 'function' &&
    typeof payload.db?.commitTransaction === 'function' &&
    typeof payload.db?.rollbackTransaction === 'function'
  )
}

const STANDARDIZE_REFUND_PREFIX = `失败退款 · ${FLOORPLAN_STANDARDIZE_REASON}`

/**
 * 判断该用户在账本上是否仍享有「每用户首单底图规范复刻免费（0 积分，限 1 次）」资格：
 * - 若已写入过 `新用户首单规范复刻免费体验` 幂等记录 → 已用完（返回 false）；
 * - 若已有净消费成功的 `户型图规范复刻` 记录（扣费笔数 > 失败退款笔数）→ 已有规范复刻消费（返回 false）；
 * - 历史复刻失败被全额退款的不算用掉资格，确保失败绝不吞掉免费次数；
 * - 若调用方传入极简测试替身（未实现 `payload.find`），回退常规 2 积分路径以兼容旧计费单测。
 */
export async function isFirstStandardizeFreeForUser(
  payload: Payload,
  userId: string,
  req?: Pick<PayloadRequest, 'transactionID'>,
): Promise<boolean> {
  const cleanUserId = String(userId ?? '').trim()
  if (!cleanUserId || typeof payload.find !== 'function') return false

  const res = await payload.find({
    collection: 'ai-credit-ledger',
    where: {
      and: [
        { user: { equals: cleanUserId } },
        {
          or: [
            { reason: { like: `${FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON}%` } },
            { reason: { like: `${FLOORPLAN_STANDARDIZE_REASON}%` } },
            { reason: { like: `${STANDARDIZE_REFUND_PREFIX}%` } },
          ],
        },
      ],
    },
    pagination: false,
    depth: 0,
    overrideAccess: true,
    select: { reason: true, delta: true },
    ...(req ? { req } : {}),
  })

  let paidCount = 0
  let refundCount = 0
  for (const row of res.docs ?? []) {
    const reason = String((row as { reason?: unknown }).reason ?? '')
    const delta = Number((row as { delta?: unknown }).delta ?? 0)
    if (reason.startsWith(FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON)) {
      return false
    }
    if (reason.startsWith(FLOORPLAN_STANDARDIZE_REASON) && delta < 0) {
      paidCount += 1
    } else if (reason.startsWith(STANDARDIZE_REFUND_PREFIX) && delta > 0) {
      refundCount += 1
    }
  }

  return paidCount <= refundCount
}

export type EffectiveStandardizeCost = {
  isFirstStandardizeFree: boolean
  effectiveStandardizeCost: number
  baseStandardizeCost: number
}

/** 服务端页面渲染（2D 点位图 & 3D 入口）查询当前用户的有效规范复刻积分（首单 0 积分，第 2 次起 2 积分）。 */
export async function getEffectiveFloorplanStandardizeCost(
  payload: Payload,
  userId: string,
): Promise<EffectiveStandardizeCost> {
  const baseStandardizeCost = getFloorplanStandardizeCost()
  const isFirstStandardizeFree = await isFirstStandardizeFreeForUser(payload, userId).catch(
    () => false,
  )
  return {
    isFirstStandardizeFree,
    effectiveStandardizeCost: isFirstStandardizeFree ? 0 : baseStandardizeCost,
    baseStandardizeCost,
  }
}

/**
 * 在发起上游生图前校验并占用本进程首单免费槽位：
 * - 同进程并发双开标签页时，第 2 个请求立刻落回常规 2 积分路径，杜绝并发双领；
 * - 若 Postgres 事务可用，在 `SELECT ... FOR UPDATE users` 行锁内完成资格核验；
 * - 若后续生图失败，调用 `release()` 释放槽位且不写任何流水，不吞用户免费资格。
 */
export async function reserveFirstFreeStandardizeSlot(
  payload: Payload,
  userId: string,
): Promise<{ reservedFree: boolean; release: () => void }> {
  const cleanUserId = String(userId ?? '').trim()
  if (!cleanUserId || typeof payload.find !== 'function') {
    return { reservedFree: false, release: () => {} }
  }
  if (activeFirstFreeUsers.has(cleanUserId)) {
    return { reservedFree: false, release: () => {} }
  }
  activeFirstFreeUsers.add(cleanUserId)

  let eligible = false
  try {
    const check = async (req?: Pick<PayloadRequest, 'transactionID'>) => {
      if (req?.transactionID !== undefined) {
        await lockRow(
          payload,
          req.transactionID,
          sql`SELECT id, ai_credits FROM users WHERE id = ${cleanUserId} FOR UPDATE`,
        )
      }
      return isFirstStandardizeFreeForUser(payload, cleanUserId, req)
    }
    eligible = supportsPostgresTransactions(payload)
      ? await withPostgresTransaction(payload, (req) => check(req))
      : await check()
  } catch {
    eligible = false
  }

  if (!eligible) {
    activeFirstFreeUsers.delete(cleanUserId)
    return { reservedFree: false, release: () => {} }
  }

  let released = false
  return {
    reservedFree: true,
    release: () => {
      if (released) return
      released = true
      activeFirstFreeUsers.delete(cleanUserId)
    },
  }
}

/** 检查该用户在事务锁内是否已写入过 `新用户首单规范复刻免费体验` 幂等记录（用于并发落账防双领）。 */
async function hasClaimedFirstFreeRecord(
  payload: Payload,
  userId: string,
  req?: Pick<PayloadRequest, 'transactionID'>,
): Promise<boolean> {
  const res = await payload.find({
    collection: 'ai-credit-ledger',
    where: {
      and: [
        { user: { equals: userId } },
        { reason: { like: `${FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON}%` } },
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    select: { reason: true },
    ...(req ? { req } : {}),
  })
  return (res.docs ?? []).some((row) =>
    String((row as { reason?: unknown }).reason ?? '').startsWith(
      FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON,
    ),
  )
}

/**
 * 生图与媒体入库完成后，在 `SELECT ... FOR UPDATE users` 事务行锁内原子落账：
 * - 复核该用户尚未写入过 `新用户首单规范复刻免费体验` 记录 → 写入 `delta: 0` 幂等记录（余额 0 扣减）；
 * - 若跨进程竞态下另一实例已抢先写入该免费记录 → 同事务原子改扣 `-baseCost` 积分（余额不足抛 402），严禁竞态多领。
 */
export async function commitFirstFreeOrChargeStandardize(opts: {
  payload: Payload
  userId: string
  projectName: string
  baseCost: number
}): Promise<{ charged: number; balanceAfter: number | null; usedFirstFree: boolean }> {
  const { payload, userId, projectName, baseCost } = opts
  const suffix = projectName.slice(0, 40)

  const runCommit = async (req?: Pick<PayloadRequest, 'transactionID'>) => {
    let lockedBalance: number | null = null
    if (req?.transactionID !== undefined) {
      const rows = await lockRow(
        payload,
        req.transactionID,
        sql`SELECT id, ai_credits FROM users WHERE id = ${userId} FOR UPDATE`,
      )
      const row = rows[0] as { ai_credits?: string | number } | undefined
      if (row) lockedBalance = Number(row.ai_credits ?? 0)
    }

    const alreadyClaimed = await hasClaimedFirstFreeRecord(payload, userId, req)
    if (!alreadyClaimed) {
      const entry = await payload.create({
        collection: 'ai-credit-ledger',
        data: {
          user: userId,
          delta: 0,
          reason: `${FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON} · ${suffix}`.slice(0, 120),
        },
        overrideAccess: true,
        depth: 0,
        context: { allowZeroDelta: true },
        ...(req ? { req } : {}),
      })
      const balanceAfter =
        typeof entry.balanceAfter === 'number' ? entry.balanceAfter : lockedBalance
      return { charged: 0, balanceAfter, usedFirstFree: true }
    }

    const paidEntry = await payload.create({
      collection: 'ai-credit-ledger',
      data: {
        user: userId,
        delta: -baseCost,
        reason: `${FLOORPLAN_STANDARDIZE_REASON} · ${suffix}`.slice(0, 120),
      },
      overrideAccess: true,
      depth: 0,
      ...(req ? { req } : {}),
    })
    return {
      charged: baseCost,
      balanceAfter: typeof paidEntry.balanceAfter === 'number' ? paidEntry.balanceAfter : null,
      usedFirstFree: false,
    }
  }

  return supportsPostgresTransactions(payload)
    ? withPostgresTransaction(payload, (req) => runCommit(req))
    : runCommit()
}
