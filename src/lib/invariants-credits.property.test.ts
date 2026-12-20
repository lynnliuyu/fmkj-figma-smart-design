/**
 * 核心域 1：积分账本与任务赠送隐含不变量 · 确定性对抗性质测试（#649）
 *
 * 覆盖模块：
 * - `src/lib/credit-charge.ts`（withPrepaidAi / reserveAiUsage / chargeAiCredits / isBusinessRejection）
 * - `src/lib/credit-tasks.ts`（isRealUserEmail / grantTaskCreditIfEligible / grantLaunchBonusIfEligible）
 * - `src/lib/twin3d-credits.ts`（只读验证 getTwin3dGenerateCost 边界）
 *
 * 每项核心性质使用确定性伪随机种子（Mulberry32）执行 ≥ 250 组对抗输入，
 * 证明：扣费/退款守恒、畸形数值拒绝、余额绝不穿底、并发预扣防双扣、任务幂等防重发。
 */
import { APIError, type Payload } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getPayloadClient: vi.fn(),
  lockRow: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))
vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: mocks.lockRow,
  withPostgresTransaction: async (
    payload: {
      db?: {
        beginTransaction?: () => Promise<string>
        commitTransaction?: (id: string) => Promise<void>
        rollbackTransaction?: (id: string) => Promise<void>
      }
    },
    run: (req: { transactionID: string }) => Promise<unknown>,
  ) => {
    const txId = (await payload.db?.beginTransaction?.()) ?? 'tx-prop'
    try {
      const res = await run({ transactionID: txId })
      await payload.db?.commitTransaction?.(txId)
      return res
    } catch (error) {
      await payload.db?.rollbackTransaction?.(txId).catch(() => undefined)
      throw error
    }
  },
}))

import {
  chargeAiCredits,
  isBusinessRejection,
  reserveAiUsage,
  withPrepaidAi,
} from '@/lib/credit-charge'
import {
  CREDIT_TASKS,
  grantLaunchBonusIfEligible,
  grantTaskCreditIfEligible,
  isRealUserEmail,
  type CreditTaskId,
} from '@/lib/credit-tasks'
import { getTwin3dGenerateCost, TWIN_3D_GENERATE_DEFAULT_COST } from '@/lib/twin3d-credits'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min
}

function createMemoryLedgerPayload(openingByUser: Map<string, number>) {
  const balances = new Map(openingByUser)
  const ledger: { user: string; delta: number; balanceAfter: number; reason: string }[] = []

  const create = vi.fn(
    async ({ data }: { data: { user: string; delta: number; reason: string } }) => {
      if (!Number.isSafeInteger(data.delta) || data.delta === 0) {
        throw new APIError('积分变动必须是非零安全整数', 400)
      }
      const cur = balances.get(data.user) ?? 0
      const next = cur + data.delta
      if (next < 0) throw new APIError('积分不足', 402)
      balances.set(data.user, next)
      ledger.push({ user: data.user, delta: data.delta, balanceAfter: next, reason: data.reason })
      return { balanceAfter: next }
    },
  )

  const count = vi.fn(
    async ({
      collection,
      where,
    }: {
      collection: string
      where?: { and?: Record<string, Record<string, string>>[] }
    }) => {
      if (collection !== 'ai-credit-ledger') return { totalDocs: 0 }
      const clauses = where?.and ?? []
      const userId = clauses.find((c) => c.user?.equals)?.user?.equals
      const likePrefix = clauses.find((c) => c.reason?.like)?.reason?.like?.replace(/%$/, '')
      const totalDocs = ledger.filter(
        (row) =>
          (!userId || row.user === userId) && (!likePrefix || row.reason.startsWith(likePrefix)),
      ).length
      return { totalDocs }
    },
  )

  const find = vi.fn(
    async ({
      collection,
      where,
    }: {
      collection: string
      where?: {
        reason?: { equals?: string }
        and?: Array<{
          user?: { equals?: string }
          or?: Array<{ reason?: { like?: string } }>
        }>
      }
    }) => {
      if (collection !== 'ai-credit-ledger') return { docs: [] }
      if (where?.reason?.equals) {
        return { docs: ledger.filter((r) => r.reason === where.reason!.equals) }
      }
      const userId = where?.and?.find((c) => c.user?.equals)?.user?.equals
      const prefixes =
        where?.and
          ?.find((c) => Array.isArray(c.or))
          ?.or?.map((o) => o.reason?.like?.replace(/%$/, ''))
          .filter((p): p is string => Boolean(p)) ?? []
      return {
        docs: ledger.filter(
          (r) =>
            (!userId || r.user === userId) &&
            (prefixes.length === 0 || prefixes.some((p) => r.reason.startsWith(p))),
        ),
      }
    },
  )

  const findByID = vi.fn(async ({ id }: { id: string }) => ({
    id,
    status: 'active',
    aiCredits: balances.get(id) ?? 0,
  }))

  mocks.lockRow.mockImplementation(async (_payload: unknown, _tx: unknown, query: unknown) => {
    const chunks = (query as { queryChunks?: unknown[] })?.queryChunks ?? []
    const uid = chunks.find((c) => typeof c === 'string' && balances.has(c)) as string | undefined
    if (!uid) return []
    return [{ id: uid, status: 'active', ai_credits: balances.get(uid) ?? 0 }]
  })

  const payload = { create, count, find, findByID } as unknown as Payload
  return { payload, balances, ledger, create }
}

