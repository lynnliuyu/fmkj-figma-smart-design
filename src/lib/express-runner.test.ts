import sharp from 'sharp'
import { APIError } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { applyStandardizedSheetToStoredScene } from '@/lib/floorplan-backdrop'
import type { CatalogProduct } from '@/lib/cached-data'
import type { StandardizeProjectResponse } from '@/lib/floorplan-standardize'
import {
  parseAndValidateSmartPointsVisionResult,
  PointMapSmartGenerateError,
} from '@/lib/point-map-smart-vision-core'
import {
  SMART_POINTS_TOTAL_TIMEOUT_MS,
  type runVisionSmartPointsForSheet,
} from '@/lib/point-map-smart-vision'
import { TWIN_3D_GENERATE_DEFAULT_COST } from '@/lib/twin3d-credits'
import type { GenerateTwin3dResponse } from '@/lib/twin3d-generate'
import { catalogItem } from '@/test-utils/commerce-fixtures'
import { rectPoly } from '@/test-utils/twin3d-fixtures'

const state = vi.hoisted(() => ({
  balance: 10,
  ledger: [] as { user: string; delta: number; reason: string }[],
  projects: new Map<string, Record<string, unknown>>(),
  quotes: new Map<string, Record<string, unknown>>(),
  media: new Map<string, Record<string, unknown>>(),
  seq: 0,
  currentUser: { id: 'u-owner', aiCredits: 10, status: 'active' } as Record<string, unknown> | null,
}))

type CollArgs = {
  collection: string
  id: string
  data?: Record<string, unknown>
  user?: { id?: string }
  overrideAccess?: boolean
}
const collabsOf = (doc: Record<string, unknown>) =>
  (doc.collaborators as { user: string; role: string }[] | undefined) ?? []
const storeOf = (c: string) =>
  c === 'projects'
    ? state.projects
    : c === 'quotes'
      ? state.quotes
      : c === 'media'
        ? state.media
        : null

const mockPayload = vi.hoisted(() => ({
  findByID: vi.fn(async ({ collection, id, user, overrideAccess }: CollArgs) => {
    if (collection === 'users') {
      if (id === 'u-owner') return { id, aiCredits: state.balance, status: 'active' }
      return id === 'u-reader' || id === 'u-other' ? { id, aiCredits: 50, status: 'active' } : null
    }
    const doc = storeOf(collection)?.get(id) ?? null
    if (!doc) return null
    if (collection === 'projects' && !overrideAccess) {
      const ok =
        user?.id === doc.owner || collabsOf(doc).some((c) => String(c.user) === String(user?.id))
      if (!ok) return null
    }
    return structuredClone(doc)
  }),
  find: vi.fn(async ({ collection }: { collection: string }) =>
    collection === 'quotes'
      ? { docs: [...state.quotes.values()], totalDocs: state.quotes.size }
      : { docs: [], totalDocs: 0 },
  ),
  create: vi.fn(
    async ({ collection, data }: { collection: string; data: Record<string, unknown> }) => {
      const id = `${collection}-${++state.seq}`
      if (collection === 'ai-credit-ledger') {
        const delta = Number(data.delta ?? 0)
        if (state.balance + delta < 0) throw new Error('Insufficient credits')
        state.balance += delta
        state.ledger.push({ user: String(data.user), delta, reason: String(data.reason) })
        return { id, balanceAfter: state.balance }
      }
      if (collection === 'media') {
        const doc = { id, filename: `${id}.png`, url: `/api/media/file/${id}.png`, ...data }
        state.media.set(id, doc)
        return doc
      }
      const target = storeOf(collection)
      if (!target) return { id, ...data }
      const doc =
        collection === 'projects'
          ? { id, ...data, createdAt: '2026-12-07T00:00:00.000Z' }
          : { id, ...data }
      target.set(id, doc)
      return structuredClone(doc)
    },
  ),
  update: vi.fn(async ({ collection, id, data = {}, user, overrideAccess }: CollArgs) => {
    if (collection !== 'projects') return { id, ...data }
    const prev = state.projects.get(id) ?? { id }
    if (!overrideAccess && user?.id && prev.owner && user.id !== prev.owner) {
      const match = collabsOf(prev).find((c) => String(c.user) === String(user.id))
      if (!match || match.role !== 'edit')
        throw new APIError('你对该项目仅有查看权限，无法修改', 403)
    }
    const merged = { ...prev, ...data, updatedAt: '2026-12-07T00:05:00.000Z' }
    state.projects.set(id, merged)
    return structuredClone(merged)
  }),
  delete: vi.fn(async ({ collection, id }: { collection: string; id: string }) => {
    if (collection !== 'quotes') return { id }
    const doc = state.quotes.get(id) ?? null
    state.quotes.delete(id)
    return doc
  }),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => mockPayload) }))
vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => state.currentUser) },
}))
vi.mock('@/lib/same-origin', () => ({
  rejectCrossOrigin: (req: Request) => {
    const origin = req.headers.get('origin')
    return origin && origin !== 'http://127.0.0.1:3000'
      ? Response.json({ ok: false, error: 'Cross-origin forbidden' }, { status: 403 })
      : null
  },
}))
vi.mock('@/lib/twin3d-server', () => ({
  assembleProjectTwinPayload: vi.fn(async ({ project }: { project: Record<string, unknown> }) => ({
    projectId: String(project.id),
    projectName: String(project.name || '项目'),
    shell: project.twin3d,
    points: [],
    areas: [],
  })),
}))

import { POST as postCreateRun } from '@/app/api/express/runs/route'
import {
  GET as getRunRoute,
  POST as postContinueRun,
} from '@/app/api/express/runs/[projectId]/route'
import {
  continueExpressRun,
  createAndRunExpressPlan,
  getExpressRunByProject,
  type ExpressRunnerDeps,
  type ExpressRunResponse,
  type StartExpressRunInput,
} from '@/lib/express-runner'

const OWNER = { id: 'u-owner' } as never
const ORIGIN = 'http://127.0.0.1:3000'
const STD_COST = 2
const TWIN_COST = TWIN_3D_GENERATE_DEFAULT_COST
const STD_URL = '/api/media/file/std-floor.png'
const AQARA = { id: 'b1', name: 'Aqara', slug: 'aqara', logo: null }
const TP = { id: 'b2', name: 'TP', slug: 'tp', logo: null }
const STEPS_2D = { standardize: 'completed', pointsAndQuote: 'completed', twin3d: 'skipped' }

const SAMPLE_CATALOG: CatalogProduct[] = [
  catalogItem('cat-sw-2', 'Aqara D1 双键智能开关', 'AQ-SW-2', 199, {
    shortName: 'D1 双开',
    marketPrice: 179,
    unit: '个',
    stock: 99,
    platforms: ['Aqara Home', '米家'],
    hasJdLink: true,
    brand: AQARA,
  }),
  catalogItem('cat-gw', 'Aqara M3 中枢网关', 'AQ-GW-M3', 599, {
    shortName: 'M3 网关',
    unit: '台',
    stock: 20,
    platforms: ['Aqara Home', 'Matter'],
    deviceType: 'gateway',
    brand: AQARA,
  }),
  catalogItem('cat-ap', '吸顶 AP 面板', 'NET-AP-1', 399, {
    shortName: '吸顶 AP',
    marketPrice: 369,
    unit: '个',
    stock: 50,
    platforms: ['通用'],
    deviceType: 'ap-node',
    hasJdLink: true,
    brand: TP,
  }),
]

