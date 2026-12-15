import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { applyStandardizedSheetToStoredScene } from '@/lib/floorplan-backdrop'
import { analyzeScene, buildSheetElements, type StoredScene } from '@/lib/point-scene'
import { quoteTotals } from '@/lib/quotes'

import { coreToolHandlers } from './core-handlers'
import { pointMapToolHandlers } from './point-map-handlers'

/**
 * create_or_update_quote 的「改明细」分支：AI 只提交动过的行，handler 先读全量再合并，
 * 未提到的行必须原样进入写库 payload（不能因为 saveQuoteInput 是全量替换就丢行）。
 * 用 mock 的 payload 断言最终写库的 items；金额由本测试的假 update 按 quoteTotals 重算，
 * 证明写进去的明细确实驱动了合计。
 */
const mocks = vi.hoisted(() => ({
  findByID: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  find: vi.fn(),
  count: vi.fn(),
  getCatalog: vi.fn(),
  loadImageDataUrlForVision: vi.fn(),
  callVision: vi.fn(),
}))

vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: vi.fn(async () => [{ id: 'project' }]),
  withPostgresTransaction: (_payload: unknown, run: (req: object) => unknown) =>
    run({ transactionID: 'test' }),
}))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => mocks),
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: mocks.getCatalog,
  getCompanyInfo: vi.fn(async () => ({ quoteNotes: null })),
  resolveMediaUrl: vi.fn((v: unknown) => (typeof v === 'string' ? v : null)),
}))

vi.mock('../vision', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../vision')>()
  return {
    ...orig,
    loadImageDataUrlForVision: mocks.loadImageDataUrlForVision,
    callVision: mocks.callVision,
  }
})

const storedQuote = () => ({
  id: 'q1',
  title: '报价A',
  status: 'draft',
  discount: 0,
  notes: null,
  fees: [],
  items: [
    {
      id: 'r1',
      product: 'p1',
      deviceType: 'switch-3',
      image: null,
      name: '客厅灯',
      shortName: '旧短名',
      sku: 'S1',
      unit: '个',
      price: 100,
      quantity: 2,
    },
    {
      id: 'r2',
      product: null,
      deviceType: 'switch-3',
      image: null,
      name: '卧室灯',
      sku: 'S2',
      unit: '个',
      price: 50,
      quantity: 1,
    },
  ],
})

const product = (id: string, deviceType: string, price = 88) => ({
  id,
  status: 'active',
  deviceType,
  name: `产品${id}`,
  shortName: `短名${id}`,
  sku: `SKU-${id}`,
  unit: '个',
  price,
  image: null,
  platforms: ['通用'],
  brand: null,
})

const userId = 'u1'
const ctx = () => ({
  user: { id: userId } as never,
  projectId: 'proj1',
  project: null,
  mutated: false,
})

/** 最近一次 payload.update 的 data */
const lastUpdateData = () =>
  mocks.update.mock.calls.at(-1)?.[0]?.data as { items: unknown[]; total?: number }

beforeEach(() => {
  mocks.findByID.mockReset()
  mocks.create.mockReset().mockResolvedValue({ id: 'new-quote', total: 588 })
  mocks.update.mockReset()
  mocks.find.mockReset().mockResolvedValue({ docs: [], totalDocs: 0 })
  mocks.count.mockReset().mockResolvedValue({ totalDocs: 0 })
  mocks.getCatalog.mockReset().mockResolvedValue([product('p1', 'switch-3', 100)])
  mocks.loadImageDataUrlForVision.mockReset().mockResolvedValue('data:image/png;base64,ZmFrZQ==')
  mocks.callVision.mockReset()
  mocks.findByID.mockResolvedValue(storedQuote())
  // 假集合 hook：按写库的明细重算合计，模拟 Quotes.beforeChange 的行为
  mocks.update.mockImplementation(async ({ data }: { data: never }) => {
    const d = data as { items?: unknown[]; fees?: unknown[]; discount?: number }
    const { total } = quoteTotals(
      (d.items ?? []) as never,
      (d.fees ?? []) as never,
      d.discount ?? 0,
    )
    return { ...(d as object), id: 'q1', total }
  })
})

