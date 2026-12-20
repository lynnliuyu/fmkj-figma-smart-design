import * as React from 'react'
import { NextRequest } from 'next/server'
import { expect, vi } from 'vitest'

import type { SymbolObj, ViewSettings } from '@/board/core/types'
import type { AnalyticsEventDoc } from '@/lib/admin-analytics'
import type { HaCallServiceInput, HaEntityState, HaStatus } from '@/lib/desktop-ha'
import type { ResolvableProduct } from '@/lib/point-map-items'
import type { CustomerUsageReport } from '@/lib/usage-diagnostics'
import type { SelectableProduct } from '@/plugins/smart-select/auto-select'

// ─── General / Declarative Row Helpers ──────────────────────────────────────

export const words = (raw: string): string[] => raw.trim().split(/\s+/).filter(Boolean)
export const pipes = (raw: string): string[] =>
  raw
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
export const rows = (raw: string): string[][] =>
  raw
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split('|').map((c) => c.trim()))

export const keySet = (keys: string, extra?: Iterable<string>): Set<string> =>
  new Set([...(extra ?? []), ...words(keys)])

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// ─── Projection Guard Helpers ───────────────────────────────────────────────

export type ShapeSpec = {
  keys: Set<string>
  pick?: Record<string, ShapeSpec>
  opt?: Record<string, ShapeSpec>
  each?: Record<string, ShapeSpec>
}

export const shape = (
  keys: string | Set<string>,
  sub: Omit<ShapeSpec, 'keys'> = {},
): ShapeSpec => ({ keys: typeof keys === 'string' ? keySet(keys) : keys, ...sub })

export function assertObjectKeysAllowed(
  value: unknown,
  allowedKeys: Set<string>,
  label: string,
): Record<string, unknown> {
  expect(value, `${label} 必须为非空对象`).toBeTypeOf('object')
  expect(value, `${label} 不可为 null`).not.toBeNull()
  const rec = value as Record<string, unknown>
  for (const key of Object.keys(rec)) {
    expect(allowedKeys.has(key), `${label} 出现未列入 ALLOWED_PUBLIC_KEYS 的键 "${key}"`).toBe(true)
  }
  return rec
}

export function assertAllowedShape(
  value: unknown,
  spec: ShapeSpec,
  label: string,
): Record<string, unknown> {
  const rec = assertObjectKeysAllowed(value, spec.keys, label)
  for (const [k, c] of Object.entries(spec.pick ?? {}))
    assertAllowedShape(rec[k], c, `${label}.${k}`)
  for (const [k, c] of Object.entries(spec.opt ?? {})) {
    if (rec[k]) assertAllowedShape(rec[k], c, `${label}.${k}`)
  }
  for (const [k, c] of Object.entries(spec.each ?? {})) {
    for (const item of rec[k] as unknown[]) assertAllowedShape(item, c, `${label}.${k}[*]`)
  }
  return rec
}

export function assertNonInterference<T>(outputs: readonly T[]) {
  for (let i = 1; i < outputs.length; i += 1) expect(outputs[0]).toStrictEqual(outputs[i])
}

export function assertZeroSecrets(value: unknown, tokens: readonly string[], label: string) {
  const serialized = JSON.stringify(value)
  for (const secret of tokens) {
    expect(serialized.includes(secret), `${label} 序列化结果泄露敏感值 "${secret}"`).toBe(false)
  }
}

// ─── Postgres Transaction & In-Memory Auth / Credit Store ───────────────────

type TxDbLike = {
  db?: {
    beginTransaction?: () => Promise<string>
    commitTransaction?: (id: string) => Promise<void>
    rollbackTransaction?: (id: string) => Promise<void>
  }
}

export async function mockWithPostgresTransaction<T>(
  payload: TxDbLike,
  run: (req: { transactionID: string }) => Promise<T>,
): Promise<T> {
  const txId = (await payload.db?.beginTransaction?.()) ?? 'tx-test'
  try {
    const res = await run({ transactionID: txId })
    await payload.db?.commitTransaction?.(txId)
    return res
  } catch (error) {
    await payload.db?.rollbackTransaction?.(txId).catch(() => undefined)
    throw error
  }
}

function createMockTxDb(fixedTxId?: string) {
  let seq = 0
  return {
    name: 'postgres',
    beginTransaction: vi.fn(async () => fixedTxId ?? `tx-${++seq}`),
    commitTransaction: vi.fn(async () => undefined),
    rollbackTransaction: vi.fn(async () => undefined),
  }
}

