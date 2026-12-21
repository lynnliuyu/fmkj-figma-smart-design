import { describe, expect, it } from 'vitest'

import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  markerFile,
  type SceneEl,
} from '@/lib/point-scene'

import {
  analyzeQuotePointDrift,
  extractValidPointMapPoints,
  formatCategoryDriftSummary,
  type DriftProductLike,
} from './quote-drift'

const catalog: DriftProductLike[] = [
  {
    id: 'prod-sw2',
    name: '领普双开开关',
    sku: 'SW-2',
    price: 169,
    status: 'active',
    deviceType: 'switch-2',
    platforms: ['米家'],
    brand: { name: '领普' },
    image: null,
  },
  {
    id: 'prod-dl',
    name: '易来深防眩筒灯',
    sku: 'DL-1',
    price: 129,
    status: 'active',
    deviceType: 'downlight',
    platforms: ['米家'],
    brand: { name: '易来' },
    image: null,
  },
  {
    id: 'prod-ap-ceiling',
    name: '新华三吸顶 AP BE3600',
    sku: 'H3C-BE3600-CEILING',
    price: 699,
    status: 'active',
    deviceType: 'ap-node',
    platforms: ['通用'],
    brand: { name: 'H3C' },
    image: null,
  },
  {
    // 纯灯带配件：受自动选型防错配护栏拦截，不可作为 light-strip 本体自动入单
    id: 'prod-strip-psu',
    name: '线性灯带一体电源驱动',
    sku: 'PSU-24V',
    price: 89,
    status: 'active',
    deviceType: 'light-strip',
    platforms: ['米家'],
    brand: { name: '苏米' },
    image: null,
  },
  {
    id: 'prod-spk',
    name: '小爱音箱 Pro',
    sku: 'SPK-1',
    price: 299,
    status: 'active',
    deviceType: 'speaker',
    platforms: ['米家'],
    brand: { name: '小米' },
    image: null,
  },
]