let pngBuffer: Buffer
async function makePngBuffer() {
  if (pngBuffer) return pngBuffer
  const inner = await sharp({
    create: { width: 200, height: 150, channels: 3, background: '#222222' },
  })
    .png()
    .toBuffer()
  pngBuffer = await sharp({
    create: { width: 400, height: 300, channels: 3, background: '#f5f5f5' },
  })
    .composite([{ input: inner, left: 100, top: 75 }])
    .png()
    .toBuffer()
  return pngBuffer
}

const STD_META = {
  model: 'gpt-image-2.5-flare',
  durationMs: 200,
  mediaId: 'm-std-1',
  url: STD_URL,
  width: 1600,
  height: 1200,
  originalMediaId: null,
  standardizedImageUrl: STD_URL,
  standardizedMediaId: 'm-std-1',
  activeBackdrop: 'standardized' as const,
  revision: 'rev-1',
  savedAt: '2026-12-07T00:01:00.000Z',
}

function makeStandardizeSuccess(chargeCost = STD_COST) {
  return vi.fn(
    async ({ projectId }: { projectId: string }): Promise<StandardizeProjectResponse> => {
      const project = state.projects.get(projectId)!
      const firstEl = (
        project.pointMap as { elements: { id: string; customData?: Record<string, unknown> }[] }
      ).elements[0]
      const sheetId = String(firstEl?.customData?.sheetId ?? firstEl?.id)
      const originalImageUrl = String(
        firstEl?.customData?.originalImageUrl ?? '/api/media/file/raw.png',
      )
      state.balance -= chargeCost
      state.ledger.push({ user: 'u-owner', delta: -chargeCost, reason: '户型图规范复刻' })
      const applied = applyStandardizedSheetToStoredScene({
        stored: project.pointMap,
        sheetId,
        standardizedUrl: STD_URL,
        standardizedMediaId: 'm-std-1',
        originalImageUrl,
        originalMediaId: null,
      })!
      state.projects.set(projectId, { ...project, pointMap: applied.pointMap })
      return {
        status: 200,
        body: {
          ok: true,
          charged: chargeCost,
          balanceAfter: state.balance,
          sheetId,
          fileId: applied.fileId,
          originalImageUrl,
          ...STD_META,
        },
      }
    },
  )
}

const VISION_JSON = JSON.stringify({
  rooms: [
    { id: 'r-living', name: '客厅', areaType: 'living', poly: rectPoly(0.12, 0.14, 0.58, 0.72) },
    { id: 'r-master', name: '主卧', areaType: 'bedroom', poly: rectPoly(0.62, 0.14, 0.9, 0.72) },
  ],
  placements: [
    ['r-living', '客厅', 'gateway', 0.24, 0.24],
    ['r-living', '客厅', 'ap-node', 0.36, 0.42],
    ['r-living', '客厅', 'switch-2', 0.18, 0.56],
    ['r-living', '客厅', 'downlight', 0.44, 0.32],
    ['r-master', '主卧', 'switch-2', 0.68, 0.42],
    ['r-master', '主卧', 'curtain-track', 0.86, 0.42],
  ].map(([roomId, room, deviceType, x, y]) => ({ roomId, room, deviceType, x, y })),
})

function makeVisionPointsSuccess(): typeof runVisionSmartPointsForSheet {
  return vi.fn(async (opts) => ({
    plan: parseAndValidateSmartPointsVisionResult(VISION_JSON, {
      sheetX: opts.sheet.sheetObj.x,
      sheetY: opts.sheet.sheetObj.y,
      sheetWidth: opts.sheet.sheetObj.w,
      sheetHeight: opts.sheet.sheetObj.h,
      includeLighting: opts.includeLighting,
      existingAreas: [],
      filterDeviceType: opts.filterDeviceType,
    }),
    modelId: 'gemini-4-neon',
    durationMs: 320,
  })) as typeof runVisionSmartPointsForSheet
}

