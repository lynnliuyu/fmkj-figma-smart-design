/**
 * 积分发放的幂等与兑换码守卫。
 *
 * 已有的形式化验证（.claude/skills/verify-credit-ledger）证明的是 ledger hook 的
 * 「余额 = 期初 + 流水合计」与「不透支」。它不覆盖：
 *   - 任务奖励的「每个账号每项任务终生一次」「同一微信号不能换号重复领」；
 *   - 兑换码的过期 / 停用 / 零权益 / 大小写归一 / 流水失败回滚。
 * 这些出错就是多发了积分（白嫖）或该发的没到账（客户投诉），所以补在这里。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getPayloadClient: vi.fn(), lockRow: vi.fn() }))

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
    const txId = (await payload.db?.beginTransaction?.()) ?? 'tx-test'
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
  classifyLaunchBonusReason,
  CREDIT_TASKS,
  grantLaunchBonusIfEligible,
  grantLaunchExistingBonusIfEligible,
  grantTaskCreditIfEligible,
  grantWelcomeBonusIfEligible,
  isRealUserEmail,
  LAUNCH_EXISTING_BONUS_CREDITS,
  LAUNCH_EXISTING_BONUS_LEDGER_REASON,
  launchExistingBonusIdempotencyKey,
  loadAndSyncUserCreditTasks,
  WELCOME_BONUS_CREDITS,
  WELCOME_BONUS_LEDGER_REASON,
  welcomeBonusIdempotencyKey,
} from './credit-tasks'
import { redeemCodeForUser } from './services/membership-service'

type FindArgs = { where: { reason: { equals: string } } }
type WriteArgs = { data: Record<string, any> }

beforeEach(() => {
  mocks.getPayloadClient.mockReset()
  mocks.lockRow.mockReset()
  mocks.lockRow.mockResolvedValue([{ id: 'code-1' }])
})

describe('isRealUserEmail', () => {
  it('占位邮箱不算真实邮箱（不能让任务奖励被白领）', () => {
    expect(isRealUserEmail('13800000000@wx.fmkj.local')).toBe(false)
    expect(isRealUserEmail('someone@example.com')).toBe(false)
    expect(isRealUserEmail('  USER@WX.FMKJ.LOCAL ')).toBe(false)
    expect(isRealUserEmail('real@company.com')).toBe(true)
    expect(isRealUserEmail('')).toBe(false)
    expect(isRealUserEmail(null)).toBe(false)
  })
})

it('消费流水超过 200 条时仍读取旧奖励，空项目跳过报价统计', async () => {
  const reason = '任务奖励 · 生成首份报价单'
  const recent = Array.from({ length: 201 }, () => ({ reason: 'AI 对话' }))
  const count = vi.fn()
  const find = vi.fn(async ({ collection, where }: { collection: string; where?: unknown }) => {
    if (collection !== 'ai-credit-ledger') return { docs: [] }
    const filters = (where as { and?: { reason?: { like: string } }[] })?.and
    return {
      docs: filters?.some((filter) => filter.reason?.like === '任务奖励 · %')
        ? [{ reason }]
        : recent.slice(0, 200),
    }
  })
  mocks.getPayloadClient.mockResolvedValue({ find, count })
  const result = await loadAndSyncUserCreditTasks({
    id: 'u-1',
    email: 'account@wx.fmkj.local',
  } as never)
  expect(result.tasks.find((task) => task.id === 'first_quote')).toMatchObject({ claimed: true })
  expect(count).not.toHaveBeenCalled()
})

describe('grantTaskCreditIfEligible：每项任务终生只发一次', () => {
  it('已领取过：不再创建流水，返回 granted=false', async () => {
    const create = vi.fn()
    mocks.getPayloadClient.mockResolvedValue({
      count: vi.fn(async () => ({ totalDocs: 1 })),
      find: vi.fn(),
      create,
    })

    const r = await grantTaskCreditIfEligible('u-1', 'bind_email')
    expect(r).toEqual({ granted: false, credits: 0, reason: '已领取过该奖励' })
    expect(create).not.toHaveBeenCalled()
  })

  /**
   * 分值写死业务认可的数字（独立于实现）：绑定邮箱 / 微信各 10 分、首份报价 5 分。
   * 如果实现里的 CREDIT_TASKS 被改成 999 / 500，这里必须红；不能写 `delta === spec.credits`，
   * 那是同义反复，改分值永远不会被发现。
   */
  it('首次领取：按业务分值写正数流水，备注带任务说明', async () => {
    const EXPECTED = { id: 'first_quote', credits: 5, reason: '任务奖励 · 生成首份报价单' } as const
    const create = vi.fn(async (_args: WriteArgs) => ({}))
    mocks.getPayloadClient.mockResolvedValue({
      count: vi.fn(async () => ({ totalDocs: 0 })),
      find: vi.fn(),
      create,
    })

    const r = await grantTaskCreditIfEligible('u-1', EXPECTED.id)
    expect(r).toEqual({ granted: true, credits: 5, reason: EXPECTED.reason })
    expect(create.mock.calls[0]![0].data).toMatchObject({
      user: 'u-1',
      delta: 5,
      reason: EXPECTED.reason,
    })
  })

  const EXPECTED_CREDITS: Record<string, number> = {
    bind_email: 10,
    bind_wechat: 10,
    follow_official_account: 5,
    complete_company_profile: 5,
    first_quote: 5,
  }

  it('期望表覆盖 CREDIT_TASKS 全部任务：新增任务没有期望值时立刻红', () => {
    // 只遍历手写的 expected 会静默跳过新任务（复核实测：临时加 bind_phone 分值 1000 仍然 446 全绿）。
    // 先钉住「声明了哪些任务」，再由下面的断言逐个核对分值。
    expect(Object.keys(EXPECTED_CREDITS).sort()).toEqual(CREDIT_TASKS.map((t) => t.id).sort())
  })

  it('全部分值钉住业务数字：绑定邮箱 10 / 微信 10 / 公众号 5 / 抬头 5 / 首报价 5', () => {
    for (const [id, credits] of Object.entries(EXPECTED_CREDITS)) {
      const spec = CREDIT_TASKS.find((t) => t.id === id)
      expect(spec, id).toBeTruthy()
      expect(spec!.credits, id).toBe(credits)
    }
  })

  it('每项任务的流水备注两两不为前缀：否则先领的会堵死另一项', () => {
    // grantTaskCreditUnlocked 的「已领取」判断是 reason LIKE '<ledgerReason>%'。
    // 所以不只是「完全相等」会撞车：A 的备注是 B 的前缀时，领过 A 之后再领 B 会被判成已领取。
    for (const a of CREDIT_TASKS) {
      for (const b of CREDIT_TASKS) {
        if (a.id === b.id) continue
        expect(
          b.ledgerReason.startsWith(a.ledgerReason),
          `${a.id} 的流水备注「${a.ledgerReason}」是 ${b.id} 的前缀，会挡住 ${b.id} 的领取`,
        ).toBe(false)
      }
    }
  })

  it('微信绑定奖励：同一 openid 已在活跃账号领取过则拒绝（防换号刷分）', async () => {
    const create = vi.fn()
    const findByWechat = vi.fn(async (_args: FindArgs) => ({ docs: [{ user: 'u-other' }] }))
    mocks.getPayloadClient.mockResolvedValue({
      count: vi.fn(async ({ collection }: { collection: string }) =>
        collection === 'users' ? { totalDocs: 1 } : { totalDocs: 0 },
      ),
      find: findByWechat,
      create,
    })

    const r = await grantTaskCreditIfEligible('u-1', 'bind_wechat', { openid: 'wx-openid-123456' })
    expect(r).toEqual({
      granted: false,
      credits: 0,
      reason: '该微信号已领取过绑定奖励',
    })
    // 备注里带 openid 后六位，用于区分不同微信账号
    expect(findByWechat.mock.calls[0]![0].where.reason.equals).toContain('123456')
    expect(create).not.toHaveBeenCalled()
  })

  it('原微信号账号已停用：仍允许新账号领取（真实换号不卡死）', async () => {
    const create = vi.fn(async (_args: WriteArgs) => ({}))
    mocks.getPayloadClient.mockResolvedValue({
      count: vi.fn(async ({ collection }: { collection: string }) =>
        collection === 'users' ? { totalDocs: 0 } : { totalDocs: 0 },
      ),
      find: vi.fn(async () => ({ docs: [{ user: 'u-disabled' }] })),
      create,
    })

    const r = await grantTaskCreditIfEligible('u-1', 'bind_wechat', { openid: 'wx-openid-abcdef' })
    expect(r.granted).toBe(true)
    expect(create.mock.calls[0]![0].data.reason).toContain('(abcdef)')
  })

  it('同一任务并发调用只产生一笔流水（查重与入账串行）', async () => {
    let ledgerRows = 0
    const create = vi.fn(async () => {
      ledgerRows += 1
      return {}
    })
    mocks.getPayloadClient.mockResolvedValue({
      // 只有第一笔看到 0；第二笔在锁释放后重新查，看到 1
      count: vi.fn(async () => ({ totalDocs: ledgerRows })),
      find: vi.fn(),
      create,
    })

    const [a, b] = await Promise.all([
      grantTaskCreditIfEligible('u-1', 'bind_email'),
      grantTaskCreditIfEligible('u-1', 'bind_email'),
    ])
    expect([a.granted, b.granted].filter(Boolean)).toHaveLength(1)
    expect(create).toHaveBeenCalledTimes(1)
  })
})