type UserRow = {
  id: string
  email: string
  name: string
  status: 'active' | 'disabled'
  aiCredits: number
  createdAt?: string
  collection?: 'users'
}
type LedgerRow = { id: string; user: string; delta: number; balanceAfter: number; reason: string }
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
type CookieRec = { name: string; value: string; options?: Record<string, unknown> }
export type MutableRequestCookies = NextRequest['cookies'] & {
  set: (name: string, value: string, options?: Record<string, unknown>) => void
}

function matchLedgerWhere(row: LedgerRow, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true
  if (Array.isArray(where.and))
    return where.and.every((s) => matchLedgerWhere(row, s as Record<string, unknown>))
  if (Array.isArray(where.or))
    return where.or.some((s) => matchLedgerWhere(row, s as Record<string, unknown>))
  const eq = (k: string) => (where[k] as { equals?: unknown } | undefined)?.equals
  if (eq('user') && row.user !== String(eq('user'))) return false
  if (eq('reason') && row.reason !== eq('reason')) return false
  const like = (where.reason as { like?: string } | undefined)?.like
  return !like || row.reason.startsWith(like.endsWith('%') ? like.slice(0, -1) : like)
}

const filterEq = <T extends Record<string, unknown>>(
  docs: T[],
  where: Record<string, { equals?: unknown }> | undefined,
  fields: readonly string[],
) =>
  docs.filter((d) =>
    fields.every(
      (f) => where?.[f]?.equals === undefined || String(d[f]) === String(where[f]!.equals),
    ),
  )

const paginate = <T extends object>(docs: T[], page = 1, limit = 100) => {
  const start = (page - 1) * limit
  return {
    docs: docs.slice(start, start + limit).map((d) => ({ ...d })),
    hasNextPage: start + limit < docs.length,
  }
}

