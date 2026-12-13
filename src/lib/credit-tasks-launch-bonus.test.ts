import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Payload } from 'payload'

type UserRow = {
  id: string
  name: string
  email: string
  status: 'active' | 'disabled'
  aiCredits: number
}

type LedgerRow = {
  id: string
  user: string
  delta: number
  balanceAfter: number
  reason: string
}

type SessionRow = {
  id: string
  tokenHash: string
  kind: 'session' | 'bind' | 'web-ticket' | 'web'
  user: string | null
  openid?: string | null
  unionid?: string | null
  redirect?: string | null
  client: string | null
  expiresAt: string
  lastUsedAt: string
}

type WechatRow = {
  id: string
  user: string
  openid: string
  unionid: string | null
  nickname?: string | null
}

const state = vi.hoisted(() => ({
  users: new Map<string, UserRow>(),
  ledger: [] as LedgerRow[],
  sessions: new Map<string, SessionRow>(),
  wechats: new Map<string, WechatRow>(),
  seq: 0,
  txSeq: 0,
  wxOpenid: 'wx-openid-newuser-9999',
}))

const payloadMock = vi.hoisted(() => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
  find: vi.fn(),
  findByID: vi.fn(),
  count: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  login: vi.fn(),
  auth: vi.fn(),
  db: {
    name: 'postgres',
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
  },
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => payloadMock,
}))

vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: async (_payload: unknown, _tx: unknown, query: unknown) => {
    const chunks = (query as { queryChunks?: unknown[] })?.queryChunks ?? []
    const text = chunks
      .map((c) =>
        typeof c === 'object' && c && 'value' in c
          ? String((c as { value: unknown }).value)
          : String(c),
      )
      .join(' ')
    if (text.includes('mp_sessions')) {
      return [{ id: 'sess-locked' }]
    }
    const userId = chunks.find((c) => typeof c === 'string' && state.users.has(c)) as
      | string
      | undefined
    if (userId) {
      const u = state.users.get(userId)!
      return [{ id: u.id, status: u.status }]
    }
    return []
  },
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

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'fmkj.top', 'x-forwarded-proto': 'https' }),
  cookies: async () => ({
    get: () => undefined,
    getAll: () => [],
    set: vi.fn(),
  }),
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

function matchReasonLike(reason: string, likePattern: string): boolean {
  const prefix = likePattern.endsWith('%') ? likePattern.slice(0, -1) : likePattern
  return reason.startsWith(prefix)
}

function matchLedgerWhere(row: LedgerRow, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true
  if (Array.isArray(where.and)) {
    return where.and.every((sub) => matchLedgerWhere(row, sub as Record<string, unknown>))
  }
  if (Array.isArray(where.or)) {
    return where.or.some((sub) => matchLedgerWhere(row, sub as Record<string, unknown>))
  }
  const userEq = (where.user as { equals?: string } | undefined)?.equals
  if (userEq && row.user !== String(userEq)) return false
  const reasonEq = (where.reason as { equals?: string } | undefined)?.equals
  if (reasonEq && row.reason !== reasonEq) return false
  const reasonLike = (where.reason as { like?: string } | undefined)?.like
  if (reasonLike && !matchReasonLike(row.reason, reasonLike)) return false
  return true
}

