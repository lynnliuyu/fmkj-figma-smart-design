import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  balance: 20,
  ledger: [] as Array<{ user: string; delta: number; reason: string; balanceAfter: number }>,
  projects: new Map<string, Record<string, unknown>>(),
  currentUser: null as Record<string, unknown> | null,
  projectLockDelayMs: 0,
  projectUpdateCount: 0,
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: vi.fn(async () => state.currentUser),
  },
}))

vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (_payload: unknown, _id: string, run: (req: { transactionID: string }) => unknown) => {
      if (state.projectLockDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, state.projectLockDelayMs))
      }
      return run({ transactionID: 'tx-lock-smart-1' })
    },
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
        if (next < 0) {
          throw Object.assign(new Error('积分不足'), { status: 402 })
        }
        state.balance = next
        const entry = { ...creditData, balanceAfter: next }
        state.ledger.push(entry)
        return entry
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
          if (!existing) throw new Error('Not Found')
          const next = { ...existing, ...data, updatedAt: '2026-12-11T12:00:00.000Z' }
          state.projects.set(String(id), next)
          return next
        }
        return data
      },
    ),
  })),
}))

import { POST } from '@/app/api/projects/[id]/point-map/smart-generate/route'
import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import {
  autoGenerateSheetPoints,
  createArea,
  createPoint,
  createSheet,
} from '@/board/packs/smart-home/ops'
import { applyStandardizedSheetToStoredScene } from '@/lib/floorplan-backdrop'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import {
  compactScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type StoredScene,
} from '@/lib/point-scene'
import {
  applyVisionSmartPlanToDoc,
  buildSmartPointsVisionPrompt,
  extractExistingSheetAreaAnchors,
  getFloorplanSmartPointsCost,
  normalizeSmartPointDeviceType,
  parseAndValidateSmartPointsVisionResult,
  pointInNormPoly,
} from '@/lib/point-map-smart-vision-core'
import {
  SMART_POINTS_TOTAL_TIMEOUT_MS,
  smartGenerateProjectPoints,
} from '@/lib/point-map-smart-vision'
import type { User } from '@/payload-types'
import type { AiModelConfig } from '@/plugins/ai-copilot/templates'

function makeUser(id = 'user-1', balance = 20): User {
  state.balance = balance
  return {
    id,
    email: `${id}@example.com`,
    aiCredits: balance,
  } as unknown as User
}

function makeModel(id: string): AiModelConfig {
  return {
    id,
    name: id,
    provider: 'test',
    channelId: 'dashscope',
    tag: '',
    cost: 1,
    description: '',
    apiModel: id,
    baseUrl: 'https://api.example.invalid/v1',
    apiKeyEnv: 'TEST_VISION_KEY',
    enabled: true,
    isDefault: false,
  }
}

async function makePngBuffer(width = 360, height = 240): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: '#ffffff' },
  })
    .png()
    .toBuffer()
}

function makeProjectScene(opts?: {
  blank?: boolean
  standardized?: boolean
  withUserAreas?: boolean
}): StoredScene {
  if (opts?.blank) {
    return compactScene(
      [
        {
          id: 'blank-el',
          type: 'image',
          x: 0,
          y: 0,
          width: 1200,
          height: 800,
          fileId: BLANK_SHEET_FILE_ID,
          customData: { kind: 'sheet', sheetId: 'sh-blank', name: '空白' },
        },
      ],
      {
        [BLANK_SHEET_FILE_ID]: {
          id: BLANK_SHEET_FILE_ID,
          dataURL: BLANK_SHEET_URL,
          mimeType: 'image/svg+xml',
        },
      },
    )
  }

  let doc = createSheet(
    { objects: [] },
    { name: '一层大平层', fileId: 'file-sheet-1', mediaId: 'orig-media-1' },
  ).doc
  if (opts?.withUserAreas) {
    doc = createArea(doc, { x: 100, y: 100, w: 420, h: 320 }, 'living', '手工客厅').doc
    doc = createArea(doc, { x: 560, y: 100, w: 360, h: 320 }, 'bedroom', '手工主卧').doc
  }
  doc = createPoint(
    doc,
    { symbolId: 'switch-1', sizeCm: null, real: false, data: { deviceType: 'switch-1' } },
    { x: 200, y: 200 },
  ).doc

  const baseScene = compactScene(encodeDoc(doc), {
    'file-sheet-1': {
      id: 'file-sheet-1',
      dataURL: '/api/media/file/orig-plan.png',
      mimeType: 'image/png',
    },
  })

  if (!opts?.standardized) return baseScene

  const sheetId = sceneSheets(baseScene.elements, baseScene.files)[0]!.id
  const applied = applyStandardizedSheetToStoredScene({
    stored: baseScene,
    sheetId,
    standardizedUrl: '/api/media/file/std-plan.png',
    standardizedMediaId: 'std-media-1',
    originalImageUrl: '/api/media/file/orig-plan.png',
    originalMediaId: 'orig-media-1',
  })!
  return applied.pointMap
}