describe('create_or_update_quote 按点位新建', () => {
  it.each([true, false])('按 AP 类型配单（存在合格 AP：%s）', async (hasAp) => {
    const assignedLamp = { ...product('assigned-light', 'ceiling-light'), name: '普通吸顶灯' }
    const mislabeledLamp = { ...product('wrong-ap', 'ap-node'), name: 'Yeelight 客厅灯' }
    const ap = { ...product('real-ap', 'ap-node', 250), name: 'Wi-Fi AP' }
    const gateway = product('hub', 'gateway')
    mocks.getCatalog.mockResolvedValue([
      assignedLamp,
      mislabeledLamp,
      gateway,
      ...(hasAp ? [ap] : []),
    ])
    mocks.findByID.mockResolvedValue({
      status: 'active',
      platform: '米家',
      defaultProducts: { 'ap-node': mislabeledLamp.id },
      pointMap: {
        elements: [
          { customData: { deviceType: 'wifi-ap', productId: assignedLamp.id } },
          { customData: { deviceType: 'ap', productId: mislabeledLamp.id } },
          { customData: { deviceType: 'gateway' } },
          { customData: { deviceType: 'ceiling-light', productId: assignedLamp.id } },
        ],
      },
    })

    const { result } = await coreToolHandlers.create_or_update_quote({}, ctx())
    expect(result).toMatchObject({ pendingPoints: hasAp ? 0 : 2 })
    const savedQuote = mocks.create.mock.calls.find(([request]) => request.collection === 'quotes')
    expect(savedQuote?.[0].data.items).toEqual([
      expect.objectContaining({
        product: assignedLamp.id,
        deviceType: 'ceiling-light',
        quantity: 1,
      }),
      expect.objectContaining({ product: gateway.id, deviceType: 'gateway', quantity: 1 }),
      ...(hasAp
        ? [expect.objectContaining({ product: ap.id, deviceType: 'ap-node', quantity: 2 })]
        : []),
    ])
  })
})

it.each(['noir', 'grove'])('打印链接保留文档风格 %s 与方案模板', async (style) => {
  const context = {
    ...ctx(),
    projectId: 'p1',
    project: { project: { name: '示例项目' }, quote: { id: 'q1' }, contract: { id: 'c1' } },
  } as unknown as Parameters<typeof coreToolHandlers.get_document_links>[1]
  const { result } = await coreToolHandlers.get_document_links(
    { style, template: 'custom&scope=all' },
    context,
  )
  expect(result).toMatchObject({
    style,
    links: {
      plans: '/print/projects/p1/plans?style=' + style,
      proposalQixu: '/print/projects/p1/proposal?template=custom%26scope%3Dall',
      quote: '/print/quotes/q1?style=' + style,
      contract: '/print/contracts/c1?style=' + style,
    },
  })
})

