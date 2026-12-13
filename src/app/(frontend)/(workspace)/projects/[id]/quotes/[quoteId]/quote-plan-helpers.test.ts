import { describe, expect, it } from 'vitest'

import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  markerFile,
} from '@/lib/point-scene'

import type { ProductOption, QuoteEditorLine } from './quote-items-table'
import {
  buildQuoteFloorViews,
  evaluateQuotePointMapSync,
  mergePreservedRows,
} from './quote-plan-helpers'

const catalog: ProductOption[] = [
  {
    id: 'prod-sw',
    name: '领普双开开关',
    shortName: '领普双开',
    sku: 'SW-2',
    unit: '个',
    price: 169,
    status: 'active',
    deviceType: 'switch-2',
    brand: null,
    platforms: ['米家'],
    image: '/api/media/file/sw.png',
  },
  {
    id: 'prod-sw-b',
    name: '绿米双开开关 B',
    shortName: '绿米双开 B',
    sku: 'AQ-SW-2',
    unit: '个',
    price: 219,
    status: 'active',
    deviceType: 'switch-2',
    brand: null,
    platforms: ['米家'],
    image: '/api/media/file/sw-b.png',
  },
  {
    id: 'prod-dl',
    name: '易来深防眩筒灯',
    shortName: '易来筒灯',
    sku: 'DL-1',
    unit: '个',
    price: 129,
    status: 'active',
    deviceType: 'downlight',
    brand: null,
    platforms: ['米家'],
    image: '/api/media/file/dl.png',
  },
  {
    id: 'prod-pending',
    name: '待查价四开开关',
    shortName: '待查价四开',
    sku: 'SW-4-P',
    unit: '个',
    price: 0,
    status: 'active',
    deviceType: 'switch-4',
    brand: null,
    platforms: ['米家'],
    image: '/api/media/file/sw4.png',
  },
]

function sceneWithPoints(opts: { downlights: number; includePendingSwitch?: boolean }) {
  const sheet = buildSheetElements({
    index: 0,
    name: '二层竖版户型',
    fileId: 'sh-f1',
    sheetId: 'sh-2f',
    width: 856,
    height: 1200,
  })
  sheet[0]!.customData = { ...sheet[0]!.customData, mmPerUnit: 18 }
  const sx = sheet[0]!.x
  const sy = sheet[0]!.y
  const area = buildAreaElements({
    name: '客厅',
    areaType: 'living',
    x: sx + 80,
    y: sy + 80,
    width: 680,
    height: 900,
  })
  const pts = [
    ...buildPointElements({
      deviceType: 'switch-2',
      cx: sx + 200,
      cy: sy + 200,
      code: 'K1',
      productId: 'prod-sw',
    }),
    ...Array.from({ length: opts.downlights }, (_, i) =>
      buildPointElements({
        deviceType: 'downlight',
        cx: sx + 300 + i * 80,
        cy: sy + 350,
        code: `D${i + 1}`,
        productId: 'prod-dl',
      }),
    ).flat(),
    ...(opts.includePendingSwitch
      ? buildPointElements({
          deviceType: 'switch-4',
          cx: sx + 200,
          cy: sy + 420,
          code: 'K4',
          productId: 'prod-pending',
        })
      : []),
  ]
  return compactScene([...sheet, ...area, ...pts], {
    'sh-f1': {
      id: 'sh-f1',
      dataURL: '/api/media/file/gy-1f-light-original.png',
      mimeType: 'image/png',
    },
    'mk2-switch-2': markerFile('switch-2'),
    'mk2-downlight': markerFile('downlight'),
    'mk2-switch-4': markerFile('switch-4'),
  })
}

const line = (
  over: Partial<QuoteEditorLine> & { product: string; deviceType: string; quantity: number },
): QuoteEditorLine => ({
  key: over.key ?? over.product,
  id: over.id ?? over.product,
  image: null,
  name: over.name ?? '测试设备',
  shortName: over.shortName ?? '',
  sku: over.sku ?? 'SKU',
  unit: over.unit ?? '个',
  price: over.price ?? 100,
  ...over,
})