const VALID_LARGE_FLAT_VISION_JSON = JSON.stringify({
  rooms: [
    {
      id: 'r-living',
      name: '客厅',
      areaType: 'living',
      poly: [
        [0.48, 0.36],
        [0.9, 0.36],
        [0.9, 0.66],
        [0.48, 0.66],
      ],
    },
    {
      id: 'r-dining',
      name: '餐厅',
      areaType: 'dining',
      poly: [
        [0.3, 0.36],
        [0.48, 0.36],
        [0.48, 0.62],
        [0.3, 0.62],
      ],
    },
    {
      id: 'r-kitchen',
      name: '厨房',
      areaType: 'kitchen',
      poly: [
        [0.08, 0.4],
        [0.29, 0.4],
        [0.29, 0.62],
        [0.08, 0.62],
      ],
    },
    {
      id: 'r-master',
      name: '主卧',
      areaType: 'bedroom',
      poly: [
        [0.62, 0.14],
        [0.9, 0.14],
        [0.9, 0.35],
        [0.62, 0.35],
      ],
    },
    {
      id: 'r-entrance',
      name: '玄关',
      areaType: 'entrance',
      poly: [
        [0.32, 0.64],
        [0.46, 0.64],
        [0.46, 0.78],
        [0.32, 0.78],
      ],
    },
  ],
  placements: [
    {
      roomId: 'r-entrance',
      room: '玄关',
      deviceType: 'smart-lock',
      x: 0.39,
      y: 0.76,
      reason: '入户门',
    },
    {
      roomId: 'r-entrance',
      room: '玄关',
      deviceType: 'contact-sensor',
      x: 0.37,
      y: 0.75,
      reason: '入户门磁',
    },
    {
      roomId: 'r-entrance',
      room: '玄关',
      deviceType: 'motion-sensor',
      x: 0.39,
      y: 0.7,
      reason: '玄关顶面',
    },
    {
      roomId: 'r-living',
      room: '客厅',
      deviceType: 'gateway',
      x: 0.68,
      y: 0.62,
      reason: '电视柜旁',
    },
    {
      roomId: 'r-living',
      room: '客厅',
      deviceType: 'vrf-controller',
      x: 0.54,
      y: 0.42,
      reason: '客厅墙面',
    },
    {
      roomId: 'r-living',
      room: '客厅',
      deviceType: 'touch-panel',
      x: 0.52,
      y: 0.48,
      reason: '客厅主通道',
    },
    {
      roomId: 'r-living',
      room: '客厅',
      deviceType: 'curtain-track',
      x: 0.88,
      y: 0.51,
      reason: '东侧落地窗',
    },
    {
      roomId: 'r-living',
      room: '客厅',
      deviceType: 'ceiling-ap',
      x: 0.69,
      y: 0.5,
      reason: '客厅开阔顶面',
    },
    {
      roomId: 'r-living',
      room: '客厅',
      deviceType: 'downlight',
      x: 0.62,
      y: 0.46,
      reason: '客厅无主灯',
    },
    {
      roomId: 'r-dining',
      room: '餐厅',
      deviceType: 'switch-2',
      x: 0.34,
      y: 0.44,
      reason: '餐厅墙侧',
    },
    {
      roomId: 'r-dining',
      room: '餐厅',
      deviceType: 'pendant-light',
      x: 0.4,
      y: 0.49,
      reason: '餐桌正上方',
    },
    {
      roomId: 'r-kitchen',
      room: '厨房',
      deviceType: 'water-sensor',
      x: 0.14,
      y: 0.49,
      reason: '厨房水槽旁',
    },
    {
      roomId: 'r-kitchen',
      room: '厨房',
      deviceType: 'smoke-sensor',
      x: 0.19,
      y: 0.51,
      reason: '厨房顶面',
    },
    {
      roomId: 'r-master',
      room: '主卧',
      deviceType: 'switch-2',
      x: 0.65,
      y: 0.31,
      reason: '主卧门侧',
    },
    {
      roomId: 'r-master',
      room: '主卧',
      deviceType: 'curtain-track',
      x: 0.88,
      y: 0.24,
      reason: '主卧外窗内侧',
    },
    {
      roomId: 'r-master',
      room: '主卧',
      deviceType: 'ceiling-light',
      x: 0.76,
      y: 0.24,
      reason: '主卧主灯',
    },
  ],
  notes: '识别到 5 个真实空间并完成精准布点',
})

const CANARY_SECRET = 'sk-CANARY-SMART-POINTS-998877-INTERNAL-VENDOR'

