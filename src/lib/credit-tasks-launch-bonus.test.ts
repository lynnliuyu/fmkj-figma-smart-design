import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Payload } from 'payload'

import {
  createInMemoryAuthCreditEnv,
  mockWithPostgresTransaction,
} from '@/test-utils/domain-fixtures'

const env = createInMemoryAuthCreditEnv()
const { state, payloadMock, seedUser, seedTicket } = env

vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => env.payloadMock }))
vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: (...args: Parameters<typeof env.lockRow>) => env.lockRow(...args),
  withPostgresTransaction: (
    payload: Parameters<typeof mockWithPostgresTransaction>[0],
    run: Parameters<typeof mockWithPostgresTransaction>[1],
  ) => mockWithPostgresTransaction(payload, run),
}))
vi.mock('next/headers', () => ({
  headers: async () => env.state.requestHeaders,
  cookies: () => env.cookies(),
}))

import { appAuth } from '@/lib/app-auth'
import {
  grantWelcomeBonusIfEligible,
  LAUNCH_EXISTING_BONUS_LEDGER_REASON,
  WELCOME_BONUS_LEDGER_REASON,
} from '@/lib/credit-tasks'
import { hashToken } from '@/lib/mp/auth'
import { GET as wechatQrGet } from '@/app/(frontend)/auth/wechat/qr/route'
import { POST as mpWechatPost } from '@/app/(frontend)/mp/v1/auth/wechat/route'
import {
  parseGrantLaunchBonusArgs,
  runGrantLaunchBonus,
} from '../../scripts/grant-launch-bonus-credits'

const qrConfirm = (id: string, ticket: string, user: string) => {
  seedTicket(id, hashToken(ticket), { user, redirect: '/projects', client: 'qr-confirmed' })
  return wechatQrGet(
    new Request(`https://fmkj.top/auth/wechat/qr?ticket=${encodeURIComponent(ticket)}`),
  )
}

beforeEach(() => env.reset())

