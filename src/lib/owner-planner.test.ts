import { describe, expect, it } from 'vitest'

import {
  buildModularPlanPoints,
  buildPlanSvg,
  buildQuoteCsv,
  computeModularQuote,
  DEFAULT_PLANNER_MODULES,
  fillMissingPlannerDefaults,
  filterByEnabledCategories,
  getCatalogCandidates,
  plannerCategoriesForInstallOrder,
  plannerModulesToExpressSubsystems,
  readEnabledCategoriesFromPointMap,
  SAMPLE_FLOORPLAN_ROOMS,
  type PlannerCatalogItem,
} from './owner-planner'

const TEST_CATALOG: PlannerCatalogItem[] = [
  {
    id: 'cat-spot-basic',
    name: '基础防眩射灯 A',
    sku: 'SP-A',
    deviceType: 'spotlight',
    priceYuan: 100,
    unit: '盏',
    brand: '米家',
    hasJdLink: true,
  },
  {
    id: 'cat-spot-pro',
    name: '高端无频闪射灯 Pro',
    sku: 'SP-PRO',
    deviceType: 'spotlight',
    priceYuan: 250,
    unit: '盏',
    brand: 'Aqara',
    hasTaobaoUrl: true,
    hasTaobaoTpwd: true,
  },
  {
    id: 'cat-cam-1',
    name: '云台摄像头 2.5K',
    sku: 'CAM-1',
    deviceType: 'camera',
    priceYuan: 300,
    unit: '台',
    brand: '米家',
    hasJdLink: true,
  },
]

