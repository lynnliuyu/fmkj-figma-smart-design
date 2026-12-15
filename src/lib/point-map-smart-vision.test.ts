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
import { autoGenerateSheetPoints, createPoint, createSheet } from '@/board/packs/smart-home/ops'
import {
  SMART_POINTS_TOTAL_TIMEOUT_MS,
  smartGenerateProjectPoints,
} from '@/lib/point-map-smart-vision'
import {
  applyVisionSmartPlanToDoc,
  buildSmartPointsVisionPrompt,
  extractExistingSheetAreaAnchors,
  getFloorplanSmartPointsCost,
  normalizeSmartPointDeviceType,
  pointInNormPoly,
} from '@/lib/point-map-smart-vision-core'
import { sceneAreas, scenePoints, sceneSheets, type StoredScene } from '@/lib/point-scene'
import type { AiModelConfig } from '@/plugins/ai-copilot/templates'
import {
  buildPointMapScene,
  createBackendEnv,
  deferred,
  expectedRefund502,
  makePngBuffer,
  makePostReq,
  makeVisionModel,
  parseVisionPlan,
  rectNormPoly,
  smartVisionDeps,
  visionJson,
  visionReply,
} from '@/test-utils/pointmap-fixtures'

const env = createBackendEnv('tx-lock-smart-1', '2026-12-11T12:00:00.000Z')
const ORIG_URL = '/api/media/file/orig-plan.png'

const makeProjectScene = (o?: { standardized?: boolean; withUserAreas?: boolean }): StoredScene =>
  buildPointMapScene({
    sheetName: '一层大平层',
    fileId: 'file-sheet-1',
    mediaId: 'orig-media-1',
    imageUrl: ORIG_URL,
    areas: o?.withUserAreas
      ? [
          [100, 100, 420, 320, 'living', '手工客厅'],
          [560, 100, 360, 320, 'bedroom', '手工主卧'],
        ]
      : undefined,
    points: [['switch-1', 200, 200]],
    standardized: o?.standardized ? { origUrl: ORIG_URL, origMediaId: 'orig-media-1' } : false,
  })

const VALID_LARGE_FLAT_VISION_JSON = visionJson({
  rooms: `
    r-living   | 客厅 | living   | 0.48 0.36 0.90 0.66
    r-dining   | 餐厅 | dining   | 0.30 0.36 0.48 0.62
    r-kitchen  | 厨房 | kitchen  | 0.08 0.40 0.29 0.62
    r-master   | 主卧 | bedroom  | 0.62 0.14 0.90 0.35
    r-entrance | 玄关 | entrance | 0.32 0.64 0.46 0.78
  `,
  placements: `
    r-entrance | 玄关 | smart-lock     | 0.39 0.76 | - | 入户门
    r-entrance | 玄关 | contact-sensor | 0.37 0.75 | - | 入户门磁
    r-entrance | 玄关 | motion-sensor  | 0.39 0.70 | - | 玄关顶面
    r-living   | 客厅 | gateway        | 0.68 0.62 | - | 电视柜旁
    r-living   | 客厅 | vrf-controller | 0.54 0.42 | - | 客厅墙面
    r-living   | 客厅 | touch-panel    | 0.52 0.48 | - | 客厅主通道
    r-living   | 客厅 | curtain-track  | 0.88 0.51 | - | 东侧落地窗
    r-living   | 客厅 | ceiling-ap     | 0.69 0.50 | - | 客厅开阔顶面
    r-living   | 客厅 | downlight      | 0.62 0.46 | - | 客厅无主灯
    r-dining   | 餐厅 | switch-2       | 0.34 0.44 | - | 餐厅墙侧
    r-dining   | 餐厅 | pendant-light  | 0.40 0.49 | - | 餐桌正上方
    r-kitchen  | 厨房 | water-sensor   | 0.14 0.49 | - | 厨房水槽旁
    r-kitchen  | 厨房 | smoke-sensor   | 0.19 0.51 | - | 厨房顶面
    r-master   | 主卧 | switch-2       | 0.65 0.31 | - | 主卧门侧
    r-master   | 主卧 | curtain-track  | 0.88 0.24 | - | 主卧外窗内侧
    r-master   | 主卧 | ceiling-light  | 0.76 0.24 | - | 主卧主灯
  `,
  notes: '识别到 5 个真实空间并完成精准布点',
})

