import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { CatalogProduct } from '@/lib/cached-data'
import { markerFileId } from '@/lib/point-markers'
import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  isPointElement,
  markerFile,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type SceneEl,
} from '@/lib/point-scene'
import type { User } from '@/payload-types'

const mockState = {
  project: null as Record<string, unknown> | null,
  quote: null as Record<string, unknown> | null,
  catalog: [] as CatalogProduct[],
  quoteUpdateError: null as (Error & { status?: number }) | null,
  transactionRolledBack: false,
}

function clone<T>(v: T): T {
  return structuredClone(v)
}

vi.mock('@/lib/cached-data', () => ({
  getCatalog: vi.fn(async () => mockState.catalog),
}))

vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (
      _payload: unknown,
      _id: string,
      run: (req: { transactionID: string }) => Promise<unknown>,
    ) => {
      const projectSnap = clone(mockState.project)
      const quoteSnap = clone(mockState.quote)
      mockState.transactionRolledBack = false
      try {
        return await run({ transactionID: 'tx-test' })
      } catch (err) {
        mockState.project = projectSnap
        mockState.quote = quoteSnap
        mockState.transactionRolledBack = true
        throw err
      }
    },
  ),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(async ({ collection }: { collection: string }) => {
      if (collection === 'projects') return clone(mockState.project)
      return null
    }),
    find: vi.fn(async ({ collection }: { collection: string }) => {
      if (collection === 'quotes') return { docs: mockState.quote ? [clone(mockState.quote)] : [] }
      return { docs: [] }
    }),
    update: vi.fn(
      async ({ collection, data }: { collection: string; data: Record<string, unknown> }) => {
        if (collection === 'projects') {
          mockState.project = { ...mockState.project, ...clone(data) }
          return clone(mockState.project)
        }
        if (collection === 'quotes') {
          if (mockState.quoteUpdateError) throw mockState.quoteUpdateError
          const items = Array.isArray(data.items)
            ? (data.items as Array<{ price?: number; quantity?: number; pricePending?: boolean }>)
            : []
          const productTotal = items.reduce(
            (sum, row) => sum + (row.pricePending ? 0 : (row.price ?? 0) * (row.quantity ?? 0)),
            0,
          )
          mockState.quote = {
            ...mockState.quote,
            ...clone(data),
            productTotal,
            total: productTotal,
          }
          return clone(mockState.quote)
        }
        return null
      },
    ),
    create: vi.fn(
      async ({ collection, data }: { collection: string; data: Record<string, unknown> }) => {
        if (collection === 'quotes') {
          mockState.quote = { id: 'q-new', ...clone(data), total: 0 }
          return clone(mockState.quote)
        }
        return null
      },
    ),
  })),
}))

import { mergePlannerQuoteItems, persistProjectPlannerUpdate } from './owner-planner-server'
import { DEFAULT_PLANNER_MODULES } from './owner-planner'

const TEST_USER = { id: 'u-owner', name: '业主甲', email: 'owner@example.com' } as User