function makeTwin3dSuccess(chargeCost = TWIN_COST) {
  return vi.fn(async ({ projectId }: { projectId: string }): Promise<GenerateTwin3dResponse> => {
    const project = state.projects.get(projectId)!
    state.balance -= chargeCost
    state.ledger.push({ user: 'u-owner', delta: -chargeCost, reason: '生成 3D 空间' })
    const shell = { walls: [{ id: 'W1' }], rooms: [{ id: 'R1' }], openings: [], furniture: [] }
    state.projects.set(projectId, { ...project, twin3d: shell })
    return {
      status: 200,
      body: {
        ok: true,
        charged: chargeCost,
        balanceAfter: state.balance,
        modelId: 'gemini-3d',
        durationMs: 300,
        shell: shell as never,
        project: {
          projectId,
          projectName: String(project.name),
          shell,
          points: [],
          areas: [],
        } as never,
      },
    }
  })
}

const makeRefundedFail = (cost: number, status: number, reason: string, error: string) =>
  vi.fn(async () => {
    state.ledger.push({ user: 'u-owner', delta: -cost, reason })
    state.ledger.push({ user: 'u-owner', delta: cost, reason: `失败退款 · ${reason}` })
    return { status, body: { ok: false as const, error, refunded: true, refundedCredits: cost } }
  })

async function runPlan(
  over: Partial<Omit<StartExpressRunInput, 'deps'>> & { deps?: ExpressRunnerDeps } = {},
) {
  const { deps, ...rest } = over
  return createAndRunExpressPlan({
    user: OWNER,
    role: 'owner',
    preset: 'light',
    include3d: false,
    image: { kind: 'buffer', buffer: await makePngBuffer(), mimeType: 'image/png' },
    deps: {
      standardize: makeStandardizeSuccess(),
      generateVisionPoints: makeVisionPointsSuccess(),
      getCatalog: async () => SAMPLE_CATALOG,
      ...deps,
    },
    ...rest,
  })
}

const getRun = (projectId: string, user: never = OWNER) =>
  getExpressRunByProject({ projectId, user, deps: { getCatalog: async () => SAMPLE_CATALOG } })

const runContinue = (
  projectId: string,
  action: 'retry' | 'generate3d',
  deps: ExpressRunnerDeps = {},
) =>
  continueExpressRun({
    projectId,
    user: OWNER,
    action,
    deps: { getCatalog: async () => SAMPLE_CATALOG, ...deps },
  })

