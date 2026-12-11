import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  balance: 20,
  ledger: [] as Array<{ user: string; delta: number; reason: string; balanceAfter: number }>,
  projects: new Map<string, Record<string, unknown>>(),
  currentUser: null as Record<string, unknown> | null,
  projectUpdateCount: 0,
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: vi.fn(async () => state.currentUser),
  },
}))

vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (_payload: unknown, _id: string, run: (req: { transactionID: string }) => unknown) =>
      run({ transactionID: 'tx-dual-1' }),
  ),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(async ({ collection, id }: { collection: string; id: string }) => {
      if (collection === 'users') return { id, aiCredits: state.balance }
      if (collection === 'projects') return state.projects.get(String(id)) ?? null
      return null
    }),
    create: vi.fn(
      async ({ collection, data }: { collection: string; data: Record<string, unknown> }) => {
        if (collection !== 'ai-credit-ledger') return { id: 'x' }
        const creditData = data as { user: string; delta: number; reason: string }
        const next = state.balance + creditData.delta
        if (next < 0) throw Object.assign(new Error('积分不足'), { status: 402 })
        state.balance = next
        state.ledger.push({
          user: creditData.user,
          delta: creditData.delta,
          reason: creditData.reason,
          balanceAfter: next,
        })
        return { id: `ledger-${state.ledger.length}`, ...creditData, balanceAfter: next }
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
          state.projectUpdateCount += 1
          const existing = state.projects.get(String(id))
          if (existing) {
            const updated = { ...existing, ...data, updatedAt: '2026-12-11T22:30:00.000Z' }
            state.projects.set(String(id), updated)
            return updated
          }
        }
        return { id, ...data, updatedAt: '2026-12-11T22:30:00.000Z' }
      },
    ),
  })),
}))

import { POST } from '@/app/api/projects/[id]/point-map/smart-generate/route'
import { decodeScene } from '@/board/packs/smart-home/codec'
import {
  buildSmartPointsVisionPrompt,
  formatAnnotationSummaryToast,
  parseAndValidateSmartPointsVisionResult,
} from '@/lib/point-map-smart-vision-core'
import {
  resolveSmartPointTargetSheets,
  SMART_POINTS_TOTAL_TIMEOUT_MS,
  smartGenerateProjectPoints,
} from '@/lib/point-map-smart-vision'
import type { StoredScene } from '@/lib/point-scene'
import { Twin3dGenerateError } from '@/lib/twin3d-vision'
import type { User } from '@/payload-types'
import type { VisionCapableModelEntry } from '@/plugins/ai-copilot/channels'

function makeUser(id = 'u-dual-1', aiCredits = 20): User {
  return {
    id,
    email: `${id}@example.com`,
    name: '测试设计师',
    aiCredits,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
  } as unknown as User
}

function makeModel(id: string): VisionCapableModelEntry {
  return {
    id,
    apiModel: id,
    name: id,
    channelId: 'newapi',
    baseUrl: 'https://api.example.invalid/v1',
    apiKeyEnv: 'AI_TEST_KEY',
    enabled: true,
    vision: true,
    reasoning: id.includes('neon'),
  } as unknown as VisionCapableModelEntry
}

async function makePngBuffer(color: { r: number; g: number; b: number }) {
  return sharp({
    create: { width: 320, height: 220, channels: 3, background: color },
  })
    .png()
    .toBuffer()
}

function makeDualBackdropScene(opts?: { sameOriginalAndStandardized?: boolean }): StoredScene {
  const stdUrl = '/api/media/file/plan-standardized.png'
  const origUrl = opts?.sameOriginalAndStandardized ? stdUrl : '/api/media/file/plan-original.png'
  return {
    elements: [
      {
        id: 'sheet-el-1',
        type: 'image',
        x: 0,
        y: 0,
        width: 1200,
        height: 800,
        fileId: 'file-1',
        customData: {
          kind: 'sheet',
          sheetId: 'sheet-1',
          name: '一层灯光平面图',
          mediaId: 'media-std-1',
          activeBackdrop: 'standardized',
          originalImageUrl: origUrl,
          originalMediaId: opts?.sameOriginalAndStandardized ? 'media-std-1' : 'media-orig-1',
          standardizedImageUrl: stdUrl,
          standardizedMediaId: 'media-std-1',
        },
      },
      {
        id: 'old-pt-1',
        type: 'ellipse',
        x: 100,
        y: 100,
        width: 24,
        height: 24,
        customData: { deviceType: 'switch-1' },
      },
    ],
    files: {
      'file-1': {
        id: 'file-1',
        mimeType: 'image/png',
        dataURL: stdUrl,
      },
    },
    appState: {},
  }
}

