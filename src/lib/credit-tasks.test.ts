/**
 * 积分发放的幂等与兑换码守卫：任务终生一次、微信防换号刷分、新老用户 +100 互斥与兑换码回滚边界。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createLedgerTxPayloadMock,
  createRedeemPayloadMock,
  makeRedeemCodeDoc,
  mockWithPostgresTransaction,
} from '@/test-utils/domain-fixtures'

const mocks = vi.hoisted(() => ({ getPayloadClient: vi.fn(), lockRow: vi.fn() }))

vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))
vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: mocks.lockRow,
  withPostgresTransaction: (
    payload: Parameters<typeof mockWithPostgresTransaction>[0],
    run: Parameters<typeof mockWithPostgresTransaction>[1],
  ) => mockWithPostgresTransaction(payload, run),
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
    for (const bad of [
      '13800000000@wx.fmkj.local',
      'someone@example.com',
      '  USER@WX.FMKJ.LOCAL ',
      '',
      null,
    ]) {
      expect(isRealUserEmail(bad)).toBe(false)
    }
    expect(isRealUserEmail('real@company.com')).toBe(true)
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
      docs: filters?.some((f) => f.reason?.like === '任务奖励 · %')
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
  const mockTaskClient = (
    over: { count?: unknown; find?: unknown; create?: ReturnType<typeof vi.fn> } = {},
  ) => {
    const create = over.create ?? vi.fn(async (_args: WriteArgs) => ({}))
    const find = over.find ?? vi.fn()
    const count = over.count ?? vi.fn(async () => ({ totalDocs: 0 }))
    mocks.getPayloadClient.mockResolvedValue({ count, find, create })
    return { create, find, count }
  }

  it('已领取过：不再创建流水，返回 granted=false', async () => {
    const { create } = mockTaskClient({ count: vi.fn(async () => ({ totalDocs: 1 })) })
    expect(await grantTaskCreditIfEligible('u-1', 'bind_email')).toEqual({
      granted: false,
      credits: 0,
      reason: '已领取过该奖励',
    })
    expect(create).not.toHaveBeenCalled()
  })

  it('首次领取：按业务分值写正数流水，备注带任务说明', async () => {
    const reason = '任务奖励 · 生成首份报价单'
    const { create } = mockTaskClient()
    expect(await grantTaskCreditIfEligible('u-1', 'first_quote')).toEqual({
      granted: true,
      credits: 5,
      reason,
    })
    expect(create.mock.calls[0]![0].data).toMatchObject({ user: 'u-1', delta: 5, reason })
  })

  const EXPECTED_CREDITS: Record<string, number> = {
    bind_email: 10,
    bind_wechat: 10,
    follow_official_account: 5,
    complete_company_profile: 5,
    first_quote: 5,
  }

  it('期望表覆盖 CREDIT_TASKS 全部任务：新增任务没有期望值时立刻红', () => {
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
    const findByWechat = vi.fn(async (_args: FindArgs) => ({ docs: [{ user: 'u-other' }] }))
    const { create } = mockTaskClient({
      count: vi.fn(async ({ collection }: { collection: string }) =>
        collection === 'users' ? { totalDocs: 1 } : { totalDocs: 0 },
      ),
      find: findByWechat,
    })
    expect(
      await grantTaskCreditIfEligible('u-1', 'bind_wechat', { openid: 'wx-openid-123456' }),
    ).toEqual({
      granted: false,
      credits: 0,
      reason: '该微信号已领取过绑定奖励',
    })
    expect(findByWechat.mock.calls[0]![0].where.reason.equals).toContain('123456')
    expect(create).not.toHaveBeenCalled()
  })

  it('原微信号账号已停用：仍允许新账号领取（真实换号不卡死）', async () => {
    const { create } = mockTaskClient({
      find: vi.fn(async () => ({ docs: [{ user: 'u-disabled' }] })),
    })
    const r = await grantTaskCreditIfEligible('u-1', 'bind_wechat', { openid: 'wx-openid-abcdef' })
    expect(r.granted).toBe(true)
    expect(create.mock.calls[0]![0].data.reason).toContain('(abcdef)')
  })

  it('同一任务并发调用只产生一笔流水（查重与入账串行）', async () => {
    let ledgerRows = 0
    const { create } = mockTaskClient({
      count: vi.fn(async () => ({ totalDocs: ledgerRows })),
      create: vi.fn(async () => {
        ledgerRows += 1
        return {}
      }),
    })
    const [a, b] = await Promise.all([
      grantTaskCreditIfEligible('u-1', 'bind_email'),
      grantTaskCreditIfEligible('u-1', 'bind_email'),
    ])
    expect([a.granted, b.granted].filter(Boolean)).toHaveLength(1)
    expect(create).toHaveBeenCalledTimes(1)
  })
})

describe('grantLaunchBonusIfEligible：新用户 +20 欢迎礼（+10 绑定 = 30）与老用户回馈互斥幂等 (#786)', () => {
  it('分值与文案钉死为新用户 20 积分，兼容识别历史 +100 欢迎礼且生成规范幂等键', () => {
    expect(WELCOME_BONUS_CREDITS).toBe(20)
    expect(LAUNCH_EXISTING_BONUS_CREDITS).toBe(100)
    expect(WELCOME_BONUS_LEDGER_REASON).toBe('新用户注册赠送 +20 积分')
    expect(LAUNCH_EXISTING_BONUS_LEDGER_REASON).toBe('宣传上线回馈 · 赠送 +100 积分')
    expect(welcomeBonusIdempotencyKey('u-42')).toBe('task:welcome_bonus_100:u-42')
    expect(launchExistingBonusIdempotencyKey('u-42')).toBe('promo:launch_20261214_bonus_100:u-42')
    expect(classifyLaunchBonusReason('新用户注册赠送 +20 积分')).toBe('welcome_bonus_100')
    expect(classifyLaunchBonusReason('新用户注册赠送 +100 积分')).toBe('welcome_bonus_100')
    expect(classifyLaunchBonusReason('宣传上线回馈 · 赠送 +100 积分')).toBe(
      'launch_existing_bonus_100',
    )
    expect(classifyLaunchBonusReason('任务奖励 · 绑定电子邮箱')).toBeNull()
  })

  it('在 Postgres 事务内先锁 users 行，再查重入账 +20，并拒绝停用账号', async () => {
    const { create, db, payload } = createLedgerTxPayloadMock('tx-100')
    mocks.lockRow.mockResolvedValueOnce([{ id: 'u-active', status: 'active' }])
    mocks.getPayloadClient.mockResolvedValue(payload)

    expect(await grantWelcomeBonusIfEligible('u-active')).toEqual({
      granted: true,
      credits: 20,
      reason: '新用户注册赠送 +20 积分',
      idempotencyKey: 'task:welcome_bonus_100:u-active',
    })
    expect(mocks.lockRow).toHaveBeenCalledTimes(1)
    expect(db.beginTransaction).toHaveBeenCalledTimes(1)
    expect(db.commitTransaction).toHaveBeenCalledWith('tx-100')
    expect(db.rollbackTransaction).not.toHaveBeenCalled()
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'ai-credit-ledger',
        data: { user: 'u-active', delta: 20, reason: '新用户注册赠送 +20 积分' },
        req: { transactionID: 'tx-100' },
      }),
    )

    mocks.lockRow.mockResolvedValueOnce([{ id: 'u-disabled', status: 'disabled' }])
    expect(await grantLaunchExistingBonusIfEligible('u-disabled')).toMatchObject({
      granted: false,
      credits: 0,
    })
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('新用户欢迎礼与老用户回馈严格互斥，并发重入绝不双发，且历史已领 +100 的老用户不会重复入账', async () => {
    const { ledger, create, payload } = createLedgerTxPayloadMock('tx-race')
    mocks.lockRow.mockResolvedValue([{ id: 'u-race', status: 'active' }])
    mocks.getPayloadClient.mockResolvedValue(payload)

    const results = await Promise.all([
      grantWelcomeBonusIfEligible('u-race'),
      grantWelcomeBonusIfEligible('u-race'),
      grantLaunchExistingBonusIfEligible('u-race'),
    ])
    expect(results.filter((r) => r.granted)).toHaveLength(1)
    expect(create).toHaveBeenCalledTimes(1)
    expect(ledger).toHaveLength(1)
    expect(ledger[0]!.delta).toBe(20)

    mocks.lockRow.mockResolvedValue([{ id: 'u-old', status: 'active' }])
    expect(await grantLaunchBonusIfEligible('u-old', 'launch_existing_bonus_100')).toMatchObject({
      granted: true,
      reason: '宣传上线回馈 · 赠送 +100 积分',
    })
    expect(await grantWelcomeBonusIfEligible('u-old')).toMatchObject({
      granted: false,
      alreadyClaimedKind: 'launch_existing_bonus_100',
    })
    expect(ledger.filter((r) => r.user === 'u-old')).toHaveLength(1)

    // 历史曾领过「新用户注册赠送 +100 积分」的老用户：严格幂等拦截，绝不扣减也不重复发放 +20
    ledger.push({
      user: 'u-legacy-welcome',
      delta: 100,
      reason: '新用户注册赠送 +100 积分',
    })
    mocks.lockRow.mockResolvedValue([{ id: 'u-legacy-welcome', status: 'active' }])
    expect(await grantWelcomeBonusIfEligible('u-legacy-welcome')).toMatchObject({
      granted: false,
      credits: 0,
      alreadyClaimedKind: 'welcome_bonus_100',
    })
    expect(ledger.filter((r) => r.user === 'u-legacy-welcome')).toHaveLength(1)
  })
})

describe('redeemCodeForUser：兑换码的其余守卫', () => {
  const user = { id: 'u-1' } as never

  async function runRedeem(
    docOver: Record<string, unknown> = {},
    code = 'FMKJ-TEST',
    payloadOver: Record<string, unknown> = {},
  ) {
    const payload = createRedeemPayloadMock(makeRedeemCodeDoc(docOver), payloadOver)
    mocks.getPayloadClient.mockResolvedValue(payload)
    return { r: await redeemCodeForUser(user, code), payload }
  }

  it('写入流水的 delta 精确等于兑换码权益（100 分）', async () => {
    const { r, payload } = await runRedeem({ credits: 100 })
    expect(r).toMatchObject({ ok: true, creditsAdded: 100 })
    expect(payload.create.mock.calls[0]![0].data).toMatchObject({
      user: 'u-1',
      delta: 100,
      reason: '兑换码充值：新用户体验包',
    })
  })

  it('权益为小数时向下取整，不会发出零头积分（12.9 → 12）', async () => {
    const { r, payload } = await runRedeem({ credits: 12.9 })
    expect(r).toMatchObject({ ok: true, creditsAdded: 12 })
    expect(payload.create.mock.calls[0]![0].data.delta).toBe(12)
  })

  it('已知缺陷，记录现状：兑换码权益为非数字时流水 delta 落成 null（未修复）', async () => {
    const { r, payload } = await runRedeem({ credits: 'abc' as unknown as number })
    expect(r).toMatchObject({ ok: true })
    expect(Number.isNaN(r.ok ? r.creditsAdded : NaN)).toBe(true)
    const ledger = payload.create.mock.calls[0]![0].data
    expect(Number.isNaN(ledger.delta)).toBe(true)
    expect(JSON.parse(JSON.stringify({ delta: ledger.delta }))).toEqual({ delta: null })
  })

  it('负数权益按 0 处理并拒绝（不会出现负数充值）', async () => {
    const { r, payload } = await runRedeem({ credits: -50 })
    expect(r).toEqual({ ok: false, error: '该兑换码未配置有效权益' })
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('兑换码大小写与首尾空格不影响核销（统一大写后查询）', async () => {
    const { r, payload } = await runRedeem({}, '  fmkj-test ')
    expect(r.ok).toBe(true)
    const where = (
      payload.find.mock.calls[0] as unknown as [{ where: { code: { equals: string } } }]
    )[0].where
    expect(where.code.equals).toBe('FMKJ-TEST')
  })

  it('已过期：拒绝且不写任何数据，事务回滚', async () => {
    const { r, payload } = await runRedeem({ expiresAt: '2020-01-01T00:00:00.000Z' })
    expect(r).toEqual({ ok: false, error: '该兑换码已过有效期' })
    expect(payload.update).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
    expect(payload.db.rollbackTransaction).toHaveBeenCalled()
  })

  it('已停用：拒绝，不核销', async () => {
    const { r, payload } = await runRedeem({ status: 'disabled' })
    expect(r).toEqual({ ok: false, error: '该兑换码已失效或已被使用' })
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('零权益兑换码：拒绝，不占用使用次数', async () => {
    const { r, payload } = await runRedeem({ credits: 0 })
    expect(r).toEqual({ ok: false, error: '该兑换码未配置有效权益' })
    expect(payload.update).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('写流水失败：回滚兑换码更新，不吞错（避免扣了次数没到账）', async () => {
    const payload = createRedeemPayloadMock(makeRedeemCodeDoc(), {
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
    const { payload } = await runRedeem({ maxUses: 1, usedCount: 0 })
    expect(payload.update.mock.calls[0]![0].data).toMatchObject({
      usedCount: 1,
      status: 'disabled',
      redeemedBy: [expect.objectContaining({ user: 'u-1', redeemedAt: expect.any(String) })],
    })
  })

  it('未用完时保持 active，已有兑换记录不丢', async () => {
    const { payload } = await runRedeem({
      maxUses: 5,
      usedCount: 2,
      redeemedBy: [{ user: 'u-old', redeemedAt: '2026-01-01T00:00:00.000Z' }],
    })
    const data = payload.update.mock.calls[0]![0].data
    expect(data).toMatchObject({ usedCount: 3, status: 'active' })
    expect(data.redeemedBy.map((r: { user: unknown }) => String(r.user))).toEqual(['u-old', 'u-1'])
  })

  it('兑换码太短或太长：直接拒绝，不查库、不开事务', async () => {
    const payload = createRedeemPayloadMock(makeRedeemCodeDoc())
    mocks.getPayloadClient.mockResolvedValue(payload)

    for (const bad of ['abc', 'x'.repeat(41), '', '   ']) {
      expect(await redeemCodeForUser(user, bad)).toEqual({ ok: false, error: '请输入有效的兑换码' })
    }
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.db.beginTransaction).not.toHaveBeenCalled()
  })
})