describe('setup_rooms_and_points', () => {
  const rooms = [
    {
      name: '客厅',
      devices: [
        { deviceType: 'touch-panel', count: 2 },
        { deviceType: 'switch-1', count: 1 },
        { deviceType: 'ceiling-light', count: 1 },
        { deviceType: 'socket', count: 1 },
        { deviceType: 'wifiap', count: 1 },
      ],
    },
    { name: '玄关', devices: [{ deviceType: 'touch-panel', count: 1 }] },
  ]

  it('保存纯文字中控屏与 WiFi AP 点位，开关、灯具、插座跳过', async () => {
    mocks.findByID.mockResolvedValue({ status: 'active', owner: userId })
    const { result } = await coreToolHandlers.setup_rooms_and_points({ rooms }, ctx())
    expect(result).toMatchObject({ addedAreas: 2, addedPoints: 3, skippedDrawingOnly: 3 })
    const { areas, points } = analyzeScene(mocks.update.mock.lastCall?.[0].data.pointMap)
    expect(
      points.map((point) => [
        point.deviceType,
        areas.find((area) => area.id === point.areaId)?.name,
      ]),
    ).toEqual([
      ['touch-panel', '客厅'],
      ['ap-node', '客厅'],
      ['touch-panel', '玄关'],
    ])
  })

  it('真实户型图阻止网格布点，replace 也保留图纸', async () => {
    mocks.findByID.mockResolvedValue({
      status: 'active',
      pointMap: {
        elements: buildSheetElements({ index: 0, name: '上传的户型图', fileId: 'floor-plan' }),
      },
    })
    const { result } = await coreToolHandlers.setup_rooms_and_points(
      { rooms, mode: 'replace' },
      ctx(),
    )
    expect(result).toMatchObject({ skipped: true })
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe('create_or_update_quote 改明细', () => {
  it('改一行数量 → 其余行原样保留，合计按明细重算', async () => {
    const r = await coreToolHandlers.create_or_update_quote(
      { quoteId: 'q1', items: [{ id: 'r1', quantity: 3 }] },
      ctx(),
    )
    const data = lastUpdateData()
    expect(data.items).toHaveLength(2)
    expect(data.items[0]).toMatchObject({ id: 'r1', name: '客厅灯', price: 100, quantity: 3 })
    // 未提到的 r2 一字未改
    expect(data.items[1]).toMatchObject({
      id: 'r2',
      name: '卧室灯',
      price: 50,
      quantity: 1,
      sku: 'S2',
    })
    expect((r.result as { total: number }).total).toBe(350) // 100*3 + 50
    expect(r.summary).toContain('合计')
  })

  it('AI 换型号 → 短名跟着新产品走，不会保留旧产品短名', async () => {
    mocks.getCatalog.mockResolvedValue([
      product('p1', 'switch-3', 100),
      product('p2', 'switch-3', 88),
    ])
    await coreToolHandlers.create_or_update_quote(
      { quoteId: 'q1', items: [{ id: 'r1', productId: 'p2', name: '新灯' }] },
      ctx(),
    )
    const data = lastUpdateData()
    expect(data.items[0]).toMatchObject({
      id: 'r1',
      product: 'p2',
      name: '新灯',
      // 旧行快照是「旧短名」；换产品后必须取 p2 的短名（AI 不会自己传 shortName）
      shortName: '短名p2',
      deviceType: 'switch-3',
    })
    expect(data.items[1]).toMatchObject({ id: 'r2', name: '卧室灯' })
  })

  it('删除指定行 → 只少那一行', async () => {
    await coreToolHandlers.create_or_update_quote({ quoteId: 'q1', removeItemIds: ['r2'] }, ctx())
    const data = lastUpdateData()
    expect(data.items).toHaveLength(1)
    expect((data.items[0] as { id: string }).id).toBe('r1')
  })

  it('新增行 → 追加且不影响已有行', async () => {
    await coreToolHandlers.create_or_update_quote(
      { quoteId: 'q1', items: [{ name: '新灯', price: 10, quantity: 3 }] },
      ctx(),
    )
    const data = lastUpdateData()
    expect(data.items).toHaveLength(3)
    expect(data.items[2]).toMatchObject({ name: '新灯', price: 10, quantity: 3 })
    expect(data.items[0]).toMatchObject({ id: 'r1', name: '客厅灯' })
  })

  it('id 不存在时报错，不写库（避免静默丢行）', async () => {
    const r = await coreToolHandlers.create_or_update_quote(
      { quoteId: 'q1', items: [{ id: 'missing', quantity: 9 }] },
      ctx(),
    )
    expect((r.result as { error?: string }).error).toContain('missing')
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('改明细不传 quoteId → 明确报错，不误建新报价', async () => {
    const r = await coreToolHandlers.create_or_update_quote(
      { items: [{ id: 'r1', quantity: 3 }] },
      ctx(),
    )
    expect((r.result as { error?: string }).error).toContain('quoteId')
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

it('MCP 上传方图后保存并列出内容框，按原图坐标导入点位与房间', async () => {
  const projectId = '01234567-1234-5678-9abc-123456789abc'
  const mediaId = '21234567-1234-5678-9abc-123456789abc'
  let scene: StoredScene = { elements: [], files: {} }
  let media:
    | {
        id: string
        filename: string
        mimeType: string
        filesize: number
        width: number
        height: number
      }
    | undefined
  const context = { ...ctx(), projectId, mcp: true }
  mocks.findByID.mockImplementation(async ({ collection }) =>
    collection === 'media'
      ? media
      : { id: projectId, status: 'active', owner: userId, pointMap: scene },
  )
  mocks.create.mockImplementation(async ({ file }) => {
    const { width, height } = await sharp(file.data).metadata()
    media = {
      id: mediaId,
      filename: file.name,
      mimeType: file.mimetype,
      filesize: file.size,
      width,
      height,
    }
    return media
  })
  mocks.update.mockImplementation(async ({ data }) => {
    scene = data.pointMap
    return { id: projectId, status: 'active', pointMap: scene }
  })
  const raw = await sharp({
    create: { width: 1000, height: 1000, channels: 3, background: 'black' },
  })
    .png()
    .toBuffer()
  const added = await coreToolHandlers.add_floor_sheet(
    {
      imageBase64: raw.toString('base64'),
      mimeType: 'image/png',
      importMode: 'none',
      sheetName: '方图',
    },
    context,
  )
  const { sheetId } = added.result as { sheetId: string }
  const geometry = {
    contentBox: { x: 1 / 6, y: 0, width: 2 / 3, height: 1 },
    sourceWidth: 1000,
    sourceHeight: 1000,
  }
  expect(added.result).toMatchObject({ pixelWidth: 2400, pixelHeight: 1600, ...geometry })
  expect(analyzeScene(scene).sheets[0]).toMatchObject(geometry)
  const listed = await pointMapToolHandlers.list_point_map({}, context)
  expect(listed.result).toMatchObject({
    sheets: [{ id: sheetId, ...geometry }],
    spec: { import_points_json: { coordSpace: ['sheet', 'source'] } },
  })

  const payload = {
    sheetId,
    unit: 'ratio',
    points: [{ type: 'switch-2', x: 0.2, y: 0.4 }],
    areas: [{ name: '客厅', rect: [0.1, 0.2, 0.5, 0.7] }],
  }

  // 未规范复刻前：import_points_json 必须拦截并拒绝写入 AI 点位
  const blockedBeforeStd = await coreToolHandlers.import_points_json(
    { jsonText: JSON.stringify(payload), coordSpace: 'source' },
    context,
  )
  expect(blockedBeforeStd.result).toMatchObject({
    ok: false,
    code: 'FLOORPLAN_NOT_STANDARDIZED',
  })
  expect(analyzeScene(scene).points).toHaveLength(0)

  // 完成规范复刻后：按原图与画布坐标导入均放行
  scene = applyStandardizedSheetToStoredScene({
    stored: scene,
    sheetId,
    standardizedUrl: '/api/media/file/std-square.png',
    standardizedMediaId: mediaId,
    originalImageUrl: `/api/media/file/${media!.filename}`,
    originalMediaId: mediaId,
  })!.pointMap
  const result = await coreToolHandlers.import_points_json(
    { jsonText: JSON.stringify(payload), coordSpace: 'source' },
    context,
  )
  expect(result.result).toMatchObject({ addedPoints: 1, addedAreas: 1 })
  const after = analyzeScene(scene)
  const sheet = after.sheets[0]
  expect(after.points[0].rx).toBeCloseTo(0.3)
  expect(after.points[0].ry).toBeCloseTo(0.4)
  expect((after.areas[0].x - sheet.x) / sheet.width).toBeCloseTo(1 / 6 + (0.1 * 2) / 3)
  expect(after.areas[0].width / sheet.width).toBeCloseTo((0.4 * 2) / 3)

  await coreToolHandlers.import_points_json(
    {
      jsonText: JSON.stringify({
        ...payload,
        unit: 'px',
        points: [{ type: 'switch-1', x: 200, y: 400 }],
        areas: [],
      }),
      coordSpace: 'source',
    },
    context,
  )
  expect(analyzeScene(scene).points.at(-1)?.rx).toBeCloseTo(0.3)
  await coreToolHandlers.import_points_json(
    { jsonText: JSON.stringify({ ...payload, areas: [] }) },
    context,
  )
  expect(analyzeScene(scene).points.at(-1)?.rx).toBeCloseTo(0.2)
})

describe('底图规范复刻前置门禁：AI 点位生成拦截 vs 人工手动改点放行', () => {
  it('未规范复刻时 plan_points_with_vision 与 add_floor_sheet AI 导入均拦截且 0 调视觉模型；人工 edit_point_map 不受限', async () => {
    const projectId = 'proj-ai-gate'
    const initialScene: StoredScene = {
      elements: buildSheetElements({
        index: 0,
        name: '一层原图',
        fileId: 'sh-raw',
        mediaId: 'm-raw',
      }),
      files: {
        'sh-raw': { id: 'sh-raw', dataURL: '/api/media/file/raw.png', mimeType: 'image/png' },
      },
    }
    let scene: StoredScene = structuredClone(initialScene)
    const rawSheet = analyzeScene(scene).sheets[0]!
    const rawSheetId = rawSheet.id
    mocks.findByID.mockImplementation(async () => ({
      id: projectId,
      name: '规范门槛测试',
      status: 'active',
      owner: userId,
      pointMap: scene,
    }))
    mocks.update.mockImplementation(async ({ data }) => {
      scene = data.pointMap
      return { id: projectId, status: 'active', pointMap: scene }
    })

    const visionCtx = {
      ...ctx(),
      projectId,
      visionModels: [{ id: 'mock-vision', name: 'MockVision', cost: 0 }] as never,
    }

    // 1. plan_points_with_vision 对未规范复刻底图直接返回 FLOORPLAN_NOT_STANDARDIZED 且暴露原图兜底标记，不调用视觉模型
    const blockedVision = await coreToolHandlers.plan_points_with_vision({}, visionCtx)
    expect(blockedVision.result).toMatchObject({
      ok: false,
      code: 'FLOORPLAN_NOT_STANDARDIZED',
      canFallbackWithOriginal: true,
    })
    expect(mocks.callVision).not.toHaveBeenCalled()
    expect(analyzeScene(scene).points).toHaveLength(0)

    // 1b. Issue #681 P0-2：显式 allowOriginalFallback=true 时允许直接基于原图执行视觉布点
    mocks.callVision.mockResolvedValueOnce({
      text: JSON.stringify({
        drawingType: 'pure_floor_plan',
        placements: [{ deviceType: 'gateway', x: 0.35, y: 0.45, room: '客厅', reason: '原图兜底' }],
        notes: 'fallback ok',
      }),
      model: 'mock-vision',
    })
    const fallbackVision = await coreToolHandlers.plan_points_with_vision(
      { allowOriginalFallback: true },
      visionCtx,
    )
    expect(fallbackVision.result).toMatchObject({ created: 1 })
    expect(mocks.loadImageDataUrlForVision).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/api/media/file/raw.png' }),
      2048,
    )
    mocks.callVision.mockClear()
    mocks.loadImageDataUrlForVision.mockClear()
    mocks.update.mockClear()
    scene = structuredClone(initialScene)

    // 2. add_floor_sheet 对已有未规范图纸执行 AI 点位导入同样拦截，0 改库
    const blockedAdd = await coreToolHandlers.add_floor_sheet(
      {
        url: '/api/media/file/raw.png',
        mediaId: 'm-raw',
        importMode: 'all',
        detectedPoints: [{ type: 'switch-2', x: 0.3, y: 0.4 }],
      },
      visionCtx,
    )
    expect(blockedAdd.result).toMatchObject({
      ok: false,
      code: 'FLOORPLAN_NOT_STANDARDIZED',
      canFallbackWithOriginal: true,
    })
    expect(mocks.update).not.toHaveBeenCalled()

    // 3. 人工手动添加点位（edit_point_map）对未规范化底图完全不受限
    const manualRes = await pointMapToolHandlers.edit_point_map(
      {
        add: [{ type: 'touch-panel', sheetId: rawSheetId }],
      },
      visionCtx,
    )
    expect(manualRes.result).not.toHaveProperty('error')
    expect(analyzeScene(scene).points).toHaveLength(1)

    // 4. 完成规范复刻后哪怕 2D 画布切回原图，视觉布点也放行且强制读取 standardizedImageUrl
    scene = applyStandardizedSheetToStoredScene({
      stored: scene,
      sheetId: rawSheetId,
      standardizedUrl: '/api/media/file/std-plan.png',
      standardizedMediaId: 'm-std',
      originalImageUrl: '/api/media/file/raw.png',
      originalMediaId: 'm-raw',
    })!.pointMap
    const rawSheetEl = scene.elements.find((e) => e.id === rawSheet.elementId)!
    rawSheetEl.customData = { ...(rawSheetEl.customData ?? {}), activeBackdrop: 'original' }
    scene.files['sh-raw'] = {
      id: 'sh-raw',
      dataURL: '/api/media/file/raw.png',
      mimeType: 'image/png',
    }

    mocks.callVision.mockResolvedValue({
      text: JSON.stringify({
        drawingType: 'pure_floor_plan',
        placements: [{ deviceType: 'ap-node', x: 0.45, y: 0.35, room: '客厅', reason: '覆盖全屋' }],
        notes: 'ok',
      }),
      model: 'mock-vision',
    })

    const allowedVision = await coreToolHandlers.plan_points_with_vision({}, visionCtx)
    expect(allowedVision.result).toMatchObject({ created: 1 })
    expect(mocks.loadImageDataUrlForVision).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/api/media/file/std-plan.png' }),
      2048,
    )
  })
})