const ANNOTATED_LIGHTING_PLAN_VISION_JSON = JSON.stringify({
  drawingType: 'lighting_plan',
  hasExistingAnnotations: true,
  rooms: [
    {
      id: 'r-living',
      name: '客餐厅',
      areaType: 'living',
      poly: [
        [0.2, 0.14],
        [0.74, 0.14],
        [0.74, 0.56],
        [0.2, 0.56],
      ],
    },
    {
      id: 'r-elder',
      name: '老人房',
      areaType: 'bedroom',
      poly: [
        [0.54, 0.62],
        [0.78, 0.62],
        [0.78, 0.9],
        [0.54, 0.9],
      ],
    },
  ],
  placements: [
    // 故意把一条 ai_supplement 放在最前面且坐标与原图筒灯完全重合，检验后端严格先锁原图、零推挤
    {
      roomId: 'r-living',
      room: '客餐厅',
      deviceType: 'motion-sensor',
      x: 0.34,
      y: 0.32,
      origin: 'ai_supplement',
      reason: '故意与原图筒灯同坐标测试避让',
    },
    // 原图两颗紧邻筒灯（仅相距 14.4px），检验原图点位 100% 保留零偏移
    {
      roomId: 'r-living',
      room: '客餐厅',
      deviceType: 'downlight',
      x: 0.34,
      y: 0.32,
      origin: 'original_plan',
      reason: '原图客厅吊顶双筒灯左',
    },
    {
      roomId: 'r-living',
      room: '客餐厅',
      deviceType: 'downlight',
      x: 0.352,
      y: 0.32,
      origin: 'original_plan',
      reason: '原图客厅吊顶双筒灯右',
    },
    // 原图紧贴墙边的开关面板（距离墙边仅 0.002），检验零向内推挤
    {
      roomId: 'r-living',
      room: '客餐厅',
      deviceType: 'switch-3',
      x: 0.738,
      y: 0.4,
      origin: 'original_plan',
      reason: '原图客厅入口三键开关',
    },
    // 原图自带中枢网关与 2 个网关（测试原图不受 FLOOR_CAP_BY_TYPE 删除，但补全不会再重复加第 3 个）
    {
      roomId: 'r-living',
      room: '客餐厅',
      deviceType: 'gateway',
      x: 0.52,
      y: 0.52,
      origin: 'original_plan',
      reason: '原图中枢网关',
    },
    {
      roomId: 'r-living',
      room: '客餐厅',
      deviceType: 'gateway',
      x: 0.6,
      y: 0.52,
      origin: 'original_plan',
      reason: '原图备用网关',
    },
    {
      roomId: 'r-living',
      room: '客餐厅',
      deviceType: 'gateway',
      x: 0.44,
      y: 0.48,
      origin: 'ai_supplement',
      reason: '重复网关应被 FLOOR_CAP 拦下',
    },
    // 合理的智能补全：窗帘轨 + 老人房人体传感
    {
      roomId: 'r-living',
      room: '客餐厅',
      deviceType: 'curtain-track',
      x: 0.46,
      y: 0.16,
      origin: 'ai_supplement',
      reason: '原图外窗补全电动窗帘轨',
    },
    {
      roomId: 'r-elder',
      room: '老人房',
      deviceType: 'motion-sensor',
      x: 0.66,
      y: 0.76,
      origin: 'ai_supplement',
      reason: '老人房起夜补全人体传感器',
    },
  ],
  notes: '检测到原图自带灯光与网关标注，已忠实提取并补全窗帘与传感器',
})

