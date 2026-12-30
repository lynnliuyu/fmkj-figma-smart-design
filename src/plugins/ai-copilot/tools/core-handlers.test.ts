import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { applyStandardizedSheetToStoredScene } from '@/lib/floorplan-backdrop'
import { analyzeScene, buildSheetElements, type StoredScene } from '@/lib/point-scene'
import { quoteTotals } from '@/lib/quotes'
import * as fx from '@/test-utils/ui-fixtures'
import { coreToolHandlers as core } from './core-handlers'
import { pointMapToolHandlers as pm } from './point-map-handlers'

const mocks = vi.hoisted(
  () =>
    Object.fromEntries(
      'findByID create update find count getCatalog loadImageDataUrlForVision callVision'
        .split(' ')
        .map((k) => [k, vi.fn()]),
    ) as Record<string, ReturnType<typeof vi.fn>>,
)

vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: vi.fn(async () => [{ id: 'project' }]),
  withPostgresTransaction: (_p: unknown, run: (req: object) => unknown) =>
    run({ transactionID: 'test' }),
}))
vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => mocks) }))
vi.mock('@/lib/cached-data', () => ({
  getCatalog: mocks.getCatalog,
  getCompanyInfo: vi.fn(async () => ({ quoteNotes: null })),
  resolveMediaUrl: vi.fn((v: unknown) => (typeof v === 'string' ? v : null)),
}))
vi.mock('../vision', async (orig) => ({
  ...(await orig<typeof import('../vision')>()),
  loadImageDataUrlForVision: mocks.loadImageDataUrlForVision,
  callVision: mocks.callVision,
}))

const { kv, makeToolContext: ctx } = fx
const userId = 'u1'
const NOT_STD = { ok: false, code: 'FLOORPLAN_NOT_STANDARDIZED' }
const product = (id: string, deviceType: string, price = 88, name = `产品${id}`) =>
  fx.makeCatalogProduct(
    kv(
      `id=${id}|deviceType=${deviceType}|name=${name}|shortName=短名${id}|sku=SKU-${id}|unit=个|price=#${price}|image=null`,
      {
        platforms: ['通用'],
      },
    ) as any,
  )
const storedQuote = () =>
  fx.makeQuote({
    id: 'q1',
    title: '报价A',
    items: [
      fx.makeQuoteItem(
        kv(
          'id=r1|product=p1|deviceType=switch-3|image=null|name=客厅灯|shortName=旧短名|sku=S1|unit=个|price=#100|quantity=#2',
        ),
      ),
      fx.makeQuoteItem({
        ...kv(
          'id=r2|product=null|deviceType=switch-3|image=null|name=卧室灯|sku=S2|unit=个|price=#50|quantity=#1',
        ),
        shortName: undefined,
      }),
    ],
  })
const lastUpdateData = () =>
  mocks.update.mock.calls.at(-1)?.[0]?.data as { items: unknown[]; total?: number }
const importJson = (payload: object, c: ReturnType<typeof ctx>, coordSpace?: string) =>
  core.import_points_json(
    { jsonText: JSON.stringify(payload), ...(coordSpace ? { coordSpace } : {}) },
    c,
  )
const visionReply = (placements: unknown[], notes = 'ok') => ({
  text: JSON.stringify({ drawingType: 'pure_floor_plan', placements, notes }),
  model: 'mock-vision',
})
const expectVisionUrl = (url: string) =>
  expect(mocks.loadImageDataUrlForVision).toHaveBeenCalledWith(
    expect.objectContaining({ url }),
    2048,
  )

