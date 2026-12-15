import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => env.currentUser) },
}))
vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    (_p: unknown, _id: string, run: (req: { transactionID: string }) => unknown) =>
      env.runLock(run),
  ),
}))
vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => env.client()) }))

import { POST } from '@/app/api/projects/[id]/point-map/smart-generate/route'
import { decodeScene } from '@/board/packs/smart-home/codec'
import {
  resolveSmartPointTargetSheets,
  SMART_POINTS_TOTAL_TIMEOUT_MS,
  smartGenerateProjectPoints,
} from '@/lib/point-map-smart-vision'
import {
  buildSmartPointsVisionPrompt,
  formatAnnotationSummaryToast,
} from '@/lib/point-map-smart-vision-core'
import type { StoredScene } from '@/lib/point-scene'
import { Twin3dGenerateError } from '@/lib/twin3d-vision'
import {
  buildPointMapScene,
  createBackendEnv,
  expectedRefund502,
  makePngBuffer,
  makePostReq,
  makeVisionModel,
  parseVisionPlan,
  smartVisionDeps,
  visionJson,
  visionReply,
} from '@/test-utils/pointmap-fixtures'

const env = createBackendEnv('tx-dual-1', '2026-12-11T22:30:00.000Z')
const dualModels = () => [
  makeVisionModel('gemini-4-neon', { channelId: 'newapi', apiKeyEnv: 'AI_TEST_KEY' }),
]
const runDual = (
  projectId: string,
  user: Parameters<typeof smartGenerateProjectPoints>[0]['user'],
  o?: Omit<Parameters<typeof smartGenerateProjectPoints>[0], 'projectId' | 'user'>,
) => smartGenerateProjectPoints({ projectId, user, ...o })

const makeDualBackdropScene = (same = false): StoredScene => {
  const stdUrl = '/api/media/file/plan-standardized.png'
  const origUrl = same ? stdUrl : '/api/media/file/plan-original.png'
  const origMediaId = same ? 'media-std-1' : 'media-orig-1'
  return buildPointMapScene({
    sheetId: 'sheet-1',
    sheetName: '一层灯光平面图',
    fileId: 'file-1',
    mediaId: origMediaId,
    imageUrl: origUrl,
    points: [['switch-1', 100, 100]],
    standardized: { url: stdUrl, mediaId: 'media-std-1', origUrl, origMediaId },
  })
}

const ANNOTATED_LIGHTING_PLAN_VISION_JSON = visionJson({
  drawingType: 'lighting_plan',
  hasExistingAnnotations: true,
  rooms: `
    r-living | 客餐厅 | living  | 0.20 0.14 0.74 0.56
    r-elder  | 老人房 | bedroom | 0.54 0.62 0.78 0.90
  `,
  placements: `
    r-living | 客餐厅 | motion-sensor | 0.340 0.32 | ai_supplement | 故意与原图筒灯同坐标测试避让
    r-living | 客餐厅 | downlight     | 0.340 0.32 | original_plan | 原图客厅吊顶双筒灯左
    r-living | 客餐厅 | downlight     | 0.352 0.32 | original_plan | 原图客厅吊顶双筒灯右
    r-living | 客餐厅 | switch-3      | 0.738 0.40 | original_plan | 原图客厅入口三键开关
    r-living | 客餐厅 | gateway       | 0.520 0.52 | original_plan | 原图中枢网关
    r-living | 客餐厅 | gateway       | 0.600 0.52 | original_plan | 原图备用网关
    r-living | 客餐厅 | gateway       | 0.440 0.48 | ai_supplement | 重复网关应被 FLOOR_CAP 拦下
    r-living | 客餐厅 | curtain-track | 0.460 0.16 | ai_supplement | 原图外窗补全电动窗帘轨
    r-elder  | 老人房 | motion-sensor | 0.660 0.76 | ai_supplement | 老人房起夜补全人体传感器
  `,
  notes: '检测到原图自带灯光与网关标注，已忠实提取并补全窗帘与传感器',
})