export function createInMemoryAuthCreditEnv(opts: { explicitLoginOnly?: boolean } = {}) {
  const state = {
    users: new Map<string, UserRow>(),
    ledger: [] as LedgerRow[],
    sessions: new Map<string, SessionRow>(),
    wechats: new Map<string, WechatRow>(),
    seq: 0,
    txSeq: 0,
    cookieMap: new Map<string, CookieRec[]>(),
    cookieSetCalls: [] as CookieRec[],
    cookieSetThrows: false,
    requestHeaders: new Headers({ host: 'fmkj.top', 'x-forwarded-proto': 'https' }),
    payloadAuthUser: null as (UserRow & { collection: 'users' }) | null,
    payloadLoginResult: null as { token: string; user: UserRow; exp: number } | null,
    activeMutableCookies: null as MutableRequestCookies | null,
    userSessionRows: [] as Array<{ id: string; tx: string | null; committed: boolean }>,
  }
  const payloadMock = {
    logger: { info: vi.fn(), error: vi.fn() },
    find: vi.fn(),
    findByID: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    auth: vi.fn(),
    login: vi.fn(),
    db: {
      name: 'postgres',
      beginTransaction: vi.fn(),
      commitTransaction: vi.fn(),
      rollbackTransaction: vi.fn(),
    },
  }

  const lockRow = async (_p: unknown, _tx: unknown, query?: unknown) => {
    const chunks = (query as { queryChunks?: unknown[] } | undefined)?.queryChunks ?? []
    const text = chunks
      .map((c) =>
        typeof c === 'object' && c && 'value' in c
          ? String((c as { value: unknown }).value)
          : String(c),
      )
      .join(' ')
    if (!query || text.includes('mp_sessions')) return [{ id: 'sess-locked' }]
    const uid = chunks.find((c): c is string => typeof c === 'string' && state.users.has(c))
    return uid ? [{ id: uid, status: state.users.get(uid)!.status }] : []
  }

  const cookies = async () =>
    state.activeMutableCookies ?? {
      get: (name: string) => {
        const list = state.cookieMap.get(name)
        return list?.length ? { name, value: list[list.length - 1]!.value } : undefined
      },
      getAll: (name: string) =>
        (state.cookieMap.get(name) ?? []).map((c) => ({ name: c.name, value: c.value })),
      set(name: string, value: string, options?: Record<string, unknown>) {
        if (state.cookieSetThrows)
          throw new Error('Cookies can only be modified in a Server Action or Route Handler')
        const rec: CookieRec = { name, value, options }
        state.cookieSetCalls.push(rec)
        if (!value || options?.maxAge === 0) state.cookieMap.delete(name)
        else state.cookieMap.set(name, [rec])
      },
    }

  const queryDocs = (collection: string, where: Record<string, any> | undefined): object[] => {
    if (collection === 'users') return filterEq([...state.users.values()], where, ['email'])
    if (collection === 'ai-credit-ledger')
      return state.ledger.filter((r) => matchLedgerWhere(r, where))
    if (collection === 'wechat-accounts')
      return filterEq([...state.wechats.values()], where, ['openid', 'user'])
    if (collection === 'mp-sessions')
      return filterEq([...state.sessions.values()], where, ['tokenHash', 'kind'])
    return []
  }

  const reset = () => {
    state.users.clear()
    state.sessions.clear()
    state.wechats.clear()
    state.cookieMap.clear()
    Object.assign(state, {
      ledger: [],
      seq: 0,
      txSeq: 0,
      cookieSetCalls: [],
      cookieSetThrows: false,
      payloadAuthUser: null,
      payloadLoginResult: null,
      activeMutableCookies: null,
      userSessionRows: [],
      requestHeaders: new Headers({ host: 'fmkj.top', 'x-forwarded-proto': 'https' }),
    })
    vi.clearAllMocks()

    payloadMock.db.beginTransaction.mockImplementation(async () => `tx-${++state.txSeq}`)
    payloadMock.db.commitTransaction.mockImplementation(async (txId: string) => {
      for (const r of state.userSessionRows) if (r.tx === txId) r.committed = true
    })
    payloadMock.db.rollbackTransaction.mockImplementation(async (txId: string) => {
      state.userSessionRows = state.userSessionRows.filter((r) => r.tx !== txId)
    })
    payloadMock.find.mockImplementation(async ({ collection, where, page = 1, limit = 100 }) =>
      paginate(queryDocs(collection, where), page, limit),
    )
    payloadMock.count.mockImplementation(async ({ collection, where }) => ({
      totalDocs: queryDocs(collection, where).length,
    }))
    payloadMock.findByID.mockImplementation(async ({ collection, id }) => {
      const u = collection === 'users' ? state.users.get(String(id)) : undefined
      return u ? { ...u } : null
    })
    payloadMock.create.mockImplementation(async ({ collection, data }) => {
      const id = `${collection === 'mp-sessions' ? 'sess' : collection}-${++state.seq}`
      if (collection === 'users') {
        const u: UserRow = {
          id,
          name: String(data.name),
          email: String(data.email),
          status: data.status ?? 'active',
          aiCredits: 0,
        }
        state.users.set(id, u)
        return { ...u }
      }
      if (collection === 'ai-credit-ledger') {
        const u = state.users.get(String(data.user))
        if (!u) throw new Error('User not found')
        u.aiCredits += Number(data.delta)
        const row: LedgerRow = {
          id,
          user: u.id,
          delta: Number(data.delta),
          balanceAfter: u.aiCredits,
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
          unionid: data.unionid ?? null,
          nickname: data.nickname ?? null,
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
      const map =
        collection === 'mp-sessions'
          ? state.sessions
          : collection === 'wechat-accounts'
            ? state.wechats
            : null
      const cur = map?.get(String(id))
      if (!cur) {
        if (collection === 'mp-sessions')
          throw Object.assign(new Error('Not Found'), { status: 404 })
        return { id, ...data }
      }
      const next = { ...cur, ...data }
      map!.set(String(id), next as never)
      return { ...next }
    })
    payloadMock.delete.mockImplementation(async ({ collection, id, where }) => {
      if (collection === 'mp-sessions') {
        if (id) {
          state.sessions.delete(String(id))
          return { id }
        }
        const th = where?.tokenHash?.equals
        const lt = where?.expiresAt?.less_than
        for (const [k, v] of state.sessions.entries()) {
          if ((th && v.tokenHash === th) || (lt && Date.parse(v.expiresAt) < Date.parse(lt)))
            state.sessions.delete(k)
        }
      }
      return { docs: [] }
    })
    payloadMock.auth.mockImplementation(async () => ({ user: state.payloadAuthUser }))
    payloadMock.login.mockImplementation(
      async (args?: { data?: { email: string }; req?: { transactionID?: string } }) => {
        if (opts.explicitLoginOnly || state.payloadLoginResult) {
          if (!state.payloadLoginResult) return null
          const tx = args?.req?.transactionID ?? null
          state.userSessionRows.push({
            id: `user-sess-${state.userSessionRows.length + 1}`,
            tx,
            committed: tx === null,
          })
          return state.payloadLoginResult
        }
        const u = [...state.users.values()].find((x) => x.email === args?.data?.email)
        return u
          ? { token: `jwt-${u.id}`, user: { ...u }, exp: Math.floor(Date.now() / 1000) + 3600 }
          : {}
      },
    )
  }

  const seedUser = (
    id: string,
    name: string,
    email: string,
    extra: Partial<Pick<UserRow, 'status' | 'aiCredits' | 'createdAt'>> = {},
  ) => {
    const u: UserRow = {
      id,
      name,
      email,
      status: extra.status ?? 'active',
      aiCredits: extra.aiCredits ?? 0,
      ...(extra.createdAt ? { createdAt: extra.createdAt } : {}),
    }
    state.users.set(id, u)
    return u
  }

  const seedTicket = (
    id: string,
    tokenHash: string,
    o: { user?: string; redirect?: string; client?: string; nowMs?: number } = {},
  ) => {
    const now = o.nowMs ?? Date.now()
    const row: SessionRow = {
      id,
      tokenHash,
      kind: 'web-ticket',
      user: o.user ?? 'u-1',
      redirect: o.redirect ?? '/projects',
      client: o.client ?? 'qr-confirmed',
      expiresAt: new Date(now + 120_000).toISOString(),
      lastUsedAt: new Date(now).toISOString(),
    }
    state.sessions.set(id, row)
    return row
  }

  return { state, payloadMock, lockRow, cookies, reset, seedUser, seedTicket }
}

export function extractSetCookieValue(setCookies: string[], name: string): string | null {
  for (let i = setCookies.length - 1; i >= 0; i--) {
    const first = setCookies[i]!.split(';')[0] ?? ''
    if (first.startsWith(`${name}=`) && first.length > name.length + 1)
      return first.slice(name.length + 1)
  }
  return null
}

// ─── Credit / Redeem Code Mocks ─────────────────────────────────────────────

export const makeRedeemCodeDoc = (over: Record<string, unknown> = {}) => ({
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

export const createRedeemPayloadMock = (
  doc: Record<string, unknown>,
  over: Record<string, unknown> = {},
) => ({
  find: vi.fn(async () => ({ docs: [{ id: doc.id }] })),
  findByID: vi.fn(async () => doc),
  update: vi.fn(async (_args: { data: Record<string, any> }) => ({ id: doc.id })),
  create: vi.fn(async (_args: { data: Record<string, any> }) => ({ balanceAfter: 25 })),
  db: createMockTxDb('tx-1'),
  ...over,
})

export function createLedgerTxPayloadMock(txId: string) {
  const ledger: Array<{ user: string; delta: number; reason: string }> = []
  const db = createMockTxDb(txId)
  const create = vi.fn(async ({ data }: { data: Record<string, any> }) => {
    ledger.push({ user: data.user, delta: data.delta, reason: data.reason })
    return {}
  })
  const find = vi.fn(
    async ({ where }: { where?: { and?: Array<{ user?: { equals: string } }> } }) => {
      const uid = where?.and?.find((c) => c.user?.equals)?.user?.equals
      return { docs: ledger.filter((row) => row.user === uid) }
    },
  )
  return { ledger, create, find, db, payload: { find, create, db } }
}

// ─── Smart Home HA Client Fixtures ──────────────────────────────────────────

export const HA_CONFIGURED_STATUS: HaStatus = {
  configured: true,
  baseUrl: 'http://homeassistant.local:8123',
  connected: true,
  version: '2025.1.0',
}

export const haState = (
  entityId: string,
  value: string,
  attributes: Record<string, unknown> = {},
): HaEntityState => ({
  entityId,
  state: value,
  attributes,
  lastChanged: '2026-11-17T10:00:00Z',
})

export const haSensor = (
  entityId: string,
  value: string,
  friendlyName: string,
  deviceClass: string | undefined,
  unit: string,
  extra: Record<string, unknown> = {},
): HaEntityState =>
  haState(entityId, value, {
    friendly_name: friendlyName,
    ...(deviceClass ? { device_class: deviceClass } : {}),
    unit_of_measurement: unit,
    ...extra,
  })

export type HaBridgeOptions = {
  available?: () => Promise<boolean>
  status?: () => Promise<HaStatus>
  getStates?: () => Promise<HaEntityState[]>
  callService?: (input: HaCallServiceInput) => Promise<{ ok: boolean; error?: string }>
  openSettings?: () => Promise<void>
}

export function installDesktopHaBridge(options: HaBridgeOptions = {}) {
  const ha = {
    available: vi.fn(options.available ?? (async () => true)),
    status: vi.fn(options.status ?? (async () => HA_CONFIGURED_STATUS)),
    discover: vi.fn(async () => []),
    configure: vi.fn(async () => ({ ok: true })),
    clear: vi.fn(async () => ({ ok: true as const })),
    getStates: vi.fn(options.getStates ?? (async () => [])),
    callService: vi.fn(options.callService ?? (async () => ({ ok: true }))),
  }
  const openSettings = vi.fn(options.openSettings ?? (async () => {}))
  ;(window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop = {
    isDesktop: true,
    ha,
    openSettings,
  }
  return { ha, openSettings }
}

// ─── Auto-Select Product Fixtures ───────────────────────────────────────────

export const makeSelectableProduct = (
  id: string,
  deviceType: string,
  name: string,
  price: number,
  opts: { brand?: string; platforms?: string[]; sku?: string } = {},
): SelectableProduct => ({
  id,
  name,
  ...(opts.sku ? { sku: opts.sku } : {}),
  price,
  status: 'active',
  deviceType,
  platforms: opts.platforms ?? ['米家'],
  brand: { name: opts.brand ?? '易来/yeelight' },
  image: { url: `/media/${id}.png` },
})

/** `id | deviceType | name | price [| brand [| platformsCSV [| sku]]]` */
export const productRows = (raw: string): SelectableProduct[] =>
  rows(raw).map(([id, dt, name, price, brand, plats, sku]) =>
    makeSelectableProduct(id, dt, name, Number(price), {
      ...(brand && brand !== '-' ? { brand } : {}),
      ...(plats && plats !== '-' ? { platforms: plats.split(',') } : {}),
      ...(sku ? { sku } : {}),
    }),
  )

export const toResolvableMap = (products: readonly SelectableProduct[]) =>
  new Map<string, ResolvableProduct>(products.map((p) => [p.id, p]))

// ─── Board Icon Styles Fixtures ─────────────────────────────────────────────

export const makeBoardView = (iconStyle?: ViewSettings['iconStyle']): ViewSettings => ({
  grid: false,
  rulers: false,
  labels: false,
  symbolStyle: 'plan',
  iconStyle,
  symbolSize: 28,
  sheetOpacity: 1,
  layers: { sheet: true, area: true, shape: true, symbol: true },
  overlays: {},
})

export const makeBoardPoint = (
  deviceType: string,
  symbolId: string,
  sizeCm: [number, number | null] | null = null,
  real = false,
  extra: Record<string, unknown> = {},
): SymbolObj => ({
  kind: 'symbol',
  id: 'p1',
  symbolId,
  x: 0,
  y: 0,
  angle: 0,
  code: 'L1',
  sizeCm,
  real,
  data: { deviceType, ...extra },
})

export function parseSvgMetrics(svg: string) {
  const vbRaw = svg.match(/viewBox="([^"]+)"/)?.[1] ?? null
  const [, , vw = 0, vh = 0] = vbRaw ? vbRaw.split(/\s+/).map(Number) : [0, 0, 0, 0]
  const strokeMatch = svg.match(/stroke-width="([\d.]+)"/)
  return {
    vbRaw,
    vw,
    vh,
    stroke: strokeMatch ? +strokeMatch[1] : NaN,
    circles: [...svg.matchAll(/<circle [^>]*r="([\d.]+)"/g)].map((m) => +m[1]),
    arcs: [...svg.matchAll(/A([\d.]+) ([\d.]+) /g)].map((m) => [+m[1], +m[2]] as [number, number]),
    lineStarts: [...svg.matchAll(/<line x1="([\d.]+)" y1="([\d.]+)"/g)].map(
      (m) => [+m[1], +m[2]] as [number, number],
    ),
  }
}

// ─── Admin Analytics Fixtures ───────────────────────────────────────────────

export const isoAgo = (nowMs: number) => (minsAgo: number) =>
  new Date(nowMs - minsAgo * 60_000).toISOString()

/** `id | eventType | path | visitorChar | minsAgo [| platform [| appVersion [| user [| metaKey]]]]` */
export function analyticsEventRows(
  nowMs: number,
  raw: string,
  metaByKey: Record<string, NonNullable<AnalyticsEventDoc['meta']>> = {},
): AnalyticsEventDoc[] {
  const iso = isoAgo(nowMs)
  return rows(raw).map(
    ([id, eventType, path, vChar, mins, platform, appVersion, user, metaKey]) => ({
      id,
      eventType: eventType as AnalyticsEventDoc['eventType'],
      path,
      platform: (platform && platform !== '-' ? platform : 'web') as AnalyticsEventDoc['platform'],
      ...(appVersion && appVersion !== '-' ? { appVersion } : {}),
      visitorHash: `v1_${vChar.repeat(32)}`,
      ...(user && user !== '-' ? { user } : {}),
      ...(metaKey && metaByKey[metaKey] ? { meta: metaByKey[metaKey] } : {}),
      createdAt: iso(Number(mins)),
    }),
  )
}

/** `id | name | ownerId | createdAgo | updatedAgo | points | flags(s=std,t=3d,q=quote,h=share) [| zeroSheets]` */
export function adminProjectRows(nowMs: number, raw: string) {
  const iso = isoAgo(nowMs)
  return rows(raw).map(([id, name, ownerId, cAgo, uAgo, pts, flags = '', zero = '0']) => ({
    id,
    name,
    ownerId,
    createdAt: iso(Number(cAgo)),
    updatedAt: iso(Number(uAgo)),
    pointCount: Number(pts),
    hasSheets: true,
    hasStandardized: flags.includes('s'),
    hasTwin3d: flags.includes('t'),
    hasQuote: flags.includes('q'),
    hasShare: flags.includes('h'),
    zeroPointSheetCount: Number(zero),
  }))
}

type UsageCustomer = CustomerUsageReport['customers'][number]

export const makeUsageCustomer = (
  userId: string,
  name: string,
  email: string,
  lastActiveAt: string,
  over: Partial<UsageCustomer> = {},
): UsageCustomer => ({
  userId,
  name,
  email,
  phone: '',
  aiCredits: 0,
  creditsConsumed: 0,
  projectCount: 1,
  sheetCount: 1,
  pointCount: 0,
  quoteCount: 0,
  contractCount: 0,
  conversationCount: 0,
  messageCount: 0,
  lastActiveAt,
  ...over,
})

export const makeUsageReport = (
  generatedAt: string,
  kpis: Partial<CustomerUsageReport['kpis']>,
  over: Partial<Omit<CustomerUsageReport, 'generatedAt' | 'kpis'>> = {},
): CustomerUsageReport => ({
  generatedAt,
  kpis: {
    totalCustomers: 1,
    activeCustomers7d: 1,
    totalProjects: 1,
    totalSheets: 1,
    zeroPointSheets: 0,
    totalQuotes: 1,
    totalContracts: 0,
    totalAiMessages: 0,
    totalCreditsConsumed: 0,
    aiErrorCount: 0,
    ...kpis,
  },
  customers: [],
  modelStats: [],
  toolStats: [],
  sheetInspections: [],
  uploadLogs: [],
  errorLogs: [],
  recentConversations: [],
  ...over,
})

// ─── Workspace Access / Next Request Helpers ────────────────────────────────

export const CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
export const DESKTOP_UA = `${CHROME_UA} FanmengSpaceDesktop/1.5.1`

export const makeLocalNextReq = (
  path: string,
  opts: { method?: string; ua?: string; cookie?: string } = {},
) =>
  new NextRequest(`http://127.0.0.1:3000${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      'user-agent': opts.ua ?? CHROME_UA,
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
    },
  })

export const makeLocalJsonReq = (path: string, body: Record<string, unknown>, ua = CHROME_UA) =>
  new Request(`http://127.0.0.1:3000${path}`, {
    method: 'POST',
    headers: { 'user-agent': ua, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

export const mockNextLinkFactory = () => ({
  default: ({
    href,
    children,
    prefetch: _p,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    prefetch?: boolean
  }) => React.createElement('a', { href, ...rest }, children),
})

export const mockNextImageFactory = () => ({
  default: ({ alt, src }: { alt: string; src: string }) => React.createElement('img', { alt, src }),
})
