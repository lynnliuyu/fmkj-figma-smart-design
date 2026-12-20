import { APIError, type Payload } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AiCreditLedger } from '@/collections/AiCreditLedger'
import {
  FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON,
  FLOORPLAN_STANDARDIZE_REASON,
} from '@/lib/floorplan-backdrop'
import {
  commitFirstFreeOrChargeStandardize,
  getEffectiveFloorplanStandardizeCost,
} from '@/lib/floorplan-standardize-credits'
import { standardizeProjectFloorplan } from '@/lib/floorplan-standardize'
import { generateProjectTwin3d } from '@/lib/twin3d-generate'
import type { EeveeProjectTwinPayload, Twin3dShell } from '@/lib/twin3d-payload'
import { buildPointMapScene, deferred, makePngBuffer } from '@/test-utils/pointmap-fixtures'
import type { User } from '@/payload-types'

type LedgerRow = {
  id: string
  user: string
  delta: number
  balanceAfter: number
  reason: string
}

const state = vi.hoisted(() => ({
  balances: new Map<string, number>(),
  ledger: [] as LedgerRow[],
  projects: new Map<string, Record<string, unknown>>(),
  mediaSeq: 1,
  txSeq: 0,
  lockCalls: 0,
  userLockChain: new Map<string, Promise<unknown>>(),
}))

const mockPayload = vi.hoisted(() => ({
  db: {
    name: 'postgres',
    beginTransaction: vi.fn(async () => `tx-${++state.txSeq}`),
    commitTransaction: vi.fn(async () => undefined),
    rollbackTransaction: vi.fn(async () => undefined),
  },
  findByID: vi.fn(async ({ collection, id }: { collection: string; id: string }) => {
    if (collection === 'users') {
      const bal = state.balances.get(String(id))
      return bal === undefined ? null : { id: String(id), aiCredits: bal, status: 'active' }
    }
    if (collection === 'projects') {
      const p = state.projects.get(String(id))
      return p ? structuredClone(p) : null
    }
    return null
  }),
  find: vi.fn(
    async ({
      collection,
      where,
    }: {
      collection: string
      where?: {
        and?: Array<{
          user?: { equals?: string }
          or?: Array<{ reason?: { like?: string } }>
        }>
      }
    }) => {
      if (collection !== 'ai-credit-ledger') return { docs: [] }
      const userId = where?.and?.find((c) => c.user?.equals)?.user?.equals
      const directLike = (
        where?.and?.find(
          (c) => 'reason' in c && (c as { reason?: { like?: string } }).reason?.like,
        ) as { reason?: { like?: string } } | undefined
      )?.reason?.like?.replace(/%$/, '')
      const orPrefixes =
        where?.and
          ?.find((c) => Array.isArray(c.or))
          ?.or?.map((o) => o.reason?.like?.replace(/%$/, ''))
          .filter((p): p is string => Boolean(p)) ?? []
      const prefixes = directLike ? [directLike, ...orPrefixes] : orPrefixes
      return {
        docs: state.ledger.filter(
          (row) =>
            (!userId || row.user === userId) &&
            (prefixes.length === 0 || prefixes.some((p) => row.reason.startsWith(p))),
        ),
      }
    },
  ),
  create: vi.fn(
    async ({
      collection,
      data,
      context,
    }: {
      collection: string
      data: Record<string, unknown>
      context?: Record<string, unknown>
    }) => {
      if (collection === 'media') {
        const id = `media-${state.mediaSeq++}`
        return { id, filename: `${id}.png`, url: `/api/media/file/${id}.png` }
      }
      if (collection === 'ai-credit-ledger') {
        const userId = String(data.user)
        const delta = Number(data.delta)
        const allowZero = delta === 0 && context?.allowZeroDelta === true
        if (!Number.isInteger(delta) || (delta === 0 && !allowZero)) {
          throw new APIError('积分变动必须是非零整数', 400)
        }
        const cur = state.balances.get(userId) ?? 0
        const next = cur + delta
        if (next < 0) throw new APIError('积分不足', 402)
        state.balances.set(userId, next)
        const entry: LedgerRow = {
          id: `led-${state.ledger.length + 1}`,
          user: userId,
          delta,
          balanceAfter: next,
          reason: String(data.reason ?? ''),
        }
        state.ledger.push(entry)
        return entry
      }
      return { id: 'x' }
    },
  ),
  update: vi.fn(
    async ({
      collection,
      id,
      data,
    }: {
      collection: string
      id: string
      data: Record<string, unknown>
    }) => {
      if (collection === 'projects') {
        const prev = state.projects.get(String(id))
        if (!prev) throw new Error('Not Found')
        const next = { ...prev, ...data, updatedAt: '2026-12-20T12:00:00.000Z' }
        state.projects.set(String(id), next)
        return structuredClone(next)
      }
      return data
    },
  ),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => mockPayload) }))
vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (_p: unknown, _id: string, run: (req: { transactionID: string }) => unknown) =>
      run({ transactionID: 'tx-proj-lock' }),
  ),
}))
vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: vi.fn(async (_p: unknown, _tx: unknown, query: unknown) => {
    state.lockCalls += 1
    const chunks = (query as { queryChunks?: unknown[] } | undefined)?.queryChunks ?? []
    const uid = chunks.find((c): c is string => typeof c === 'string' && state.balances.has(c))
    return uid ? [{ id: uid, ai_credits: state.balances.get(uid) ?? 0 }] : []
  }),
  withPostgresTransaction: vi.fn(
    async (_p: unknown, run: (req: { transactionID: string }) => Promise<unknown>) => {
      // 模拟 Postgres 行锁串行化事务：按顺序进入，防止并发写穿
      const prev = state.userLockChain.get('global') ?? Promise.resolve()
      let release!: () => void
      const next = new Promise<void>((r) => {
        release = r
      })
      state.userLockChain.set(
        'global',
        prev.then(() => next),
      )
      await prev
      try {
        return await run({ transactionID: `tx-${++state.txSeq}` })
      } finally {
        release()
      }
    },
  ),
}))

const makeUser = (id: string, balance: number): User => {
  state.balances.set(id, balance)
  return {
    id,
    email: `${id}@home.cn`,
    name: '新业主',
    aiCredits: balance,
    status: 'active',
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
  } as unknown as User
}

const seedProject = (id: string, owner: string, name = '观云府三居') => {
  state.projects.set(id, {
    id,
    name,
    status: 'active',
    owner,
    collaborators: [],
    pointMap: buildPointMapScene({
      sheetName: '1F 平面图',
      fileId: 'file-sheet-1',
      mediaId: 'orig-media-1',
      imageUrl: '/api/media/file/orig-plan.png',
      areas: [[80, 80, 460, 360, 'living', '客厅']],
      points: [['switch-2', 240, 200]],
    }),
  })
}

const SAMPLE_SHELL: Twin3dShell = {
  walls: [
    { id: 'w1', start: [0, 0], end: [4000, 0], type: 'exterior', thickness: 240, height: 2800 },
  ],
  openings: [],
  rooms: [
    {
      id: 'r1',
      name: '客厅',
      type: 'living',
      polygon: [
        [0, 0],
        [4000, 0],
        [4000, 3000],
        [0, 3000],
      ],
      ceilingHeight: 2800,
    },
  ],
  furniture: [],
}