const PLAIN_FLOORPLAN_VISION_JSON = visionJson({
  drawingType: 'plain_floorplan',
  hasExistingAnnotations: false,
  rooms: `
    r1 | 客厅 | living  | 0.12 0.12 0.62 0.60
    r2 | 主卧 | bedroom | 0.64 0.12 0.92 0.60
  `,
  placements: `
    r1 | 客厅 | gateway       | 0.30 0.35 | ai_supplement
    r1 | 客厅 | curtain-track | 0.35 0.15 | ai_supplement
    r2 | 主卧 | switch-2      | 0.67 0.35 | ai_supplement
  `,
  notes: '纯户型图按房间结构智能布点',
})

describe('point-map-smart-vision 双图对照识别原图点位与双模式护栏 (#461)', () => {
  beforeEach(() => {
    env.reset()
    delete process.env.FLOORPLAN_SMART_POINTS_CREDITS
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('双图联合送审：原图与规范白底图不同且可读时，严格按 [图 1=原图, 图 2=白底图] 顺序发送并在 Prompt 中启用双图对照指引', async () => {
    const user = env.setupProject('p-dual-send', makeDualBackdropScene())
    const origPng = await makePngBuffer(320, 220, { background: { r: 245, g: 245, b: 240 } })
    const stdPng = await makePngBuffer(320, 220)
    const loadedUrls: string[] = []
    const capturedCalls: Array<{ images: string[]; prompt: string }> = []
    const models = dualModels()

    const res = await runDual('p-dual-send', user, {
      annotationMode: 'preserve_and_supplement',
      deps: smartVisionDeps(models, {
        png: stdPng,
        loadImage: async ({ sheet }) => {
          loadedUrls.push(sheet.imageUrl)
          return {
            buffer: sheet.imageUrl.includes('original') ? origPng : stdPng,
            sourceWidth: 320,
            sourceHeight: 220,
          }
        },
        encodeImage: async (buf) =>
          buf === origPng ? 'data:image/png;base64,ORIGINAL_IMG' : 'data:image/png;base64,STD_IMG',
        callVisionFn: vi.fn(async (args: { images: string[]; prompt: string }) => {
          capturedCalls.push({ images: args.images, prompt: args.prompt })
          return visionReply(ANNOTATED_LIGHTING_PLAN_VISION_JSON, models[0]!, 900)
        }),
      }),
    })

    expect(res.status).toBe(200)
    expect(loadedUrls).toEqual([
      '/api/media/file/plan-standardized.png',
      '/api/media/file/plan-original.png',
    ])
    expect(capturedCalls).toHaveLength(1)
    expect(capturedCalls[0]!.images).toEqual([
      'data:image/png;base64,ORIGINAL_IMG',
      'data:image/png;base64,STD_IMG',
    ])
    for (const s of ['图 1（原始图纸）', '图 2（规范白底图）', 'preserve_and_supplement']) {
      expect(capturedCalls[0]!.prompt).toContain(s)
    }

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
      const symbols = decodeScene(res.body.pointMap).objects.filter((o) => o.kind === 'symbol')
      const origSymbols = symbols.filter((s) => s.data?.origin === 'original_plan')
      const suppSymbols = symbols.filter((s) => s.data?.origin === 'ai_supplement')
      expect(origSymbols).toHaveLength(5)
      expect(suppSymbols).toHaveLength(3)
      expect(origSymbols.filter((s) => s.symbolId === 'downlight').map((d) => [d.x, d.y])).toEqual([
        [408, 256],
        [422, 256],
      ])
      const wallSw = origSymbols.find((s) => s.symbolId === 'switch-3')
      expect([wallSw?.x, wallSw?.y]).toEqual([886, 320])
      const livingMotion = suppSymbols.find((s) => s.symbolId === 'motion-sensor' && s.y < 500)
      expect(livingMotion).toBeDefined()
      for (const orig of origSymbols) {
        expect(
          Math.hypot(livingMotion!.x - orig.x, livingMotion!.y - orig.y),
        ).toBeGreaterThanOrEqual(24)
      }
      expect(symbols.filter((s) => s.symbolId === 'gateway')).toHaveLength(2)
    }
  })

  it('preserve_only 模式硬过滤守卫：原图自带标注时 100% 仅还原原图点位，任何违规 ai_supplement 均强制归零且坐标零偏移', async () => {
    const user = env.setupProject('p-preserve-only', makeDualBackdropScene())
    const models = dualModels()
    const promptCaptured: string[] = []

    const res = await runDual('p-preserve-only', user, {
      annotationMode: 'preserve_only',
      deps: smartVisionDeps(models, {
        sourceWidth: 320,
        sourceHeight: 220,
        callVisionFn: vi.fn(async (args: { prompt: string }) => {
          promptCaptured.push(args.prompt)
          return visionReply(ANNOTATED_LIGHTING_PLAN_VISION_JSON, models[0]!, 700)
        }),
      }),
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
      const symbols = decodeScene(res.body.pointMap).objects.filter((o) => o.kind === 'symbol')
      expect(symbols).toHaveLength(5)
      expect(symbols.every((s) => s.data?.origin === 'original_plan')).toBe(true)
    }
  })

  it('preserve_only 遇到自带标注图但模型未提取到任何原图点位时明确报错 502 + 原子退款，不静默落库补全点位', async () => {
    const originalPointMap = makeDualBackdropScene()
    const user = env.setupProject('p-preserve-empty', originalPointMap)
    const noOriginalJson = visionJson({
      drawingType: 'lighting_plan',
      hasExistingAnnotations: true,
      rooms: 'r1 | 客厅 | living | 0.1 0.1 0.9 0.9',
      placements: 'r1 | 客厅 | gateway | 0.5 0.5 | ai_supplement',
    })

    const res = await runDual('p-preserve-empty', user, {
      annotationMode: 'preserve_only',
      deps: smartVisionDeps(dualModels(), {
        sourceWidth: 320,
        sourceHeight: 220,
        reply: noOriginalJson,
      }),
    })

    expect(res).toEqual(expectedRefund502('VISION_EMPTY_POINTS', 'smart'))
    expect(env.projectUpdateCount).toBe(0)
    expect(env.projects.get('p-preserve-empty')!.pointMap).toEqual(originalPointMap)
    env.expectRefunded(20)
  })

  it('纯户型图（hasExistingAnnotations=false）在两种模式下均按户型正常布点不退化', () => {
    for (const mode of ['preserve_and_supplement', 'preserve_only'] as const) {
      const plan = parseVisionPlan(PLAIN_FLOORPLAN_VISION_JSON, { annotationMode: mode })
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
    const png = await makePngBuffer(320, 220)
    const models = dualModels()
    const loadWithOrig =
      (onOrig: () => Promise<never> | never) =>
      async ({ sheet }: { sheet: { imageUrl: string } }) => {
        if (sheet.imageUrl.includes('original')) await onOrig()
        return { buffer: png, sourceWidth: 320, sourceHeight: 220 }
      }

    expect(
      resolveSmartPointTargetSheets(makeDualBackdropScene(true)).targets[0]?.originalSheetPayload,
    ).toBeNull()

    const canary = 'CANARY_ORIG_SECRET_PATH_9911'
    const user = env.setupProject('p-orig-missing', makeDualBackdropScene())
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let visionImgCount = 0
    const resFallback = await runDual('p-orig-missing', user, {
      deps: smartVisionDeps(models, {
        loadImage: loadWithOrig(() => {
          throw new Twin3dGenerateError(`missing ${canary}`, 400)
        }),
        encodeImage: async () => 'data:image/png;base64,STD_ONLY',
        callVisionFn: vi.fn(async (args: { images: string[] }) => {
          visionImgCount = args.images.length
          return visionReply(PLAIN_FLOORPLAN_VISION_JSON, models[0]!, 300)
        }),
      }),
    })
    expect(resFallback.status).toBe(200)
    expect(visionImgCount).toBe(1)
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(canary)

    env.ledger = []
    env.setupProject('p-orig-403', makeDualBackdropScene(), { userId: user.id })
    const res403 = await runDual('p-orig-403', user, {
      deps: smartVisionDeps(models, {
        loadImage: loadWithOrig(() => {
          throw new Twin3dGenerateError('无权访问其他项目的受保护户型图纸', 403)
        }),
      }),
    })
    expect(res403.status).toBe(403)
    env.expectRefunded(20)

    vi.useFakeTimers()
    env.ledger = []
    env.setupProject('p-orig-timeout', makeDualBackdropScene(), { userId: user.id })
    const pendingTimeout = runDual('p-orig-timeout', user, {
      deps: smartVisionDeps(models, {
        loadImage: loadWithOrig(async () => {
          await new Promise((r) => setTimeout(r, SMART_POINTS_TOTAL_TIMEOUT_MS + 500))
          return undefined as never
        }),
      }),
    })
    await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS + 10)
    const resTimeout = await pendingTimeout
    expect(resTimeout.status).toBe(502)
    expect(resTimeout.body.ok).toBe(false)
    if (!resTimeout.body.ok)
      expect(resTimeout.body).toMatchObject({ code: 'UPSTREAM_TIMEOUT', refunded: true })
    env.expectRefunded(20)
  })

  it('POST /api/projects/[id]/point-map/smart-generate 传入非法 annotationMode 返回 400 且 0 扣费、0 调视觉', async () => {
    const user = env.setupProject('p-bad-mode', makeDualBackdropScene())
    env.currentUser = user as unknown as Record<string, unknown>

    const httpRes = await POST(
      makePostReq('/api/projects/p-bad-mode/point-map/smart-generate', {
        sheetId: 'sheet-1',
        includeLighting: true,
        annotationMode: 'drop_all_and_redraw',
      }),
      { params: Promise.resolve({ id: 'p-bad-mode' }) },
    )
    expect(httpRes.status).toBe(400)
    expect(await httpRes.json()).toMatchObject({ ok: false, code: 'INVALID_ANNOTATION_MODE' })
    expect(env.balance).toBe(20)
    expect(env.ledger).toHaveLength(0)

    const directRes = await smartGenerateProjectPoints({
      projectId: 'p-bad-mode',
      user,
      annotationMode: 123,
    })
    expect(directRes.status).toBe(400)
    expect(directRes.body.ok).toBe(false)
    if (!directRes.body.ok) expect(directRes.body.code).toBe('INVALID_ANNOTATION_MODE')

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
    const parseLighting = (
      rooms: string,
      placements: string,
      opts: Parameters<typeof parseVisionPlan>[1],
    ) =>
      parseVisionPlan(
        { drawingType: 'lighting_plan', hasExistingAnnotations: true, rooms, placements },
        opts,
      )

    const edgePlan = parseLighting(
      `
        r-west | 西侧走廊 | hallway | 0.01 0.1 0.40 0.9
        r-east | 东侧阳台 | balcony | 0.60 0.1 0.99 0.9
      `,
      `
        r-west | - | wall-light | 0.006 0.3 | original_plan
        r-east | - | switch-1   | 0.996 0.5 | original_plan
      `,
      { sheetWidth: 2400, sheetHeight: 1600, annotationMode: 'preserve_only' },
    )
    const westWallLight = edgePlan.placements.find((p) => p.deviceType === 'wall-light')
    const eastSwitch = edgePlan.placements.find((p) => p.deviceType === 'switch-1')
    expect([westWallLight?.canvasX, westWallLight?.canvasY]).toEqual([14, 480])
    expect([eastSwitch?.canvasX, eastSwitch?.canvasY]).toEqual([2390, 800])

    const spaciousPlan = parseLighting(
      'r-living | 客厅 | living | 0.2 0.2 0.7 0.7',
      `
        r-living | - | downlight     | 424/1000   285/800   | original_plan
        r-living | - | motion-sensor | 400.6/1000 280.1/800 | ai_supplement
      `,
      { sheetWidth: 1000, sheetHeight: 800, annotationMode: 'preserve_and_supplement' },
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

    const tightPlan = parseLighting(
      'r-tight | 极窄壁龛 | entry | 0.40 0.34 0.44 0.38',
      `
        r-tight | - | downlight     | 420/1000   288/800 | original_plan
        r-tight | - | motion-sensor | 400.6/1000 284/800 | ai_supplement
      `,
      { sheetWidth: 1000, sheetHeight: 800, annotationMode: 'preserve_and_supplement' },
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
    for (const token of 'INSTALACIONES ELECTRICAS|LEGEND|ELECTRICAL SYMBOLS|机电设备间|LAVANDERÍA→洗衣房|DESPENSA→储藏间|COCINA→厨房|CHURRASQUERA→户外烧烤区|主卫/主卧'.split(
      '|',
    )) {
      expect(prompt).toContain(token)
    }
  })
})