describe('point-map-smart-vision 真视觉识图布点、几何钳制、用户区域锚点、脱敏与原子退款', () => {
  beforeEach(() => {
    state.balance = 20
    state.ledger = []
    state.projects.clear()
    state.currentUser = null
    state.projectLockDelayMs = 0
    state.projectUpdateCount = 0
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
    process.env.FLOORPLAN_SMART_POINTS_CREDITS = '0'
    expect(getFloorplanSmartPointsCost()).toBe(0)
    process.env.FLOORPLAN_SMART_POINTS_CREDITS = '5'
    expect(getFloorplanSmartPointsCost()).toBe(5)
    process.env.FLOORPLAN_SMART_POINTS_CREDITS = '-2'
    expect(getFloorplanSmartPointsCost()).toBe(2)
    process.env.FLOORPLAN_SMART_POINTS_CREDITS = '1.5'
    expect(getFloorplanSmartPointsCost()).toBe(2)
    process.env.FLOORPLAN_SMART_POINTS_CREDITS = 'abc'
    expect(getFloorplanSmartPointsCost()).toBe(2)
  })

  it('彻底废除假 7 房模板：ops.autoGenerateSheetPoints 在无手画房间时不生成假房间也不误删原有点位', () => {
    let doc = createSheet({ objects: [] }, { name: '一层', fileId: 'f1' }).doc
    doc = createPoint(
      doc,
      { symbolId: 'switch-2', sizeCm: null, real: false, data: { deviceType: 'switch-2' } },
      { x: 300, y: 260 },
    ).doc

    const res = autoGenerateSheetPoints(doc)
    expect(res.addedAreas).toBe(0)
    expect(res.addedPoints).toBe(0)
    expect(res.removedPoints).toBe(0)
    expect(res.doc.objects.filter((o) => o.kind === 'area')).toHaveLength(0)
    expect(res.doc.objects.filter((o) => o.kind === 'symbol')).toHaveLength(1)
  })

  it('几何边界钳制 + 凹多边形回拉 + 去重叠 + 禁用卧室摄像头 + 关闭照明过滤', () => {
    expect(normalizeSmartPointDeviceType('smart_lock')).toBe('smart-lock')
    expect(normalizeSmartPointDeviceType('wifi_ap')).toBe('ap-node')
    expect(normalizeSmartPointDeviceType('water_leak_sensor')).toBe('water-sensor')

    // 构造 L 形凹多边形客厅（右上角 [0.5..0.7, 0.2..0.4] 为凹角外部）
    const lRoomPoly = [
      [0.2, 0.2],
      [0.5, 0.2],
      [0.5, 0.4],
      [0.7, 0.4],
      [0.7, 0.7],
      [0.2, 0.7],
    ]
    const bedroomPoly = [
      [0.72, 0.2],
      [0.92, 0.2],
      [0.92, 0.5],
      [0.72, 0.5],
    ]

    const raw = JSON.stringify({
      rooms: [
        { id: 'r1', name: 'L形客厅', areaType: 'living', poly: lRoomPoly },
        { id: 'r2', name: '主卧', areaType: 'bedroom', poly: bedroomPoly },
      ],
      placements: [
        // 故意放在 L 形凹角外侧 (0.62, 0.28) → 必须被钳制回 L 形内部
        { roomId: 'r1', room: 'L形客厅', deviceType: 'ceiling-ap', x: 0.62, y: 0.28 },
        // 三个点故意叠在同一坐标 (0.35, 0.55) → 必须去重叠且全落在 L 形内部
        { roomId: 'r1', room: 'L形客厅', deviceType: 'gateway', x: 0.35, y: 0.55 },
        { roomId: 'r1', room: 'L形客厅', deviceType: 'vrf-controller', x: 0.35, y: 0.55 },
        { roomId: 'r1', room: 'L形客厅', deviceType: 'touch-panel', x: 0.35, y: 0.55 },
        // 飞到图外远端空白区且无 roomId → 必须丢弃
        { deviceType: 'switch-1', x: 0.01, y: 0.98 },
        // 照明点位在 includeLighting=false 时必须被过滤
        { roomId: 'r1', room: 'L形客厅', deviceType: 'downlight', x: 0.4, y: 0.5 },
        // 卧室监控摄像头必须被拦截
        { roomId: 'r2', room: '主卧', deviceType: 'camera', x: 0.8, y: 0.35 },
        // 主卧合法开关
        { roomId: 'r2', room: '主卧', deviceType: 'switch-2', x: 0.75, y: 0.45 },
      ],
    })

    const plan = parseAndValidateSmartPointsVisionResult(raw, {
      sheetX: 0,
      sheetY: 0,
      sheetWidth: 1200,
      sheetHeight: 800,
      includeLighting: false,
      existingAreas: [],
    })

    expect(plan.rooms).toHaveLength(2)
    expect(plan.placements.some((p) => p.deviceType === 'downlight')).toBe(false)
    expect(plan.placements.some((p) => p.deviceType === 'camera')).toBe(false)
    expect(plan.placements.some((p) => p.deviceType === 'switch-1')).toBe(false)
    expect(plan.placements).toHaveLength(5)

    // 每个点位都必须严格落在所属房间多边形内部
    for (const pt of plan.placements) {
      const owner = plan.rooms.find((r) => r.id === pt.roomId)!
      expect(pointInNormPoly(owner.poly, pt.x, pt.y)).toBe(true)
      expect(pt.canvasX).toBeGreaterThanOrEqual(18)
      expect(pt.canvasX).toBeLessThanOrEqual(1182)
      expect(pt.canvasY).toBeGreaterThanOrEqual(12)
      expect(pt.canvasY).toBeLessThanOrEqual(788)
    }

    // 原先重叠在 (0.35, 0.55) 的 3 个点位间距必须 >= 24 画布单位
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
    const scene = makeProjectScene({ standardized: true, withUserAreas: true })
    const doc = decodeScene(scene)
    const sheet = doc.objects.find((o) => o.kind === 'sheet')!
    const anchors = extractExistingSheetAreaAnchors(doc, sheet)
    expect(anchors.map((a) => a.name)).toEqual(['手工客厅', '手工主卧'])

    const prompt = buildSmartPointsVisionPrompt({
      projectName: '大平层',
      sheetName: '一层',
      includeLighting: true,
      existingAreas: anchors,
    })
    expect(prompt).toContain('手工客厅')
    expect(prompt).toContain('手工主卧')
    expect(prompt).toContain('严格尊重用户划分')

    // 即使视觉 AI 试图输出另外的假房间，也必须严格保留用户手画的 2 个区域
    const aiResp = JSON.stringify({
      rooms: [
        {
          id: 'fake-room',
          name: '编造房间',
          areaType: 'kitchen',
          rect: [0.05, 0.05, 0.2, 0.2],
        },
      ],
      placements: [
        { roomId: anchors[0].id, room: '手工客厅', deviceType: 'gateway', x: 0.99, y: 0.99 },
        { roomId: anchors[1].id, room: '手工主卧', deviceType: 'curtain-track', x: 0.62, y: 0.25 },
      ],
    })
    const plan = parseAndValidateSmartPointsVisionResult(aiResp, {
      sheetX: sheet.x,
      sheetY: sheet.y,
      sheetWidth: sheet.w,
      sheetHeight: sheet.h,
      includeLighting: true,
      existingAreas: anchors,
    })
    expect(plan.preservedExistingAreas).toBe(true)
    expect(plan.rooms.map((r) => r.name)).toEqual(['手工客厅', '手工主卧'])
    // 第 1 个点故意在 (0.99, 0.99) 区域外，必须被钳制回「手工客厅」内部
    expect(pointInNormPoly(plan.rooms[0].poly, plan.placements[0].x, plan.placements[0].y)).toBe(
      true,
    )

    const applied = applyVisionSmartPlanToDoc(doc, sheet.sheetId, plan)
    expect(applied.addedAreas).toBe(0)
    expect(applied.addedPoints).toBe(2)
    expect(applied.removedPoints).toBe(1)
    const finalAreas = applied.doc.objects.filter((o) => o.kind === 'area')
    expect(finalAreas.map((a) => a.name)).toEqual(['手工客厅', '手工主卧'])
  })

  it('鉴权、门禁与扣费：未登录 401 / 未复刻 400 / 余额不足 402 均 0 扣费；主模型失败自动切备模型成功', async () => {
    const res401 = await POST(
      new Request('http://localhost:3000/api/projects/p1/point-map/smart-generate', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: 'p1' }) },
    )
    expect(res401.status).toBe(401)
    expect(state.ledger).toHaveLength(0)

    const user = makeUser('u-owner', 20)
    // 未规范复刻 -> 400 FLOORPLAN_NOT_STANDARDIZED 且 0 扣费
    state.projects.set('p-unstd', {
      id: 'p-unstd',
      name: '未复刻项目',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeProjectScene({ standardized: false }),
    })
    const resUnstd = await smartGenerateProjectPoints({ projectId: 'p-unstd', user })
    expect(resUnstd.status).toBe(400)
    expect(resUnstd.body.ok).toBe(false)
    if (!resUnstd.body.ok) expect(resUnstd.body.code).toBe('FLOORPLAN_NOT_STANDARDIZED')
    expect(state.ledger).toHaveLength(0)

    // 余额不足 -> 402 且 0 扣费
    const poorUser = makeUser('u-poor', 1)
    state.projects.set('p-std', {
      id: 'p-std',
      name: '大平层实测',
      status: 'active',
      owner: poorUser.id,
      collaborators: [],
      pointMap: makeProjectScene({ standardized: true }),
    })
    const models = [makeModel('gemini-4-neon'), makeModel('qwen-3.7-plus')]
    const png = await makePngBuffer()
    const res402 = await smartGenerateProjectPoints({
      projectId: 'p-std',
      user: poorUser,
      deps: {
        getModels: async () => models,
        loadImage: async () => ({ buffer: png, sourceWidth: 360, sourceHeight: 240 }),
        encodeImage: async () => 'data:image/png;base64,AA==',
      },
    })
    expect(res402.status).toBe(402)
    expect(state.balance).toBe(1)
    expect(state.ledger).toHaveLength(0)

    // 主模型 Gemini 4 Neon 返回空 -> 自动切换备模型 Qwen 3.7 Plus 成功，扣 2 积分并落库真实房间与点位
    const richUser = makeUser('u-rich', 20)
    state.projects.set('p-fallback', {
      id: 'p-fallback',
      name: '大平层实测',
      status: 'active',
      owner: richUser.id,
      collaborators: [],
      pointMap: makeProjectScene({ standardized: true }),
    })
    const calledModels: string[] = []
    const callVisionFn = vi.fn(async ({ models: ms }: { models: AiModelConfig[] }) => {
      const m = ms[0]!
      calledModels.push(m.id)
      if (m.id === 'gemini-4-neon') return null
      return {
        text: VALID_LARGE_FLAT_VISION_JSON,
        usage: null,
        model: m,
        durationMs: 1200,
      }
    })
    const okRes = await smartGenerateProjectPoints({
      projectId: 'p-fallback',
      user: richUser,
      deps: {
        getModels: async () => models,
        loadImage: async () => ({ buffer: png, sourceWidth: 360, sourceHeight: 240 }),
        encodeImage: async () => 'data:image/png;base64,AA==',
        callVisionFn: callVisionFn as never,
      },
    })
    expect(okRes.status).toBe(200)
    expect(okRes.body.ok).toBe(true)
    expect(calledModels).toEqual(['gemini-4-neon', 'qwen-3.7-plus'])
    expect(state.balance).toBe(18)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2])
    if (okRes.body.ok) {
      expect(okRes.body.charged).toBe(2)
      expect(okRes.body.modelId).toBe('qwen-3.7-plus')
      expect(okRes.body.roomsCount).toBe(5)
      expect(okRes.body.addedAreas).toBe(5)
      expect(okRes.body.addedPoints).toBe(16)
      expect(okRes.body.removedPoints).toBe(1)
      const saved = state.projects.get('p-fallback')!.pointMap as StoredScene
      const sheets = sceneSheets(saved.elements, saved.files)
      const areas = sceneAreas(saved.elements, sheets)
      const pts = scenePoints(saved.elements, sheets, areas)
      expect(areas.map((a) => a.name)).toEqual(['客厅', '餐厅', '厨房', '主卧', '玄关'])
      expect(pts).toHaveLength(16)
    }
  })

  it('主备视觉模型全失败或返回非法结果时绝不回退假 7 房，#422 零泄露且单次原子退款 [-2, +2]', async () => {
    const user = makeUser('u-fail', 20)
    const initialPointMap = makeProjectScene({ standardized: true })
    state.projects.set('p-fail', {
      id: 'p-fail',
      name: '异常脱敏校验',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: initialPointMap,
    })
    const png = await makePngBuffer()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const models = [makeModel('gemini-4-neon'), makeModel('qwen-3.7-plus')]

    const failCallVision = vi.fn(async () => {
      throw new Error(`Upstream failed: ${CANARY_SECRET}`)
    })

    const failRes = await smartGenerateProjectPoints({
      projectId: 'p-fail',
      user,
      deps: {
        getModels: async () => models,
        loadImage: async () => ({ buffer: png, sourceWidth: 360, sourceHeight: 240 }),
        encodeImage: async () => 'data:image/png;base64,AA==',
        callVisionFn: failCallVision as never,
      },
    })

    expect(failRes).toEqual({
      status: 502,
      body: {
        ok: false,
        code: 'VISION_FAILED',
        error: 'AI 视觉智能布点服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
        refunded: true,
        refundedCredits: 2,
      },
    })
    // 绝不静默盖假 7 房，原图纸保持 0 区域与原 1 点位不变
    const afterScene = state.projects.get('p-fail')!.pointMap as StoredScene
    const sheets = sceneSheets(afterScene.elements, afterScene.files)
    expect(sceneAreas(afterScene.elements, sheets)).toHaveLength(0)
    expect(scenePoints(afterScene.elements, sheets, [])).toHaveLength(1)
    // 退款发生且仅发生一次
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
    // 金丝雀零泄露
    const serialized = JSON.stringify({ failRes, warnCalls: warn.mock.calls })
    expect(serialized).not.toContain(CANARY_SECRET)
  })

  it('280s 单一总墙钟预算与临界超时：触及上限必须整体失败且不写入结果、单次退款 [-2, +2]', async () => {
    const user = makeUser('u-timeout', 20)
    state.projects.set('p-timeout', {
      id: 'p-timeout',
      name: '超时预算校验',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeProjectScene({ standardized: true }),
    })
    const png = await makePngBuffer()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const models = [makeModel('gemini-4-neon'), makeModel('qwen-3.7-plus')]

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    let onCall!: () => void
    const callStarted = new Promise<void>((resolve) => {
      onCall = resolve
    })
    let capturedSignal: AbortSignal | undefined
    const slowVision = vi.fn(async ({ signal }: { signal?: AbortSignal }) => {
      capturedSignal = signal
      onCall()
      // 模拟在恰好到达 280s 边界时才返回（即使返回合法 JSON 也必须按超时拦截！）
      await new Promise((resolve) => setTimeout(resolve, SMART_POINTS_TOTAL_TIMEOUT_MS))
      return {
        text: VALID_LARGE_FLAT_VISION_JSON,
        usage: null,
        model: models[0]!,
        durationMs: SMART_POINTS_TOTAL_TIMEOUT_MS,
      }
    })

    const pending = smartGenerateProjectPoints({
      projectId: 'p-timeout',
      user,
      deps: {
        getModels: async () => models,
        loadImage: async () => ({ buffer: png, sourceWidth: 360, sourceHeight: 240 }),
        encodeImage: async () => 'data:image/png;base64,AA==',
        callVisionFn: slowVision as never,
      },
    })

    await callStarted
    await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS)
    const res = await pending

    expect(capturedSignal?.aborted).toBe(true)
    expect(slowVision).toHaveBeenCalledTimes(1)
    expect(res).toEqual({
      status: 502,
      body: {
        ok: false,
        code: 'UPSTREAM_TIMEOUT',
        error: 'AI 视觉智能布点服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
        refunded: true,
        refundedCredits: 2,
      },
    })
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
    const saved = state.projects.get('p-timeout')!.pointMap as StoredScene
    const sheets = sceneSheets(saved.elements, saved.files)
    expect(sceneAreas(saved.elements, sheets)).toHaveLength(0)
  })

  it('取锁边界超时：视觉在 279,999 ms 返回有效回包 + 项目行锁等待 2 ms（280,001 ms）必须返回 502、不覆盖原点位且单次退款', async () => {
    const user = makeUser('u-lock-timeout', 20)
    const originalPointMap = makeProjectScene({ standardized: true })
    state.projects.set('p-lock-timeout', {
      id: 'p-lock-timeout',
      name: '锁等待穿透边界校验',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: structuredClone(originalPointMap),
    })
    state.projectLockDelayMs = 2
    const png = await makePngBuffer()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const models = [makeModel('gemini-4-neon')]

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    let onVisionCall!: () => void
    const visionStarted = new Promise<void>((resolve) => {
      onVisionCall = resolve
    })
    const nearEdgeVision = vi.fn(async () => {
      onVisionCall()
      // 距离 280s 上限仅剩 1ms 时拿到合法视觉回包
      await new Promise((resolve) => setTimeout(resolve, SMART_POINTS_TOTAL_TIMEOUT_MS - 1))
      return {
        text: VALID_LARGE_FLAT_VISION_JSON,
        usage: null,
        model: models[0]!,
        durationMs: SMART_POINTS_TOTAL_TIMEOUT_MS - 1,
      }
    })

    const pending = smartGenerateProjectPoints({
      projectId: 'p-lock-timeout',
      user,
      deps: {
        getModels: async () => models,
        loadImage: async () => ({ buffer: png, sourceWidth: 360, sourceHeight: 240 }),
        encodeImage: async () => 'data:image/png;base64,AA==',
        callVisionFn: nearEdgeVision as never,
      },
    })

    await visionStarted
    // 推进 279,999 ms 视觉回包完成并进入 withProjectLock，再推进 2 ms 模拟行锁等待（总计 280,001 ms）
    await vi.advanceTimersByTimeAsync(SMART_POINTS_TOTAL_TIMEOUT_MS - 1)
    await vi.advanceTimersByTimeAsync(2)
    const res = await pending

    expect(res).toEqual({
      status: 502,
      body: {
        ok: false,
        code: 'UPSTREAM_TIMEOUT',
        error: 'AI 视觉智能布点服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
        refunded: true,
        refundedCredits: 2,
      },
    })
    // 绝不执行更新持久化，原房间与点位逐对象保持不变
    expect(state.projectUpdateCount).toBe(0)
    expect(state.projects.get('p-lock-timeout')!.pointMap).toEqual(originalPointMap)
    // 原子单次退款 [-2, +2]，余额完整恢复
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
  })

  it('FLOORPLAN_SMART_POINTS_CREDITS=0 时免费执行（0 扣费、0 账本写入）', async () => {
    process.env.FLOORPLAN_SMART_POINTS_CREDITS = '0'
    const user = makeUser('u-free', 0)
    state.projects.set('p-free', {
      id: 'p-free',
      name: '免费模式校验',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeProjectScene({ standardized: true }),
    })
    const png = await makePngBuffer()
    const models = [makeModel('gemini-4-neon')]
    const res = await smartGenerateProjectPoints({
      projectId: 'p-free',
      user,
      deps: {
        getModels: async () => models,
        loadImage: async () => ({ buffer: png, sourceWidth: 360, sourceHeight: 240 }),
        encodeImage: async () => 'data:image/png;base64,AA==',
        callVisionFn: vi.fn(async () => ({
          text: VALID_LARGE_FLAT_VISION_JSON,
          usage: null,
          model: models[0]!,
          durationMs: 600,
        })) as never,
      },
    })
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    if (res.body.ok) {
      expect(res.body.charged).toBe(0)
      expect(res.body.addedPoints).toBe(16)
    }
    expect(state.ledger).toHaveLength(0)
    expect(state.balance).toBe(0)
  })

  it.each([401, 500])(
    '走真实 callVision 通道遇上游 HTTP %i 含金丝雀响应体时零泄露、不回退假 7 房且单次退款',
    async (status) => {
      const savedDashKey = process.env.DASHSCOPE_API_KEY
      process.env.DASHSCOPE_API_KEY = 'test-vision-secret-key'
      const user = makeUser(`u-real-vision-${status}`, 20)
      state.projects.set(`p-real-vision-${status}`, {
        id: `p-real-vision-${status}`,
        name: '真实通道脱敏校验',
        status: 'active',
        owner: user.id,
        collaborators: [],
        pointMap: makeProjectScene({ standardized: true }),
      })
      const png = await makePngBuffer()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const models: AiModelConfig[] = [
        {
          ...makeModel('gemini-4-neon'),
          channelId: 'dashscope',
          baseUrl: '',
          apiKeyEnv: 'DASHSCOPE_API_KEY',
        },
        {
          ...makeModel('qwen-3.7-plus'),
          channelId: 'dashscope',
          baseUrl: '',
          apiKeyEnv: 'DASHSCOPE_API_KEY',
        },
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
        const res = await smartGenerateProjectPoints({
          projectId: `p-real-vision-${status}`,
          user,
          deps: {
            getModels: async () => models,
            loadImage: async () => ({ buffer: png, sourceWidth: 360, sourceHeight: 240 }),
            encodeImage: async () => 'data:image/png;base64,AA==',
          },
        })

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(res).toEqual({
          status: 502,
          body: {
            ok: false,
            code: 'VISION_FAILED',
            error: 'AI 视觉智能布点服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
            refunded: true,
            refundedCredits: 2,
          },
        })
        const serialized = JSON.stringify({
          res,
          warnCalls: warn.mock.calls,
          errorCalls: errorSpy.mock.calls,
        })
        expect(serialized).not.toContain(CANARY_SECRET)
        expect(serialized).not.toContain('vendor_cost')
        expect(state.balance).toBe(20)
        expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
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

    const rawMissedSwitch = JSON.stringify({
      drawingType: 'plain_floorplan',
      hasExistingAnnotations: false,
      rooms: [
        {
          id: 'r-living',
          name: '客厅',
          areaType: 'living',
          poly: [
            [0.1, 0.1],
            [0.45, 0.1],
            [0.45, 0.55],
            [0.1, 0.55],
          ],
        },
        {
          id: 'r-garage',
          name: '车库',
          areaType: 'garage',
          poly: [
            [0.5, 0.1],
            [0.9, 0.1],
            [0.9, 0.55],
            [0.5, 0.55],
          ],
        },
        {
          id: 'r-laundry',
          name: '洗衣房',
          areaType: 'laundry',
          poly: [
            [0.5, 0.6],
            [0.85, 0.6],
            [0.85, 0.88],
            [0.5, 0.88],
          ],
        },
      ],
      placements: [
        // 客厅有筒灯与网关，但漏配墙面开关
        { roomId: 'r-living', room: '客厅', deviceType: 'downlight', x: 0.25, y: 0.3 },
        { roomId: 'r-living', room: '客厅', deviceType: 'gateway', x: 0.35, y: 0.45 },
        // 车库有充电桩与车库门控，但漏配墙面开关
        { roomId: 'r-garage', room: '车库', deviceType: 'ev_charger_wallbox', x: 0.55, y: 0.3 },
        { roomId: 'r-garage', room: '车库', deviceType: 'garage_door_ctrl', x: 0.72, y: 0.16 },
        // 洗衣房有吸顶灯但无任何开关/传感器
        { roomId: 'r-laundry', room: '洗衣房', deviceType: 'ceiling-light', x: 0.68, y: 0.74 },
      ],
    })

    const plan = parseAndValidateSmartPointsVisionResult(rawMissedSwitch, {
      sheetX: 0,
      sheetY: 0,
      sheetWidth: 1200,
      sheetHeight: 800,
      includeLighting: true,
      existingAreas: [],
      annotationMode: 'preserve_and_supplement',
    })

    const livingSwitch = plan.placements.find(
      (p) => p.roomId === 'r-living' && p.deviceType === 'switch-3',
    )
    const garageSwitch = plan.placements.find(
      (p) => p.roomId === 'r-garage' && p.deviceType === 'switch-1',
    )
    const laundrySwitch = plan.placements.find(
      (p) => p.roomId === 'r-laundry' && p.deviceType === 'switch-1',
    )
    expect(livingSwitch).toBeDefined()
    expect(garageSwitch).toBeDefined()
    expect(laundrySwitch).toBeDefined()
    // 兜底开关必须落在对应房间多边形内
    expect(pointInNormPoly(plan.rooms[0]!.poly, livingSwitch!.x, livingSwitch!.y)).toBe(true)
    expect(pointInNormPoly(plan.rooms[1]!.poly, garageSwitch!.x, garageSwitch!.y)).toBe(true)
    expect(pointInNormPoly(plan.rooms[2]!.poly, laundrySwitch!.x, laundrySwitch!.y)).toBe(true)

    // preserve_only 模式面对原图自带标注时严禁兜底新增开关
    const rawOriginalOnly = JSON.stringify({
      drawingType: 'lighting_plan',
      hasExistingAnnotations: true,
      rooms: [
        {
          id: 'r-living',
          name: '客厅',
          areaType: 'living',
          poly: [
            [0.1, 0.1],
            [0.5, 0.1],
            [0.5, 0.6],
            [0.1, 0.6],
          ],
        },
      ],
      placements: [
        {
          roomId: 'r-living',
          room: '客厅',
          deviceType: 'downlight',
          x: 0.3,
          y: 0.35,
          origin: 'original_plan',
        },
      ],
    })
    const preserveOnlyPlan = parseAndValidateSmartPointsVisionResult(rawOriginalOnly, {
      sheetX: 0,
      sheetY: 0,
      sheetWidth: 1200,
      sheetHeight: 800,
      includeLighting: true,
      existingAreas: [],
      annotationMode: 'preserve_only',
    })
    expect(preserveOnlyPlan.placements).toHaveLength(1)
    expect(preserveOnlyPlan.annotationSummary.supplementedCount).toBe(0)
  })

  it('Issue #681 P0-2：未规范复刻底图传入 allowOriginalFallback=true 时放行并基于原图布点且保留原图；默认仍返回 400', async () => {
    const user = makeUser('u-fallback', 20)
    const unstdScene = makeProjectScene({ standardized: false })
    state.projects.set('p-unstd-fb', {
      id: 'p-unstd-fb',
      name: '原图兜底布点项目',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: unstdScene,
    })

    // 默认未传 allowOriginalFallback 时维持 400 门禁
    const blocked = await smartGenerateProjectPoints({ projectId: 'p-unstd-fb', user })
    expect(blocked.status).toBe(400)
    expect(blocked.body.ok).toBe(false)
    if (!blocked.body.ok) expect(blocked.body.code).toBe('FLOORPLAN_NOT_STANDARDIZED')

    // 显式 allowOriginalFallback: true 放行，直接读取原图并完成扣费与布点，原图 URL 完整保留
    const png = await makePngBuffer()
    const loadSpy = vi.fn(async (_arg: { sheet: { imageUrl?: string } }) => ({
      buffer: png,
      sourceWidth: 360,
      sourceHeight: 240,
    }))
    const visionSpy = vi.fn(async ({ models: ms }: { models: AiModelConfig[] }) => ({
      text: VALID_LARGE_FLAT_VISION_JSON,
      usage: null,
      model: ms[0]!,
      durationMs: 800,
    }))
    const allowed = await smartGenerateProjectPoints({
      projectId: 'p-unstd-fb',
      user,
      allowOriginalFallback: true,
      deps: {
        getModels: async () => [makeModel('gemini-4-neon')],
        loadImage: loadSpy,
        encodeImage: async () => 'data:image/png;base64,AA==',
        callVisionFn: visionSpy as never,
      },
    })

    expect(allowed.status).toBe(200)
    expect(allowed.body.ok).toBe(true)
    expect(loadSpy).toHaveBeenCalledTimes(1)
    expect(loadSpy.mock.calls[0]?.[0]?.sheet).toMatchObject({
      imageUrl: '/api/media/file/orig-plan.png',
    })
    expect(state.balance).toBe(18)
    // 原图文件 URL 未被覆盖
    const savedPointMap = state.projects.get('p-unstd-fb')?.pointMap as {
      files: Record<string, { dataURL?: string }>
    }
    expect(
      Object.values(savedPointMap.files).some((f) => f.dataURL === '/api/media/file/orig-plan.png'),
    ).toBe(true)
  })
})