const postReq = (pathname: string, body: unknown, origin?: string) =>
  new Request(`${ORIGIN}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
    body: JSON.stringify(body),
  })
const paramsOf = (projectId: string) => ({ params: Promise.resolve({ projectId }) })
const getApi = (projectId: string) =>
  getRunRoute(new Request(`${ORIGIN}/api/express/runs/${projectId}`), paramsOf(projectId))
const postContinueApi = (projectId: string, body: unknown, origin = ORIGIN) =>
  postContinueRun(postReq(`/api/express/runs/${projectId}`, body, origin), paramsOf(projectId))

function expectRunFail(res: ExpressRunResponse, status: number, runPatch: Record<string, unknown>) {
  expect(res.status).toBe(status)
  expect(res.body.ok).toBe(false)
  if (!res.body.ok) expect(res.body.snapshot?.run).toMatchObject(runPatch)
}

function expectStep2RolledBack(res: ExpressRunResponse) {
  expectRunFail(res, 502, { failedStep: 'pointsAndQuote', refundedCredits: STD_COST })
  if (!res.body.ok)
    expect(res.body.snapshot?.floorplan).toMatchObject({ areaCount: 0, pointCount: 0 })
  expect(state.balance).toBe(20)
  expect(state.ledger.map((e) => e.delta)).toEqual([-STD_COST, STD_COST])
}

async function run280sTimeoutCase(extraDeps: ExpressRunnerDeps = {}) {
  state.balance = 20
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  try {
    let onStart!: () => void
    const started = new Promise<void>((r) => {
      onStart = r
    })
    const baseVision = makeVisionPointsSuccess()
    const slowVision = vi.fn(async (opts) => {
      onStart()
      await new Promise((r) => setTimeout(r, SMART_POINTS_TOTAL_TIMEOUT_MS - 1))
      return baseVision(opts)
    }) as typeof runVisionSmartPointsForSheet
    const pending = runPlan({ deps: { generateVisionPoints: slowVision, ...extraDeps } })
    await started
    await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS - 1)
    await vi.advanceTimersByTimeAsync(2)
    return await pending
  } finally {
    vi.useRealTimers()
  }
}

beforeEach(() => {
  state.balance = 10
  state.ledger = []
  state.projects.clear()
  state.quotes.clear()
  state.media.clear()
  state.seq = 0
  state.currentUser = { id: 'u-owner', aiCredits: 10, status: 'active' }
  vi.clearAllMocks()
})

describe('express-runner pipeline, option-A credits, failure refunds & API permissions', () => {
  it('余额不足（2D 缺 2 积分 / 2D+3D 缺 32 积分）前置拦截返回 402，0 扣费且不建项目', async () => {
    const stdSpy = makeStandardizeSuccess()
    for (const [bal, opts] of [
      [1, {}],
      [10, { preset: 'full' as const, include3d: true }],
    ] as const) {
      state.balance = bal
      const res = await runPlan({ ...opts, deps: { standardize: stdSpy } })
      expect(res.status).toBe(402)
      expect(res.body.ok).toBe(false)
      expect(state.balance).toBe(bal)
      expect(state.projects.size).toBe(0)
      expect(stdSpy).not.toHaveBeenCalled()
    }
  })

  it('新用户 10 积分跑通「规范复刻→AI布点→业主报价」(只扣 2 积分，不生 3D)，刷新可查询且支持后续补生 3D', async () => {
    const stdSpy = makeStandardizeSuccess()
    const twinSpy = makeTwin3dSuccess()
    const res = await runPlan({
      subsystems: ['wifi', 'switch', 'gateway'],
      needAnswers: {
        house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 110, stage: 'rough' },
        ecosystem: { primary: 'aqara' },
      },
      deps: { standardize: stdSpy, generateTwin3d: twinSpy },
    })

    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.ok).toBe(true)
    if (!res.body.ok) return
    const { snapshot } = res.body
    expect(snapshot.run).toMatchObject({ status: 'completed', steps: STEPS_2D })
    expect(snapshot.floorplan).toMatchObject({
      isStandardized: true,
      standardizedImageUrl: STD_URL,
    })
    expect(snapshot.floorplan.countsBySubsystem.wifi).toBeGreaterThan(0)
    expect(snapshot.floorplan.countsBySubsystem.lighting).toBe(0)
    expect(snapshot.quote).toMatchObject({ role: 'owner', pricingStatus: 'priced' })
    expect(
      snapshot.quote?.items.some((i) => i.hasJdLink && i.jdRedirectPath === '/go/p/cat-sw-2'),
    ).toBe(true)
    expect(snapshot.twin3d).toBeNull()
    expect(state.balance).toBe(8)
    expect(stdSpy).toHaveBeenCalledTimes(1)
    expect(twinSpy).not.toHaveBeenCalled()

    const reloaded = await getRun(snapshot.projectId)
    expect(reloaded.status).toBe(200)
    if (reloaded.body.ok) {
      expect(reloaded.body.snapshot.quote?.id).toBe(snapshot.quote?.id)
      expect(reloaded.body.snapshot.floorplan.isStandardized).toBe(true)
    }
    expect((await getRun(snapshot.projectId, { id: 'u-other' } as never)).status).toBe(404)

    expect(
      (await runContinue(snapshot.projectId, 'generate3d', { generateTwin3d: twinSpy })).status,
    ).toBe(402)
    expect(state.balance).toBe(8)

    state.balance = 100
    const add3d = await runContinue(snapshot.projectId, 'generate3d', { generateTwin3d: twinSpy })
    expect(add3d.status).toBe(200)
    expect(add3d.body.ok).toBe(true)
    expect(twinSpy).toHaveBeenCalledTimes(1)
    expect(state.balance).toBe(100 - TWIN_COST)
  })

  it('集成商勾选 include3d=true 串联 3 步全流程（总扣 32 积分），报价单价严格为 null/待定价且无购物链接', async () => {
    state.balance = 200
    const res = await runPlan({
      role: 'integrator',
      preset: 'full',
      include3d: true,
      deps: { generateTwin3d: makeTwin3dSuccess() },
    })

    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.ok).toBe(true)
    if (!res.body.ok) return
    const { snapshot } = res.body
    expect(snapshot.run?.steps).toEqual({ ...STEPS_2D, twin3d: 'completed' })
    expect(snapshot.twin3d).not.toBeNull()
    expect(snapshot.quote).toMatchObject({
      role: 'integrator',
      pricingStatus: 'unpriced',
      total: null,
      totalLabel: '待定价',
    })
    expect(snapshot.quote?.items.every((i) => i.unitPrice === null && !i.hasJdLink)).toBe(true)
    expect(state.balance).toBe(200 - STD_COST - TWIN_COST)
  })

  it('Step 1 失败不进入 Step 2/3；Step 2 失败自动退还 2 积分；Step 3 失败退还 30 积分并支持断点重试 3D', async () => {
    state.balance = 200
    const twinSpy = makeTwin3dSuccess()

    const failStd = makeRefundedFail(
      STD_COST,
      502,
      '户型图规范复刻',
      '复刻模型超时（已全额退还 2 积分）',
    )
    const r1 = await runPlan({
      include3d: true,
      deps: { standardize: failStd, generateTwin3d: twinSpy },
    })
    expectRunFail(r1, 502, {
      failedStep: 'standardize',
      retryable: true,
      chargedCredits: STD_COST,
      refundedCredits: STD_COST,
    })
    expect(state.quotes.size).toBe(0)
    expect(twinSpy).not.toHaveBeenCalled()

    const r2 = await runPlan({
      include3d: true,
      deps: {
        generateTwin3d: twinSpy,
        getCatalog: vi.fn(async () => {
          throw new Error('目录服务暂不可用')
        }),
      },
    })
    expectRunFail(r2, 500, {
      failedStep: 'pointsAndQuote',
      retryable: true,
      refundedCredits: STD_COST,
    })
    expect(state.balance).toBe(200)
    expect(state.ledger.at(-1)?.delta).toBe(STD_COST)

    const failTwin = makeRefundedFail(
      TWIN_COST,
      503,
      '生成 3D 空间',
      `3D 视觉模型忙（已全额退还 ${TWIN_COST} 积分）`,
    )
    const r3 = await runPlan({ include3d: true, deps: { generateTwin3d: failTwin } })
    expectRunFail(r3, 503, {
      status: 'partial_failed',
      failedStep: 'twin3d',
      retryable: true,
      chargedCredits: STD_COST + TWIN_COST,
      refundedCredits: TWIN_COST,
    })
    expect(state.balance).toBe(198)
    if (!r3.body.ok) {
      const snap = r3.body.snapshot!
      expect(snap.quote).not.toBeNull()
      const retried = await runContinue(snap.projectId, 'retry', { generateTwin3d: twinSpy })
      expect(retried.status).toBe(200)
      expect(retried.body.ok).toBe(true)
      expect(state.balance).toBe(198 - TWIN_COST)
      if (retried.body.ok) {
        expect(retried.body.snapshot.run).toMatchObject({
          chargedCredits: STD_COST + TWIN_COST * 2,
          refundedCredits: TWIN_COST,
        })
      }
    }
  })

  it('HTTP 路由门禁：未登录 401、跨站 Origin 403、越权查询 404', async () => {
    state.currentUser = null
    expect((await postCreateRun(postReq('/api/express/runs', { role: 'owner' }))).status).toBe(401)
    expect((await getApi('p1')).status).toBe(401)

    state.currentUser = { id: 'u-owner', aiCredits: 10, status: 'active' }
    expect(
      (await postCreateRun(postReq('/api/express/runs', { role: 'owner' }, 'https://evil.example')))
        .status,
    ).toBe(403)
    expect((await postContinueApi('p1', { action: 'unknown' })).status).toBe(400)
  })

  it('F1 只读协作者可 GET 查看结果，但 POST retry / generate3d 必须返回 403 且 0 改动 0 扣费', async () => {
    state.balance = 100
    const twinSpy = makeTwin3dSuccess()
    const created = await runPlan({ deps: { generateTwin3d: twinSpy } })
    expect(created.status).toBe(200)
    if (!created.body.ok) return
    const { projectId } = created.body.snapshot
    state.projects.set(projectId, {
      ...state.projects.get(projectId)!,
      collaborators: [{ user: 'u-reader', role: 'read' }],
    })

    const ledgerCountBefore = state.ledger.length
    state.currentUser = { id: 'u-reader', aiCredits: 50, status: 'active' }
    expect((await getApi(projectId)).status).toBe(200)

    for (const action of ['retry', 'generate3d'] as const) {
      const res = await postContinueApi(projectId, { action })
      expect(res.status).toBe(403)
      const json = (await res.json()) as { ok: boolean; error: string }
      expect(json.ok).toBe(false)
      expect(json.error).toContain('查看权限')
    }
    expect(state.ledger).toHaveLength(ledgerCountBefore)
    expect(twinSpy).not.toHaveBeenCalled()
  })

  it('F2 幂等与 retry 边界：2D-only 已完成项目点 retry 不得补生 3D；已完成 3D 项目再点 retry/generate3d 均短路返回 409 且 0 扣费', async () => {
    state.balance = 300
    const twinSpy = makeTwin3dSuccess()
    const res2d = await runPlan({ deps: { generateTwin3d: twinSpy } })
    expect(res2d.status).toBe(200)
    if (!res2d.body.ok) return
    const { projectId } = res2d.body.snapshot
    expect(state.balance).toBe(298)

    const retryOn2dDone = await runContinue(projectId, 'retry', { generateTwin3d: twinSpy })
    expect(retryOn2dDone.status).toBe(409)
    expect(retryOn2dDone.body.ok).toBe(false)
    if (!retryOn2dDone.body.ok) {
      expect(retryOn2dDone.body.code).toBe('NO_FAILED_STEP')
      expect(retryOn2dDone.body.snapshot?.run?.steps.twin3d).toBe('skipped')
      expect(retryOn2dDone.body.snapshot?.twin3d).toBeNull()
    }
    expect(state.balance).toBe(298)
    expect(twinSpy).not.toHaveBeenCalled()

    expect((await runContinue(projectId, 'generate3d', { generateTwin3d: twinSpy })).status).toBe(
      200,
    )
    expect(state.balance).toBe(298 - TWIN_COST)
    expect(twinSpy).toHaveBeenCalledTimes(1)

    expect((await runContinue(projectId, 'retry', { generateTwin3d: twinSpy })).status).toBe(409)
    expect(state.balance).toBe(298 - TWIN_COST)

    const gen3dAgain = await runContinue(projectId, 'generate3d', { generateTwin3d: twinSpy })
    expect(gen3dAgain.status).toBe(409)
    if (!gen3dAgain.body.ok) expect(gen3dAgain.body.code).toBe('TWIN3D_ALREADY_COMPLETED')
    expect(state.balance).toBe(298 - TWIN_COST)
    expect(twinSpy).toHaveBeenCalledTimes(1)
  })

  it('F3 同用户并发只执行一次（409 拒绝并发、0 建冗余项目）且 429 预扣前失败绝不记幻影退款', async () => {
    state.balance = 300
    const twinSpy = makeTwin3dSuccess()
    let releaseStd!: () => void
    const gateStd = new Promise<void>((r) => {
      releaseStd = r
    })
    const slowStd = vi.fn(async ({ projectId }: { projectId: string }) => {
      await gateStd
      return makeStandardizeSuccess()({ projectId } as never)
    })

    const reqA = runPlan({
      include3d: true,
      deps: { standardize: slowStd, generateTwin3d: twinSpy },
    })
    const reqB = runPlan({
      include3d: true,
      deps: { standardize: slowStd, generateTwin3d: twinSpy },
    })
    await new Promise((r) => setTimeout(r, 20))
    releaseStd()
    const [resA, resB] = await Promise.all([reqA, reqB])
    expect(resA.status).toBe(200)
    expect(resB.status).toBe(409)
    expect(state.projects.size).toBe(1)
    expect(state.balance).toBe(300 - STD_COST - TWIN_COST)
    expect(state.ledger.map((e) => e.delta)).toEqual([-STD_COST, -TWIN_COST])

    const reject429Twin = vi.fn(async () => ({
      status: 429,
      body: {
        ok: false as const,
        code: 'USER_GENERATION_IN_PROGRESS',
        error: '你有其他 3D 空间正在生成中，请稍后再试',
      },
    }))
    const res429 = await runPlan({ include3d: true, deps: { generateTwin3d: reject429Twin } })
    expectRunFail(res429, 429, { chargedCredits: STD_COST, refundedCredits: 0 })
    expect(state.balance).toBe(300 - STD_COST - TWIN_COST - STD_COST)
    if (!res429.body.ok) expect(res429.body.snapshot?.credits.refundedCredits).toBe(0)
  })

  it('Step 2 视觉布点失败时严禁回退假 7 房模板，必须明确脱敏报错并全额退还 Step 1 积分', async () => {
    state.balance = 20
    const failVision = vi.fn(async () => {
      throw new PointMapSmartGenerateError('sk-CANARY-SHOULD-NOT-LEAK', 502, 'VISION_FAILED')
    })
    const res = await runPlan({ deps: { generateVisionPoints: failVision as never } })
    expectStep2RolledBack(res)
    if (!res.body.ok) {
      expect(res.body.error).not.toContain('sk-CANARY')
      expect(res.body.error).toContain('AI 视觉智能布点服务暂时不可用')
    }
  })

  it('Step 2 视觉回包耗时 279,999 ms + 后续查目录等待 2 ms（280,001 ms）必须中止落库并单次退还 Step 1 积分', async () => {
    const res = await run280sTimeoutCase({
      getCatalog: vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 2))
        return SAMPLE_CATALOG
      }),
    })
    expect(state.quotes.size).toBe(0)
    expectStep2RolledBack(res)
  })

  it('Step 2 创建报价草稿期间跨过 280s（前剩 1ms、建报价耗时 2ms）必须返回 502、报价表 0 残留草稿、原项目不变且单次退款', async () => {
    const origCreate = mockPayload.create.getMockImplementation()!
    mockPayload.create.mockImplementation(async (args) => {
      if (args.collection === 'quotes') await new Promise((r) => setTimeout(r, 2))
      return origCreate(args)
    })
    try {
      const res = await run280sTimeoutCase()
      expect(state.quotes.size).toBe(0)
      expectStep2RolledBack(res)
      if (!res.body.ok) {
        const snap = res.body.snapshot!
        expect(snap.quote).toBeNull()
        expect(snap.run?.quoteId).toBeNull()
        expect(state.projects.get(snap.projectId)?.finalQuote).toBeUndefined()
      }
    } finally {
      mockPayload.create.mockImplementation(origCreate)
    }
  })
})