const CANARY_SECRET = 'sk-CANARY-SMART-POINTS-998877-INTERNAL-VENDOR'
const TWO_MODELS = () => [makeVisionModel('gemini-4-neon'), makeVisionModel('qwen-3.7-plus')]
const ONE_MODEL = () => [makeVisionModel('gemini-4-neon')]
const runSmart = (
  projectId: string,
  user: Parameters<typeof smartGenerateProjectPoints>[0]['user'],
  o?: Omit<Parameters<typeof smartGenerateProjectPoints>[0], 'projectId' | 'user'>,
) => smartGenerateProjectPoints({ projectId, user, ...o })

describe('point-map-smart-vision 真视觉识图布点、几何钳制、用户区域锚点、脱敏与原子退款', () => {
  beforeEach(() => {
    env.reset()
    delete process.env.FLOORPLAN_SMART_POINTS_CREDITS
  })

  afterEach(() => {
    vi.useRealTimers()
    delete process.env.FLOORPLAN_SMART_POINTS_CREDITS
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('FLOORPLAN_SMART_POINTS_CREDITS 默认 2 积分，支持设为 0 免费或自定义正整数并忽略非法值', () => {
    expect(getFloorplanSmartPointsCost()).toBe(2)
    for (const [val, expected] of [
      ['0', 0],
      ['5', 5],
      ['-2', 2],
      ['1.5', 2],
      ['abc', 2],
    ] as const) {
      process.env.FLOORPLAN_SMART_POINTS_CREDITS = val
      expect(getFloorplanSmartPointsCost()).toBe(expected)
    }
  })

  it('彻底废除假 7 房模板：ops.autoGenerateSheetPoints 在无手画房间时不生成假房间也不误删原有点位', () => {
    let doc = createSheet({ objects: [] }, { name: '一层', fileId: 'f1' }).doc
    doc = createPoint(
      doc,
      { symbolId: 'switch-2', sizeCm: null, real: false, data: { deviceType: 'switch-2' } },
      { x: 300, y: 260 },
    ).doc
    const res = autoGenerateSheetPoints(doc)
    expect(res).toMatchObject({ addedAreas: 0, addedPoints: 0, removedPoints: 0 })
    expect(res.doc.objects.filter((o) => o.kind === 'area')).toHaveLength(0)
    expect(res.doc.objects.filter((o) => o.kind === 'symbol')).toHaveLength(1)
  })

  it('几何边界钳制 + 凹多边形回拉 + 去重叠 + 禁用卧室摄像头 + 关闭照明过滤', () => {
    for (const [raw, expected] of [
      ['smart_lock', 'smart-lock'],
      ['wifi_ap', 'ap-node'],
      ['water_leak_sensor', 'water-sensor'],
    ] as const) {
      expect(normalizeSmartPointDeviceType(raw)).toBe(expected)
    }

    const plan = parseVisionPlan(
      {
        rooms: [
          {
            id: 'r1',
            name: 'L形客厅',
            areaType: 'living',
            poly: [
              [0.2, 0.2],
              [0.5, 0.2],
              [0.5, 0.4],
              [0.7, 0.4],
              [0.7, 0.7],
              [0.2, 0.7],
            ],
          },
          { id: 'r2', name: '主卧', areaType: 'bedroom', poly: rectNormPoly(0.72, 0.2, 0.92, 0.5) },
        ],
        placements: `
          r1 | L形客厅 | ceiling-ap     | 0.62 0.28
          r1 | L形客厅 | gateway        | 0.35 0.55
          r1 | L形客厅 | vrf-controller | 0.35 0.55
          r1 | L形客厅 | touch-panel    | 0.35 0.55
          -  | -       | switch-1       | 0.01 0.98
          r1 | L形客厅 | downlight      | 0.40 0.50
          r2 | 主卧    | camera         | 0.80 0.35
          r2 | 主卧    | switch-2       | 0.75 0.45
        `,
      },
      { includeLighting: false },
    )
    expect(plan.rooms).toHaveLength(2)
    for (const banned of ['downlight', 'camera', 'switch-1']) {
      expect(plan.placements.some((p) => p.deviceType === banned)).toBe(false)
    }
    expect(plan.placements).toHaveLength(5)

    for (const pt of plan.placements) {
      const owner = plan.rooms.find((r) => r.id === pt.roomId)!
      expect(pointInNormPoly(owner.poly, pt.x, pt.y)).toBe(true)
      expect(pt.canvasX).toBeGreaterThanOrEqual(18)
      expect(pt.canvasX).toBeLessThanOrEqual(1182)
      expect(pt.canvasY).toBeGreaterThanOrEqual(12)
      expect(pt.canvasY).toBeLessThanOrEqual(788)
    }

    const stacked = plan.placements.filter((p) =>
      ['gateway', 'vrf-controller', 'touch-panel'].includes(p.deviceType),
    )
    expect(stacked).toHaveLength(3)
    for (let i = 0; i < stacked.length; i++) {
      for (let j = i + 1; j < stacked.length; j++) {
        expect(
          Math.hypot(
            stacked[i].canvasX - stacked[j].canvasX,
            stacked[i].canvasY - stacked[j].canvasY,
          ),
        ).toBeGreaterThanOrEqual(24)
      }
    }
  })

  it('尊重用户已手画房间区域：作为锚点传给视觉 AI，绝不覆写用户区域且点位钳制在用户区域内', () => {
    const doc = decodeScene(makeProjectScene({ standardized: true, withUserAreas: true }))
    const sheet = doc.objects.find((o) => o.kind === 'sheet')!
    const anchors = extractExistingSheetAreaAnchors(doc, sheet)
    expect(anchors.map((a) => a.name)).toEqual(['手工客厅', '手工主卧'])

    const prompt = buildSmartPointsVisionPrompt({
      projectName: '大平层',
      sheetName: '一层',
      includeLighting: true,
      existingAreas: anchors,
    })
    for (const s of ['手工客厅', '手工主卧', '严格尊重用户划分']) expect(prompt).toContain(s)

    const plan = parseVisionPlan(
      {
        rooms: [
          { id: 'fake-room', name: '编造房间', areaType: 'kitchen', rect: [0.05, 0.05, 0.2, 0.2] },
        ],
        placements: [
          { roomId: anchors[0].id, room: '手工客厅', deviceType: 'gateway', x: 0.99, y: 0.99 },
          {
            roomId: anchors[1].id,
            room: '手工主卧',
            deviceType: 'curtain-track',
            x: 0.62,
            y: 0.25,
          },
        ],
      },
      {
        sheetX: sheet.x,
        sheetY: sheet.y,
        sheetWidth: sheet.w,
        sheetHeight: sheet.h,
        existingAreas: anchors,
      },
    )
    expect(plan.preservedExistingAreas).toBe(true)
    expect(plan.rooms.map((r) => r.name)).toEqual(['手工客厅', '手工主卧'])
    expect(pointInNormPoly(plan.rooms[0].poly, plan.placements[0].x, plan.placements[0].y)).toBe(
      true,
    )

    const applied = applyVisionSmartPlanToDoc(doc, sheet.sheetId, plan)
    expect(applied).toMatchObject({ addedAreas: 0, addedPoints: 2, removedPoints: 1 })
    expect(applied.doc.objects.filter((o) => o.kind === 'area').map((a) => a.name)).toEqual([
      '手工客厅',
      '手工主卧',
    ])
  })

  it('鉴权、门禁与扣费：未登录 401 / 未复刻 400 / 余额不足 402 均 0 扣费；主模型失败自动切备模型成功', async () => {
    const res401 = await POST(makePostReq('/api/projects/p1/point-map/smart-generate'), {
      params: Promise.resolve({ id: 'p1' }),
    })
    expect(res401.status).toBe(401)
    expect(env.ledger).toHaveLength(0)

    const user = env.setupProject('p-unstd', makeProjectScene({ standardized: false }))
    const resUnstd = await runSmart('p-unstd', user)
    expect(resUnstd.status).toBe(400)
    expect(resUnstd.body.ok).toBe(false)
    if (!resUnstd.body.ok) expect(resUnstd.body.code).toBe('FLOORPLAN_NOT_STANDARDIZED')
    expect(env.ledger).toHaveLength(0)

    const poorUser = env.setupProject('p-std', makeProjectScene({ standardized: true }), {
      balance: 1,
    })
    const models = TWO_MODELS()
    const res402 = await runSmart('p-std', poorUser, { deps: smartVisionDeps(models) })
    expect(res402.status).toBe(402)
    expect(env.balance).toBe(1)
    expect(env.ledger).toHaveLength(0)

    const richUser = env.setupProject('p-fallback', makeProjectScene({ standardized: true }))
    const calledModels: string[] = []
    const okRes = await runSmart('p-fallback', richUser, {
      deps: smartVisionDeps(models, {
        callVisionFn: vi.fn(async ({ models: ms }: { models: AiModelConfig[] }) => {
          const m = ms[0]!
          calledModels.push(m.id)
          return m.id === 'gemini-4-neon'
            ? null
            : visionReply(VALID_LARGE_FLAT_VISION_JSON, m, 1200)
        }),
      }),
    })
    expect(okRes.status).toBe(200)
    expect(okRes.body.ok).toBe(true)
    expect(calledModels).toEqual(['gemini-4-neon', 'qwen-3.7-plus'])
    expect(env.balance).toBe(18)
    expect(env.ledger.map((l) => l.delta)).toEqual([-2])
    if (okRes.body.ok) {
      expect(okRes.body).toMatchObject({
        charged: 2,
        modelId: 'qwen-3.7-plus',
        roomsCount: 5,
        addedAreas: 5,
        addedPoints: 16,
        removedPoints: 1,
      })
      const saved = env.projects.get('p-fallback')!.pointMap as StoredScene
      const sheets = sceneSheets(saved.elements, saved.files)
      const areas = sceneAreas(saved.elements, sheets)
      expect(areas.map((a) => a.name)).toEqual(['客厅', '餐厅', '厨房', '主卧', '玄关'])
      expect(scenePoints(saved.elements, sheets, areas)).toHaveLength(16)
    }
  })

  it('主备视觉模型全失败或返回非法结果时绝不回退假 7 房，#422 零泄露且单次原子退款 [-2, +2]', async () => {
    const user = env.setupProject('p-fail', makeProjectScene({ standardized: true }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failRes = await runSmart('p-fail', user, {
      deps: smartVisionDeps(TWO_MODELS(), {
        callVisionFn: vi.fn(async () => {
          throw new Error(`Upstream failed: ${CANARY_SECRET}`)
        }),
      }),
    })

    expect(failRes).toEqual(expectedRefund502('VISION_FAILED', 'smart'))
    const afterScene = env.projects.get('p-fail')!.pointMap as StoredScene
    const sheets = sceneSheets(afterScene.elements, afterScene.files)
    expect(sceneAreas(afterScene.elements, sheets)).toHaveLength(0)
    expect(scenePoints(afterScene.elements, sheets, [])).toHaveLength(1)
    env.expectRefunded(20)
    expect(JSON.stringify({ failRes, warnCalls: warn.mock.calls })).not.toContain(CANARY_SECRET)
  })

  it('280s 单一总墙钟预算与临界超时：触及上限必须整体失败且不写入结果、单次退款 [-2, +2]', async () => {
    const user = env.setupProject('p-timeout', makeProjectScene({ standardized: true }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const models = TWO_MODELS()
    const png = await makePngBuffer()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const callStarted = deferred()
    let capturedSignal: AbortSignal | undefined
    const slowVision = vi.fn(async ({ signal }: { signal?: AbortSignal }) => {
      capturedSignal = signal
      callStarted.resolve()
      await new Promise((r) => setTimeout(r, SMART_POINTS_TOTAL_TIMEOUT_MS))
      return visionReply(VALID_LARGE_FLAT_VISION_JSON, models[0]!, SMART_POINTS_TOTAL_TIMEOUT_MS)
    })

    const pending = runSmart('p-timeout', user, {
      deps: smartVisionDeps(models, { png, callVisionFn: slowVision }),
    })
    await callStarted.promise
    await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS)
    const res = await pending

    expect(capturedSignal?.aborted).toBe(true)
    expect(slowVision).toHaveBeenCalledTimes(1)
    expect(res).toEqual(expectedRefund502('UPSTREAM_TIMEOUT', 'smart'))
    env.expectRefunded(20)
    const saved = env.projects.get('p-timeout')!.pointMap as StoredScene
    expect(sceneAreas(saved.elements, sceneSheets(saved.elements, saved.files))).toHaveLength(0)
  })

  it('取锁边界超时：视觉在 279,999 ms 返回有效回包 + 项目行锁等待 2 ms（280,001 ms）必须返回 502、不覆盖原点位且单次退款', async () => {
    const originalPointMap = makeProjectScene({ standardized: true })
    const user = env.setupProject('p-lock-timeout', structuredClone(originalPointMap))
    env.projectLockDelayMs = 2
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const models = ONE_MODEL()
    const png = await makePngBuffer()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const visionStarted = deferred()
    const pending = runSmart('p-lock-timeout', user, {
      deps: smartVisionDeps(models, {
        png,
        callVisionFn: vi.fn(async () => {
          visionStarted.resolve()
          await new Promise((r) => setTimeout(r, SMART_POINTS_TOTAL_TIMEOUT_MS - 1))
          return visionReply(
            VALID_LARGE_FLAT_VISION_JSON,
            models[0]!,
            SMART_POINTS_TOTAL_TIMEOUT_MS - 1,
          )
        }),
      }),
    })
    await visionStarted.promise
    await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS - 1)
    await vi.advanceTimersByTimeAsync(2)
    const res = await pending

    expect(res).toEqual(expectedRefund502('UPSTREAM_TIMEOUT', 'smart'))
    expect(env.projectUpdateCount).toBe(0)
    expect(env.projects.get('p-lock-timeout')!.pointMap).toEqual(originalPointMap)
    env.expectRefunded(20)
  })

  it('FLOORPLAN_SMART_POINTS_CREDITS=0 时免费执行（0 扣费、0 账本写入）', async () => {
    process.env.FLOORPLAN_SMART_POINTS_CREDITS = '0'
    const user = env.setupProject('p-free', makeProjectScene({ standardized: true }), {
      balance: 0,
    })
    const res = await runSmart('p-free', user, {
      deps: smartVisionDeps(ONE_MODEL(), { reply: VALID_LARGE_FLAT_VISION_JSON }),
    })
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    if (res.body.ok) expect(res.body).toMatchObject({ charged: 0, addedPoints: 16 })
    expect(env.ledger).toHaveLength(0)
    expect(env.balance).toBe(0)
  })

  it.each([401, 500])(
    '走真实 callVision 通道遇上游 HTTP %i 含金丝雀响应体时零泄露、不回退假 7 房且单次退款',
    async (status) => {
      const savedDashKey = process.env.DASHSCOPE_API_KEY
      process.env.DASHSCOPE_API_KEY = 'test-vision-secret-key'
      const pid = `p-real-vision-${status}`
      const user = env.setupProject(pid, makeProjectScene({ standardized: true }))
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const dash = { channelId: 'dashscope', baseUrl: '', apiKeyEnv: 'DASHSCOPE_API_KEY' }
      const models = [
        makeVisionModel('gemini-4-neon', dash),
        makeVisionModel('qwen-3.7-plus', dash),
      ]
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { message: `Invalid key ${CANARY_SECRET}`, vendor_cost: 0.088 },
            }),
            { status },
          ),
      )
      vi.stubGlobal('fetch', fetchMock)
      try {
        const res = await runSmart(pid, user, { deps: smartVisionDeps(models) })
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(res).toEqual(expectedRefund502('VISION_FAILED', 'smart'))
        const serialized = JSON.stringify({
          res,
          warnCalls: warn.mock.calls,
          errorCalls: errorSpy.mock.calls,
        })
        expect(serialized).not.toContain(CANARY_SECRET)
        expect(serialized).not.toContain('vendor_cost')
        env.expectRefunded(20)
      } finally {
        if (savedDashKey === undefined) delete process.env.DASHSCOPE_API_KEY
        else process.env.DASHSCOPE_API_KEY = savedDashKey
      }
    },
  )

  it('Issue #584：主空间（客厅、车库等）漏配墙面开关时自动兜底补齐，且 preserve_only 模式绝不擅自新增', () => {
    const prompt = buildSmartPointsVisionPrompt({
      projectName: '西班牙独栋别墅',
      sheetName: '一层平面',
      includeLighting: true,
      existingAreas: [],
    })
    expect(prompt).toContain('开关覆盖核查')
    expect(prompt).toContain('车库则必配入口墙面开关 switch-1')
    expect(normalizeSmartPointDeviceType('ev_charger_wallbox')).toBe('ev-charger')
    expect(normalizeSmartPointDeviceType('cargador')).toBe('ev-charger')

    const plan = parseVisionPlan(
      {
        drawingType: 'plain_floorplan',
        hasExistingAnnotations: false,
        rooms: `
          r-living  | 客厅   | living  | 0.10 0.10 0.45 0.55
          r-garage  | 车库   | garage  | 0.50 0.10 0.90 0.55
          r-laundry | 洗衣房 | laundry | 0.50 0.60 0.85 0.88
        `,
        placements: `
          r-living  | 客厅   | downlight          | 0.25 0.30
          r-living  | 客厅   | gateway            | 0.35 0.45
          r-garage  | 车库   | ev_charger_wallbox | 0.55 0.30
          r-garage  | 车库   | garage_door_ctrl   | 0.72 0.16
          r-laundry | 洗衣房 | ceiling-light      | 0.68 0.74
        `,
      },
      { annotationMode: 'preserve_and_supplement' },
    )
    for (const [roomId, deviceType, roomIdx] of [
      ['r-living', 'switch-3', 0],
      ['r-garage', 'switch-1', 1],
      ['r-laundry', 'switch-1', 2],
    ] as const) {
      const sw = plan.placements.find((p) => p.roomId === roomId && p.deviceType === deviceType)
      expect(sw).toBeDefined()
      expect(pointInNormPoly(plan.rooms[roomIdx]!.poly, sw!.x, sw!.y)).toBe(true)
    }

    const preserveOnlyPlan = parseVisionPlan(
      {
        drawingType: 'lighting_plan',
        hasExistingAnnotations: true,
        rooms: 'r-living | 客厅 | living | 0.1 0.1 0.5 0.6',
        placements: 'r-living | 客厅 | downlight | 0.3 0.35 | original_plan',
      },
      { annotationMode: 'preserve_only' },
    )
    expect(preserveOnlyPlan.placements).toHaveLength(1)
    expect(preserveOnlyPlan.annotationSummary.supplementedCount).toBe(0)
  })

  it('Issue #681 P0-2：未规范复刻底图传入 allowOriginalFallback=true 时放行并基于原图布点且保留原图；默认仍返回 400', async () => {
    const user = env.setupProject('p-unstd-fb', makeProjectScene({ standardized: false }))

    const blocked = await runSmart('p-unstd-fb', user)
    expect(blocked.status).toBe(400)
    expect(blocked.body.ok).toBe(false)
    if (!blocked.body.ok) expect(blocked.body.code).toBe('FLOORPLAN_NOT_STANDARDIZED')

    const png = await makePngBuffer()
    const loadSpy = vi.fn(async (_arg: { sheet: { imageUrl?: string } }) => ({
      buffer: png,
      sourceWidth: 360,
      sourceHeight: 240,
    }))
    const allowed = await runSmart('p-unstd-fb', user, {
      allowOriginalFallback: true,
      deps: smartVisionDeps(ONE_MODEL(), {
        loadImage: loadSpy,
        reply: VALID_LARGE_FLAT_VISION_JSON,
      }),
    })

    expect(allowed.status).toBe(200)
    expect(allowed.body.ok).toBe(true)
    expect(loadSpy).toHaveBeenCalledTimes(1)
    expect(loadSpy.mock.calls[0]?.[0]?.sheet).toMatchObject({ imageUrl: ORIG_URL })
    expect(env.balance).toBe(18)
    const saved = env.projects.get('p-unstd-fb')?.pointMap as {
      files: Record<string, { dataURL?: string }>
    }
    expect(Object.values(saved.files).some((f) => f.dataURL === ORIG_URL)).toBe(true)
  })
})