function resetInMemoryDb() {
  state.users.clear()
  state.ledger = []
  state.sessions.clear()
  state.wechats.clear()
  state.seq = 0
  state.txSeq = 0
  vi.clearAllMocks()

  payloadMock.db.beginTransaction.mockImplementation(async () => `tx-${++state.txSeq}`)
  payloadMock.db.commitTransaction.mockResolvedValue(undefined)
  payloadMock.db.rollbackTransaction.mockResolvedValue(undefined)

  payloadMock.find.mockImplementation(async ({ collection, where, page = 1, limit = 100 }) => {
    if (collection === 'users') {
      let docs = [...state.users.values()]
      const emailEq = where?.email?.equals
      if (emailEq) docs = docs.filter((u) => u.email === emailEq)
      const start = (page - 1) * limit
      const slice = docs.slice(start, start + limit)
      return { docs: slice.map((u) => ({ ...u })), hasNextPage: start + limit < docs.length }
    }
    if (collection === 'ai-credit-ledger') {
      const docs = state.ledger.filter((row) => matchLedgerWhere(row, where))
      const start = (page - 1) * limit
      const slice = docs.slice(start, start + limit)
      return { docs: slice.map((d) => ({ ...d })), hasNextPage: start + limit < docs.length }
    }
    if (collection === 'wechat-accounts') {
      const openidEq = where?.openid?.equals
      const userEq = where?.user?.equals
      let docs = [...state.wechats.values()]
      if (openidEq) docs = docs.filter((w) => w.openid === openidEq)
      if (userEq) docs = docs.filter((w) => w.user === String(userEq))
      return { docs: docs.map((w) => ({ ...w })), hasNextPage: false }
    }
    if (collection === 'mp-sessions') {
      const tokenHash = where?.tokenHash?.equals
      const kind = where?.kind?.equals
      const docs = [...state.sessions.values()].filter(
        (s) => (!tokenHash || s.tokenHash === tokenHash) && (!kind || s.kind === kind),
      )
      return { docs: docs.map((s) => ({ ...s })), hasNextPage: false }
    }
    return { docs: [], hasNextPage: false }
  })

  payloadMock.findByID.mockImplementation(async ({ collection, id }) => {
    if (collection === 'users') {
      const u = state.users.get(String(id))
      return u ? { ...u } : null
    }
    return null
  })

  payloadMock.count.mockImplementation(async ({ collection, where }) => {
    if (collection === 'ai-credit-ledger') {
      return { totalDocs: state.ledger.filter((row) => matchLedgerWhere(row, where)).length }
    }
    if (collection === 'wechat-accounts') {
      const userEq = where?.user?.equals
      const docs = [...state.wechats.values()].filter((w) => !userEq || w.user === String(userEq))
      return { totalDocs: docs.length }
    }
    if (collection === 'users') {
      return { totalDocs: state.users.size }
    }
    return { totalDocs: 0 }
  })

  payloadMock.create.mockImplementation(async ({ collection, data }) => {
    const id = `${collection}-${++state.seq}`
    if (collection === 'users') {
      const user: UserRow = {
        id,
        name: String(data.name),
        email: String(data.email),
        status: (data.status as 'active' | 'disabled') ?? 'active',
        aiCredits: 0,
      }
      state.users.set(id, user)
      return { ...user }
    }
    if (collection === 'ai-credit-ledger') {
      const user = state.users.get(String(data.user))
      if (!user) throw new Error('User not found')
      const nextBalance = user.aiCredits + Number(data.delta)
      user.aiCredits = nextBalance
      const row: LedgerRow = {
        id,
        user: user.id,
        delta: Number(data.delta),
        balanceAfter: nextBalance,
        reason: String(data.reason),
      }
      state.ledger.push(row)
      return { ...row }
    }
    if (collection === 'wechat-accounts') {
      const row: WechatRow = {
        id,
        user: String(data.user),
        openid: String(data.openid),
        unionid: (data.unionid as string | null) ?? null,
        nickname: (data.nickname as string | null) ?? null,
      }
      state.wechats.set(id, row)
      return { ...row }
    }
    if (collection === 'mp-sessions') {
      const row: SessionRow = { id, ...data }
      state.sessions.set(id, row)
      return { ...row }
    }
    return { id, ...data }
  })

  payloadMock.update.mockImplementation(async ({ collection, id, data }) => {
    if (collection === 'wechat-accounts') {
      const cur = state.wechats.get(String(id))
      if (cur) {
        const next = { ...cur, ...data }
        state.wechats.set(String(id), next)
        return { ...next }
      }
    }
    if (collection === 'mp-sessions') {
      const cur = state.sessions.get(String(id))
      if (cur) {
        const next = { ...cur, ...data }
        state.sessions.set(String(id), next)
        return { ...next }
      }
    }
    return { id, ...data }
  })

  payloadMock.delete.mockImplementation(async ({ collection, id }) => {
    if (collection === 'mp-sessions' && id) {
      state.sessions.delete(String(id))
    }
    return { docs: [] }
  })

  payloadMock.login.mockImplementation(async ({ data }: { data: { email: string } }) => {
    const user = [...state.users.values()].find((u) => u.email === data.email)
    if (!user) return {}
    return { token: `jwt-${user.id}`, user: { ...user }, exp: Math.floor(Date.now() / 1000) + 3600 }
  })
}

