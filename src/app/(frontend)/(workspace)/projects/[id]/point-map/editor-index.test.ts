import { describe, expect, it } from 'vitest'

import type { BoardDoc } from '@/board/core/types'
import { DEVICE_GROUPS } from '@/lib/device-types'
import type { AreaInfo, PointInfo, SheetInfo } from '@/lib/point-scene'

import {
  buildPointMapIndex,
  filterNonLightingDeviceGroups,
  groupAreasBySheet,
  indexActiveProductsByType,
  type IndexedCatalogProduct,
} from './editor-index'

describe('point-map editor-index（O(N) 索引与检索等价性 #651）', () => {
  const products: IndexedCatalogProduct[] = [
    {
      id: 'p1',
      name: '妙控开关 S1E',
      sku: 'AQ-SW-01',
      status: 'active',
      deviceType: 'switch-2',
      brand: 'Aqara',
    },
    {
      id: 'p2',
      name: '已停产旧开关',
      sku: 'OLD-SW-99',
      status: 'inactive',
      deviceType: 'switch-2',
      brand: 'Legacy',
    },
    {
      id: 'p3',
      name: '无设备类型配件',
      sku: 'ACC-01',
      status: 'active',
      deviceType: null,
      brand: 'Aqara',
    },
    {
      id: 'p4',
      name: '智能水浸传感器',
      sku: 'MI-WL-02',
      status: 'active',
      deviceType: 'water-sensor',
      brand: '米家',
    },
  ]

  it('indexActiveProductsByType 仅收录在售且有 deviceType 的产品，检索与原线性过滤完全一致', () => {
    const idx = indexActiveProductsByType(products)
    expect(idx.byType.get('switch-2')?.map((p) => p.id)).toEqual(['p1'])
    expect(idx.byType.get('water-sensor')?.map((p) => p.id)).toEqual(['p4'])
    expect(idx.byType.size).toBe(2)

    // 空关键词直接返回全量非灯具分组
    const allGroups = filterNonLightingDeviceGroups('   ', idx)
    expect(allGroups.map((g) => g.category.slug)).toEqual(
      DEVICE_GROUPS.filter((g) => g.category.slug !== 'lighting').map((g) => g.category.slug),
    )

    // 按 SKU / 品牌大小写不敏感匹配，且不命中停产产品
    const bySku = filterNonLightingDeviceGroups('aq-sw-01', idx)
    expect(bySku.flatMap((g) => g.types.map((t) => t.value))).toEqual(['switch-2'])
    expect(filterNonLightingDeviceGroups('OLD-SW-99', idx)).toEqual([])

    // 按类别名/设备名匹配
    const byName = filterNonLightingDeviceGroups('水浸', idx)
    expect(byName.flatMap((g) => g.types.map((t) => t.value))).toContain('water-sensor')
  })

  it('buildPointMapIndex 精确映射 symbol / point / area 的 O(1) 查询', () => {
    const doc: BoardDoc = {
      objects: [
        {
          id: 's1',
          kind: 'sheet',
          sheetId: 'sh-1',
          name: '1F',
          fileId: 'f1',
          x: 0,
          y: 0,
          w: 1200,
          h: 800,
          mmPerUnit: null,
        },
        {
          id: 'a1',
          kind: 'area',
          name: '客厅',
          areaType: 'living',
          x: 10,
          y: 10,
          w: 300,
          h: 200,
        },
        {
          id: 'pt-1',
          kind: 'symbol',
          symbolId: 'switch-2',
          code: 'K1',
          x: 50,
          y: 50,
          angle: 0,
          sizeCm: null,
          real: false,
          data: { deviceType: 'switch-2' },
        },
      ],
    }
    const snap = {
      points: [
        {
          id: 'pt-1',
          deviceType: 'switch-2',
          productId: null,
          code: 'K1',
          cx: 50,
          cy: 50,
          sheetId: 'sh-1',
          rx: 0.1,
          ry: 0.1,
          areaId: 'a1',
          angle: 0,
        } satisfies PointInfo,
      ],
      areas: [
        {
          id: 'a1',
          name: '客厅',
          areaType: 'living',
          sheetId: 'sh-1',
          x: 10,
          y: 10,
          width: 300,
          height: 200,
          poly: null,
        } satisfies AreaInfo,
      ],
    }

    const idx = buildPointMapIndex(doc, snap)
    expect(idx.symbolById.get('pt-1')?.code).toBe('K1')
    expect(idx.symbolById.has('a1')).toBe(false)
    expect(idx.pointById.get('pt-1')?.areaId).toBe('a1')
    expect(idx.areaById.get('a1')?.name).toBe('客厅')
  })

  it('groupAreasBySheet 保持图纸顺序、过滤空图纸并将未挂图纸区域归入「图纸外」', () => {
    const sheets: SheetInfo[] = [
      {
        id: 'sh-1',
        elementId: 'e1',
        index: 0,
        name: '一层',
        x: 0,
        y: 0,
        width: 1200,
        height: 800,
        fileId: 'f1',
        url: '/1.png',
        missing: false,
      },
      {
        id: 'sh-empty',
        elementId: 'e2',
        index: 1,
        name: '空层',
        x: 1400,
        y: 0,
        width: 1200,
        height: 800,
        fileId: 'f2',
        url: '/2.png',
        missing: false,
      },
      {
        id: 'sh-2',
        elementId: 'e3',
        index: 2,
        name: '二层',
        x: 2800,
        y: 0,
        width: 1200,
        height: 800,
        fileId: 'f3',
        url: '/3.png',
        missing: false,
      },
    ]
    const areas: AreaInfo[] = [
      {
        id: 'a2',
        name: '主卧',
        areaType: 'bedroom',
        sheetId: 'sh-2',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        poly: null,
      },
      {
        id: 'a0',
        name: '独立露台',
        areaType: 'balcony',
        sheetId: null,
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        poly: null,
      },
      {
        id: 'a1',
        name: '客厅',
        areaType: 'living',
        sheetId: 'sh-1',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        poly: null,
      },
    ]
    const grouped = groupAreasBySheet(sheets, areas)
    expect(grouped.map((g) => [g.key, g.name, g.items.map((a) => a.id)])).toEqual([
      ['sh-1', '一层', ['a1']],
      ['sh-2', '二层', ['a2']],
      ['none', '图纸外', ['a0']],
    ])
  })
})