const TRIALS = 250
const savedCostEnv = process.env.TWIN_3D_GENERATE_CREDITS

beforeEach(() => {
  mocks.getPayloadClient.mockReset()
  mocks.lockRow.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  if (savedCostEnv === undefined) delete process.env.TWIN_3D_GENERATE_CREDITS
  else process.env.TWIN_3D_GENERATE_CREDITS = savedCostEnv
})

describe('Credits 性质测试：扣费/退款守恒、畸形数值拒绝、不穿底与并发幂等 (#649)', () => {
  it('性质 1（≥250 组）：withPrepaidAi 成功精准扣费、失败全额守恒退还、余额不足绝不穿底且绝不调用上游', async () => {
    const rng = mulberry32(0x6491_0001)
    for (let i = 0; i < TRIALS; i++) {
      const uid = `u-prepaid-${i}`
      const opening = randInt(rng, 0, 500)
      const cost = randInt(rng, 1, 200)
      const shouldFail = rng() < 0.5
      const { payload, balances, ledger } = createMemoryLedgerPayload(new Map([[uid, opening]]))

      const run = vi.fn(async () => {
        if (shouldFail) throw new Error(`upstream-fail-${i}`)
        return `ok-${i}`
      })

      if (opening < cost) {
        await expect(
          withPrepaidAi(payload, { user: uid, delta: -cost, reason: 'AI 3D' }, run),
        ).rejects.toMatchObject({ status: 402 })
        expect(run).not.toHaveBeenCalled()
        expect(balances.get(uid)).toBe(opening)
        expect(ledger).toHaveLength(0)
      } else if (shouldFail) {
        await expect(
          withPrepaidAi(payload, { user: uid, delta: -cost, reason: 'AI 3D' }, run),
        ).rejects.toThrow(`upstream-fail-${i}`)
        expect(run).toHaveBeenCalledTimes(1)
        expect(balances.get(uid)).toBe(opening)
        expect(ledger.reduce((s, r) => s + r.delta, 0)).toBe(0)
      } else {
        const res = await withPrepaidAi(payload, { user: uid, delta: -cost, reason: 'AI 3D' }, run)
        expect(res.result).toBe(`ok-${i}`)
        expect(res.balance).toBe(opening - cost)
        expect(balances.get(uid)).toBe(opening - cost)
        expect(balances.get(uid)!).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('性质 2（≥250 组）：chargeAiCredits / withPrepaidAi 严格拒绝 0、小数、NaN、Infinity、超大不安全整数（绝不穿透落库）', async () => {
    const rng = mulberry32(0x6491_0002)
    const malformedDeltas = [
      0,
      -0,
      NaN,
      Infinity,
      -Infinity,
      0.5,
      -0.1,
      -30.25,
      Number.MAX_SAFE_INTEGER + 1,
      -(Number.MAX_SAFE_INTEGER + 1),
      1e20,
      -1e20,
    ]
    for (let i = 0; i < TRIALS; i++) {
      const badDelta =
        i < malformedDeltas.length
          ? malformedDeltas[i]!
          : rng() < 0.5
            ? rng() * 100 - 50 + 0.137 // 小数
            : randInt(rng, 0, 50) // withPrepaidAi 绝不允许非负 delta
      const uid = `u-bad-delta-${i}`
      const { payload, create } = createMemoryLedgerPayload(new Map([[uid, 1000]]))

      // withPrepaidAi 必须是负安全整数；非法值（含正数/0/小数/NaN/Infinity）必须前置 400 拒绝、0 写库
      await expect(
        withPrepaidAi(payload, { user: uid, delta: badDelta, reason: '异常预扣' }, async () => 'x'),
      ).rejects.toMatchObject({ status: 400 })
      expect(create).not.toHaveBeenCalled()

      // chargeAiCredits 对 0 / 小数 / NaN / Infinity / 超安全整数必须前置 400 拒绝（不重试、0 写库）
      if (!Number.isSafeInteger(badDelta) || badDelta === 0) {
        await expect(
          chargeAiCredits(payload, { user: uid, delta: badDelta, reason: '异常记账' }),
        ).rejects.toMatchObject({ status: 400 })
        expect(create).not.toHaveBeenCalled()
      }
    }
  })

  it('性质 3（≥250 组）：reserveAiUsage 结算绝不穿底、幂等防重复结算，且负数/小数/NaN/Infinity cost 绝不凭空刷出免费积分', async () => {
    const rng = mulberry32(0x6491_0003)

    // 3a. 合法非负整数成本：扣费上限严格为 opening，余额绝不 < 0，重复调用 settle 返回同一结果
    for (let i = 0; i < TRIALS; i++) {
      const uid = `u-res-${i}`
      const opening = randInt(rng, 1, 200)
      const cost = randInt(rng, 0, 300)
      const { payload, balances } = createMemoryLedgerPayload(new Map([[uid, opening]]))

      const settle = await reserveAiUsage(payload, uid, 'AI 对话')
      // 并发重入必须 429
      await expect(reserveAiUsage(payload, uid, 'AI 并发')).rejects.toMatchObject({ status: 429 })

      const [r1, r2] = await Promise.all([settle(cost), settle(cost)])
      expect(r1).toEqual(r2)
      const expectedCharged = Math.min(cost, opening)
      expect(r1.charged).toBe(expectedCharged)
      expect(balances.get(uid)).toBe(opening - expectedCharged)
      expect(balances.get(uid)!).toBeGreaterThanOrEqual(0)
    }

    // 3b. 对抗非法结算成本（负数 / 小数 / NaN / Infinity / 超安全整数）：
    // 反例 CE-1：旧实现 settle(-100) 会算出 delta = 1 - (-100) = +101，给用户白刷 100 积分！
    const adversarialCosts = [
      -1,
      -100,
      -999999,
      NaN,
      Infinity,
      -Infinity,
      0.5,
      1.25,
      Number.MAX_SAFE_INTEGER + 2,
    ]
    for (let i = 0; i < adversarialCosts.length; i++) {
      const uid = `u-res-adv-${i}`
      const opening = 50
      const { payload, balances } = createMemoryLedgerPayload(new Map([[uid, opening]]))
      const settle = await reserveAiUsage(payload, uid, 'AI 对话')

      await expect(settle(adversarialCosts[i]!)).rejects.toMatchObject({ status: 400 })
      // 余额绝不允许高于期初（不能靠负 cost 印钞），且并发锁必须释放以免永久死锁该用户
      expect(balances.get(uid)!).toBeLessThanOrEqual(opening)
      const nextSettle = await reserveAiUsage(payload, uid, '后续正常请求')
      await nextSettle(0)
    }
  })

  it('性质 4（≥250 组）：getTwin3dGenerateCost 面对任意环境变量值始终返回合法正整数 [1, 10000] 或默认值 30', () => {
    const rng = mulberry32(0x6491_0004)
    expect(TWIN_3D_GENERATE_DEFAULT_COST).toBe(30)

    const edgeEnvValues = [
      '',
      '   ',
      '0',
      '-1',
      '-30',
      '1.5',
      'NaN',
      'Infinity',
      '10001',
      '99999999',
      'abc',
      '30px',
      '1',
      '30',
      '10000',
    ]

    for (let i = 0; i < TRIALS; i++) {
      const raw =
        i < edgeEnvValues.length
          ? edgeEnvValues[i]!
          : rng() < 0.5
            ? String(randInt(rng, -500, 15000))
            : `${(rng() * 100).toFixed(2)}`

      process.env.TWIN_3D_GENERATE_CREDITS = raw
      const cost = getTwin3dGenerateCost()
      expect(Number.isInteger(cost)).toBe(true)
      expect(cost).toBeGreaterThanOrEqual(1)
      expect(cost).toBeLessThanOrEqual(10_000)

      const trimmed = raw.trim()
      const parsed = Number(trimmed)
      if (trimmed && Number.isInteger(parsed) && parsed > 0 && parsed <= 10_000) {
        expect(cost).toBe(parsed)
      } else {
        expect(cost).toBe(TWIN_3D_GENERATE_DEFAULT_COST)
      }
    }
  })

  it('性质 5（≥250 组）：isRealUserEmail 严格拒绝占位邮箱与非法非邮箱串，且 grantTaskCreditIfEligible / grantLaunchBonusIfEligible 并发完全幂等', async () => {
    const rng = mulberry32(0x6491_0005)
    const badEmails = [
      '',
      '   ',
      'not-an-email',
      '@',
      'a@',
      '@b.com',
      'a@b',
      'foo bar@company.com',
      'user@wx.fmkj.local',
      'USER@WX.FMKJ.LOCAL ',
      'test@example.com',
      'a@@b.com',
    ]
    for (const bad of badEmails) {
      expect(isRealUserEmail(bad), `应拒绝非真实邮箱: ${JSON.stringify(bad)}`).toBe(false)
    }

    for (let i = 0; i < TRIALS; i++) {
      const domain = rng() < 0.5 ? `co${i}.cn` : `team-${i}.fmkj.top`
      const email = `  user_${i}@${domain} `
      expect(isRealUserEmail(email)).toBe(true)
    }

    // 空白 userId 绝不能穿透写入任务奖励流水
    const blankEnv = createMemoryLedgerPayload(new Map())
    mocks.getPayloadClient.mockResolvedValue(blankEnv.payload)
    const blankTaskRes = await grantTaskCreditIfEligible('   ', 'bind_email')
    expect(blankTaskRes.granted).toBe(false)
    expect(blankEnv.create).not.toHaveBeenCalled()

    // 同一账号并发领取同一任务 & 欢迎礼/老用户回馈互斥：无论并发多少次，最多发放 1 次
    const taskIds = CREDIT_TASKS.map((t) => t.id)
    for (let i = 0; i < 60; i++) {
      const uid = `u-idem-${i}`
      const taskId: CreditTaskId = taskIds[i % taskIds.length]!
      const mem = createMemoryLedgerPayload(new Map([[uid, 0]]))
      mocks.getPayloadClient.mockResolvedValue(mem.payload)

      const burst = await Promise.all(
        Array.from({ length: 5 }, () => grantTaskCreditIfEligible(uid, taskId)),
      )
      const grantedCount = burst.filter((r) => r.granted).length
      expect(grantedCount).toBe(1)
      expect(mem.ledger).toHaveLength(1)

      // 欢迎礼(+20) + 老用户回馈(+100)并发互斥：仅 1 次成功入账，绝不叠加
      const launchBurst = await Promise.all([
        grantLaunchBonusIfEligible(uid, 'welcome_bonus_100', { payload: mem.payload }),
        grantLaunchBonusIfEligible(uid, 'launch_existing_bonus_100', { payload: mem.payload }),
        grantLaunchBonusIfEligible(uid, 'welcome_bonus_100', { payload: mem.payload }),
      ])
      expect(launchBurst.filter((r) => r.granted)).toHaveLength(1)
      expect([20, 100]).toContain(launchBurst.reduce((s, r) => s + r.credits, 0))
    }
  })

  it('性质 6（≥250 组）：isBusinessRejection 严格仅识别 [400, 499] 状态码', () => {
    const rng = mulberry32(0x6491_0006)
    for (let i = 0; i < TRIALS; i++) {
      const status = randInt(rng, -50, 700)
      const err = Object.assign(new Error('err'), { status })
      expect(isBusinessRejection(err)).toBe(status >= 400 && status < 500)
    }
    expect(isBusinessRejection({ status: NaN })).toBe(false)
    expect(isBusinessRejection({ status: '402' })).toBe(false)
    expect(isBusinessRejection(undefined)).toBe(false)
  })
})