describe('全通道新用户注册自动发放 30 积分首单 3D 体验（20 欢迎礼 + 10 绑定，邮箱 / 小程序 / 网页微信扫码，#786）', () => {
  it('通道 1（邮箱注册）：真实邮箱获赠 +20 欢迎礼 + 10 绑定邮箱 = 30 积分，占位邮箱仅获 +20', async () => {
    const res = await appAuth.register(
      { name: '新业主', email: 'owner@home.cn', password: 'password123' },
      { writeToJar: false },
    )
    expect(res.ok).toBe(true)
    const user = [...state.users.values()].find((u) => u.email === 'owner@home.cn')!
    expect(user.aiCredits).toBe(30)
    expect(state.ledger.filter((l) => l.user === user.id).map((l) => [l.delta, l.reason])).toEqual([
      [20, WELCOME_BONUS_LEDGER_REASON],
      [10, '任务奖励 · 绑定电子邮箱'],
    ])

    const res2 = await appAuth.register(
      { name: '测试号', email: 'qa@example.com', password: 'password123' },
      { writeToJar: false },
    )
    expect(res2.ok).toBe(true)
    expect([...state.users.values()].find((u) => u.email === 'qa@example.com')!.aiCredits).toBe(20)
  })

  it('通道 2（微信小程序一键注册）：自动获赠 +20 欢迎礼 + 10 微信绑定 = 30 积分，并发不双发', async () => {
    process.env.WECHAT_MP_APPID = 'wx-test-appid'
    process.env.WECHAT_MP_SECRET = 'wx-test-secret'
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ openid: 'wx-openid-newuser-9999', unionid: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    try {
      const resp = await mpWechatPost(
        new Request('https://fmkj.top/mp/v1/auth/wechat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: 'mock-wx-code', nickname: '小程序新客' }),
        }),
      )
      const json = (await resp.json()) as {
        ok: boolean
        data: { isNewUser: boolean; user: { id: string; aiCredits: number } }
      }
      expect(resp.status).toBe(200)
      expect(json).toMatchObject({ ok: true, data: { isNewUser: true, user: { aiCredits: 30 } } })

      const userLedger = state.ledger.filter((l) => l.user === json.data.user.id)
      expect(userLedger.filter((l) => l.reason === WELCOME_BONUS_LEDGER_REASON)).toHaveLength(1)
      expect(userLedger.reduce((sum, l) => sum + l.delta, 0)).toBe(30)

      const [dup1, dup2] = await Promise.all([
        grantWelcomeBonusIfEligible(json.data.user.id),
        grantWelcomeBonusIfEligible(json.data.user.id),
      ])
      expect(dup1.granted).toBe(false)
      expect(dup2.granted).toBe(false)
      expect(state.users.get(json.data.user.id)!.aiCredits).toBe(30)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('通道 3（网页微信扫码注册/首登）：确认票据后幂等发放 +20 欢迎礼（合计 30），且绝不与存量老用户 +100 叠加', async () => {
    seedUser('u-qr-new', '扫码新客', 'wx_qrnew@wx.fmkj.local', { aiCredits: 10 })
    expect((await qrConfirm('t-1', 'qr-ticket-newuser-24chars-a', 'u-qr-new')).status).toBe(200)
    expect(state.users.get('u-qr-new')!.aiCredits).toBe(30)
    expect(
      state.ledger.filter((l) => l.user === 'u-qr-new' && l.reason === WELCOME_BONUS_LEDGER_REASON),
    ).toHaveLength(1)

    expect((await qrConfirm('t-2', 'qr-ticket-newuser-24chars-b', 'u-qr-new')).status).toBe(200)
    expect(state.users.get('u-qr-new')!.aiCredits).toBe(30)

    seedUser('u-qr-old', '老客户', 'old@studio.cn', { aiCredits: 100 })
    state.ledger.push({
      id: 'l-old-1',
      user: 'u-qr-old',
      delta: 100,
      balanceAfter: 100,
      reason: LAUNCH_EXISTING_BONUS_LEDGER_REASON,
    })
    expect((await qrConfirm('t-3', 'qr-ticket-olduser-24chars-c', 'u-qr-old')).status).toBe(200)
    expect(state.users.get('u-qr-old')!.aiCredits).toBe(100)

    // 历史曾获「新用户注册赠送 +100 积分」的老用户扫码登录：余额 110 原样不动，绝不双发 +20
    seedUser('u-qr-legacy', '历史新客', 'legacy@studio.cn', { aiCredits: 110 })
    state.ledger.push({
      id: 'l-legacy-1',
      user: 'u-qr-legacy',
      delta: 100,
      balanceAfter: 100,
      reason: '新用户注册赠送 +100 积分',
    })
    expect((await qrConfirm('t-4', 'qr-ticket-legacy-24chars-d', 'u-qr-legacy')).status).toBe(200)
    expect(state.users.get('u-qr-legacy')!.aiCredits).toBe(110)

    // 无流水存量老账号（createdAt 远早于 15 分钟前、0 流水、0 积分）扫码登录：严禁被兜底缩水成 +20（#786 r2 🟡-2）
    seedUser('u-qr-old-empty', '无流水老客', 'old-empty@studio.cn', {
      aiCredits: 0,
      createdAt: '2026-10-01T00:00:00.000Z',
    })
    expect((await qrConfirm('t-5', 'qr-ticket-oldempty-24chars-e', 'u-qr-old-empty')).status).toBe(
      200,
    )
    expect(state.users.get('u-qr-old-empty')!.aiCredits).toBe(0)
    expect(state.ledger.filter((l) => l.user === 'u-qr-old-empty')).toHaveLength(0)
  })
})

describe('scripts/grant-launch-bonus-credits.ts：存量老用户一次性幂等补发脚本', () => {
  it('parseGrantLaunchBonusArgs：默认只读 --dry-run，真写库必须同时传 --execute --confirm-grant-100', () => {
    const dry = { dryRun: true, execute: false, confirmed: false }
    expect(parseGrantLaunchBonusArgs([])).toEqual(dry)
    expect(parseGrantLaunchBonusArgs(['--dry-run'])).toEqual(dry)
    expect(parseGrantLaunchBonusArgs(['--execute', '--confirm-grant-100'])).toEqual({
      dryRun: false,
      execute: true,
      confirmed: true,
    })
    expect(() => parseGrantLaunchBonusArgs(['--execute'])).toThrow(/--confirm-grant-100/)
    expect(() => parseGrantLaunchBonusArgs(['--confirm-grant-100'])).toThrow(/--execute/)
    expect(() =>
      parseGrantLaunchBonusArgs(['--dry-run', '--execute', '--confirm-grant-100']),
    ).toThrow(/不能同时使用/)
  })

  it('完整闭环：2 老用户 + 1 新用户 + 1 禁用用户 → dry-run 精准命中 2 → execute 落库 +100 → 二次重跑新增严格为 0', async () => {
    seedUser('u-old-1', '老客户甲', 'old1@secret-domain.cn', { aiCredits: 15 })
    seedUser('u-old-2', '老客户乙', 'old2@secret-domain.cn', { aiCredits: 0 })
    seedUser('u-new-1', '刚注册新客', 'new1@secret-domain.cn', { aiCredits: 110 })
    seedUser('u-disabled-1', '停用账号', 'disabled@secret-domain.cn', {
      status: 'disabled',
      aiCredits: 5,
    })
    state.ledger.push({
      id: 'l-new-welcome',
      user: 'u-new-1',
      delta: 100,
      balanceAfter: 100,
      reason: WELCOME_BONUS_LEDGER_REASON,
    })

    const logs: string[] = []
    const run = (argv: string[]) =>
      runGrantLaunchBonus(payloadMock as unknown as Payload, parseGrantLaunchBonusArgs(argv), {
        log: (m) => logs.push(m),
      })
    const baseCounts = {
      totalUsers: 4,
      activeUsers: 3,
      disabledUsers: 1,
      alreadyClaimedWelcome: 1,
      failedCount: 0,
    }

    expect(await run(['--dry-run'])).toMatchObject({
      ...baseCounts,
      mode: 'dry-run',
      promoKey: 'promo:launch_20261214_bonus_100',
      creditsPerUser: 100,
      alreadyClaimedTotal: 1,
      alreadyClaimedExisting: 0,
      eligibleCount: 2,
      pendingCredits: 200,
      grantedCount: 0,
      grantedCredits: 0,
    })
    expect(payloadMock.create).not.toHaveBeenCalled()
    expect(logs.join('\n')).not.toContain('secret-domain.cn')

    expect(await run(['--execute', '--confirm-grant-100'])).toMatchObject({
      mode: 'execute',
      eligibleCount: 2,
      grantedCount: 2,
      grantedCredits: 200,
      skippedDuringExecute: 0,
      failedCount: 0,
    })
    expect([
      state.users.get('u-old-1')!.aiCredits,
      state.users.get('u-old-2')!.aiCredits,
      state.users.get('u-new-1')!.aiCredits,
      state.users.get('u-disabled-1')!.aiCredits,
    ]).toEqual([115, 100, 110, 5])
    expect(
      state.ledger.filter((l) => l.reason === LAUNCH_EXISTING_BONUS_LEDGER_REASON),
    ).toHaveLength(2)

    payloadMock.create.mockClear()
    expect(await run(['--execute', '--confirm-grant-100'])).toMatchObject({
      ...baseCounts,
      mode: 'execute',
      alreadyClaimedTotal: 3,
      alreadyClaimedExisting: 2,
      eligibleCount: 0,
      pendingCredits: 0,
      grantedCount: 0,
      grantedCredits: 0,
    })
    expect(payloadMock.create).not.toHaveBeenCalled()
    expect(state.users.get('u-old-1')!.aiCredits).toBe(115)
    expect(state.users.get('u-old-2')!.aiCredits).toBe(100)
  })
})