beforeEach(() => {
  resetInMemoryDb()
})

describe('全通道新用户注册自动发放 +100 赠送积分（邮箱 / 小程序 / 网页微信扫码）', () => {
  it('通道 1（邮箱注册）：真实邮箱获赠 +100 欢迎礼 + 10 绑定邮箱 = 110 积分，占位邮箱仅获 +100', async () => {
    const res = await appAuth.register(
      { name: '新设计师', email: 'designer@studio.cn', password: 'password123' },
      { writeToJar: false },
    )
    expect(res.ok).toBe(true)
    const user = [...state.users.values()].find((u) => u.email === 'designer@studio.cn')!
    expect(user.aiCredits).toBe(110)
    const userLedger = state.ledger.filter((l) => l.user === user.id)
    expect(userLedger.map((l) => [l.delta, l.reason])).toEqual([
      [100, WELCOME_BONUS_LEDGER_REASON],
      [10, '任务奖励 · 绑定电子邮箱'],
    ])

    // example.com 非真实邮箱：只发 +100 欢迎礼，不发 bind_email
    const res2 = await appAuth.register(
      { name: '测试号', email: 'qa@example.com', password: 'password123' },
      { writeToJar: false },
    )
    expect(res2.ok).toBe(true)
    const user2 = [...state.users.values()].find((u) => u.email === 'qa@example.com')!
    expect(user2.aiCredits).toBe(100)
  })

  it('通道 2（微信小程序一键注册）：自动获赠 +100 欢迎礼 + 10 微信绑定 = 110 积分，并发不双发', async () => {
    process.env.WECHAT_MP_APPID = 'wx-test-appid'
    process.env.WECHAT_MP_SECRET = 'wx-test-secret'
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ openid: state.wxOpenid, unionid: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    try {
      const req = new Request('https://fmkj.top/mp/v1/auth/wechat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'mock-wx-code', nickname: '小程序新客' }),
      })
      const resp = await mpWechatPost(req)
      const json = (await resp.json()) as {
        ok: boolean
        data: {
          isNewUser: boolean
          user: { id: string; aiCredits: number }
        }
      }
      expect(resp.status).toBe(200)
      expect(json.ok).toBe(true)
      expect(json.data.isNewUser).toBe(true)
      expect(json.data.user.aiCredits).toBe(110)

      const userLedger = state.ledger.filter((l) => l.user === json.data.user.id)
      expect(userLedger.filter((l) => l.reason === WELCOME_BONUS_LEDGER_REASON)).toHaveLength(1)
      expect(userLedger.reduce((sum, l) => sum + l.delta, 0)).toBe(110)

      // 再次并发尝试发放（模拟重入）严格幂等 = 0 增量
      const [dup1, dup2] = await Promise.all([
        grantWelcomeBonusIfEligible(json.data.user.id),
        grantWelcomeBonusIfEligible(json.data.user.id),
      ])
      expect(dup1.granted).toBe(false)
      expect(dup2.granted).toBe(false)
      expect(state.users.get(json.data.user.id)!.aiCredits).toBe(110)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('通道 3（网页微信扫码注册/首登）：确认票据后幂等发放 +100 欢迎礼，且绝不与已有欢迎礼/老用户回馈叠加', async () => {
    state.users.set('u-qr-new', {
      id: 'u-qr-new',
      name: '扫码新客',
      email: 'wx_qrnew@wx.fmkj.local',
      status: 'active',
      aiCredits: 10,
    })
    const ticket1 = 'qr-ticket-newuser-24chars-a'
    state.sessions.set('t-1', {
      id: 't-1',
      tokenHash: hashToken(ticket1),
      kind: 'web-ticket',
      user: 'u-qr-new',
      redirect: '/projects',
      client: 'qr-confirmed',
      expiresAt: new Date(Date.now() + 120_000).toISOString(),
      lastUsedAt: new Date().toISOString(),
    })

    const res1 = await wechatQrGet(
      new Request(`https://fmkj.top/auth/wechat/qr?ticket=${encodeURIComponent(ticket1)}`),
    )
    expect(res1.status).toBe(200)
    expect(state.users.get('u-qr-new')!.aiCredits).toBe(110)
    expect(
      state.ledger.filter((l) => l.user === 'u-qr-new' && l.reason === WELCOME_BONUS_LEDGER_REASON),
    ).toHaveLength(1)

    // 同一账号再次扫码登录：不再双发
    const ticket2 = 'qr-ticket-newuser-24chars-b'
    state.sessions.set('t-2', {
      id: 't-2',
      tokenHash: hashToken(ticket2),
      kind: 'web-ticket',
      user: 'u-qr-new',
      redirect: '/projects',
      client: 'qr-confirmed',
      expiresAt: new Date(Date.now() + 120_000).toISOString(),
      lastUsedAt: new Date().toISOString(),
    })
    const res2 = await wechatQrGet(
      new Request(`https://fmkj.top/auth/wechat/qr?ticket=${encodeURIComponent(ticket2)}`),
    )
    expect(res2.status).toBe(200)
    expect(state.users.get('u-qr-new')!.aiCredits).toBe(110)

    // 已领过老用户上线回馈的账号扫码登录：互斥跳过，绝不叠加成 200
    state.users.set('u-qr-old', {
      id: 'u-qr-old',
      name: '老客户',
      email: 'old@studio.cn',
      status: 'active',
      aiCredits: 100,
    })
    state.ledger.push({
      id: 'l-old-1',
      user: 'u-qr-old',
      delta: 100,
      balanceAfter: 100,
      reason: LAUNCH_EXISTING_BONUS_LEDGER_REASON,
    })
    const ticket3 = 'qr-ticket-olduser-24chars-c'
    state.sessions.set('t-3', {
      id: 't-3',
      tokenHash: hashToken(ticket3),
      kind: 'web-ticket',
      user: 'u-qr-old',
      redirect: '/projects',
      client: 'qr-confirmed',
      expiresAt: new Date(Date.now() + 120_000).toISOString(),
      lastUsedAt: new Date().toISOString(),
    })
    const res3 = await wechatQrGet(
      new Request(`https://fmkj.top/auth/wechat/qr?ticket=${encodeURIComponent(ticket3)}`),
    )
    expect(res3.status).toBe(200)
    expect(state.users.get('u-qr-old')!.aiCredits).toBe(100)
  })
})

describe('scripts/grant-launch-bonus-credits.ts：存量老用户一次性幂等补发脚本', () => {
  it('parseGrantLaunchBonusArgs：默认只读 --dry-run，真写库必须同时传 --execute --confirm-grant-100', () => {
    expect(parseGrantLaunchBonusArgs([])).toEqual({
      dryRun: true,
      execute: false,
      confirmed: false,
    })
    expect(parseGrantLaunchBonusArgs(['--dry-run'])).toEqual({
      dryRun: true,
      execute: false,
      confirmed: false,
    })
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
    state.users.set('u-old-1', {
      id: 'u-old-1',
      name: '老客户甲',
      email: 'old1@secret-domain.cn',
      status: 'active',
      aiCredits: 15,
    })
    state.users.set('u-old-2', {
      id: 'u-old-2',
      name: '老客户乙',
      email: 'old2@secret-domain.cn',
      status: 'active',
      aiCredits: 0,
    })
    state.users.set('u-new-1', {
      id: 'u-new-1',
      name: '刚注册新客',
      email: 'new1@secret-domain.cn',
      status: 'active',
      aiCredits: 110,
    })
    state.ledger.push({
      id: 'l-new-welcome',
      user: 'u-new-1',
      delta: 100,
      balanceAfter: 100,
      reason: WELCOME_BONUS_LEDGER_REASON,
    })
    state.users.set('u-disabled-1', {
      id: 'u-disabled-1',
      name: '停用账号',
      email: 'disabled@secret-domain.cn',
      status: 'disabled',
      aiCredits: 5,
    })

    const logs: string[] = []
    const payload = payloadMock as unknown as Payload

    // 1) --dry-run 只读空跑：精准命中 2 个老用户，绝不写库，且日志完全脱敏（不含邮箱）
    const drySummary = await runGrantLaunchBonus(
      payload,
      parseGrantLaunchBonusArgs(['--dry-run']),
      { log: (m) => logs.push(m) },
    )
    expect(drySummary).toMatchObject({
      mode: 'dry-run',
      promoKey: 'promo:launch_20261214_bonus_100',
      creditsPerUser: 100,
      totalUsers: 4,
      activeUsers: 3,
      disabledUsers: 1,
      alreadyClaimedTotal: 1,
      alreadyClaimedWelcome: 1,
      alreadyClaimedExisting: 0,
      eligibleCount: 2,
      pendingCredits: 200,
      grantedCount: 0,
      grantedCredits: 0,
      failedCount: 0,
    })
    expect(payloadMock.create).not.toHaveBeenCalled()
    expect(logs.join('\n')).not.toContain('secret-domain.cn')

    // 2) --execute --confirm-grant-100 正式补发：仅 2 个老用户各 +100，新用户与停用账号不动
    const execSummary1 = await runGrantLaunchBonus(
      payload,
      parseGrantLaunchBonusArgs(['--execute', '--confirm-grant-100']),
      { log: (m) => logs.push(m) },
    )
    expect(execSummary1).toMatchObject({
      mode: 'execute',
      eligibleCount: 2,
      grantedCount: 2,
      grantedCredits: 200,
      skippedDuringExecute: 0,
      failedCount: 0,
    })
    expect(state.users.get('u-old-1')!.aiCredits).toBe(115)
    expect(state.users.get('u-old-2')!.aiCredits).toBe(100)
    expect(state.users.get('u-new-1')!.aiCredits).toBe(110)
    expect(state.users.get('u-disabled-1')!.aiCredits).toBe(5)
    expect(
      state.ledger.filter((l) => l.reason === LAUNCH_EXISTING_BONUS_LEDGER_REASON),
    ).toHaveLength(2)

    // 3) 重跑第二次 --execute --confirm-grant-100：新增发放严格为 0
    payloadMock.create.mockClear()
    const execSummary2 = await runGrantLaunchBonus(
      payload,
      parseGrantLaunchBonusArgs(['--execute', '--confirm-grant-100']),
      { log: (m) => logs.push(m) },
    )
    expect(execSummary2).toMatchObject({
      mode: 'execute',
      totalUsers: 4,
      activeUsers: 3,
      disabledUsers: 1,
      alreadyClaimedTotal: 3,
      alreadyClaimedWelcome: 1,
      alreadyClaimedExisting: 2,
      eligibleCount: 0,
      pendingCredits: 0,
      grantedCount: 0,
      grantedCredits: 0,
      failedCount: 0,
    })
    expect(payloadMock.create).not.toHaveBeenCalled()
    expect(state.users.get('u-old-1')!.aiCredits).toBe(115)
    expect(state.users.get('u-old-2')!.aiCredits).toBe(100)
  })
})