describe('Issue #786 r2（🔴-1）：每用户首单规范复刻免费（0 积分）+ 30 积分完整体验首单 3D 闭环', () => {
  beforeEach(() => {
    state.balances.clear()
    state.ledger.length = 0
    state.projects.clear()
    state.mediaSeq = 1
    state.txSeq = 0
    state.lockCalls = 0
    state.userLockChain.clear()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('完整主路径闭环：新用户 30 积分 → 首次规范复刻（0 积分，余额仍 30）→ 首次 3D 生成（扣 30 成功，余额 0）→ 第二次规范复刻扣 2 积分', async () => {
    const user = makeUser('u-new-30', 30)
    seedProject('proj-main', user.id, '观云府三居')
    const png = await makePngBuffer(240, 160)

    // 1. 初始查询：享有首单免费规范复刻（0 积分）
    expect(
      await getEffectiveFloorplanStandardizeCost(mockPayload as unknown as Payload, user.id),
    ).toEqual({
      isFirstStandardizeFree: true,
      effectiveStandardizeCost: 0,
      baseStandardizeCost: 2,
    })

    // 2. 执行首次规范复刻：0 扣费，写入 0 积分幂等记录，余额严格保持 30
    const stdRes1 = await standardizeProjectFloorplan({
      projectId: 'proj-main',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => ({ buffer: png, model: 'gpt-image-2.5-flare', durationMs: 800 }),
      },
    })
    expect(stdRes1.status).toBe(200)
    expect(stdRes1.body).toMatchObject({
      ok: true,
      charged: 0,
      balanceAfter: 30,
      usedFirstFree: true,
      nextStandardizeCost: 2,
    })
    expect(state.balances.get(user.id)).toBe(30)
    expect(state.lockCalls).toBeGreaterThanOrEqual(2)
    expect(state.ledger).toHaveLength(1)
    expect(state.ledger[0]).toMatchObject({
      user: user.id,
      delta: 0,
      balanceAfter: 30,
    })
    expect(state.ledger[0]!.reason).toContain(FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON)

    // 3. 首次用完后查询立刻恢复 2 积分
    expect(
      await getEffectiveFloorplanStandardizeCost(mockPayload as unknown as Payload, user.id),
    ).toEqual({
      isFirstStandardizeFree: false,
      effectiveStandardizeCost: 2,
      baseStandardizeCost: 2,
    })

    // 4. 紧接着执行首次 3D 生成：底图已规范复刻，余额 30 恰好扣 30 成功（余额归 0）
    const res3d = await generateProjectTwin3d({
      projectId: 'proj-main',
      user,
      deps: {
        getFlags: async () => ({ 'twin-3d': true }) as never,
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        extractShell: async () => ({
          shell: SAMPLE_SHELL,
          modelId: 'gemini-vision',
          durationMs: 1200,
          usedFallback: false,
          attempts: [],
        }),
        assemblePayload: async () =>
          ({
            projectId: 'proj-main',
            projectName: '观云府三居',
            shell: SAMPLE_SHELL,
            areas: [],
            points: [],
          }) as unknown as EeveeProjectTwinPayload,
      },
    })
    expect(res3d.status).toBe(200)
    expect(res3d.body).toMatchObject({ ok: true, charged: 30, balanceAfter: 0 })
    expect(state.balances.get(user.id)).toBe(0)

    // 5. 余额为 0 时再次规范复刻 → 402 余额不足（需 2 积分）；充值到 10 分后第 2 次规范复刻正常扣 2 分
    const stdResPoor = await standardizeProjectFloorplan({
      projectId: 'proj-main',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => ({ buffer: png, model: 'gpt-image-2.5-flare', durationMs: 500 }),
      },
    })
    expect(stdResPoor.status).toBe(402)
    expect(stdResPoor.body).toMatchObject({ ok: false, requiredCredits: 2 })

    state.balances.set(user.id, 10)
    const stdRes2 = await standardizeProjectFloorplan({
      projectId: 'proj-main',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => ({ buffer: png, model: 'gpt-image-2.5-flare', durationMs: 500 }),
      },
    })
    expect(stdRes2.status).toBe(200)
    expect(stdRes2.body).toMatchObject({
      ok: true,
      charged: 2,
      balanceAfter: 8,
      usedFirstFree: false,
    })
    expect(state.balances.get(user.id)).toBe(8)
    expect(state.ledger.at(-1)?.reason).toContain(FLOORPLAN_STANDARDIZE_REASON)
  })

  it('首单规范复刻请求失败时不写入已使用记录、不吞免费资格，重试仍享 0 积分免费', async () => {
    const user = makeUser('u-retry', 30)
    seedProject('proj-retry', user.id)
    const png = await makePngBuffer(240, 160)

    const failed = await standardizeProjectFloorplan({
      projectId: 'proj-retry',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => {
          throw new Error('模拟上游超时')
        },
      },
    })
    expect(failed.status).toBe(500)
    expect(failed.body.ok).toBe(false)
    if (!failed.body.ok) {
      expect(failed.body.error).toContain('免费资格已保留')
      expect(failed.body.refunded).toBeUndefined()
    }
    expect(state.balances.get(user.id)).toBe(30)
    expect(state.ledger).toHaveLength(0)

    // 资格仍在 → 重试仍为 0 积分
    expect(
      await getEffectiveFloorplanStandardizeCost(mockPayload as unknown as Payload, user.id),
    ).toMatchObject({ isFirstStandardizeFree: true, effectiveStandardizeCost: 0 })

    const retryOk = await standardizeProjectFloorplan({
      projectId: 'proj-retry',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => ({ buffer: png, model: 'gpt-image-2.5-flare', durationMs: 600 }),
      },
    })
    expect(retryOk.status).toBe(200)
    expect(retryOk.body).toMatchObject({ ok: true, charged: 0, balanceAfter: 30 })
  })

  it('首单规范复刻生图成功但落盘失败（persistStandardizedSheet / payload.update 抛错）时不写免费记录、免费资格 100% 保留（#786 r3 🔴）', async () => {
    const user = makeUser('u-persist-fail', 30)
    seedProject('proj-persist-fail', user.id)
    const png = await makePngBuffer(240, 160)

    mockPayload.update.mockRejectedValueOnce(new Error('模拟并发写盘校验失败'))
    const failedPersist = await standardizeProjectFloorplan({
      projectId: 'proj-persist-fail',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => ({ buffer: png, model: 'gpt-image-2.5-flare', durationMs: 500 }),
      },
    })
    expect(failedPersist.status).toBe(500)
    expect(failedPersist.body.ok).toBe(false)
    if (!failedPersist.body.ok) {
      expect(failedPersist.body.error).toContain('免费资格已保留')
    }
    // 关键断言：落盘失败时 ai-credit-ledger 严格 0 新增记录，余额保持 30，仍具首单免费资格
    expect(state.ledger).toHaveLength(0)
    expect(state.balances.get(user.id)).toBe(30)
    expect(
      await getEffectiveFloorplanStandardizeCost(mockPayload as unknown as Payload, user.id),
    ).toEqual({
      isFirstStandardizeFree: true,
      effectiveStandardizeCost: 0,
      baseStandardizeCost: 2,
    })

    // 紧接着重试落盘恢复正常 → 依然 0 积分免费并落账 1 条
    const retryOk = await standardizeProjectFloorplan({
      projectId: 'proj-persist-fail',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => ({ buffer: png, model: 'gpt-image-2.5-flare', durationMs: 500 }),
      },
    })
    expect(retryOk.status).toBe(200)
    expect(retryOk.body).toMatchObject({
      ok: true,
      charged: 0,
      balanceAfter: 30,
      usedFirstFree: true,
    })
    expect(state.ledger).toHaveLength(1)
    expect(state.ledger[0]!.delta).toBe(0)
  })

  it('同用户并发两项目规范复刻 & 跨进程行锁落账竞态：严禁双领免费，最多 1 次免费、第 2 次扣 2 积分', async () => {
    const user = makeUser('u-race', 30)
    seedProject('proj-a', user.id, '项目 A')
    seedProject('proj-b', user.id, '项目 B')
    const png = await makePngBuffer(240, 160)
    const gate = deferred()

    const callA = standardizeProjectFloorplan({
      projectId: 'proj-a',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => {
          await gate.promise
          return { buffer: png, model: 'gpt-image-2.5-flare', durationMs: 300 }
        },
      },
    })
    await new Promise((r) => setTimeout(r, 10))
    const callB = standardizeProjectFloorplan({
      projectId: 'proj-b',
      user,
      deps: {
        loadImage: async () => ({ buffer: png, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => ({ buffer: png, model: 'gpt-image-2.5-flare', durationMs: 200 }),
      },
    })
    gate.resolve()
    const [resA, resB] = await Promise.all([callA, callB])

    expect(resA.status).toBe(200)
    expect(resB.status).toBe(200)
    const chargedList = [
      resA.body.ok ? resA.body.charged : -1,
      resB.body.ok ? resB.body.charged : -1,
    ].sort((a, b) => a - b)
    expect(chargedList).toEqual([0, 2])
    expect(state.balances.get(user.id)).toBe(28)

    // 跨进程直接竞态 commitFirstFreeOrChargeStandardize：行锁串行下也严格仅 1 次 0 积分、第 2 次扣 2 积分
    const user2 = makeUser('u-xproc', 30)
    const [c1, c2] = await Promise.all([
      commitFirstFreeOrChargeStandardize({
        payload: mockPayload as unknown as Payload,
        userId: user2.id,
        projectName: '跨进程项目1',
        baseCost: 2,
      }),
      commitFirstFreeOrChargeStandardize({
        payload: mockPayload as unknown as Payload,
        userId: user2.id,
        projectName: '跨进程项目2',
        baseCost: 2,
      }),
    ])
    expect([c1.charged, c2.charged].sort((a, b) => a - b)).toEqual([0, 2])
    expect(state.balances.get(user2.id)).toBe(28)
  })

  it('AiCreditLedger.beforeChange 常规 delta=0 仍抛 400，仅 allowZeroDelta 内部上下文放行且不改余额', async () => {
    const hook = AiCreditLedger.hooks!.beforeChange![0]!
    const user = makeUser('u-hook', 30)
    const fakeReq = { payload: mockPayload, transactionID: 'tx-hook' }

    await expect(
      hook({
        data: { user: user.id, delta: 0, reason: '非法零变动' },
        req: fakeReq as never,
        operation: 'create',
        context: {},
      } as never),
    ).rejects.toThrow(/非零整数/)

    const out = await hook({
      data: { user: user.id, delta: 0, reason: FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON },
      req: fakeReq as never,
      operation: 'create',
      context: { allowZeroDelta: true },
    } as never)
    expect(out.balanceAfter).toBe(30)
  })
})