function buildTestScene(counts: {
  switches?: number
  downlights?: number
  lightStrips?: number
  ceilingAps?: number
  includeAuxDirtyElements?: boolean
}) {
  const sheet = buildSheetElements({
    index: 0,
    name: '一层平面图',
    fileId: 'sh-1',
    sheetId: 'sheet-1',
    width: 1200,
    height: 800,
  })
  const sx = sheet[0]!.x
  const sy = sheet[0]!.y
  const area = buildAreaElements({
    name: '客厅',
    areaType: 'living',
    x: sx + 80,
    y: sy + 80,
    width: 800,
    height: 600,
  })

  const els: SceneEl[] = [...sheet, ...area]
  const addPts = (deviceType: string, n: number, prefix: string, yOffset: number) => {
    for (let i = 0; i < n; i++) {
      els.push(
        ...buildPointElements({
          deviceType,
          cx: sx + 150 + i * 40,
          cy: sy + yOffset,
          code: `${prefix}${i + 1}`,
        }),
      )
    }
  }

  addPts('switch-2', counts.switches ?? 0, 'K', 180)
  addPts('downlight', counts.downlights ?? 0, 'L', 260)
  addPts('light-strip', counts.lightStrips ?? 0, 'LS', 340)
  addPts('ceiling-ap', counts.ceilingAps ?? 0, 'N', 420)

  if (counts.includeAuxDirtyElements) {
    // 非计价辅助标记（文字编号误带 deviceType、箭头线条、已删点位、重复 id）必须被严格剔除
    const firstImg = els.find((e) => e.type === 'image' && e.customData?.deviceType)
    els.push(
      {
        id: 'aux-text-label',
        type: 'text',
        x: sx + 100,
        y: sy + 100,
        width: 40,
        height: 16,
        text: 'L1',
        customData: { kind: 'label', deviceType: 'downlight' },
      },
      {
        id: 'aux-arrow',
        type: 'arrow',
        x: sx + 100,
        y: sy + 120,
        width: 80,
        height: 2,
        customData: { deviceType: 'switch-2' },
      },
      {
        id: 'deleted-pt',
        type: 'image',
        x: sx + 200,
        y: sy + 120,
        width: 24,
        height: 24,
        isDeleted: true,
        customData: { deviceType: 'downlight', pointCode: 'L99' },
      },
      ...(firstImg ? [{ ...firstImg }] : []),
    )
  }

  return compactScene(els, {
    'sh-1': { id: 'sh-1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
    'mk2-switch-2': markerFile('switch-2'),
    'mk2-downlight': markerFile('downlight'),
    'mk2-light-strip': markerFile('light-strip'),
    'mk2-ceiling-ap': markerFile('ceiling-ap'),
  })
}

describe('Issue #755 · 报价页 2D 点位图差异检测与非计价辅助标记剔除', () => {
  it('严格剔除文字标签、线条箭头、已删除元素与重复 ID，不产生虚高点位误报', () => {
    const scene = buildTestScene({ switches: 2, downlights: 3, includeAuxDirtyElements: true })
    const valid = extractValidPointMapPoints(scene)
    expect(valid).toHaveLength(5)

    const report = analyzeQuotePointDrift({
      scene,
      defaults: null,
      platform: '米家',
      products: catalog,
      items: [
        { product: 'prod-sw2', deviceType: 'switch-2', quantity: 2 },
        { product: 'prod-dl', deviceType: 'downlight', quantity: 3 },
      ],
      scope: 'all',
    })
    expect(report.pointCount).toBe(5)
    expect(report.quoteDeviceCount).toBe(5)
    expect(report.diffCount).toBe(0)
    expect(report.needsSync).toBe(false)
    expect(report.hasDrift).toBe(false)
  })

  it('精确识别 2D 点位多于报价单的真实差额（如 83 vs 75 差 8 个）并给出按品类拆解', () => {
    const scene = buildTestScene({ switches: 10, downlights: 15 })
    const report = analyzeQuotePointDrift({
      scene,
      defaults: null,
      platform: '米家',
      products: catalog,
      items: [
        { product: 'prod-sw2', deviceType: 'switch-2', quantity: 7 },
        { product: 'prod-dl', deviceType: 'downlight', quantity: 10 },
      ],
      scope: 'all',
    })

    expect(report.pointCount).toBe(25)
    expect(report.quoteDeviceCount).toBe(17)
    expect(report.delta).toBe(8)
    expect(report.diffCount).toBe(8)
    expect(report.needsSync).toBe(true)
    expect(report.hasDrift).toBe(true)
    expect(formatCategoryDriftSummary(report.categoryDiffs)).toBe('双开少 3 个、筒灯少 5 个')
  })

  it('清晰区分「可一键同步修齐」与「产品库暂缺合规型号的待选型点位」（如灯带配件被拦截）', () => {
    const scene = buildTestScene({ switches: 3, downlights: 5, lightStrips: 4 })
    const report = analyzeQuotePointDrift({
      scene,
      defaults: null,
      platform: '米家',
      products: catalog,
      items: [
        { product: 'prod-sw2', deviceType: 'switch-2', quantity: 3 },
        { product: 'prod-dl', deviceType: 'downlight', quantity: 5 },
      ],
      scope: 'all',
    })

    expect(report.pointCount).toBe(12)
    expect(report.resolvablePointCount).toBe(8)
    expect(report.pendingPointCount).toBe(4)
    expect(report.quoteDeviceCount).toBe(8)
    expect(report.diffCount).toBe(4)
    expect(report.needsSync).toBe(false)
    expect(report.hasDrift).toBe(true)
    expect(report.pendingCategories).toEqual([
      { deviceType: 'light-strip', label: '灯带', count: 4 },
    ])
  })

  it('兼容 ceiling-ap ↔ ap-node 跨品类匹配、保留同范围手工目录增项，且不因范围排除灯具而误报', () => {
    const scene = buildTestScene({ switches: 2, downlights: 4, ceilingAps: 2 })
    // 1. 全量范围 + ceiling-ap 命中 ap-node 吸顶款 + 手工添加 1 台音箱增项 → 零误报
    const allSynced = analyzeQuotePointDrift({
      scene,
      defaults: null,
      platform: '米家',
      products: catalog,
      items: [
        { product: 'prod-sw2', deviceType: 'switch-2', quantity: 2 },
        { product: 'prod-dl', deviceType: 'downlight', quantity: 4 },
        { product: 'prod-ap-ceiling', deviceType: 'ap-node', quantity: 2 },
        { product: 'prod-spk', deviceType: 'speaker', quantity: 1 },
      ],
      scope: 'all',
    })
    expect(allSynced.needsSync).toBe(false)
    expect(allSynced.hasDrift).toBe(false)

    // 2. 「不含灯具」范围仅比对非灯具 4 个点位（2 开关 + 2 吸顶AP），4 个筒灯不误报
    const noLightSynced = analyzeQuotePointDrift({
      scene,
      defaults: null,
      platform: '米家',
      products: catalog,
      items: [
        { product: 'prod-sw2', deviceType: 'switch-2', quantity: 2 },
        { product: 'prod-ap-ceiling', deviceType: 'ap-node', quantity: 2 },
      ],
      scope: 'no-light',
    })
    expect(noLightSynced.allValidPointCount).toBe(8)
    expect(noLightSynced.pointCount).toBe(4)
    expect(noLightSynced.quoteDeviceCount).toBe(4)
    expect(noLightSynced.hasDrift).toBe(false)
  })

  it('Issue #799 r3 (🔴-N1)：保留 appState.ownerPlannerModules.enabledCategories 时，已取消勾选的类别不触发误报漂移', () => {
    const baseScene = buildTestScene({ switches: 2, downlights: 4, ceilingAps: 2 })
    const sceneWithHiddenWifi = {
      ...baseScene,
      appState: {
        ownerPlannerModules: {
          lightingMode: 'no_main_light',
          ecosystem: 'mijia',
          securityCamera: true,
          wholeHomeWifi: false,
          electricCurtain: true,
          smartLock: true,
          sensors: true,
          enabledCategories: ['lighting', 'switch'],
        },
      },
    }
    const report = analyzeQuotePointDrift({
      scene: sceneWithHiddenWifi,
      defaults: null,
      platform: '米家',
      products: catalog,
      items: [
        { product: 'prod-sw2', deviceType: 'switch-2', quantity: 2 },
        { product: 'prod-dl', deviceType: 'downlight', quantity: 4 },
      ],
      scope: 'all',
    })
    expect(report.pointCount).toBe(6)
    expect(report.quoteDeviceCount).toBe(6)
    expect(report.needsSync).toBe(false)
    expect(report.hasDrift).toBe(false)
  })
})