const PLAIN_FLOORPLAN_VISION_JSON = JSON.stringify({
  drawingType: 'plain_floorplan',
  hasExistingAnnotations: false,
  rooms: [
    {
      id: 'r1',
      name: '客厅',
      areaType: 'living',
      poly: [
        [0.12, 0.12],
        [0.62, 0.12],
        [0.62, 0.6],
        [0.12, 0.6],
      ],
    },
    {
      id: 'r2',
      name: '主卧',
      areaType: 'bedroom',
      poly: [
        [0.64, 0.12],
        [0.92, 0.12],
        [0.92, 0.6],
        [0.64, 0.6],
      ],
    },
  ],
  placements: [
    { roomId: 'r1', room: '客厅', deviceType: 'gateway', x: 0.3, y: 0.35, origin: 'ai_supplement' },
    {
      roomId: 'r1',
      room: '客厅',
      deviceType: 'curtain-track',
      x: 0.35,
      y: 0.15,
      origin: 'ai_supplement',
    },
    {
      roomId: 'r2',
      room: '主卧',
      deviceType: 'switch-2',
      x: 0.67,
      y: 0.35,
      origin: 'ai_supplement',
    },
  ],
  notes: '纯户型图按房间结构智能布点',
})

describe('point-map-smart-vision 双图对照识别原图点位与双模式护栏 (#461)', () => {
  beforeEach(() => {
    state.balance = 20
    state.ledger = []
    state.projects.clear()
    state.currentUser = null
    state.projectUpdateCount = 0
    delete process.env.FLOORPLAN_SMART_POINTS_CREDITS
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('双图联合送审：原图与规范白底图不同且可读时，严格按 [图 1=原图, 图 2=白底图] 顺序发送并在 Prompt 中启用双图对照指引', async () => {
    const user = makeUser('u-dual-send', 20)
    state.projects.set('p-dual-send', {
      id: 'p-dual-send',
      name: '一层灯光复刻测试',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeDualBackdropScene(),
    })

    const origPng = await makePngBuffer({ r: 245, g: 245, b: 240 })
    const stdPng = await makePngBuffer({ r: 255, g: 255, b: 255 })
    const loadedUrls: string[] = []
    const capturedCalls: Array<{ images: string[]; prompt: string }> = []
    const models = [makeModel('gemini-4-neon')]

    const res = await smartGenerateProjectPoints({
      projectId: 'p-dual-send',
      user,
      annotationMode: 'preserve_and_supplement',
      deps: {
        getModels: async () => models,
        loadImage: async ({ sheet }) => {
          loadedUrls.push(sheet.imageUrl)
          if (sheet.imageUrl.includes('original')) {
            return { buffer: origPng, sourceWidth: 320, sourceHeight: 220 }
          }
          return { buffer: stdPng, sourceWidth: 320, sourceHeight: 220 }
        },
        encodeImage: async (buf) =>
          buf === origPng ? 'data:image/png;base64,ORIGINAL_IMG' : 'data:image/png;base64,STD_IMG',
        callVisionFn: vi.fn(async (args: { images: string[]; prompt: string }) => {
          capturedCalls.push({ images: args.images, prompt: args.prompt })
          return {
            text: ANNOTATED_LIGHTING_PLAN_VISION_JSON,
            usage: null,
            model: models[0]!,
            durationMs: 900,
          }
        }) as never,
      },
    })

    expect(res.status).toBe(200)
    expect(loadedUrls).toEqual([
      '/api/media/file/plan-standardized.png',
      '/api/media/file/plan-original.png',
    ])
    expect(capturedCalls).toHaveLength(1)
    // 严格顺序：images[0] 为原始图纸，images[1] 为规范白底图
    expect(capturedCalls[0]!.images).toEqual([
      'data:image/png;base64,ORIGINAL_IMG',
      'data:image/png;base64,STD_IMG',
    ])
    expect(capturedCalls[0]!.prompt).toContain('图 1（原始图纸）')
    expect(capturedCalls[0]!.prompt).toContain('图 2（规范白底图）')
    expect(capturedCalls[0]!.prompt).toContain('preserve_and_supplement')

    expect(res.body.ok).toBe(true)
    if (res.body.ok) {
      expect(res.body.annotationSummary).toEqual({
        hasExistingAnnotations: true,
        drawingType: 'lighting_plan',
        mode: 'preserve_and_supplement',
        preservedCount: 5,
        supplementedCount: 3,
        totalCount: 8,
      })
      // 核对落库后的 BoardDoc：原图 5 点坐标零偏移，且补全点位避让原图点位 >= 24px
      const doc = decodeScene(res.body.pointMap)
      const symbols = doc.objects.filter((o) => o.kind === 'symbol')
      const origSymbols = symbols.filter((s) => s.data?.origin === 'original_plan')
      const suppSymbols = symbols.filter((s) => s.data?.origin === 'ai_supplement')
      expect(origSymbols).toHaveLength(5)
      expect(suppSymbols).toHaveLength(3)
      // 两颗紧邻筒灯保持精确像素坐标（0.34*1200=408, 0.352*1200=422, y=0.32*800=256）零推挤
      const downlights = origSymbols.filter((s) => s.symbolId === 'downlight')
      expect(downlights.map((d) => [d.x, d.y])).toEqual([
        [408, 256],
        [422, 256],
      ])
      // 紧贴墙边开关保持精确坐标（0.738*1200=886, 0.4*800=320）零向内推挤
      const wallSw = origSymbols.find((s) => s.symbolId === 'switch-3')
      expect([wallSw?.x, wallSw?.y]).toEqual([886, 320])
      // 与原图同坐标的补全 motion-sensor 已被自动移开，且距所有原图点位 >= 24px
      const livingMotion = suppSymbols.find((s) => s.symbolId === 'motion-sensor' && s.y < 500)
      expect(livingMotion).toBeDefined()
      for (const orig of origSymbols) {
        expect(
          Math.hypot(livingMotion!.x - orig.x, livingMotion!.y - orig.y),
        ).toBeGreaterThanOrEqual(24)
      }
      // 重复的第 3 个补全 gateway 被 FLOOR_CAP 拦下，仅保留原图 2 个
      expect(symbols.filter((s) => s.symbolId === 'gateway')).toHaveLength(2)
    }
  })

  it('preserve_only 模式硬过滤守卫：原图自带标注时 100% 仅还原原图点位，任何违规 ai_supplement 均强制归零且坐标零偏移', async () => {
    const user = makeUser('u-preserve-only', 20)
    state.projects.set('p-preserve-only', {
      id: 'p-preserve-only',
      name: '仅还原原图校验',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeDualBackdropScene(),
    })

    const png = await makePngBuffer({ r: 255, g: 255, b: 255 })
    const models = [makeModel('gemini-4-neon')]
    const promptCaptured: string[] = []

    const res = await smartGenerateProjectPoints({
      projectId: 'p-preserve-only',
      user,
      annotationMode: 'preserve_only',
      deps: {
        getModels: async () => models,
        loadImage: async () => ({ buffer: png, sourceWidth: 320, sourceHeight: 220 }),
        encodeImage: async () => 'data:image/png;base64,AA==',
        callVisionFn: vi.fn(async (args: { prompt: string }) => {
          promptCaptured.push(args.prompt)
          // 模型即使不听话输出了 4 个 ai_supplement，后端仍必须硬过滤归零
          return {
            text: ANNOTATED_LIGHTING_PLAN_VISION_JSON,
            usage: null,
            model: models[0]!,
            durationMs: 700,
          }
        }) as never,
      },
    })

    expect(promptCaptured[0]).toContain('preserve_only')
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    if (res.body.ok) {
      expect(res.body.annotationSummary).toEqual({
        hasExistingAnnotations: true,
        drawingType: 'lighting_plan',
        mode: 'preserve_only',
        preservedCount: 5,
        supplementedCount: 0,
        totalCount: 5,
      })
      expect(res.body.addedPoints).toBe(5)
      const doc = decodeScene(res.body.pointMap)
      const symbols = doc.objects.filter((o) => o.kind === 'symbol')
      expect(symbols).toHaveLength(5)
      expect(symbols.every((s) => s.data?.origin === 'original_plan')).toBe(true)
    }
  })

  it('preserve_only 遇到自带标注图但模型未提取到任何原图点位时明确报错 502 + 原子退款，不静默落库补全点位', async () => {
    const user = makeUser('u-preserve-empty', 20)
    const originalPointMap = makeDualBackdropScene()
    state.projects.set('p-preserve-empty', {
      id: 'p-preserve-empty',
      name: '仅还原空提取报错',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: originalPointMap,
    })

    const png = await makePngBuffer({ r: 255, g: 255, b: 255 })
    const models = [makeModel('gemini-4-neon')]
    const noOriginalJson = JSON.stringify({
      drawingType: 'lighting_plan',
      hasExistingAnnotations: true,
      rooms: [
        {
          id: 'r1',
          name: '客厅',
          areaType: 'living',
          poly: [
            [0.1, 0.1],
            [0.9, 0.1],
            [0.9, 0.9],
            [0.1, 0.9],
          ],
        },
      ],
      placements: [
        {
          roomId: 'r1',
          room: '客厅',
          deviceType: 'gateway',
          x: 0.5,
          y: 0.5,
          origin: 'ai_supplement',
        },
      ],
    })

    const res = await smartGenerateProjectPoints({
      projectId: 'p-preserve-empty',
      user,
      annotationMode: 'preserve_only',
      deps: {
        getModels: async () => models,
        loadImage: async () => ({ buffer: png, sourceWidth: 320, sourceHeight: 220 }),
        encodeImage: async () => 'data:image/png;base64,AA==',
        callVisionFn: vi.fn(async () => ({
          text: noOriginalJson,
          usage: null,
          model: models[0]!,
          durationMs: 400,
        })) as never,
      },
    })

    expect(res.status).toBe(502)
    expect(res.body).toEqual({
      ok: false,
      code: 'VISION_EMPTY_POINTS',
      error: 'AI 视觉智能布点服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
      refunded: true,
      refundedCredits: 2,
    })
    expect(state.projectUpdateCount).toBe(0)
    expect(state.projects.get('p-preserve-empty')!.pointMap).toEqual(originalPointMap)
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
  })

  it('纯户型图（hasExistingAnnotations=false）在两种模式下均按户型正常布点不退化', () => {
    for (const mode of ['preserve_and_supplement', 'preserve_only'] as const) {
      const plan = parseAndValidateSmartPointsVisionResult(PLAIN_FLOORPLAN_VISION_JSON, {
        sheetX: 0,
        sheetY: 0,
        sheetWidth: 1200,
        sheetHeight: 800,
        includeLighting: true,
        existingAreas: [],
        annotationMode: mode,
      })
      expect(plan.annotationSummary).toEqual({
        hasExistingAnnotations: false,
        drawingType: 'plain_floorplan',
        mode,
        preservedCount: 0,
        supplementedCount: 3,
        totalCount: 3,
      })
      expect(plan.placements.every((p) => p.origin === 'ai_supplement')).toBe(true)
      expect(formatAnnotationSummaryToast(plan.annotationSummary, plan.rooms.length)).toContain(
        '未检测到原图点位',
      )
    }
  })

  it('原图与规范图 URL 相同时仅加载单图；原图缺失(400)安全降级单图且 #422 零泄露；原图越权(403)与 280s 超时绝不静默吞掉', async () => {
    const user = makeUser('u-fallback-check', 20)
    const png = await makePngBuffer({ r: 255, g: 255, b: 255 })
    const models = [makeModel('gemini-4-neon')]

    // 1) 同 URL 仅单图
    const sameScene = makeDualBackdropScene({ sameOriginalAndStandardized: true })
    const resolvedSame = resolveSmartPointTargetSheets(sameScene)
    expect(resolvedSame.targets[0]?.originalSheetPayload).toBeNull()

    // 2) 原图读取失败（缺失 400）→ 安全降级单图成功，且日志绝不泄露敏感路径/金丝雀
    const canary = 'CANARY_ORIG_SECRET_PATH_9911'
    state.projects.set('p-orig-missing', {
      id: 'p-orig-missing',
      name: '原图缺失降级测试',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeDualBackdropScene(),
    })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let visionImgCount = 0
    const resFallback = await smartGenerateProjectPoints({
      projectId: 'p-orig-missing',
      user,
      deps: {
        getModels: async () => models,
        loadImage: async ({ sheet }) => {
          if (sheet.imageUrl.includes('original')) {
            throw new Twin3dGenerateError(`missing ${canary}`, 400)
          }
          return { buffer: png, sourceWidth: 320, sourceHeight: 220 }
        },
        encodeImage: async () => 'data:image/png;base64,STD_ONLY',
        callVisionFn: vi.fn(async (args: { images: string[] }) => {
          visionImgCount = args.images.length
          return {
            text: PLAIN_FLOORPLAN_VISION_JSON,
            usage: null,
            model: models[0]!,
            durationMs: 300,
          }
        }) as never,
      },
    })
    expect(resFallback.status).toBe(200)
    expect(visionImgCount).toBe(1)
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(canary)

    // 3) 原图跨项目 403 越权 → 必须显式拦截并退款，绝不静默降级
    state.balance = 20
    state.ledger = []
    state.projects.set('p-orig-403', {
      id: 'p-orig-403',
      name: '原图越权拦截',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeDualBackdropScene(),
    })
    const res403 = await smartGenerateProjectPoints({
      projectId: 'p-orig-403',
      user,
      deps: {
        getModels: async () => models,
        loadImage: async ({ sheet }) => {
          if (sheet.imageUrl.includes('original')) {
            throw new Twin3dGenerateError('无权访问其他项目的受保护户型图纸', 403)
          }
          return { buffer: png, sourceWidth: 320, sourceHeight: 220 }
        },
        encodeImage: async () => 'data:image/png;base64,STD',
      },
    })
    expect(res403.status).toBe(403)
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])

    // 4) 拉取原图阶段撞穿 280s 单一总预算 → 立即超时失败 502 + 原子退款
    vi.useFakeTimers()
    state.balance = 20
    state.ledger = []
    state.projects.set('p-orig-timeout', {
      id: 'p-orig-timeout',
      name: '原图读取超时预算验证',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeDualBackdropScene(),
    })
    const pendingTimeout = smartGenerateProjectPoints({
      projectId: 'p-orig-timeout',
      user,
      deps: {
        getModels: async () => models,
        loadImage: async ({ sheet }) => {
          if (sheet.imageUrl.includes('original')) {
            await new Promise((resolve) => setTimeout(resolve, SMART_POINTS_TOTAL_TIMEOUT_MS + 500))
          }
          return { buffer: png, sourceWidth: 320, sourceHeight: 220 }
        },
        encodeImage: async () => 'data:image/png;base64,STD',
      },
    })
    await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS + 10)
    const resTimeout = await pendingTimeout
    expect(resTimeout.status).toBe(502)
    expect(resTimeout.body.ok).toBe(false)
    if (!resTimeout.body.ok) {
      expect(resTimeout.body.code).toBe('UPSTREAM_TIMEOUT')
      expect(resTimeout.body.refunded).toBe(true)
    }
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
  })

  it('POST /api/projects/[id]/point-map/smart-generate 传入非法 annotationMode 返回 400 且 0 扣费、0 调视觉', async () => {
    const user = makeUser('u-bad-mode', 20)
    state.currentUser = user as unknown as Record<string, unknown>
    state.projects.set('p-bad-mode', {
      id: 'p-bad-mode',
      name: '非法模式拦截测试',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeDualBackdropScene(),
    })

    const req = new Request(
      'http://localhost:3000/api/projects/p-bad-mode/point-map/smart-generate',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          sheetId: 'sheet-1',
          includeLighting: true,
          annotationMode: 'drop_all_and_redraw',
        }),
      },
    )
    const httpRes = await POST(req, { params: Promise.resolve({ id: 'p-bad-mode' }) })
    expect(httpRes.status).toBe(400)
    const json = (await httpRes.json()) as { ok: boolean; code?: string; error?: string }
    expect(json.ok).toBe(false)
    expect(json.code).toBe('INVALID_ANNOTATION_MODE')
    expect(state.balance).toBe(20)
    expect(state.ledger).toHaveLength(0)

    // 直接调用服务函数同样拦下非法模式
    const directRes = await smartGenerateProjectPoints({
      projectId: 'p-bad-mode',
      user,
      annotationMode: 123,
    })
    expect(directRes.status).toBe(400)
    expect(directRes.body.ok).toBe(false)
    if (!directRes.body.ok) {
      expect(directRes.body.code).toBe('INVALID_ANNOTATION_MODE')
    }

    // Prompt 单测覆盖两种模式与摘要格式化
    const promptPreserveOnly = buildSmartPointsVisionPrompt({
      projectName: '测试',
      sheetName: '一层',
      includeLighting: true,
      existingAreas: [],
      hasOriginalImage: true,
      annotationMode: 'preserve_only',
    })
    expect(promptPreserveOnly).toContain('preserve_only')
    expect(promptPreserveOnly).toContain('original_plan')
    expect(
      formatAnnotationSummaryToast(
        {
          hasExistingAnnotations: true,
          drawingType: 'lighting_plan',
          mode: 'preserve_and_supplement',
          preservedCount: 24,
          supplementedCount: 6,
          totalCount: 30,
        },
        6,
      ),
    ).toBe('检测到原图自带 24 个点位已忠实复刻，另补全 6 个智能设备')
  })

  it('边界精准校验：原图画布边缘点 (x=0.006, y=0.3) 保持 0px 偏移；补全点按整数落图坐标判定间距恒 >= 24px', () => {
    // 1) 2400x1600 图纸中原图边缘点 x=0.006, y=0.3 -> 精确落点 (14, 480)，绝不被 0.01 夹挤到 (24, 480)
    const edgePlan = parseAndValidateSmartPointsVisionResult(
      JSON.stringify({
        drawingType: 'lighting_plan',
        hasExistingAnnotations: true,
        rooms: [
          {
            id: 'r-west',
            name: '西侧走廊',
            areaType: 'hallway',
            poly: [
              [0.01, 0.1],
              [0.4, 0.1],
              [0.4, 0.9],
              [0.01, 0.9],
            ],
          },
          {
            id: 'r-east',
            name: '东侧阳台',
            areaType: 'balcony',
            poly: [
              [0.6, 0.1],
              [0.99, 0.1],
              [0.99, 0.9],
              [0.6, 0.9],
            ],
          },
        ],
        placements: [
          {
            roomId: 'r-west',
            deviceType: 'wall-light',
            x: 0.006,
            y: 0.3,
            origin: 'original_plan',
          },
          {
            roomId: 'r-east',
            deviceType: 'switch-1',
            x: 0.996,
            y: 0.5,
            origin: 'original_plan',
          },
        ],
      }),
      {
        sheetX: 0,
        sheetY: 0,
        sheetWidth: 2400,
        sheetHeight: 1600,
        includeLighting: true,
        existingAreas: [],
        annotationMode: 'preserve_only',
      },
    )
    const westWallLight = edgePlan.placements.find((p) => p.deviceType === 'wall-light')
    const eastSwitch = edgePlan.placements.find((p) => p.deviceType === 'switch-1')
    expect([westWallLight?.canvasX, westWallLight?.canvasY]).toEqual([14, 480])
    expect([eastSwitch?.canvasX, eastSwitch?.canvasY]).toEqual([2390, 800])

    // 2) 补全点浮点距离刚过 24px 但取整后实际整数坐标距离 23.54px < 24px：
    // 2a) 足够空间内必须推离至整数画布距离 >= 24px
    const spaciousPlan = parseAndValidateSmartPointsVisionResult(
      JSON.stringify({
        drawingType: 'lighting_plan',
        hasExistingAnnotations: true,
        rooms: [
          {
            id: 'r-living',
            name: '客厅',
            areaType: 'living',
            poly: [
              [0.2, 0.2],
              [0.7, 0.2],
              [0.7, 0.7],
              [0.2, 0.7],
            ],
          },
        ],
        placements: [
          {
            roomId: 'r-living',
            deviceType: 'downlight',
            x: 424 / 1000,
            y: 285 / 800,
            origin: 'original_plan',
          },
          {
            roomId: 'r-living',
            deviceType: 'motion-sensor',
            x: 400.6 / 1000,
            y: 280.1 / 800,
            origin: 'ai_supplement',
          },
        ],
      }),
      {
        sheetX: 0,
        sheetY: 0,
        sheetWidth: 1000,
        sheetHeight: 800,
        includeLighting: true,
        existingAreas: [],
        annotationMode: 'preserve_and_supplement',
      },
    )
    const spaciousOrig = spaciousPlan.placements.find((p) => p.origin === 'original_plan')!
    const spaciousSupp = spaciousPlan.placements.find((p) => p.origin === 'ai_supplement')!
    expect([spaciousOrig.canvasX, spaciousOrig.canvasY]).toEqual([424, 285])
    expect(spaciousSupp).toBeDefined()
    expect(
      Math.hypot(
        spaciousSupp.canvasX - spaciousOrig.canvasX,
        spaciousSupp.canvasY - spaciousOrig.canvasY,
      ),
    ).toBeGreaterThanOrEqual(24)

    // 2b) 极窄空间内若无 >= 24px 空位，则宁可舍弃补全点位也绝不落在 < 24px 处
    const tightPlan = parseAndValidateSmartPointsVisionResult(
      JSON.stringify({
        drawingType: 'lighting_plan',
        hasExistingAnnotations: true,
        rooms: [
          {
            id: 'r-tight',
            name: '极窄壁龛',
            areaType: 'entry',
            poly: [
              [0.4, 0.34],
              [0.44, 0.34],
              [0.44, 0.38],
              [0.4, 0.38],
            ],
          },
        ],
        placements: [
          {
            roomId: 'r-tight',
            deviceType: 'downlight',
            x: 420 / 1000,
            y: 288 / 800,
            origin: 'original_plan',
          },
          {
            roomId: 'r-tight',
            deviceType: 'motion-sensor',
            x: 400.6 / 1000,
            y: 284 / 800,
            origin: 'ai_supplement',
          },
        ],
      }),
      {
        sheetX: 0,
        sheetY: 0,
        sheetWidth: 1000,
        sheetHeight: 800,
        includeLighting: true,
        existingAreas: [],
        annotationMode: 'preserve_and_supplement',
      },
    )
    const tightOrig = tightPlan.placements.find((p) => p.origin === 'original_plan')!
    expect([tightOrig.canvasX, tightOrig.canvasY]).toEqual([420, 288])
    for (const supp of tightPlan.placements.filter((p) => p.origin === 'ai_supplement')) {
      expect(
        Math.hypot(supp.canvasX - tightOrig.canvasX, supp.canvasY - tightOrig.canvasY),
      ).toBeGreaterThanOrEqual(24)
    }
  })

  it('P0-3 (#475)：smart-generate 提示词显式排除图例栏/机电设备间假房间并校准西语房间词表', () => {
    const prompt = buildSmartPointsVisionPrompt({
      projectName: '西班牙泳池别墅',
      sheetName: '一层',
      includeLighting: true,
      existingAreas: [],
      hasOriginalImage: true,
      annotationMode: 'preserve_and_supplement',
    })
    expect(prompt).toContain('INSTALACIONES ELECTRICAS')
    expect(prompt).toContain('LEGEND')
    expect(prompt).toContain('ELECTRICAL SYMBOLS')
    expect(prompt).toContain('机电设备间')
    expect(prompt).toContain('LAVANDERÍA→洗衣房')
    expect(prompt).toContain('DESPENSA→储藏间')
    expect(prompt).toContain('COCINA→厨房')
    expect(prompt).toContain('CHURRASQUERA→户外烧烤区')
    expect(prompt).toContain('主卫/主卧')
  })
})
