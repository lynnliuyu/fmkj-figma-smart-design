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

const state = vi.hoisted(() => ({
  balance: 10,
  ledger: [] as { user: string; delta: number; reason: string }[],
  projects: new Map<string, Record<string, unknown>>(),
  quotes: new Map<string, Record<string, unknown>>(),
  media: new Map<string, Record<string, unknown>>(),
  seq: 0,
  currentUser: { id: 'u-owner', aiCredits: 10, status: 'active' } as Record<string, unknown> | null,
}))

const mockPayload = vi.hoisted(() => ({
  findByID: vi.fn(
    async ({
      collection,
      id,
      user,
      overrideAccess,
    }: {
      collection: string
      id: string
      user?: { id?: string }
      overrideAccess?: boolean
    }) => {
      if (collection === 'users') {
        if (id === 'u-owner') return { id: 'u-owner', aiCredits: state.balance, status: 'active' }
        if (id === 'u-reader') return { id: 'u-reader', aiCredits: 50, status: 'active' }
        if (id === 'u-other') return { id: 'u-other', aiCredits: 50, status: 'active' }
        return null
      }
      if (collection === 'projects') {
        const doc = state.projects.get(id) ?? null
        if (!doc) return null
        if (!overrideAccess) {
          const collabs = (doc.collaborators as { user: string; role: string }[] | undefined) ?? []
          const isMember =
            user?.id === doc.owner || collabs.some((c) => String(c.user) === String(user?.id))
          if (!isMember) return null
        }
        return structuredClone(doc)
      }
      if (collection === 'quotes') {
        const doc = state.quotes.get(id) ?? null
        return doc ? structuredClone(doc) : null
      }
      if (collection === 'media') {
        const doc = state.media.get(id) ?? null
        return doc ? structuredClone(doc) : null
      }
      return null
    },
  ),
  find: vi.fn(async ({ collection }: { collection: string }) => {
    if (collection === 'quotes') {
      return { docs: [...state.quotes.values()], totalDocs: state.quotes.size }
    }
    return { docs: [], totalDocs: 0 }
  }),
  create: vi.fn(
    async ({ collection, data }: { collection: string; data: Record<string, unknown> }) => {
      const id = `${collection}-${++state.seq}`
      if (collection === 'ai-credit-ledger') {
        const delta = Number(data.delta ?? 0)
        if (state.balance + delta < 0) {
          throw new Error('Insufficient credits')
        }
        state.balance += delta
        state.ledger.push({
          user: String(data.user),
          delta,
          reason: String(data.reason),
        })
        return { id, balanceAfter: state.balance }
      }
      if (collection === 'media') {
        const doc = {
          id,
          filename: `${id}.png`,
          url: `/api/media/file/${id}.png`,
          ...data,
        }
        state.media.set(id, doc)
        return doc
      }
      if (collection === 'projects') {
        const doc = { id, ...data, createdAt: '2026-12-07T00:00:00.000Z' }
        state.projects.set(id, doc)
        return structuredClone(doc)
      }
      if (collection === 'quotes') {
        const doc = { id, ...data }
        state.quotes.set(id, doc)
        return structuredClone(doc)
      }
      return { id, ...data }
    },
  ),
  update: vi.fn(
    async ({
      collection,
      id,
      data,
      user,
      overrideAccess,
    }: {
      collection: string
      id: string
      data: Record<string, unknown>
      user?: { id?: string }
      overrideAccess?: boolean
    }) => {
      if (collection === 'projects') {
        const prev = state.projects.get(id) ?? { id }
        if (!overrideAccess && user?.id && prev.owner && user.id !== prev.owner) {
          const collabs = (prev.collaborators as { user: string; role: string }[] | undefined) ?? []
          const match = collabs.find((c) => String(c.user) === String(user.id))
          if (!match || match.role !== 'edit') {
            throw new APIError('你对该项目仅有查看权限，无法修改', 403)
          }
        }
        const merged = { ...prev, ...data, updatedAt: '2026-12-07T00:05:00.000Z' }
        state.projects.set(id, merged)
        return structuredClone(merged)
      }
      return { id, ...data }
    },
  ),
  delete: vi.fn(async ({ collection, id }: { collection: string; id: string }) => {
    if (collection === 'quotes') {
      const doc = state.quotes.get(id) ?? null
      state.quotes.delete(id)
      return doc
    }
    return { id }
  }),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => mockPayload),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: vi.fn(async () => state.currentUser),
  },
}))