describe('owner-planner 共享纯函数模块化引擎 (#790)', () => {
  it('切换 无主灯 ↔ 有主灯、开关安防监控 / 全屋 Wi-Fi 会确定性重算点位与报价总价', () => {
    const noMainPts = buildModularPlanPoints(SAMPLE_FLOORPLAN_ROOMS, DEFAULT_PLANNER_MODULES)
    const noMainQuote = computeModularQuote(noMainPts, TEST_CATALOG, {}, DEFAULT_PLANNER_MODULES)

    const mainLightModules = { ...DEFAULT_PLANNER_MODULES, lightingMode: 'main_light' as const }
    const mainPts = buildModularPlanPoints(SAMPLE_FLOORPLAN_ROOMS, mainLightModules)
    const mainQuote = computeModularQuote(mainPts, TEST_CATALOG, {}, mainLightModules)

    expect(noMainPts.some((p) => p.deviceType === 'track-light')).toBe(true)
    expect(noMainPts.some((p) => p.deviceType === 'light-strip')).toBe(true)
    expect(mainPts.some((p) => p.deviceType === 'ceiling-light')).toBe(true)
    expect(mainPts.some((p) => p.deviceType === 'track-light')).toBe(false)
    expect(noMainQuote.totalPriceYuan).not.toBe(mainQuote.totalPriceYuan)
    // 绝不编造假商品/假价格：未匹配真实 Products 的品类必须如实标记 pricePending: true
    expect(noMainQuote.pendingLineCount).toBeGreaterThan(0)
    const lockLine = noMainQuote.lines.find((l) => l.deviceType === 'smart-lock')!
    expect(lockLine.pricePending).toBe(true)
    expect(lockLine.productId).toBeNull()
    expect(lockLine.unitPriceYuan).toBeNull()
    expect(lockLine.sku).toBe('待选型')

    // 关闭监控与全屋 Wi-Fi
    const minimalModules = {
      ...DEFAULT_PLANNER_MODULES,
      securityCamera: false,
      wholeHomeWifi: false,
    }
    const minPts = buildModularPlanPoints(SAMPLE_FLOORPLAN_ROOMS, minimalModules)
    const minQuote = computeModularQuote(minPts, TEST_CATALOG, {}, minimalModules)

    expect(minPts.some((p) => p.moduleKey === 'camera')).toBe(false)
    expect(minPts.some((p) => p.moduleKey === 'wifi')).toBe(false)
    expect(minQuote.totalPoints).toBeLessThan(noMainQuote.totalPoints)
    expect(minQuote.totalPriceYuan).toBeLessThan(noMainQuote.totalPriceYuan)
  })

  it('行内「更换商品」立即更新单价、小计、总价及购买按钮布尔标记', () => {
    const pts = buildModularPlanPoints(SAMPLE_FLOORPLAN_ROOMS, DEFAULT_PLANNER_MODULES)
    const before = computeModularQuote(pts, TEST_CATALOG, {}, DEFAULT_PLANNER_MODULES)
    const after = computeModularQuote(
      pts,
      TEST_CATALOG,
      { spotlight: 'cat-spot-pro' },
      DEFAULT_PLANNER_MODULES,
    )

    const spotBefore = before.lines.find((l) => l.deviceType === 'spotlight')!
    const spotAfter = after.lines.find((l) => l.deviceType === 'spotlight')!
    expect(spotBefore.productId).toBe('cat-spot-basic')
    expect(spotBefore.unitPriceYuan).toBe(100)
    expect(spotBefore.hasJdLink).toBe(true)

    expect(spotAfter.productId).toBe('cat-spot-pro')
    expect(spotAfter.unitPriceYuan).toBe(250)
    expect(spotAfter.hasTaobaoUrl).toBe(true)
    expect(spotAfter.hasTaobaoTpwd).toBe(true)
    expect(after.totalPriceYuan - before.totalPriceYuan).toBe(spotBefore.quantity * 150)
  })

  it('生成可下载 CSV 报价单与 SVG 2D 点位图，并正确映射 #787 安装品类', () => {
    const pts = buildModularPlanPoints(SAMPLE_FLOORPLAN_ROOMS, DEFAULT_PLANNER_MODULES)
    const quote = computeModularQuote(pts, TEST_CATALOG, {}, DEFAULT_PLANNER_MODULES)
    const csv = buildQuoteCsv(quote, '=SUM(A1)观云府方案')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain("'=SUM(A1)观云府方案")
    expect(csv).toContain('合计')
    expect(csv).toContain(String(quote.totalPriceYuan))

    // 射灯与筒灯严格独立，不互相误兜底
    const onlyDownlightCatalog: PlannerCatalogItem[] = [
      {
        id: 'cat-dl-1',
        name: '纯筒灯 A',
        sku: 'DL-1',
        deviceType: 'downlight',
        priceYuan: 88,
        unit: '盏',
      },
    ]
    const strictQuote = computeModularQuote(pts, onlyDownlightCatalog, {}, DEFAULT_PLANNER_MODULES)
    expect(strictQuote.lines.find((l) => l.deviceType === 'spotlight')?.pricePending).toBe(true)
    expect(strictQuote.lines.find((l) => l.deviceType === 'downlight')?.pricePending).toBe(false)

    // R6 (#796)：三键智能开关严禁静默回落双键 MJ-SW2；缺 3 键 SKU 必须如实标 pricePending + 明确提示
    const onlySwitch2Catalog: PlannerCatalogItem[] = [
      {
        id: 'cat-sw2-only',
        name: '米家双键智能开关',
        sku: 'MJ-SW2',
        deviceType: 'switch-2',
        priceYuan: 129,
        unit: '个',
        brand: '米家',
      },
    ]
    const swQuote = computeModularQuote(pts, onlySwitch2Catalog, {}, DEFAULT_PLANNER_MODULES)
    const sw3Line = swQuote.lines.find((l) => l.deviceType === 'switch-3')!
    const sw2Line = swQuote.lines.find((l) => l.deviceType === 'switch-2')!
    expect(sw3Line.pricePending).toBe(true)
    expect(sw3Line.productId).toBeNull()
    expect(sw3Line.sku).toBe('待选型')
    expect(sw3Line.productName).toContain('暂无 3 键在售 SKU')
    expect(sw2Line.pricePending).toBe(false)
    expect(sw2Line.sku).toBe('MJ-SW2')

    const svg = buildPlanSvg(SAMPLE_FLOORPLAN_ROOMS, pts, '观云府方案')
    expect(svg).toContain('<svg')
    expect(svg).toContain('客厅')
    expect(svg).toContain(`共 ${pts.length} 个点位`)
    expect(svg).toContain('data-layer="room-labels"')
    // 书房/主卧/次卧左上房间名与开关点位保持足够垂直间距，避免编码文字贴压
    for (const roomName of ['书房', '主卧', '次卧']) {
      const room = SAMPLE_FLOORPLAN_ROOMS.find((r) => r.name === roomName)!
      const sw = pts.find((p) => p.roomId === room.id && p.moduleKey === 'switch')!
      const swCy = sw.ry * 680
      expect(swCy - room.y).toBeGreaterThanOrEqual(75)
    }

    const cats = plannerCategoriesForInstallOrder(DEFAULT_PLANNER_MODULES)
    expect(cats).toContain('cameras')
    expect(cats).toContain('light_strips')
    expect(cats).toContain('curtain_tracks')
    expect(cats).toContain('locks')

    const subsNoCam = plannerModulesToExpressSubsystems({
      ...DEFAULT_PLANNER_MODULES,
      securityCamera: false,
      sensors: false,
      wholeHomeWifi: false,
    })
    expect(subsNoCam).not.toContain('sensor')
    expect(subsNoCam).not.toContain('wifi')
  })

  it('性能基准：模块切换与换品报价重算单次平均耗时 < 50ms', () => {
    const start = performance.now()
    const iterations = 200
    for (let i = 0; i < iterations; i++) {
      const m = {
        ...DEFAULT_PLANNER_MODULES,
        lightingMode: i % 2 === 0 ? ('no_main_light' as const) : ('main_light' as const),
        securityCamera: i % 3 !== 0,
        wholeHomeWifi: i % 4 !== 0,
      }
      const pts = buildModularPlanPoints(SAMPLE_FLOORPLAN_ROOMS, m)
      computeModularQuote(pts, TEST_CATALOG, i % 2 === 0 ? { spotlight: 'cat-spot-pro' } : {}, m)
    }
    const avgMs = (performance.now() - start) / iterations
    expect(avgMs).toBeLessThan(50)
  })

  it('Issue #799 r2 (🔴-R1)：readEnabledCategoriesFromPointMap / filterByEnabledCategories 统一兼容存量并精准过滤隐藏类别', () => {
    const sampleItems = [
      { id: '1', deviceType: 'spotlight' },
      { id: '2', deviceType: 'camera' },
      { id: '3', deviceType: 'ap-node' },
      { id: '4', deviceType: 'switch-2' },
    ]
    // 存量项目无 enabledCategories：全部保留
    expect(readEnabledCategoriesFromPointMap({})).toBeNull()
    expect(filterByEnabledCategories(sampleItems, {})).toHaveLength(4)

    // 已持久化 enabledCategories 剔除 camera 与 wifi
    const hiddenMap = {
      appState: { ownerPlannerModules: { enabledCategories: ['lighting', 'switch'] } },
    }
    expect(readEnabledCategoriesFromPointMap(hiddenMap)).toEqual(['lighting', 'switch'])
    const filtered = filterByEnabledCategories(sampleItems, hiddenMap)
    expect(filtered.map((x) => x.deviceType)).toEqual(['spotlight', 'switch-2'])
  })

  it('Issue #805：getCatalogCandidates 严格优先正价商品，0 元商品绝不压过真实正价商品', () => {
    const mixedCatalog: PlannerCatalogItem[] = [
      {
        id: 'zero-mijia',
        name: '小米筒灯 零元脏数据',
        sku: 'MJ-0',
        deviceType: 'downlight',
        priceYuan: 0,
        unit: '盏',
        brand: '米家',
      },
      {
        id: 'priced-aqara',
        name: 'Aqara 防眩筒灯',
        sku: 'AQ-129',
        deviceType: 'downlight',
        priceYuan: 129,
        unit: '盏',
        brand: 'Aqara',
      },
      {
        id: 'priced-mijia',
        name: '米家智能筒灯 2 Pro',
        sku: 'MJ-199',
        deviceType: 'downlight',
        priceYuan: 199,
        unit: '盏',
        brand: '小米',
      },
    ]

    const rankedMijia = getCatalogCandidates('downlight', mixedCatalog, 'mijia')
    expect(rankedMijia.map((c) => c.id)).toEqual(['priced-mijia', 'priced-aqara', 'zero-mijia'])

    const rankedNoEco = getCatalogCandidates('downlight', mixedCatalog)
    expect(rankedNoEco.map((c) => c.id)).toEqual(['priced-aqara', 'priced-mijia', 'zero-mijia'])

    // fillMissingPlannerDefaults 为缺失品类自动配齐正价默认产品，且不覆盖已有用户选型
    const defaults = fillMissingPlannerDefaults(
      { 'switch-2': 'user-custom-sw2' },
      ['downlight', 'switch-2', 'switch-3'],
      mixedCatalog,
      'mijia',
    )
    expect(defaults).toEqual({
      'switch-2': 'user-custom-sw2',
      downlight: 'priced-mijia',
    })
  })
})