function makeLegacyImageProject() {
  const sheetEls = buildSheetElements({
    index: 0,
    name: '1F 湖山赋',
    fileId: 'sheet-1',
    sheetId: 'sh-1',
    width: 1000,
    height: 680,
  })
  const living = buildAreaElements({
    name: '客厅',
    areaType: 'living',
    x: 100,
    y: 80,
    width: 420,
    height: 300,
  })
  const master = buildAreaElements({
    name: '主卧',
    areaType: 'master',
    x: 560,
    y: 80,
    width: 340,
    height: 300,
  })
  const [aiSpot, aiSpotLabel] = buildPointElements({
    deviceType: 'spotlight',
    cx: 280,
    cy: 200,
    code: 'L1',
    productId: 'prod-spot',
  })
  // 模拟真实数据库「湖山赋」历史点位：type === 'image' 但 customData.kind 为 null/缺失
  const legacySpot: SceneEl = {
    ...aiSpot,
    id: 'ai-legacy-spot-1',
    customData: { deviceType: 'spotlight', pointCode: 'L1', productId: 'prod-spot' },
  }
  const files = {
    'sheet-1': { id: 'sheet-1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
    [markerFileId('spotlight')]: markerFile('spotlight'),
  }
  return compactScene([...sheetEls, ...living, ...master, legacySpot, aiSpotLabel], files)
}

function makeCatalog(): CatalogProduct[] {
  return [
    {
      id: 'prod-spot',
      name: '防眩射灯',
      shortName: '防眩射灯',
      sku: 'SP-100',
      deviceType: 'spotlight',
      price: 120,
      unit: '盏',
      status: 'active',
      brand: { id: 'b1', name: '米家' },
      image: null,
      hasJdLink: true,
      hasTaobaoUrl: false,
      hasTaobao: false,
    } as CatalogProduct,
    {
      id: 'prod-ceil',
      name: '智能吸顶主灯',
      shortName: '吸顶灯',
      sku: 'CL-200',
      deviceType: 'ceiling-light',
      price: 499,
      unit: '盏',
      status: 'active',
      brand: { id: 'b1', name: '米家' },
      image: null,
      hasJdLink: true,
      hasTaobaoUrl: false,
      hasTaobao: false,
    } as CatalogProduct,
    {
      id: 'prod-ceil-pro',
      name: '全光谱吸顶主灯 Pro',
      shortName: '吸顶灯 Pro',
      sku: 'CL-PRO',
      deviceType: 'ceiling-light',
      price: 799,
      unit: '盏',
      status: 'active',
      brand: { id: 'b2', name: 'Aqara' },
      image: null,
      hasJdLink: false,
      hasTaobaoUrl: true,
      hasTaobao: true,
    } as CatalogProduct,
  ]
}

describe('owner-planner-server r3 原子事务与规范点位保护 (#793)', () => {
  beforeEach(() => {
    mockState.catalog = makeCatalog()
    mockState.quoteUpdateError = null
    mockState.transactionRolledBack = false
    mockState.project = {
      id: 'proj-1',
      name: '湖山赋测试项目',
      platform: '米家',
      pointMap: makeLegacyImageProject(),
      defaultProducts: {},
      needSummary: '业主原始手写备注：客厅需要保留背景墙洗墙槽',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }
    mockState.quote = {
      id: 'q-1',
      title: '湖山赋报价',
      status: 'draft',
      notes: '定制施工说明：请务必保留人工开槽项',
      items: [
        { product: 'prod-spot', deviceType: 'spotlight', name: '旧射灯', price: 120, quantity: 1 },
        { product: 'prod-socket', deviceType: 'socket', name: '五孔插座', price: 45, quantity: 6 },
        { name: '人工布线开槽费', sku: 'MANUAL-01', unit: '项', price: 1500, quantity: 1 },
      ],
      total: 1890,
    }
  })

  it('(a) 非草稿报价返回 409 且不修改 projects；签合同 403 触发事务原子回滚', async () => {
    const beforeProject = clone(mockState.project)
    mockState.quote = { ...mockState.quote, status: 'sent' }

    const lockedRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      modules: { ...DEFAULT_PLANNER_MODULES, lightingMode: 'main_light' },
      confirmOverwrite: true,
    })
    expect(lockedRes.ok).toBe(false)
    if (!lockedRes.ok) {
      expect(lockedRes.status).toBe(409)
      expect(lockedRes.code).toBe('QUOTE_LOCKED')
    }
    expect(mockState.project).toEqual(beforeProject)
    expect(mockState.transactionRolledBack).toBe(true)

    // 即使报价状态仍为 draft，但 Quotes.beforeChange 因已签合同抛 403 → projects 必须原子回滚
    mockState.quote = { ...mockState.quote, status: 'draft' }
    const signedErr = Object.assign(new Error('这份报价已用于已签订的合同，撤销签订后才能修改'), {
      status: 403,
    })
    mockState.quoteUpdateError = signedErr

    const rollbackRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      modules: { ...DEFAULT_PLANNER_MODULES, lightingMode: 'main_light' },
      confirmOverwrite: true,
    })
    expect(rollbackRes.ok).toBe(false)
    if (!rollbackRes.ok) expect(rollbackRes.status).toBe(403)
    expect(mockState.transactionRolledBack).toBe(true)
    expect(mockState.project).toEqual(beforeProject)
  })

  it('(b) 合并草稿报价时保留无 product 手工行、非托管设备行与已有 notes', () => {
    const merged = mergePlannerQuoteItems(mockState.quote?.items, [
      {
        product: 'prod-ceil',
        deviceType: 'ceiling-light',
        name: '智能吸顶主灯',
        price: 499,
        quantity: 2,
      },
    ])
    expect(merged.some((r) => r.name === '智能吸顶主灯')).toBe(true)
    expect(merged.some((r) => r.name === '旧射灯')).toBe(false)
    expect(merged.some((r) => r.name === '五孔插座')).toBe(true)
    expect(merged.some((r) => r.name === '人工布线开槽费')).toBe(true)
  })

  it('(c) 含 kind:null 历史 image 点位时：无 confirmOverwrite 返回 409；确认后写规范 image 点位且无 ellipse，并保留手工行/notes/needSummary', async () => {
    const res409 = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      modules: { ...DEFAULT_PLANNER_MODULES, lightingMode: 'main_light' },
    })
    expect(res409.ok).toBe(false)
    if (!res409.ok) {
      expect(res409.status).toBe(409)
      expect(res409.code).toBe('CONFIRM_OVERWRITE_POINTS')
    }

    const res200 = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      modules: { ...DEFAULT_PLANNER_MODULES, lightingMode: 'main_light' },
      confirmOverwrite: true,
    })
    expect(res200.ok).toBe(true)
    if (!res200.ok) return

    const savedMap = mockState.project?.pointMap as {
      elements: SceneEl[]
      files: Record<string, { id: string; dataURL: string }>
      appState?: Record<string, unknown>
    }
    expect(savedMap.elements.some((el) => el.type === 'ellipse')).toBe(false)
    expect(savedMap.elements.some((el) => el.id === 'ai-legacy-spot-1')).toBe(false)

    const pointEls = savedMap.elements.filter(isPointElement)
    expect(pointEls.length).toBe(res200.data.state.points.length)
    expect(pointEls.every((el) => el.type === 'image')).toBe(true)
    expect(pointEls.every((el) => el.customData?.plannerManaged === true)).toBe(true)
    expect(
      pointEls.every((el) => typeof el.fileId === 'string' && Boolean(savedMap.files[el.fileId])),
    ).toBe(true)

    const sheets = sceneSheets(savedMap.elements, savedMap.files as never)
    const areas = sceneAreas(savedMap.elements, sheets)
    expect(scenePoints(savedMap.elements, sheets, areas).length).toBe(
      res200.data.state.points.length,
    )

    // 保留业主原始手写 needSummary、手工报价行、非托管设备行与自定义 notes
    expect(mockState.project?.needSummary).toBe('业主原始手写备注：客厅需要保留背景墙洗墙槽')
    expect(mockState.quote?.notes).toBe('定制施工说明：请务必保留人工开槽项')
    const quoteItems = mockState.quote?.items as Array<Record<string, unknown>>
    expect(quoteItems.some((r) => r.name === '人工布线开槽费' && r.price === 1500)).toBe(true)
    expect(quoteItems.some((r) => r.name === '五孔插座' && r.quantity === 6)).toBe(true)
    expect(quoteItems.some((r) => r.deviceType === 'ceiling-light')).toBe(true)
  })

  it('(d) swap.deviceType 校验 isDeviceType() 白名单，且仅切换生态不误覆盖手工点位', async () => {
    const badSwap = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      swap: { deviceType: 'not-a-real-device', productId: 'prod-ceil' },
    })
    expect(badSwap.ok).toBe(false)
    if (!badSwap.ok) expect(badSwap.status).toBe(400)

    const ecoOnly = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      modules: { ...DEFAULT_PLANNER_MODULES, ecosystem: 'aqara' },
    })
    expect(ecoOnly.ok).toBe(true)
    const savedMap = mockState.project?.pointMap as { elements: SceneEl[] }
    expect(savedMap.elements.some((el) => el.id === 'ai-legacy-spot-1')).toBe(true)
  })

  it('(e) swap 与仅切换生态同步更新点位 customData.productId（无匹配商品时清除残留 ID，与报价 100% 同源）', async () => {
    mockState.catalog = [
      ...makeCatalog(),
      {
        id: 'prod-spot-aq',
        name: 'Aqara 晶钻射灯 Pro',
        shortName: 'Aqara 射灯',
        sku: 'AQ-SP-PRO',
        deviceType: 'spotlight',
        price: 260,
        unit: '盏',
        status: 'active',
        brand: { id: 'b2', name: 'Aqara' },
        image: null,
        hasJdLink: true,
        hasTaobaoUrl: false,
        hasTaobao: false,
      } as CatalogProduct,
    ]
    const baseMap = makeLegacyImageProject()
    const [dlPt, dlLbl] = buildPointElements({
      deviceType: 'downlight',
      cx: 420,
      cy: 220,
      code: 'L2',
      productId: 'stale-old-dl-id',
    })
    mockState.project = {
      ...mockState.project,
      pointMap: compactScene(
        [
          ...baseMap.elements,
          { ...dlPt, id: 'ai-legacy-dl-1' },
          { ...dlLbl, id: 'ai-legacy-dl-lbl-1' },
        ],
        {
          ...baseMap.files,
          [markerFileId('downlight')]: markerFile('downlight'),
        },
      ),
    }

    // 1. 仅切换生态 mijia -> aqara：射灯切为 prod-spot-aq；筒灯无在售商品，清除残留 stale-old-dl-id
    const ecoRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      modules: { ...DEFAULT_PLANNER_MODULES, ecosystem: 'aqara' },
    })
    expect(ecoRes.ok).toBe(true)
    const afterEcoMap = mockState.project?.pointMap as { elements: SceneEl[] }
    const ecoSpot = afterEcoMap.elements.find((el) => el.id === 'ai-legacy-spot-1')
    const ecoDl = afterEcoMap.elements.find((el) => el.id === 'ai-legacy-dl-1')
    expect(ecoSpot?.customData?.productId).toBe('prod-spot-aq')
    expect(ecoDl?.customData?.productId).toBeUndefined()
    const ecoQuoteItems = mockState.quote?.items as Array<Record<string, unknown>>
    expect(ecoQuoteItems.find((r) => r.deviceType === 'spotlight')?.product).toBe('prod-spot-aq')

    // 2. swap 更换射灯为 prod-spot：点位 customData.productId 立即同步更新为 prod-spot，不触发 409
    const swapRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      swap: { deviceType: 'spotlight', productId: 'prod-spot' },
    })
    expect(swapRes.ok).toBe(true)
    const afterSwapMap = mockState.project?.pointMap as { elements: SceneEl[] }
    const swapSpotEls = afterSwapMap.elements.filter(
      (el) => isPointElement(el) && el.customData?.deviceType === 'spotlight',
    )
    expect(swapSpotEls.length).toBeGreaterThan(0)
    expect(swapSpotEls.every((el) => el.customData?.productId === 'prod-spot')).toBe(true)
    const swapQuoteItems = mockState.quote?.items as Array<Record<string, unknown>>
    expect(swapQuoteItems.find((r) => r.deviceType === 'spotlight')?.product).toBe('prod-spot')
  })

  it('(f) 新项目首次用全默认 DEFAULT_PLANNER_MODULES 保存时确实写入 type:image 点位与草稿 quotes 行', async () => {
    const sheetEls = buildSheetElements({
      index: 0,
      name: '1F 空白房间',
      fileId: 'sheet-new',
      sheetId: 'sh-new',
      width: 1000,
      height: 680,
    })
    const living = buildAreaElements({
      name: '客厅',
      areaType: 'living',
      x: 100,
      y: 80,
      width: 420,
      height: 300,
    })
    mockState.project = {
      id: 'proj-new',
      name: '新项目首轮默认配置',
      platform: '米家',
      pointMap: compactScene([...sheetEls, ...living], {
        'sheet-new': { id: 'sheet-new', dataURL: '/blank-sheet.svg', mimeType: 'image/svg+xml' },
      }),
      defaultProducts: {},
      needSummary: '',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }
    mockState.quote = null

    const res = await persistProjectPlannerUpdate(TEST_USER, 'proj-new', {
      modules: { ...DEFAULT_PLANNER_MODULES },
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const savedMap = mockState.project?.pointMap as {
      elements: SceneEl[]
      appState?: { ownerPlannerModules?: unknown }
    }
    const imagePts = savedMap.elements.filter(isPointElement)
    expect(imagePts.length).toBeGreaterThan(0)
    expect(imagePts.every((el) => el.type === 'image')).toBe(true)
    expect(imagePts.length).toBe(res.data.state.points.length)
    expect(savedMap.appState?.ownerPlannerModules).toEqual(DEFAULT_PLANNER_MODULES)
    expect(mockState.quote).not.toBeNull()
    expect(res.data.state.quoteId).toBe('q-new')
  })

  it('(g) swap 同步非主图纸同类点位并保留 appState.ownerPlannerModules 与非点位 kind 过滤保护', async () => {
    const sh1 = buildSheetElements({
      index: 0,
      name: '1F',
      fileId: 'sh-1f',
      sheetId: 's-1',
      width: 1000,
      height: 680,
    })
    const sh2 = buildSheetElements({
      index: 1,
      name: '2F',
      fileId: 'sh-2f',
      sheetId: 's-2',
      width: 1000,
      height: 680,
    })
    const [pt2, lbl2] = buildPointElements({
      deviceType: 'spotlight',
      cx: 1500,
      cy: 200,
      code: 'L9',
      productId: 'prod-spot',
    })
    const badSheetEl: SceneEl = {
      ...sh1[0]!,
      customData: { ...(sh1[0]!.customData ?? {}), deviceType: 'spotlight' },
    }
    expect(isPointElement(badSheetEl)).toBe(false)

    mockState.project = {
      ...mockState.project,
      pointMap: compactScene(
        [badSheetEl, ...sh1.slice(1), ...sh2, { ...pt2, id: 'pt-2f-spot' }, lbl2],
        {
          'sh-1f': { id: 'sh-1f', dataURL: '/blank-sheet.svg', mimeType: 'image/svg+xml' },
          'sh-2f': { id: 'sh-2f', dataURL: '/blank-sheet.svg', mimeType: 'image/svg+xml' },
          [markerFileId('spotlight')]: markerFile('spotlight'),
        },
        { ownerPlannerModules: { ...DEFAULT_PLANNER_MODULES, ecosystem: 'aqara' } },
      ),
    }
    mockState.catalog = [
      ...makeCatalog(),
      {
        id: 'prod-spot-2',
        name: 'Aqara 射灯 T2',
        shortName: '射灯 T2',
        sku: 'AQ-SP-T2',
        deviceType: 'spotlight',
        price: 229,
        unit: '盏',
        status: 'active',
        brand: { id: 'b2', name: 'Aqara' },
        image: null,
        hasJdLink: true,
        hasTaobaoUrl: false,
        hasTaobao: false,
      } as CatalogProduct,
    ]
    const swapRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      swap: { deviceType: 'spotlight', productId: 'prod-spot-2' },
    })
    expect(swapRes.ok).toBe(true)
    const saved = mockState.project?.pointMap as {
      elements: SceneEl[]
      appState?: { ownerPlannerModules?: { ecosystem?: string } }
    }
    expect(saved.elements.find((e) => e.id === 'pt-2f-spot')?.customData?.productId).toBe(
      'prod-spot-2',
    )
    expect(saved.appState?.ownerPlannerModules?.ecosystem).toBe('aqara')
    expect((mockState.project?.defaultProducts as Record<string, string>).spotlight).toBe(
      'prod-spot-2',
    )
  })

  it('(h) Issue #799 无损 enabledCategories 勾选/取消勾选：不删点位坐标与商品绑定，草稿报价实时减少并无损恢复', async () => {
    const sh1 = buildSheetElements({
      index: 0,
      name: '1F',
      fileId: 'sh-1f',
      sheetId: 's-1',
      width: 1000,
      height: 680,
    })
    const living = buildAreaElements({
      name: '客厅',
      areaType: 'living',
      x: 100,
      y: 80,
      width: 420,
      height: 300,
    })
    const [spotPt, spotLbl] = buildPointElements({
      deviceType: 'spotlight',
      cx: 220,
      cy: 180,
      code: 'L1',
      productId: 'prod-spot',
    })
    const [camPt, camLbl] = buildPointElements({
      deviceType: 'camera',
      cx: 420,
      cy: 180,
      code: 'V1',
      productId: 'prod-cam',
    })
    mockState.catalog = [
      ...makeCatalog(),
      {
        id: 'prod-cam',
        name: '智能摄像头 2.5K',
        shortName: '摄像头',
        sku: 'CAM-25K',
        deviceType: 'camera',
        price: 229,
        unit: '台',
        status: 'active',
        brand: { id: 'b1', name: '米家' },
        image: null,
        hasJdLink: true,
        hasTaobaoUrl: false,
        hasTaobao: false,
      } as CatalogProduct,
    ]
    mockState.project = {
      ...mockState.project,
      pointMap: compactScene(
        [
          ...sh1,
          ...living,
          { ...spotPt, id: 'pt-spot-keep' },
          spotLbl,
          { ...camPt, id: 'pt-cam-keep' },
          camLbl,
        ],
        {
          'sh-1f': { id: 'sh-1f', dataURL: '/blank-sheet.svg', mimeType: 'image/svg+xml' },
          [markerFileId('spotlight')]: markerFile('spotlight'),
          [markerFileId('camera')]: markerFile('camera'),
        },
      ),
    }

    // 取消勾选 camera：pointMap 中 pt-cam-keep 原样保留，但草稿 Quote 立即剔除 camera 并降低总额
    const hideRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      enabledCategories: ['lighting', 'switch'],
    })
    expect(hideRes.ok).toBe(true)
    if (!hideRes.ok) return
    expect(hideRes.data.state.enabledCategories).toEqual(['lighting', 'switch'])
    expect(hideRes.data.state.presentCategories).toEqual(['lighting', 'camera'])
    const savedAfterHide = mockState.project?.pointMap as { elements: SceneEl[] }
    expect(savedAfterHide.elements.find((e) => e.id === 'pt-cam-keep')?.customData?.productId).toBe(
      'prod-cam',
    )
    const itemsAfterHide = mockState.quote?.items as Array<Record<string, unknown>>
    expect(itemsAfterHide.some((r) => r.deviceType === 'camera')).toBe(false)
    expect(itemsAfterHide.some((r) => r.deviceType === 'spotlight')).toBe(true)
    // 保留非托管五孔插座(45×6=270) + 手工开槽费(1500) + 射灯(120) = 1890
    expect(hideRes.data.state.quoteTotal).toBe(120 + 45 * 6 + 1500)

    // 重新勾选 camera：原坐标与商品绑定 100% 无损恢复进草稿 Quote
    const restoreRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      enabledCategories: ['lighting', 'switch', 'camera'],
    })
    expect(restoreRes.ok).toBe(true)
    const itemsAfterRestore = mockState.quote?.items as Array<Record<string, unknown>>
    expect(
      itemsAfterRestore.some((r) => r.deviceType === 'camera' && r.product === 'prod-cam'),
    ).toBe(true)
    // 含保留的非托管/手工行：120 + 229 + 270 + 1500 = 2119
    expect(restoreRes.ok && restoreRes.data.state.quoteTotal).toBe(120 + 229 + 45 * 6 + 1500)

    // 非草稿报价仍严守 409 QUOTE_LOCKED
    mockState.quote = { ...mockState.quote, status: 'sent' }
    const lockedRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      enabledCategories: ['lighting'],
    })
    expect(lockedRes.ok).toBe(false)
    if (!lockedRes.ok) {
      expect(lockedRes.status).toBe(409)
      expect(lockedRes.code).toBe('QUOTE_LOCKED')
    }
  })

  it('(i) Issue #799 r2 (🔴-R2)：取消勾选 camera/wifi 后切换 无主灯↔有主灯，原监控/路由点位坐标与 productId 100% 无损保留', async () => {
    const sh1 = buildSheetElements({
      index: 0,
      name: '1F',
      fileId: 'sh-1f',
      sheetId: 's-1',
      width: 1000,
      height: 680,
    })
    const living = buildAreaElements({
      name: '客厅',
      areaType: 'living',
      x: 100,
      y: 80,
      width: 420,
      height: 300,
    })
    const [spotPt, spotLbl] = buildPointElements({
      deviceType: 'spotlight',
      cx: 220,
      cy: 180,
      code: 'L1',
      productId: 'prod-spot',
    })
    const [camPt, camLbl] = buildPointElements({
      deviceType: 'camera',
      cx: 420,
      cy: 180,
      code: 'V1',
      productId: 'prod-cam',
    })
    const [apPt, apLbl] = buildPointElements({
      deviceType: 'ap-node',
      cx: 360,
      cy: 260,
      code: 'N1',
      productId: 'prod-ap',
    })
    mockState.catalog = [
      ...makeCatalog(),
      {
        id: 'prod-cam',
        name: '智能摄像头 2.5K',
        shortName: '摄像头',
        sku: 'CAM-25K',
        deviceType: 'camera',
        price: 229,
        unit: '台',
        status: 'active',
        brand: { id: 'b1', name: '米家' },
        image: null,
        hasJdLink: true,
        hasTaobaoUrl: false,
        hasTaobao: false,
      } as CatalogProduct,
      {
        id: 'prod-ap',
        name: '全屋 Wi-Fi 6 AP',
        shortName: 'AP',
        sku: 'AP-1',
        deviceType: 'ap-node',
        price: 299,
        unit: '台',
        status: 'active',
        brand: { id: 'b1', name: '米家' },
        image: null,
        hasJdLink: true,
        hasTaobaoUrl: false,
        hasTaobao: false,
      } as CatalogProduct,
    ]
    mockState.project = {
      ...mockState.project,
      pointMap: compactScene(
        [
          ...sh1,
          ...living,
          { ...spotPt, id: 'pt-spot-r2' },
          spotLbl,
          { ...camPt, id: 'pt-cam-r2' },
          camLbl,
          { ...apPt, id: 'pt-ap-r2' },
          apLbl,
        ],
        {
          'sh-1f': { id: 'sh-1f', dataURL: '/blank-sheet.svg', mimeType: 'image/svg+xml' },
          [markerFileId('spotlight')]: markerFile('spotlight'),
          [markerFileId('camera')]: markerFile('camera'),
          [markerFileId('ap-node')]: markerFile('ap-node'),
        },
      ),
    }
    const origCamEl = (mockState.project.pointMap as { elements: SceneEl[] }).elements.find(
      (e) => e.id === 'pt-cam-r2',
    )!
    const origApEl = (mockState.project.pointMap as { elements: SceneEl[] }).elements.find(
      (e) => e.id === 'pt-ap-r2',
    )!

    // 1. 取消勾选 camera & wifi
    const hideRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      enabledCategories: ['lighting', 'switch'],
    })
    expect(hideRes.ok).toBe(true)

    // 2. 切换 无主灯 -> 有主灯（携带当前 enabledCategories: ['lighting', 'switch']）
    const switchRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      modules: {
        ...DEFAULT_PLANNER_MODULES,
        lightingMode: 'main_light',
        securityCamera: false,
        wholeHomeWifi: false,
        enabledCategories: ['lighting', 'switch'],
      },
      confirmOverwrite: true,
    })
    expect(switchRes.ok).toBe(true)
    if (!switchRes.ok) return

    const afterSwitchMap = mockState.project?.pointMap as { elements: SceneEl[] }
    const keptCam = afterSwitchMap.elements.find((e) => e.id === 'pt-cam-r2')
    const keptAp = afterSwitchMap.elements.find((e) => e.id === 'pt-ap-r2')
    expect(keptCam?.x).toBe(origCamEl.x)
    expect(keptCam?.y).toBe(origCamEl.y)
    expect(keptCam?.customData?.productId).toBe('prod-cam')
    expect(keptAp?.x).toBe(origApEl.x)
    expect(keptAp?.y).toBe(origApEl.y)
    expect(keptAp?.customData?.productId).toBe('prod-ap')
    // 仍处于隐藏状态，不进入草稿报价单
    const itemsHidden = mockState.quote?.items as Array<Record<string, unknown>>
    expect(itemsHidden.some((r) => r.deviceType === 'camera')).toBe(false)
    expect(itemsHidden.some((r) => r.deviceType === 'ap-node')).toBe(false)
    expect(itemsHidden.some((r) => r.deviceType === 'ceiling-light')).toBe(true)

    // 3. 重新勾选 camera & wifi → 原监控/路由点位与 productId 100% 无损恢复进草稿报价单
    const restoreRes = await persistProjectPlannerUpdate(TEST_USER, 'proj-1', {
      enabledCategories: ['lighting', 'switch', 'camera', 'wifi'],
    })
    expect(restoreRes.ok).toBe(true)
    const itemsRestored = mockState.quote?.items as Array<Record<string, unknown>>
    expect(itemsRestored.some((r) => r.deviceType === 'camera' && r.product === 'prod-cam')).toBe(
      true,
    )
    expect(itemsRestored.some((r) => r.deviceType === 'ap-node' && r.product === 'prod-ap')).toBe(
      true,
    )
  })
})