vi.mock('@/lib/same-origin', () => ({
  rejectCrossOrigin: (req: Request) => {
    const origin = req.headers.get('origin')
    if (origin && origin !== 'http://127.0.0.1:3000') {
      return Response.json({ ok: false, error: 'Cross-origin forbidden' }, { status: 403 })
    }
    return null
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
} from '@/lib/express-runner'

const SAMPLE_CATALOG: CatalogProduct[] = [
  {
    id: 'cat-sw-2',
    name: 'Aqara D1 双键智能开关',
    shortName: 'D1 双开',
    sku: 'AQ-SW-2',
    price: 199,
    marketPrice: 179,
    priceCheckedAt: null,
    unit: '个',
    stock: 99,
    description: null,
    platforms: ['Aqara Home', '米家'],
    status: 'active',
    deviceType: 'switch-2',
    jdPriceSyncedAt: null,
    hasJdLink: true,
    tags: [],
    updatedAt: '2026-12-07T00:00:00.000Z',
    brand: { id: 'b1', name: 'Aqara', slug: 'aqara', logo: null },
    category: null,
    image: null,
  },
  {
    id: 'cat-gw',
    name: 'Aqara M3 中枢网关',
    shortName: 'M3 网关',
    sku: 'AQ-GW-M3',
    price: 599,
    marketPrice: null,
    priceCheckedAt: null,
    unit: '台',
    stock: 20,
    description: null,
    platforms: ['Aqara Home', 'Matter'],
    status: 'active',
    deviceType: 'gateway',
    jdPriceSyncedAt: null,
    hasJdLink: false,
    tags: [],
    updatedAt: '2026-12-07T00:00:00.000Z',
    brand: { id: 'b1', name: 'Aqara', slug: 'aqara', logo: null },
    category: null,
    image: null,
  },
  {
    id: 'cat-ap',
    name: '吸顶 AP 面板',
    shortName: '吸顶 AP',
    sku: 'NET-AP-1',
    price: 399,
    marketPrice: 369,
    priceCheckedAt: null,
    unit: '个',
    stock: 50,
    description: null,
    platforms: ['通用'],
    status: 'active',
    deviceType: 'ap-node',
    jdPriceSyncedAt: null,
    hasJdLink: true,
    tags: [],
    updatedAt: '2026-12-07T00:00:00.000Z',
    brand: { id: 'b2', name: 'TP', slug: 'tp', logo: null },
    category: null,
    image: null,
  },
]

let pngBuffer: Buffer

async function makePngBuffer() {
  if (pngBuffer) return pngBuffer
  pngBuffer = await sharp({
    create: { width: 400, height: 300, channels: 3, background: '#f5f5f5' },
  })
    .composite([
      {
        input: await sharp({
          create: { width: 200, height: 150, channels: 3, background: '#222222' },
        })
          .png()
          .toBuffer(),
        left: 100,
        top: 75,
      },
    ])
    .png()
    .toBuffer()
  return pngBuffer
}

function makeStandardizeSuccess(chargeCost = 2) {
  return vi.fn(
    async ({ projectId }: { projectId: string }): Promise<StandardizeProjectResponse> => {
      const project = state.projects.get(projectId)!
      const scene = project.pointMap as {
        elements: { id: string; customData?: Record<string, unknown> }[]
      }
      const sheetId = String(scene.elements[0]?.customData?.sheetId ?? scene.elements[0]?.id)
      const origUrl = String(
        scene.elements[0]?.customData?.originalImageUrl ?? '/api/media/file/raw.png',
      )
      state.balance -= chargeCost
      state.ledger.push({ user: 'u-owner', delta: -chargeCost, reason: '户型图规范复刻' })
      const applied = applyStandardizedSheetToStoredScene({
        stored: project.pointMap,
        sheetId,
        standardizedUrl: '/api/media/file/std-floor.png',
        standardizedMediaId: 'm-std-1',
        originalImageUrl: origUrl,
        originalMediaId: null,
      })!
      state.projects.set(projectId, { ...project, pointMap: applied.pointMap })
      return {
        status: 200,
        body: {
          ok: true,
          charged: chargeCost,
          balanceAfter: state.balance,
          model: 'gpt-image-2.5-flare',
          durationMs: 200,
          sheetId,
          fileId: applied.fileId,
          mediaId: 'm-std-1',
          url: '/api/media/file/std-floor.png',
          width: 1600,
          height: 1200,
          originalImageUrl: origUrl,
          originalMediaId: null,
          standardizedImageUrl: '/api/media/file/std-floor.png',
          standardizedMediaId: 'm-std-1',
          activeBackdrop: 'standardized',
          revision: 'rev-1',
          savedAt: '2026-12-07T00:01:00.000Z',
        },
      }
    },
  )
}

function makeVisionPointsSuccess(): typeof runVisionSmartPointsForSheet {
  return vi.fn(async (opts) => {
    const rawJson = JSON.stringify({
      rooms: [
        {
          id: 'r-living',
          name: '客厅',
          areaType: 'living',
          poly: [
            [0.12, 0.14],
            [0.58, 0.14],
            [0.58, 0.72],
            [0.12, 0.72],
          ],
        },
        {
          id: 'r-master',
          name: '主卧',
          areaType: 'bedroom',
          poly: [
            [0.62, 0.14],
            [0.9, 0.14],
            [0.9, 0.72],
            [0.62, 0.72],
          ],
        },
      ],
      placements: [
        { roomId: 'r-living', room: '客厅', deviceType: 'gateway', x: 0.24, y: 0.24 },
        { roomId: 'r-living', room: '客厅', deviceType: 'ap-node', x: 0.36, y: 0.42 },
        { roomId: 'r-living', room: '客厅', deviceType: 'switch-2', x: 0.18, y: 0.56 },
        { roomId: 'r-living', room: '客厅', deviceType: 'downlight', x: 0.44, y: 0.32 },
        { roomId: 'r-master', room: '主卧', deviceType: 'switch-2', x: 0.68, y: 0.42 },
        { roomId: 'r-master', room: '主卧', deviceType: 'curtain-track', x: 0.86, y: 0.42 },
      ],
    })
    const plan = parseAndValidateSmartPointsVisionResult(rawJson, {
      sheetX: opts.sheet.sheetObj.x,
      sheetY: opts.sheet.sheetObj.y,
      sheetWidth: opts.sheet.sheetObj.w,
      sheetHeight: opts.sheet.sheetObj.h,
      includeLighting: opts.includeLighting,
      existingAreas: [],
      filterDeviceType: opts.filterDeviceType,
    })
    return { plan, modelId: 'gemini-4-neon', durationMs: 320 }
  }) as typeof runVisionSmartPointsForSheet
}

function makeTwin3dSuccess(chargeCost = TWIN_3D_GENERATE_DEFAULT_COST) {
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
    const buffer = await makePngBuffer()
    const stdSpy = makeStandardizeSuccess()

    state.balance = 1
    const resLow2d = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: false,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: { standardize: stdSpy },
    })
    expect(resLow2d.status).toBe(402)
    expect(resLow2d.body.ok).toBe(false)
    expect(state.balance).toBe(1)
    expect(state.projects.size).toBe(0)
    expect(stdSpy).not.toHaveBeenCalled()

    state.balance = 10
    const resLow3d = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'full',
      include3d: true,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: { standardize: stdSpy },
    })
    expect(resLow3d.status).toBe(402)
    expect(state.balance).toBe(10)
    expect(state.projects.size).toBe(0)
    expect(stdSpy).not.toHaveBeenCalled()
  })

  it('新用户 10 积分跑通「规范复刻→AI布点→业主报价」(只扣 2 积分，不生 3D)，刷新可查询且支持后续补生 3D', async () => {
    const buffer = await makePngBuffer()
    const stdSpy = makeStandardizeSuccess(2)
    const twinSpy = makeTwin3dSuccess(TWIN_3D_GENERATE_DEFAULT_COST)

    const res = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      subsystems: ['wifi', 'switch', 'gateway'],
      include3d: false,
      needAnswers: {
        house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 110, stage: 'rough' },
        ecosystem: { primary: 'aqara' },
      },
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: stdSpy,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: twinSpy,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })

    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.ok).toBe(true)
    if (!res.body.ok) return
    const { snapshot } = res.body
    expect(snapshot.run?.status).toBe('completed')
    expect(snapshot.run?.steps).toEqual({
      standardize: 'completed',
      pointsAndQuote: 'completed',
      twin3d: 'skipped',
    })
    expect(snapshot.floorplan.isStandardized).toBe(true)
    expect(snapshot.floorplan.standardizedImageUrl).toBe('/api/media/file/std-floor.png')
    expect(snapshot.floorplan.countsBySubsystem.wifi).toBeGreaterThan(0)
    expect(snapshot.floorplan.countsBySubsystem.lighting).toBe(0)
    expect(snapshot.quote?.role).toBe('owner')
    expect(snapshot.quote?.pricingStatus).toBe('priced')
    expect(
      snapshot.quote?.items.some((i) => i.hasJdLink && i.jdRedirectPath === '/go/p/cat-sw-2'),
    ).toBe(true)
    expect(snapshot.twin3d).toBeNull()
    expect(state.balance).toBe(8)
    expect(stdSpy).toHaveBeenCalledTimes(1)
    expect(twinSpy).not.toHaveBeenCalled()

    // 刷新页面重新查询 GET：持久化结果完整可读；跨账号查询被拒绝 (404)
    const reloaded = await getExpressRunByProject({
      projectId: snapshot.projectId,
      user: { id: 'u-owner' } as never,
      deps: { getCatalog: async () => SAMPLE_CATALOG },
    })
    expect(reloaded.status).toBe(200)
    if (reloaded.body.ok) {
      expect(reloaded.body.snapshot.quote?.id).toBe(snapshot.quote?.id)
      expect(reloaded.body.snapshot.floorplan.isStandardized).toBe(true)
    }

    const deniedOther = await getExpressRunByProject({
      projectId: snapshot.projectId,
      user: { id: 'u-other' } as never,
      deps: { getCatalog: async () => SAMPLE_CATALOG },
    })
    expect(deniedOther.status).toBe(404)

    // 结果页一键补生 3D（余额不够 30 时先拦截 0 扣费；充值到 100 后成功补生扣 30）
    const needMore = await continueExpressRun({
      projectId: snapshot.projectId,
      user: { id: 'u-owner' } as never,
      action: 'generate3d',
      deps: { generateTwin3d: twinSpy, getCatalog: async () => SAMPLE_CATALOG },
    })
    expect(needMore.status).toBe(402)
    expect(state.balance).toBe(8)

    state.balance = 100
    const add3d = await continueExpressRun({
      projectId: snapshot.projectId,
      user: { id: 'u-owner' } as never,
      action: 'generate3d',
      deps: { generateTwin3d: twinSpy, getCatalog: async () => SAMPLE_CATALOG },
    })
    expect(add3d.status).toBe(200)
    expect(add3d.body.ok).toBe(true)
    expect(twinSpy).toHaveBeenCalledTimes(1)
    expect(state.balance).toBe(100 - TWIN_3D_GENERATE_DEFAULT_COST)
  })

  it('集成商勾选 include3d=true 串联 3 步全流程（总扣 32 积分），报价单价严格为 null/待定价且无购物链接', async () => {
    state.balance = 200
    const buffer = await makePngBuffer()
    const stdSpy = makeStandardizeSuccess(2)
    const twinSpy = makeTwin3dSuccess(TWIN_3D_GENERATE_DEFAULT_COST)

    const res = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'integrator',
      preset: 'full',
      include3d: true,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: stdSpy,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: twinSpy,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })

    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.ok).toBe(true)
    if (!res.body.ok) return
    const { snapshot } = res.body
    expect(snapshot.run?.steps).toEqual({
      standardize: 'completed',
      pointsAndQuote: 'completed',
      twin3d: 'completed',
    })
    expect(snapshot.twin3d).not.toBeNull()
    expect(snapshot.quote?.role).toBe('integrator')
    expect(snapshot.quote?.pricingStatus).toBe('unpriced')
    expect(snapshot.quote?.total).toBeNull()
    expect(snapshot.quote?.totalLabel).toBe('待定价')
    expect(snapshot.quote?.items.every((i) => i.unitPrice === null && !i.hasJdLink)).toBe(true)
    expect(state.balance).toBe(200 - 2 - TWIN_3D_GENERATE_DEFAULT_COST)
  })

  it('Step 1 失败不进入 Step 2/3；Step 2 失败自动退还 2 积分；Step 3 失败退还 30 积分并支持断点重试 3D', async () => {
    state.balance = 200
    const buffer = await makePngBuffer()

    // 1. Step 1 失败 -> 不创建报价，不调 3D（模拟 withPrepaidAi 先扣 2 再全额退 2）
    const failStd = vi.fn(async () => {
      state.ledger.push({ user: 'u-owner', delta: -2, reason: '户型图规范复刻' })
      state.ledger.push({ user: 'u-owner', delta: 2, reason: '失败退款 · 户型图规范复刻' })
      return {
        status: 502,
        body: {
          ok: false as const,
          error: '复刻模型超时（已全额退还 2 积分）',
          refunded: true,
          refundedCredits: 2,
        },
      }
    })
    const twinSpy = makeTwin3dSuccess(TWIN_3D_GENERATE_DEFAULT_COST)
    const r1 = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: true,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: { standardize: failStd, generateTwin3d: twinSpy },
    })
    expect(r1.status).toBe(502)
    expect(r1.body.ok).toBe(false)
    if (!r1.body.ok) {
      expect(r1.body.snapshot?.run?.failedStep).toBe('standardize')
      expect(r1.body.snapshot?.run?.retryable).toBe(true)
      expect(r1.body.snapshot?.run?.chargedCredits).toBe(2)
      expect(r1.body.snapshot?.run?.refundedCredits).toBe(2)
    }
    expect(state.quotes.size).toBe(0)
    expect(twinSpy).not.toHaveBeenCalled()

    // 2. Step 2 失败 -> 自动全额退还 Step 1 扣的 2 积分，保持 200 余额
    const okStd = makeStandardizeSuccess(2)
    const failCatalog = vi.fn(async () => {
      throw new Error('目录服务暂不可用')
    })
    const r2 = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: true,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: okStd,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: twinSpy,
        getCatalog: failCatalog,
      },
    })
    expect(r2.status).toBe(500)
    expect(state.balance).toBe(200)
    expect(state.ledger.at(-1)?.delta).toBe(2)
    if (!r2.body.ok) {
      expect(r2.body.snapshot?.run?.failedStep).toBe('pointsAndQuote')
      expect(r2.body.snapshot?.run?.retryable).toBe(true)
      expect(r2.body.snapshot?.run?.refundedCredits).toBe(2)
    }

    // 3. Step 3 失败 -> 保留 2D + 报价，3D 失败且实际退还 30，然后断点 retry 成功
    const failTwin = vi.fn(async () => {
      state.ledger.push({
        user: 'u-owner',
        delta: -TWIN_3D_GENERATE_DEFAULT_COST,
        reason: '生成 3D 空间',
      })
      state.ledger.push({
        user: 'u-owner',
        delta: TWIN_3D_GENERATE_DEFAULT_COST,
        reason: '失败退款 · 生成 3D 空间',
      })
      return {
        status: 503,
        body: {
          ok: false as const,
          error: `3D 视觉模型忙（已全额退还 ${TWIN_3D_GENERATE_DEFAULT_COST} 积分）`,
          refunded: true,
          refundedCredits: TWIN_3D_GENERATE_DEFAULT_COST,
        },
      }
    })
    const r3 = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: true,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: okStd,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: failTwin,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })
    expect(r3.status).toBe(503)
    expect(state.balance).toBe(198)
    expect(r3.body.ok).toBe(false)
    if (!r3.body.ok) {
      const snap = r3.body.snapshot!
      expect(snap.run?.status).toBe('partial_failed')
      expect(snap.run?.failedStep).toBe('twin3d')
      expect(snap.run?.retryable).toBe(true)
      expect(snap.run?.chargedCredits).toBe(2 + TWIN_3D_GENERATE_DEFAULT_COST)
      expect(snap.run?.refundedCredits).toBe(TWIN_3D_GENERATE_DEFAULT_COST)
      expect(snap.quote).not.toBeNull()

      const retried = await continueExpressRun({
        projectId: snap.projectId,
        user: { id: 'u-owner' } as never,
        action: 'retry',
        deps: {
          generateTwin3d: twinSpy,
          getCatalog: async () => SAMPLE_CATALOG,
        },
      })
      expect(retried.status).toBe(200)
      expect(retried.body.ok).toBe(true)
      expect(state.balance).toBe(198 - TWIN_3D_GENERATE_DEFAULT_COST)
      if (retried.body.ok) {
        expect(retried.body.snapshot.run?.chargedCredits).toBe(
          2 + TWIN_3D_GENERATE_DEFAULT_COST * 2,
        )
        expect(retried.body.snapshot.run?.refundedCredits).toBe(TWIN_3D_GENERATE_DEFAULT_COST)
      }
    }
  })

  it('HTTP 路由门禁：未登录 401、跨站 Origin 403、越权查询 404', async () => {
    state.currentUser = null
    const unauthPost = await postCreateRun(
      new Request('http://127.0.0.1:3000/api/express/runs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'owner' }),
      }),
    )
    expect(unauthPost.status).toBe(401)

    const unauthGet = await getRunRoute(new Request('http://127.0.0.1:3000/api/express/runs/p1'), {
      params: Promise.resolve({ projectId: 'p1' }),
    })
    expect(unauthGet.status).toBe(401)

    state.currentUser = { id: 'u-owner', aiCredits: 10, status: 'active' }
    const csrfPost = await postCreateRun(
      new Request('http://127.0.0.1:3000/api/express/runs', {
        method: 'POST',
        headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'owner' }),
      }),
    )
    expect(csrfPost.status).toBe(403)

    const badActionPost = await postContinueRun(
      new Request('http://127.0.0.1:3000/api/express/runs/p1', {
        method: 'POST',
        headers: { origin: 'http://127.0.0.1:3000', 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'unknown' }),
      }),
      { params: Promise.resolve({ projectId: 'p1' }) },
    )
    expect(badActionPost.status).toBe(400)
  })

  it('F1 只读协作者可 GET 查看结果，但 POST retry / generate3d 必须返回 403 且 0 改动 0 扣费', async () => {
    state.balance = 100
    const buffer = await makePngBuffer()
    const stdSpy = makeStandardizeSuccess(2)
    const twinSpy = makeTwin3dSuccess(TWIN_3D_GENERATE_DEFAULT_COST)

    const created = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: false,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: stdSpy,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: twinSpy,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })
    expect(created.status).toBe(200)
    if (!created.body.ok) return
    const { projectId } = created.body.snapshot
    const stored = state.projects.get(projectId)!
    state.projects.set(projectId, {
      ...stored,
      collaborators: [{ user: 'u-reader', role: 'read' }],
    })

    const ledgerCountBefore = state.ledger.length
    state.currentUser = { id: 'u-reader', aiCredits: 50, status: 'active' }

    const readerGet = await getRunRoute(
      new Request(`http://127.0.0.1:3000/api/express/runs/${projectId}`),
      { params: Promise.resolve({ projectId }) },
    )
    expect(readerGet.status).toBe(200)

    for (const action of ['retry', 'generate3d'] as const) {
      const readerPost = await postContinueRun(
        new Request(`http://127.0.0.1:3000/api/express/runs/${projectId}`, {
          method: 'POST',
          headers: { origin: 'http://127.0.0.1:3000', 'content-type': 'application/json' },
          body: JSON.stringify({ action }),
        }),
        { params: Promise.resolve({ projectId }) },
      )
      expect(readerPost.status).toBe(403)
      const json = (await readerPost.json()) as { ok: boolean; error: string }
      expect(json.ok).toBe(false)
      expect(json.error).toContain('查看权限')
    }
    expect(state.ledger).toHaveLength(ledgerCountBefore)
    expect(twinSpy).not.toHaveBeenCalled()
  })

  it('F2 幂等与 retry 边界：2D-only 已完成项目点 retry 不得补生 3D；已完成 3D 项目再点 retry/generate3d 均短路返回 409 且 0 扣费', async () => {
    state.balance = 300
    const buffer = await makePngBuffer()
    const stdSpy = makeStandardizeSuccess(2)
    const twinSpy = makeTwin3dSuccess(TWIN_3D_GENERATE_DEFAULT_COST)

    const res2d = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: false,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: stdSpy,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: twinSpy,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })
    expect(res2d.status).toBe(200)
    if (!res2d.body.ok) return
    const projectId = res2d.body.snapshot.projectId
    expect(state.balance).toBe(298)

    // 2D-only 已完成项目点 retry -> 409 NO_FAILED_STEP，不得自动补生 3D 或扣 30
    const retryOn2dDone = await continueExpressRun({
      projectId,
      user: { id: 'u-owner' } as never,
      action: 'retry',
      deps: { generateTwin3d: twinSpy, getCatalog: async () => SAMPLE_CATALOG },
    })
    expect(retryOn2dDone.status).toBe(409)
    expect(retryOn2dDone.body.ok).toBe(false)
    if (!retryOn2dDone.body.ok) {
      expect(retryOn2dDone.body.code).toBe('NO_FAILED_STEP')
      expect(retryOn2dDone.body.snapshot?.run?.steps.twin3d).toBe('skipped')
      expect(retryOn2dDone.body.snapshot?.twin3d).toBeNull()
    }
    expect(state.balance).toBe(298)
    expect(twinSpy).not.toHaveBeenCalled()

    // 显式 generate3d 成功一次（298 -> 268）
    const add3dFirst = await continueExpressRun({
      projectId,
      user: { id: 'u-owner' } as never,
      action: 'generate3d',
      deps: { generateTwin3d: twinSpy, getCatalog: async () => SAMPLE_CATALOG },
    })
    expect(add3dFirst.status).toBe(200)
    expect(state.balance).toBe(298 - TWIN_3D_GENERATE_DEFAULT_COST)
    expect(twinSpy).toHaveBeenCalledTimes(1)

    // 已完成 3D 后再调 retry 与 generate3d 均强制短路返回 409，0 扣费
    const retryAfterAllDone = await continueExpressRun({
      projectId,
      user: { id: 'u-owner' } as never,
      action: 'retry',
      deps: { generateTwin3d: twinSpy, getCatalog: async () => SAMPLE_CATALOG },
    })
    expect(retryAfterAllDone.status).toBe(409)
    expect(state.balance).toBe(298 - TWIN_3D_GENERATE_DEFAULT_COST)

    const gen3dAgain = await continueExpressRun({
      projectId,
      user: { id: 'u-owner' } as never,
      action: 'generate3d',
      deps: { generateTwin3d: twinSpy, getCatalog: async () => SAMPLE_CATALOG },
    })
    expect(gen3dAgain.status).toBe(409)
    if (!gen3dAgain.body.ok) {
      expect(gen3dAgain.body.code).toBe('TWIN3D_ALREADY_COMPLETED')
    }
    expect(state.balance).toBe(298 - TWIN_3D_GENERATE_DEFAULT_COST)
    expect(twinSpy).toHaveBeenCalledTimes(1)
  })

  it('F3 同用户并发只执行一次（409 拒绝并发、0 建冗余项目）且 429 预扣前失败绝不记幻影退款', async () => {
    state.balance = 300
    const buffer = await makePngBuffer()
    const twinSpy = makeTwin3dSuccess(TWIN_3D_GENERATE_DEFAULT_COST)

    let releaseStd!: () => void
    const gateStd = new Promise<void>((resolve) => {
      releaseStd = resolve
    })
    const slowStd = vi.fn(
      async ({ projectId }: { projectId: string }): Promise<StandardizeProjectResponse> => {
        await gateStd
        return makeStandardizeSuccess(2)({ projectId } as never)
      },
    )

    const reqA = createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: true,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: slowStd,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: twinSpy,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })
    const reqB = createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: true,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: slowStd,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: twinSpy,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })

    // 释放并发门闩后，恰好一单成功（-32），另一单 409 并发拦截（0 项目、0 媒体、0 扣费）
    await new Promise((resolve) => setTimeout(resolve, 20))
    releaseStd()
    const [resA, resB] = await Promise.all([reqA, reqB])
    expect(resA.status).toBe(200)
    expect(resB.status).toBe(409)
    expect(state.projects.size).toBe(1)
    expect(state.balance).toBe(300 - 2 - TWIN_3D_GENERATE_DEFAULT_COST)
    expect(state.ledger.map((e) => e.delta)).toEqual([-2, -TWIN_3D_GENERATE_DEFAULT_COST])

    // 验证当 Step 3 遇到未预扣的 429 拒绝时，refundedCredits 严格为 0（绝不出现幻影退款）
    const okStd = makeStandardizeSuccess(2)
    const reject429Twin = vi.fn(async () => ({
      status: 429,
      body: {
        ok: false as const,
        code: 'USER_GENERATION_IN_PROGRESS',
        error: '你有其他 3D 空间正在生成中，请稍后再试',
      },
    }))
    const res429 = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: true,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: okStd,
        generateVisionPoints: makeVisionPointsSuccess(),
        generateTwin3d: reject429Twin,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })
    expect(res429.status).toBe(429)
    expect(state.balance).toBe(300 - 2 - TWIN_3D_GENERATE_DEFAULT_COST - 2)
    if (!res429.body.ok) {
      expect(res429.body.snapshot?.run?.chargedCredits).toBe(2)
      expect(res429.body.snapshot?.run?.refundedCredits).toBe(0)
      expect(res429.body.snapshot?.credits.refundedCredits).toBe(0)
    }
  })

  it('Step 2 视觉布点失败时严禁回退假 7 房模板，必须明确脱敏报错并全额退还 Step 1 积分', async () => {
    state.balance = 20
    const buffer = await makePngBuffer()
    const okStd = makeStandardizeSuccess(2)
    const failVision = vi.fn(async () => {
      throw new PointMapSmartGenerateError('sk-CANARY-SHOULD-NOT-LEAK', 502, 'VISION_FAILED')
    })

    const res = await createAndRunExpressPlan({
      user: { id: 'u-owner' } as never,
      role: 'owner',
      preset: 'light',
      include3d: false,
      image: { kind: 'buffer', buffer, mimeType: 'image/png' },
      deps: {
        standardize: okStd,
        generateVisionPoints: failVision as never,
        getCatalog: async () => SAMPLE_CATALOG,
      },
    })

    expect(res.status).toBe(502)
    expect(res.body.ok).toBe(false)
    if (!res.body.ok) {
      expect(res.body.error).not.toContain('sk-CANARY')
      expect(res.body.error).toContain('AI 视觉智能布点服务暂时不可用')
      expect(res.body.snapshot?.floorplan.areaCount).toBe(0)
      expect(res.body.snapshot?.floorplan.pointCount).toBe(0)
      expect(res.body.snapshot?.run?.failedStep).toBe('pointsAndQuote')
      expect(res.body.snapshot?.run?.refundedCredits).toBe(2)
    }
    expect(state.balance).toBe(20)
    expect(state.ledger.map((e) => e.delta)).toEqual([-2, 2])
  })

  it('Step 2 视觉回包耗时 279,999 ms + 后续查目录等待 2 ms（280,001 ms）必须中止落库并单次退还 Step 1 积分', async () => {
    state.balance = 20
    const buffer = await makePngBuffer()
    const okStd = makeStandardizeSuccess(2)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      let onVisionStart!: () => void
      const visionStarted = new Promise<void>((resolve) => {
        onVisionStart = resolve
      })
      const baseVision = makeVisionPointsSuccess()
      const slowVision = vi.fn(async (opts) => {
        onVisionStart()
        await new Promise((resolve) => setTimeout(resolve, SMART_POINTS_TOTAL_TIMEOUT_MS - 1))
        return baseVision(opts)
      }) as typeof runVisionSmartPointsForSheet

      const slowCatalog = vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 2))
        return SAMPLE_CATALOG
      })

      const pending = createAndRunExpressPlan({
        user: { id: 'u-owner' } as never,
        role: 'owner',
        preset: 'light',
        include3d: false,
        image: { kind: 'buffer', buffer, mimeType: 'image/png' },
        deps: {
          standardize: okStd,
          generateVisionPoints: slowVision,
          getCatalog: slowCatalog,
        },
      })

      await visionStarted
      await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS - 1)
      await vi.advanceTimersByTimeAsync(2)
      const res = await pending

      expect(res.status).toBe(502)
      expect(res.body.ok).toBe(false)
      expect(state.quotes.size).toBe(0)
      if (!res.body.ok) {
        expect(res.body.snapshot?.floorplan.areaCount).toBe(0)
        expect(res.body.snapshot?.floorplan.pointCount).toBe(0)
        expect(res.body.snapshot?.run?.failedStep).toBe('pointsAndQuote')
        expect(res.body.snapshot?.run?.refundedCredits).toBe(2)
      }
      expect(state.balance).toBe(20)
      expect(state.ledger.map((e) => e.delta)).toEqual([-2, 2])
    } finally {
      vi.useRealTimers()
    }
  })

  it('Step 2 创建报价草稿期间跨过 280s（前剩 1ms、建报价耗时 2ms）必须返回 502、报价表 0 残留草稿、原项目不变且单次退款', async () => {
    state.balance = 20
    const buffer = await makePngBuffer()
    const okStd = makeStandardizeSuccess(2)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const origCreate = mockPayload.create.getMockImplementation()!
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      let onVisionStart!: () => void
      const visionStarted = new Promise<void>((resolve) => {
        onVisionStart = resolve
      })
      const baseVision = makeVisionPointsSuccess()
      const slowVision = vi.fn(async (opts) => {
        onVisionStart()
        // 视觉回包耗时 279,999 ms：进入建报价时仅剩 1 ms
        await new Promise((resolve) => setTimeout(resolve, SMART_POINTS_TOTAL_TIMEOUT_MS - 1))
        return baseVision(opts)
      }) as typeof runVisionSmartPointsForSheet

      mockPayload.create.mockImplementation(async (args) => {
        if (args.collection === 'quotes') {
          // 模拟创建草稿报价耗时 2 ms，总时长跨过 280,000 ms（达到 280,001 ms）
          await new Promise((resolve) => setTimeout(resolve, 2))
        }
        return origCreate(args)
      })

      const pending = createAndRunExpressPlan({
        user: { id: 'u-owner' } as never,
        role: 'owner',
        preset: 'light',
        include3d: false,
        image: { kind: 'buffer', buffer, mimeType: 'image/png' },
        deps: {
          standardize: okStd,
          generateVisionPoints: slowVision,
          getCatalog: async () => SAMPLE_CATALOG,
        },
      })

      await visionStarted
      await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS - 1)
      await vi.advanceTimersByTimeAsync(2)
      const res = await pending

      expect(res.status).toBe(502)
      expect(res.body.ok).toBe(false)
      // 必须撤回草稿报价，报价表 0 残留
      expect(state.quotes.size).toBe(0)
      if (!res.body.ok) {
        const snap = res.body.snapshot!
        expect(snap.quote).toBeNull()
        expect(snap.run?.quoteId).toBeNull()
        expect(snap.floorplan.areaCount).toBe(0)
        expect(snap.floorplan.pointCount).toBe(0)
        expect(snap.run?.failedStep).toBe('pointsAndQuote')
        expect(snap.run?.refundedCredits).toBe(2)
        const storedProject = state.projects.get(snap.projectId)
        expect(storedProject?.finalQuote).toBeUndefined()
      }
      expect(state.balance).toBe(20)
      expect(state.ledger.map((e) => e.delta)).toEqual([-2, 2])
    } finally {
      mockPayload.create.mockImplementation(origCreate)
      vi.useRealTimers()
    }
  })
})