describe('quote-plan-helpers（#564 点位图增强与自动同步比对）', () => {
  it('buildQuoteFloorViews 归一化示例底图路径并补齐竖版尺寸与标尺', () => {
    const scene = sceneWithPoints({ downlights: 2 })
    const floors = buildQuoteFloorViews(scene, null, catalog, [
      line({
        product: 'prod-sw',
        deviceType: 'switch-2',
        quantity: 1,
        price: 169,
        image: '/api/media/file/sw.png',
      }),
      line({
        product: 'prod-dl',
        deviceType: 'downlight',
        quantity: 2,
        price: 129,
        image: '/api/media/file/dl.png',
      }),
    ])
    expect(floors).toHaveLength(1)
    expect(floors[0]!.sheetUrl).toBe('/demo-plans/gy-1f-light.png')
    expect(floors[0]!.sheetWidth).toBe(856)
    expect(floors[0]!.sheetHeight).toBe(1200)
    expect(floors[0]!.mmPerUnit).toBe(18)
  })

  it('空点位图绝不触发自动同步（保护空白手工报价）', () => {
    const res = evaluateQuotePointMapSync({
      scene: { elements: [], files: {} },
      defaults: null,
      products: catalog,
      items: [line({ product: 'prod-sw', deviceType: 'switch-2', quantity: 1 })],
      scope: 'all',
    })
    expect(res).toEqual({ hasPoints: false, needsSync: false, pointMapSignature: '' })
  })

  it('保留手工改价、换型 B 与待定价行：快照一致时不触发同步，点位增删或切换范围时精确触发', () => {
    const scene = sceneWithPoints({ downlights: 2, includePendingSwitch: true })
    const syncedItems: QuoteEditorLine[] = [
      line({ product: 'prod-sw-b', deviceType: 'switch-2', quantity: 1, price: 188 }),
      line({ product: 'prod-dl', deviceType: 'downlight', quantity: 2, price: 99 }),
      line({
        product: 'prod-pending',
        deviceType: 'switch-4',
        quantity: 1,
        price: 0,
        pendingPrice: true,
      }),
    ]

    // 与点位图一致（含改价、换型 B、pricePending）→ needsSync = false
    const inSync = evaluateQuotePointMapSync({
      scene,
      defaults: null,
      platform: '米家',
      products: catalog,
      items: syncedItems,
      scope: 'all',
    })
    expect(inSync.hasPoints).toBe(true)
    expect(inSync.needsSync).toBe(false)

    // 切到「不含灯具」范围 → 仍有 2 个筒灯在报价里 → needsSync = true
    const scopeDrifted = evaluateQuotePointMapSync({
      scene,
      defaults: null,
      platform: '米家',
      products: catalog,
      items: syncedItems,
      scope: 'no-light',
    })
    expect(scopeDrifted.needsSync).toBe(true)

    // 点位图新增 1 个筒灯（2 → 3）→ needsSync = true
    const countDrifted = evaluateQuotePointMapSync({
      scene: sceneWithPoints({ downlights: 3, includePendingSwitch: true }),
      defaults: null,
      platform: '米家',
      products: catalog,
      items: syncedItems,
      scope: 'all',
    })
    expect(countDrifted.needsSync).toBe(true)
  })

  it('点位图不变但报价含手工加入的普通目录增项（¥155，图纸无点位）时，needsSync=false 绝不触发误删', () => {
    const addonCatalog: ProductOption[] = [
      ...catalog,
      {
        id: 'prod-addon',
        name: '普通目录增项音箱',
        shortName: '音箱增项',
        sku: 'SPK-155',
        unit: '台',
        price: 155,
        status: 'active',
        deviceType: 'speaker',
        brand: null,
        platforms: ['米家'],
        image: null,
      },
    ]
    const scene = sceneWithPoints({ downlights: 2 })
    const res = evaluateQuotePointMapSync({
      scene,
      defaults: null,
      platform: '米家',
      products: addonCatalog,
      items: [
        line({ product: 'prod-sw', deviceType: 'switch-2', quantity: 1, price: 169 }),
        line({ product: 'prod-dl', deviceType: 'downlight', quantity: 2, price: 129 }),
        line({ product: 'prod-addon', deviceType: 'speaker', quantity: 1, price: 155 }),
      ],
      scope: 'all',
    })
    expect(res.hasPoints).toBe(true)
    expect(res.needsSync).toBe(false)
  })

  it('mergePreservedRows 在切「不含灯具」后保留灯具改价快照，且同类型换型时淘汰旧快照', () => {
    const step1 = mergePreservedRows(
      [],
      [
        line({ product: 'prod-sw', deviceType: 'switch-2', quantity: 1, price: 169 }),
        line({ product: 'prod-dl', deviceType: 'downlight', quantity: 1, price: 43.25 }),
      ],
    )
    // 切到不含灯具后，当前行只剩 switch-2（且换型为 prod-sw-b）→ 保留 downlight ¥43.25，同时用 prod-sw-b 替换旧 prod-sw
    const step2 = mergePreservedRows(step1, [
      line({ product: 'prod-sw-b', deviceType: 'switch-2', quantity: 1, price: 129.75 }),
    ])
    expect(step2.find((r) => r.deviceType === 'downlight')?.price).toBe(43.25)
    expect(step2.filter((r) => r.deviceType === 'switch-2')).toHaveLength(1)
    expect(step2.find((r) => r.deviceType === 'switch-2')?.product).toBe('prod-sw-b')
  })
})