describe('grantLaunchBonusIfEligible：新老用户全通道 +100 赠送积分（原子锁 + 互斥幂等）', () => {
  it('分值与文案钉死为 100 积分且生成规范幂等键', () => {
    expect(WELCOME_BONUS_CREDITS).toBe(100)
    expect(LAUNCH_EXISTING_BONUS_CREDITS).toBe(100)
    expect(WELCOME_BONUS_LEDGER_REASON).toBe('新用户注册赠送 +100 积分')
    expect(LAUNCH_EXISTING_BONUS_LEDGER_REASON).toBe('宣传上线回馈 · 赠送 +100 积分')
    expect(welcomeBonusIdempotencyKey('u-42')).toBe('task:welcome_bonus_100:u-42')
    expect(launchExistingBonusIdempotencyKey('u-42')).toBe('promo:launch_20261214_bonus_100:u-42')
    expect(classifyLaunchBonusReason('新用户注册赠送 +100 积分')).toBe('welcome_bonus_100')
    expect(classifyLaunchBonusReason('宣传上线回馈 · 赠送 +100 积分')).toBe(
      'launch_existing_bonus_100',
    )
    expect(classifyLaunchBonusReason('任务奖励 · 绑定电子邮箱')).toBeNull()
  })

  it('在 Postgres 事务内先锁 users 行，再查重入账 +100，并拒绝停用账号', async () => {
    const ledger: Array<{ user: string; delta: number; reason: string }> = []
    const beginTransaction = vi.fn(async () => 'tx-100')
    const commitTransaction = vi.fn(async () => undefined)
    const rollbackTransaction = vi.fn(async () => undefined)
    const create = vi.fn(async ({ data }: WriteArgs) => {
      ledger.push({ user: data.user, delta: data.delta, reason: data.reason })
      return {}
    })
    const find = vi.fn(
      async ({ where }: { where?: { and?: Array<{ user?: { equals: string } }> } }) => {
        const uid = where?.and?.find((c) => c.user?.equals)?.user?.equals
        return { docs: ledger.filter((row) => row.user === uid) }
      },
    )

    mocks.lockRow.mockResolvedValueOnce([{ id: 'u-active', status: 'active' }])
    mocks.getPayloadClient.mockResolvedValue({
      find,
      create,
      db: { beginTransaction, commitTransaction, rollbackTransaction },
    })

    const ok = await grantWelcomeBonusIfEligible('u-active')
    expect(ok).toEqual({
      granted: true,
      credits: 100,
      reason: '新用户注册赠送 +100 积分',
      idempotencyKey: 'task:welcome_bonus_100:u-active',
    })
    expect(mocks.lockRow).toHaveBeenCalledTimes(1)
    expect(beginTransaction).toHaveBeenCalledTimes(1)
    expect(commitTransaction).toHaveBeenCalledWith('tx-100')
    expect(rollbackTransaction).not.toHaveBeenCalled()
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'ai-credit-ledger',
        data: { user: 'u-active', delta: 100, reason: '新用户注册赠送 +100 积分' },
        req: { transactionID: 'tx-100' },
      }),
    )

    // 停用账号拒绝发放且不写流水
    mocks.lockRow.mockResolvedValueOnce([{ id: 'u-disabled', status: 'disabled' }])
    const disabledRes = await grantLaunchExistingBonusIfEligible('u-disabled')
    expect(disabledRes.granted).toBe(false)
    expect(disabledRes.credits).toBe(0)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('新用户欢迎礼与老用户回馈严格互斥，并发重入绝不双发 200', async () => {
    const ledger: Array<{ user: string; delta: number; reason: string }> = []
    const create = vi.fn(async ({ data }: WriteArgs) => {
      ledger.push({ user: data.user, delta: data.delta, reason: data.reason })
      return {}
    })
    const find = vi.fn(
      async ({ where }: { where?: { and?: Array<{ user?: { equals: string } }> } }) => {
        const uid = where?.and?.find((c) => c.user?.equals)?.user?.equals
        return { docs: ledger.filter((row) => row.user === uid) }
      },
    )
    mocks.lockRow.mockResolvedValue([{ id: 'u-race', status: 'active' }])
    mocks.getPayloadClient.mockResolvedValue({
      find,
      create,
      db: {
        beginTransaction: vi.fn(async () => 'tx-race'),
        commitTransaction: vi.fn(async () => undefined),
        rollbackTransaction: vi.fn(async () => undefined),
      },
    })

    const results = await Promise.all([
      grantWelcomeBonusIfEligible('u-race'),
      grantWelcomeBonusIfEligible('u-race'),
      grantLaunchExistingBonusIfEligible('u-race'),
    ])
    expect(results.filter((r) => r.granted)).toHaveLength(1)
    expect(create).toHaveBeenCalledTimes(1)
    expect(ledger).toHaveLength(1)
    expect(ledger[0]!.delta).toBe(100)

    // 反向互斥：先领过老用户回馈后，再调用新用户欢迎礼也必须跳过
    mocks.lockRow.mockResolvedValue([{ id: 'u-old', status: 'active' }])
    const oldRes = await grantLaunchBonusIfEligible('u-old', 'launch_existing_bonus_100')
    const dupWelcome = await grantWelcomeBonusIfEligible('u-old')
    expect(oldRes.granted).toBe(true)
    expect(oldRes.reason).toBe('宣传上线回馈 · 赠送 +100 积分')
    expect(dupWelcome.granted).toBe(false)
    expect(dupWelcome.alreadyClaimedKind).toBe('launch_existing_bonus_100')
    expect(ledger.filter((r) => r.user === 'u-old')).toHaveLength(1)
  })
})