function bindSceneStore(
  projectId: string,
  initial: StoredScene,
  extra?: { name?: string; getMedia?: () => unknown },
) {
  let scene: StoredScene = structuredClone(initial)
  mocks.findByID.mockImplementation(async ({ collection }) =>
    collection === 'media' && extra?.getMedia
      ? extra.getMedia()
      : { id: projectId, name: extra?.name, status: 'active', owner: userId, pointMap: scene },
  )
  mocks.update.mockImplementation(
    async ({ data }) => (
      (scene = data.pointMap),
      { id: projectId, status: 'active', pointMap: scene }
    ),
  )
  return {
    get: () => scene,
    set: (next: StoredScene) => (scene = next),
    pts: () => analyzeScene(scene).points,
    standardize: (
      sheetId: string,
      standardizedUrl: string,
      standardizedMediaId: string,
      originalImageUrl: string,
      originalMediaId: string,
    ) =>
      (scene = applyStandardizedSheetToStoredScene({
        stored: scene,
        sheetId,
        standardizedUrl,
        standardizedMediaId,
        originalImageUrl,
        originalMediaId,
      })!.pointMap),
  }
}

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockReset())
  mocks.findByID.mockResolvedValue(storedQuote())
  mocks.create.mockResolvedValue({ id: 'new-quote', total: 588 })
  mocks.find.mockResolvedValue({ docs: [], totalDocs: 0 })
  mocks.count.mockResolvedValue({ totalDocs: 0 })
  mocks.getCatalog.mockResolvedValue([product('p1', 'switch-3', 100)])
  mocks.loadImageDataUrlForVision.mockResolvedValue('data:image/png;base64,ZmFrZQ==')
  mocks.update.mockImplementation(async ({ data }: { data: never }) => {
    const d = data as { items?: unknown[]; fees?: unknown[]; discount?: number }
    return {
      ...(d as object),
      id: 'q1',
      total: quoteTotals((d.items ?? []) as never, (d.fees ?? []) as never, d.discount ?? 0).total,
    }
  })
})

describe('create_or_update_quote 按点位新建', () => {
  it.each([true, false])('按 AP 类型配单（存在合格 AP：%s）', async (hasAp) => {
    const assignedLamp = product('assigned-light', 'ceiling-light', 88, '普通吸顶灯')
    const mislabeledLamp = product('wrong-ap', 'ap-node', 88, 'Yeelight 客厅灯')
    const ap = product('real-ap', 'ap-node', 250, 'Wi-Fi AP')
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

    const { result } = await core.create_or_update_quote({}, ctx())
    expect(result).toMatchObject({ pendingPoints: hasAp ? 0 : 2 })
    const saved = mocks.create.mock.calls.find(([req]) => req.collection === 'quotes')
    const item = (p: string, deviceType: string, quantity: number) =>
      expect.objectContaining({ product: p, deviceType, quantity })
    expect(saved?.[0].data.items).toEqual([
      item(assignedLamp.id, 'ceiling-light', 1),
      item(gateway.id, 'gateway', 1),
      ...(hasAp ? [item(ap.id, 'ap-node', 2)] : []),
    ])
  })
})

it.each(['noir', 'grove'])('打印链接保留文档风格 %s 与方案模板', async (style) => {
  const context = ctx({
    projectId: 'p1',
    project: { project: { name: '示例项目' }, quote: { id: 'q1' }, contract: { id: 'c1' } },
  })
  const { result } = await core.get_document_links({ style, template: 'custom&scope=all' }, context)
  expect(result).toMatchObject({
    style,
    links: kv(
      `plans=/print/projects/p1/plans?style=${style}|proposalQixu=/print/projects/p1/proposal?template=custom%26scope%3Dall|quote=/print/quotes/q1?style=${style}`,
    ),
  })
})