describe('redeemCodeForUser：兑换码的其余守卫', () => {
  const codeDoc = (over: Record<string, unknown> = {}) => ({
    id: 'code-1',
    code: 'FMKJ-TEST',
    label: '新用户体验包',
    credits: 20,
    maxUses: 1,
    usedCount: 0,
    status: 'active',
    expiresAt: null,
    redeemedBy: [],
    ...over,
  })

  function fakePayload(doc: Record<string, unknown>, over: Record<string, unknown> = {}) {
    return {
      find: vi.fn(async () => ({ docs: [{ id: doc.id }] })),
      findByID: vi.fn(async () => doc),
      update: vi.fn(async (_args: WriteArgs) => ({ id: doc.id })),
      create: vi.fn(async (_args: WriteArgs) => ({ balanceAfter: 25 })),
      db: {
        beginTransaction: vi.fn(async () => 'tx-1'),
        commitTransaction: vi.fn(async () => undefined),
        rollbackTransaction: vi.fn(async () => undefined),
      },
      ...over,
    }
  }

  const user = { id: 'u-1' } as never

  /**
   * 入账金额必须等于兑换码权益本身。
   * 期望值写死（100 分），不从 creditsAdded 反推 —— 否则把 delta 改成 creditsAdded * 2
   * 也能通过全部测试，而客户会被多发 / 少发积分。
   */
  it('写入流水的 delta 精确等于兑换码权益（100 分）', async () => {
    const payload = fakePayload(codeDoc({ credits: 100 }))
    mocks.getPayloadClient.mockResolvedValue(payload)

    const r = await redeemCodeForUser(user, 'FMKJ-TEST')

    expect(r).toMatchObject({ ok: true, creditsAdded: 100 })
    const ledger = payload.create.mock.calls[0]![0].data
    expect(ledger).toMatchObject({ user: 'u-1', delta: 100 })
    expect(ledger.reason).toBe('兑换码充值：新用户体验包')
  })

  it('权益为小数时向下取整，不会发出零头积分（12.9 → 12）', async () => {
    const payload = fakePayload(codeDoc({ credits: 12.9 }))
    mocks.getPayloadClient.mockResolvedValue(payload)

    const r = await redeemCodeForUser(user, 'FMKJ-TEST')
    expect(r).toMatchObject({ ok: true, creditsAdded: 12 })
    // 100 分写死；去掉 Math.trunc 会得到 12.9，这里必须红
    expect(payload.create.mock.calls[0]![0].data.delta).toBe(12)
  })

  /**
   * 已知缺陷，记录现状（不修）：
   * `credits` 在集合层是 number 字段，但数据库里可能残留脏值 / 后台导入非数字。
   * `Number('abc')` → NaN，`Math.max(0, Math.trunc(NaN))` 仍是 NaN，
   * `NaN === 0` 为 false，于是核销照常进行，流水写入 `delta: NaN`（Postgres 落库为 NULL）。
   * 这不是本轮引入的问题，这里只钉住当前行为，避免它被悄悄改成「看起来正确」。
   * 修的时候把这条标题改成期望的拒绝语义，并让 delta 不再可能是 null。
   */
  it('已知缺陷，记录现状：兑换码权益为非数字时流水 delta 落成 null（未修复）', async () => {
    const payload = fakePayload(codeDoc({ credits: 'abc' as unknown as number }))
    mocks.getPayloadClient.mockResolvedValue(payload)

    const r = await redeemCodeForUser(user, 'FMKJ-TEST')

    expect(r).toMatchObject({ ok: true })
    expect(Number.isNaN(r.ok ? r.creditsAdded : NaN)).toBe(true)
    const ledger = payload.create.mock.calls[0]![0].data
    expect(Number.isNaN(ledger.delta)).toBe(true)
    // Payload / Postgres 对 NaN 的序列化结果就是 null
    expect(JSON.parse(JSON.stringify({ delta: ledger.delta }))).toEqual({ delta: null })
  })

  it('负数权益按 0 处理并拒绝（不会出现负数充值）', async () => {
    const payload = fakePayload(codeDoc({ credits: -50 }))
    mocks.getPayloadClient.mockResolvedValue(payload)

    const r = await redeemCodeForUser(user, 'FMKJ-TEST')
    expect(r).toEqual({ ok: false, error: '该兑换码未配置有效权益' })
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('兑换码大小写与首尾空格不影响核销（统一大写后查询）', async () => {
    const payload = fakePayload(codeDoc())
    mocks.getPayloadClient.mockResolvedValue(payload)

    const r = await redeemCodeForUser(user, '  fmkj-test ')
    expect(r.ok).toBe(true)
    const where = (
      payload.find.mock.calls[0] as unknown as [{ where: { code: { equals: string } } }]
    )[0].where
    expect(where.code.equals).toBe('FMKJ-TEST')
  })

  it('已过期：拒绝且不写任何数据，事务回滚', async () => {
    const payload = fakePayload(codeDoc({ expiresAt: '2020-01-01T00:00:00.000Z' }))
    mocks.getPayloadClient.mockResolvedValue(payload)

    const r = await redeemCodeForUser(user, 'FMKJ-TEST')
    expect(r).toEqual({ ok: false, error: '该兑换码已过有效期' })
    expect(payload.update).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
    expect(payload.db.rollbackTransaction).toHaveBeenCalled()
  })

  it('已停用：拒绝，不核销', async () => {
    const payload = fakePayload(codeDoc({ status: 'disabled' }))
    mocks.getPayloadClient.mockResolvedValue(payload)

    const r = await redeemCodeForUser(user, 'FMKJ-TEST')
    expect(r).toEqual({ ok: false, error: '该兑换码已失效或已被使用' })
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('零权益兑换码：拒绝，不占用使用次数', async () => {
    const payload = fakePayload(codeDoc({ credits: 0 }))
    mocks.getPayloadClient.mockResolvedValue(payload)

    const r = await redeemCodeForUser(user, 'FMKJ-TEST')
    expect(r).toEqual({ ok: false, error: '该兑换码未配置有效权益' })
    expect(payload.update).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('写流水失败：回滚兑换码更新，不吞错（避免扣了次数没到账）', async () => {
    const payload = fakePayload(codeDoc(), {
      create: vi.fn(async () => {
        throw new Error('ledger down')
      }),
    })
    mocks.getPayloadClient.mockResolvedValue(payload)

    await expect(redeemCodeForUser(user, 'FMKJ-TEST')).rejects.toThrow('ledger down')
    expect(payload.db.rollbackTransaction).toHaveBeenCalled()
    expect(payload.db.commitTransaction).not.toHaveBeenCalled()
  })

  it('用完最后一次即停用，并把当前用户写入兑换人名单', async () => {
    const payload = fakePayload(codeDoc({ maxUses: 1, usedCount: 0 }))
    mocks.getPayloadClient.mockResolvedValue(payload)

    await redeemCodeForUser(user, 'FMKJ-TEST')
    const data = payload.update.mock.calls[0]![0].data
    expect(data.usedCount).toBe(1)
    expect(data.status).toBe('disabled')
    expect(data.redeemedBy).toEqual([
      expect.objectContaining({ user: 'u-1', redeemedAt: expect.any(String) }),
    ])
  })

  it('未用完时保持 active，已有兑换记录不丢', async () => {
    const payload = fakePayload(
      codeDoc({
        maxUses: 5,
        usedCount: 2,
        redeemedBy: [{ user: 'u-old', redeemedAt: '2026-01-01T00:00:00.000Z' }],
      }),
    )
    mocks.getPayloadClient.mockResolvedValue(payload)

    await redeemCodeForUser(user, 'FMKJ-TEST')
    const data = payload.update.mock.calls[0]![0].data
    expect(data.usedCount).toBe(3)
    expect(data.status).toBe('active')
    expect(data.redeemedBy.map((r: { user: unknown }) => String(r.user))).toEqual(['u-old', 'u-1'])
  })

  it('兑换码太短或太长：直接拒绝，不查库、不开事务', async () => {
    const payload = fakePayload(codeDoc())
    mocks.getPayloadClient.mockResolvedValue(payload)

    for (const bad of ['abc', 'x'.repeat(41), '', '   ']) {
      const r = await redeemCodeForUser(user, bad)
      expect(r).toEqual({ ok: false, error: '请输入有效的兑换码' })
    }
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.db.beginTransaction).not.toHaveBeenCalled()
  })
})