describe('setup_rooms_and_points', () => {
  const devs = (spec: string) =>
    spec.split(' ').map((s) => ({ deviceType: s.split(':')[0]!, count: Number(s.split(':')[1]) }))
  const rooms = [
    { name: '客厅', devices: devs('touch-panel:2 switch-1:1 ceiling-light:1 socket:1 wifiap:1') },
    { name: '玄关', devices: devs('touch-panel:1') },
  ]

  it('保存纯文字中控屏、WiFi AP、开关与灯具点位，仅跳过插座 (#858)', async () => {
    mocks.findByID.mockResolvedValue({ status: 'active', owner: userId })
    const { result } = await core.setup_rooms_and_points({ rooms }, ctx())
    expect(result).toMatchObject({ addedAreas: 2, addedPoints: 5, skippedDrawingOnly: 1 })
    const { areas, points } = analyzeScene(mocks.update.mock.lastCall?.[0].data.pointMap)
    expect(points.map((p) => [p.deviceType, areas.find((a) => a.id === p.areaId)?.name])).toEqual([
      ['touch-panel', '客厅'],
      ['switch-1', '客厅'],
      ['ceiling-light', '客厅'],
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
    expect(
      (await core.setup_rooms_and_points({ rooms, mode: 'replace' }, ctx())).result,
    ).toMatchObject({ skipped: true })
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe('create_or_update_quote 改明细', () => {
  const runQuote = (args: Record<string, unknown>) => core.create_or_update_quote(args, ctx())

  it('改一行数量 → 其余行原样保留，合计按明细重算', async () => {
    const r = await runQuote({ quoteId: 'q1', items: [{ id: 'r1', quantity: 3 }] })
    const { items } = lastUpdateData()
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject(kv('id=r1|name=客厅灯|price=#100|quantity=#3'))
    expect(items[1]).toMatchObject(kv('id=r2|name=卧室灯|price=#50|quantity=#1|sku=S2'))
    expect((r.result as { total: number }).total).toBe(350)
    expect(r.summary).toContain('合计')
  })

  it('AI 换型号 → 短名跟着新产品走，不会保留旧产品短名', async () => {
    mocks.getCatalog.mockResolvedValue([
      product('p1', 'switch-3', 100),
      product('p2', 'switch-3', 88),
    ])
    await runQuote({ quoteId: 'q1', items: [{ id: 'r1', productId: 'p2', name: '新灯' }] })
    const { items } = lastUpdateData()
    expect(items[0]).toMatchObject(
      kv('id=r1|product=p2|name=新灯|shortName=短名p2|deviceType=switch-3'),
    )
    expect(items[1]).toMatchObject({ id: 'r2', name: '卧室灯' })
  })

  it('删除指定行 → 只少那一行', async () => {
    await runQuote({ quoteId: 'q1', removeItemIds: ['r2'] })
    const { items } = lastUpdateData()
    expect([items.length, (items[0] as { id: string }).id]).toEqual([1, 'r1'])
  })

  it('新增行 → 追加且不影响已有行', async () => {
    await runQuote({ quoteId: 'q1', items: [{ name: '新灯', price: 10, quantity: 3 }] })
    const { items } = lastUpdateData()
    expect(items).toHaveLength(3)
    expect(items[2]).toMatchObject({ name: '新灯', price: 10, quantity: 3 })
    expect(items[0]).toMatchObject({ id: 'r1', name: '客厅灯' })
  })

  it('id 不存在时报错，不写库（避免静默丢行）', async () => {
    const r = await runQuote({ quoteId: 'q1', items: [{ id: 'missing', quantity: 9 }] })
    expect((r.result as { error?: string }).error).toContain('missing')
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('改明细不传 quoteId → 明确报错，不误建新报价', async () => {
    const r = await runQuote({ items: [{ id: 'r1', quantity: 3 }] })
    expect((r.result as { error?: string }).error).toContain('quoteId')
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

it('MCP 上传方图后保存并列出内容框，按原图坐标导入点位与房间', async () => {
  const [projectId, mediaId] = [
    '01234567-1234-5678-9abc-123456789abc',
    '21234567-1234-5678-9abc-123456789abc',
  ]
  let media: Record<string, any> | undefined
  const store = bindSceneStore(projectId, { elements: [], files: {} }, { getMedia: () => media })
  const context = ctx({ projectId, mcp: true })

  mocks.create.mockImplementation(async ({ file }) => {
    const { width, height } = await sharp(file.data).metadata()
    return (media = {
      id: mediaId,
      filename: file.name,
      mimeType: file.mimetype,
      filesize: file.size,
      width,
      height,
    })
  })

  const raw = await sharp({
    create: { width: 1000, height: 1000, channels: 3, background: 'black' },
  })
    .png()
    .toBuffer()
  const added = await core.add_floor_sheet(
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
  expect(analyzeScene(store.get()).sheets[0]).toMatchObject(geometry)
  expect((await pm.list_point_map({}, context)).result).toMatchObject({
    sheets: [{ id: sheetId, ...geometry }],
    spec: { import_points_json: { coordSpace: ['sheet', 'source'] } },
  })

  const payload = {
    sheetId,
    unit: 'ratio',
    points: [{ type: 'switch-2', x: 0.2, y: 0.4 }],
    areas: [{ name: '客厅', rect: [0.1, 0.2, 0.5, 0.7] }],
  }
  expect((await importJson(payload, context, 'source')).result).toMatchObject(NOT_STD)
  expect(store.pts()).toHaveLength(0)

  store.standardize(
    sheetId,
    '/api/media/file/std-square.png',
    mediaId,
    `/api/media/file/${media!.filename}`,
    mediaId,
  )
  expect((await importJson(payload, context, 'source')).result).toMatchObject({
    addedPoints: 1,
    addedAreas: 1,
  })
  const after = analyzeScene(store.get())
  const sheet = after.sheets[0]
  expect(after.points[0].rx).toBeCloseTo(0.3)
  expect(after.points[0].ry).toBeCloseTo(0.4)
  expect((after.areas[0].x - sheet.x) / sheet.width).toBeCloseTo(1 / 6 + (0.1 * 2) / 3)
  expect(after.areas[0].width / sheet.width).toBeCloseTo((0.4 * 2) / 3)

  await importJson(
    { ...payload, unit: 'px', points: [{ type: 'switch-1', x: 200, y: 400 }], areas: [] },
    context,
    'source',
  )
  expect(store.pts().at(-1)?.rx).toBeCloseTo(0.3)
  await importJson({ ...payload, areas: [] }, context)
  expect(store.pts().at(-1)?.rx).toBeCloseTo(0.2)
})

describe('底图规范复刻前置门禁：AI 点位生成拦截 vs 人工手动改点放行', () => {
  it('未规范复刻时 plan_points_with_vision 与 add_floor_sheet AI 导入均拦截且 0 调视觉模型；人工 edit_point_map 不受限', async () => {
    const projectId = 'proj-ai-gate'
    const rawFile = { id: 'sh-raw', dataURL: '/api/media/file/raw.png', mimeType: 'image/png' }
    const initialScene: StoredScene = {
      elements: buildSheetElements({
        index: 0,
        name: '一层原图',
        fileId: 'sh-raw',
        mediaId: 'm-raw',
      }),
      files: { 'sh-raw': rawFile },
    }
    const store = bindSceneStore(projectId, initialScene, { name: '规范门槛测试' })
    const rawSheet = analyzeScene(store.get()).sheets[0]!
    const visionCtx = ctx({
      projectId,
      visionModels: [{ id: 'mock-vision', name: 'MockVision', cost: 0 }] as never,
    })
    const notStdFallback = { ...NOT_STD, canFallbackWithOriginal: true }

    expect((await core.plan_points_with_vision({}, visionCtx)).result).toMatchObject(notStdFallback)
    expect(mocks.callVision).not.toHaveBeenCalled()
    expect(store.pts()).toHaveLength(0)

    mocks.callVision.mockResolvedValueOnce(
      visionReply(
        [{ deviceType: 'gateway', x: 0.35, y: 0.45, room: '客厅', reason: '原图兜底' }],
        'fallback ok',
      ),
    )
    expect(
      (await core.plan_points_with_vision({ allowOriginalFallback: true }, visionCtx)).result,
    ).toMatchObject({ created: 1 })
    expectVisionUrl('/api/media/file/raw.png')

    ;[mocks.callVision, mocks.loadImageDataUrlForVision, mocks.update].forEach((m) => m.mockClear())
    store.set(structuredClone(initialScene))

    const blockedAdd = await core.add_floor_sheet(
      {
        url: '/api/media/file/raw.png',
        mediaId: 'm-raw',
        importMode: 'all',
        detectedPoints: [{ type: 'switch-2', x: 0.3, y: 0.4 }],
      },
      visionCtx,
    )
    expect(blockedAdd.result).toMatchObject(notStdFallback)
    expect(mocks.update).not.toHaveBeenCalled()

    const manualRes = await pm.edit_point_map(
      { add: [{ type: 'touch-panel', sheetId: rawSheet.id }] },
      visionCtx,
    )
    expect(manualRes.result).not.toHaveProperty('error')
    expect(store.pts()).toHaveLength(1)

    const next = store.standardize(
      rawSheet.id,
      '/api/media/file/std-plan.png',
      'm-std',
      '/api/media/file/raw.png',
      'm-raw',
    )
    const rawSheetEl = next.elements.find((e) => e.id === rawSheet.elementId)!
    rawSheetEl.customData = { ...(rawSheetEl.customData ?? {}), activeBackdrop: 'original' }
    next.files['sh-raw'] = { ...rawFile }

    mocks.callVision.mockResolvedValue(
      visionReply([{ deviceType: 'ap-node', x: 0.45, y: 0.35, room: '客厅', reason: '覆盖全屋' }]),
    )
    expect((await core.plan_points_with_vision({}, visionCtx)).result).toMatchObject({ created: 1 })
    expectVisionUrl('/api/media/file/std-plan.png')
  })

  it('默认放行开关与灯具、增量补开关不误删其他设备、卫生间严禁放中控屏、插座仍拦截 (#858)', async () => {
    const projectId = 'proj-switches-858'
    const stdSheet = buildSheetElements({
      index: 0,
      name: '94㎡ 一层标准图',
      fileId: 'sh-std',
      mediaId: 'm-std',
    })
    const sheetEl = stdSheet.find((e) => e.customData?.kind === 'sheet')!
    sheetEl.customData = {
      ...(sheetEl.customData ?? {}),
      standardizedImageUrl: '/api/media/file/std-94m2.png',
      standardizedMediaId: 'm-std',
      originalImageUrl: '/api/media/file/raw-94m2.png',
      originalMediaId: 'm-raw',
      activeBackdrop: 'standardized',
    }
    const store = bindSceneStore(
      projectId,
      {
        elements: stdSheet,
        files: {
          'sh-std': {
            id: 'sh-std',
            dataURL: '/api/media/file/std-94m2.png',
            mimeType: 'image/png',
          },
        },
      },
      { name: '94㎡ A户型' },
    )
    const visionCtx = ctx({
      projectId,
      visionModels: [{ id: 'gemini-4-neon', name: 'Gemini 4 Neon', cost: 0 }] as never,
    })

    // 1) 插座仍仅照图识别，不可由 AI 凭空规划
    const socketBlocked = await core.plan_points_with_vision({ deviceTypes: ['socket'] }, visionCtx)
    expect(socketBlocked.result).toHaveProperty('error')

    // 2) 全品类默认放行开关 + 灯具 + 智能设备，同时拦截卫生间中控屏（客厅中控屏因同批含开关而放行）
    mocks.callVision.mockResolvedValueOnce(
      visionReply([
        { deviceType: 'gateway', x: 0.25, y: 0.65, room: '客厅', reason: '电视柜旁' },
        { deviceType: 'switch-2', x: 0.45, y: 0.42, room: '客厅', reason: '入户门锁侧' },
        { deviceType: 'downlight', x: 0.35, y: 0.55, room: '客厅', reason: '客厅吊顶' },
        { deviceType: 'touch-panel', x: 0.55, y: 0.35, room: '卫生间', reason: '错误落位应拦' },
        { deviceType: 'touch-panel', x: 0.4, y: 0.42, room: '客厅', reason: '客厅主入口墙面' },
      ]),
    )
    const fullRes = await core.plan_points_with_vision({}, visionCtx)
    expect(fullRes.result).toMatchObject({
      created: 4,
      byType: { gateway: 1, 'switch-2': 1, downlight: 1, 'touch-panel': 1 },
    })
    const promptSent = String(mocks.callVision.mock.calls.at(-1)?.[0]?.prompt ?? '')
    expect(promptSent).toContain('锁侧')
    expect(promptSent).toContain('严禁放进卫生间')

    // 3) 增量补开关（deviceTypes: ['switch-1','switch-2','switch-3']）仅替换同品类旧 aiPlanned 点位，不误删 gateway/downlight/touch-panel
    mocks.callVision.mockResolvedValueOnce(
      visionReply([
        { deviceType: 'switch-3', x: 0.42, y: 0.25, room: '餐厅', reason: '入户门右侧实墙' },
        { deviceType: 'switch-2', x: 0.65, y: 0.58, room: '主卧室', reason: '主卧门锁侧实墙' },
        { deviceType: 'gateway', x: 0.2, y: 0.2, room: '餐厅', reason: '越界品类应被过滤' },
      ]),
    )
    const incRes = await core.plan_points_with_vision(
      { deviceTypes: ['switch-1', 'switch-2', 'switch-3'] },
      visionCtx,
    )
    expect(incRes.result).toMatchObject({
      created: 2,
      byType: { 'switch-3': 1, 'switch-2': 1 },
    })
    const afterTypes = store
      .pts()
      .map((p) => p.deviceType)
      .sort()
    expect(afterTypes).toEqual(['downlight', 'gateway', 'switch-2', 'switch-3', 'touch-panel'])
  })
})
