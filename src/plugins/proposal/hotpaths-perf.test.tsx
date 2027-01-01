/**
 * 可复跑热路径性能基准（Issue #651）：
 * 模拟真实 350㎡ 三层大平层/别墅（300 点位 / 16 房间 / 3 张图纸 / 728 条目录产品 / 60 条报价明细），
 * 测量真实 p50 / p95 / mean 毫秒耗时并输出结构/HTML SHA-256 哈希用于验证优化前后 100% 字节级一致。
 *
 * 运行命令：
 *   pnpm exec vitest run --config vitest.config.ts --include scripts/bench-hotpaths.bench.tsx scripts/bench-hotpaths.bench.tsx
 */
import { createHash } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => null }))
vi.mock('@/lib/cached-data', () => ({
  getCatalog: async () => [],
  getCompanyInfo: async () => ({ name: '基准公司' }),
  resolveMediaUrl: (m: { url?: string } | null) => m?.url ?? null,
}))
vi.mock('@/lib/scenes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/scenes')>()
  return { ...actual, loadSceneLibrary: async () => ({ scenes: [], source: 'builtin' }) }
})
vi.mock('next/image', () => ({
  default: ({ src, alt = '' }: { src?: unknown; alt?: string }) =>
    createElement('img', { src: typeof src === 'string' ? src : undefined, alt }),
}))

import { PlanFigure, type PlanArea, type PlanPoint } from '@/components/plan-figure'
import {
  buildPointMapIndex,
  filterNonLightingDeviceGroups,
  groupAreasBySheet,
  indexActiveProductsByType,
} from '@/app/(frontend)/(workspace)/projects/[id]/point-map/editor-index'
import { DEVICE_GROUPS, DEVICE_TYPE_ORDER, deviceTypeOf } from '@/lib/device-types'
import type { ProjectDocsData, DocPoint, Room } from '@/lib/project-docs'
import type { AreaInfo, PointInfo, SheetInfo } from '@/lib/point-scene'
import type { BoardDoc, SymbolObj, AreaObj, SheetObj } from '@/board/core/types'
import { constructionDeckPages } from '@/plugins/proposal/construction-deck'
import { deckPages, DECK_THEMES } from '@/plugins/proposal/deck'
import { buildDeck } from '@/plugins/proposal/deck/model'
import { buildNetworkCamera } from '@/plugins/proposal/deck/network-camera'

const ROOM_SPECS = [
  ['玄关', 'entrance'],
  ['客厅', 'living'],
  ['餐厅', 'dining'],
  ['厨房', 'kitchen'],
  ['主卧', 'bedroom'],
  ['主卫', 'bathroom'],
  ['次卧一', 'bedroom'],
  ['次卧二', 'bedroom'],
  ['儿童房', 'kids'],
  ['书房', 'study'],
  ['衣帽间', 'closet'],
  ['影音室', 'theater'],
  ['走廊', 'corridor'],
  ['阳台', 'balcony'],
  ['客卫', 'bathroom'],
  ['设备间', 'utility'],
] as const

const HOT_TYPES = [
  'switch-1',
  'switch-2',
  'switch-3',
  'downlight',
  'spotlight',
  'light-strip',
  'curtain-track',
  'motion-sensor',
  'contact-sensor',
  'water-sensor',
  'smoke-sensor',
  'camera',
  'ceiling-ap',
  'ap-node',
  'ac-router',
  'gateway',
  'touch-panel',
  'vrf-controller',
  'smart-lock',
  'socket',
] as const

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex').slice(0, 16)
}

function summarizeMs(samples: number[]) {
  const sorted = samples.slice().sort((a, b) => a - b)
  const p50 = sorted[Math.floor(sorted.length * 0.5)]!
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length
  return {
    p50: Number(p50.toFixed(3)),
    p95: Number(p95.toFixed(3)),
    mean: Number(mean.toFixed(3)),
  }
}

function measure(fn: () => void, warmup = 6, runs = 35) {
  for (let i = 0; i < warmup; i++) fn()
  const samples: number[] = []
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now()
    fn()
    samples.push(performance.now() - t0)
  }
  return summarizeMs(samples)
}

function buildLargeVillaDocs(withQuote: boolean): ProjectDocsData {
  const sheets: SheetInfo[] = [0, 1, 2].map((idx) => ({
    id: `sheet-${idx + 1}`,
    elementId: `el-sheet-${idx + 1}`,
    index: idx,
    name: `${idx + 1}F 平面图`,
    x: idx * 1400,
    y: 0,
    width: 1200,
    height: 800,
    fileId: `file-${idx + 1}`,
    url: `/demo-plans/floor-${idx + 1}.png`,
    missing: false,
  }))

  const areas: AreaInfo[] = ROOM_SPECS.map(([name, areaType], i) => {
    const sheetIdx = i < 6 ? 0 : i < 12 ? 1 : 2
    const sheet = sheets[sheetIdx]!
    const localIdx = i < 6 ? i : i < 12 ? i - 6 : i - 12
    const col = localIdx % 3
    const row = Math.floor(localIdx / 3)
    return {
      id: `area-${i + 1}`,
      name,
      areaType,
      sheetId: sheet.id,
      x: sheet.x + 40 + col * 370,
      y: sheet.y + 40 + row * 350,
      width: 340,
      height: 310,
      poly: null,
    }
  })

  // 60 个产品目录项（每种设备类型 3 款）
  const productById = new Map<string, any>()
  const productList: any[] = []
  for (let i = 0; i < 60; i++) {
    const dt = HOT_TYPES[i % HOT_TYPES.length]!
    const id = `prod-${i + 1}`
    const prod = {
      id,
      name: `${deviceTypeOf(dt)?.name ?? dt} Pro ${i + 1}`,
      sku: `EEV-${String(i + 1).padStart(3, '0')}`,
      price: 120 + (i % 9) * 85,
      unit: '个',
      deviceType: dt,
      brand: {
        id: `brand-${i % 4}`,
        name: ['Aqara', '米家', 'Yeelight', '绿米'][i % 4]!,
        logo: null,
      },
      image: i % 3 === 0 ? { url: `/api/media/file/prod-${i + 1}.png`, alt: id } : null,
    }
    productById.set(id, prod)
    productList.push(prod)
  }

  // 300 个点位均匀分布在 16 个房间 × 3 层
  const points: DocPoint[] = []
  const byTypeCounter = new Map<string, number>()
  for (let i = 0; i < 300; i++) {
    const area = areas[i % areas.length]!
    const sheet = sheets.find((s) => s.id === area.sheetId)!
    const dt = HOT_TYPES[i % HOT_TYPES.length]!
    const n = (byTypeCounter.get(dt) ?? 0) + 1
    byTypeCounter.set(dt, n)
    const prod =
      i % 15 === 0 ? null : productList[(i % 3) * HOT_TYPES.length + (i % HOT_TYPES.length)]!
    const rx = (area.x - sheet.x + 30 + ((i * 37) % 280)) / sheet.width
    const ry = (area.y - sheet.y + 30 + ((i * 53) % 250)) / sheet.height
    points.push({
      id: `pt-${i + 1}`,
      deviceType: dt,
      productId: prod ? prod.id : null,
      code: `${dt.slice(0, 2).toUpperCase()}${n}`,
      cx: sheet.x + rx * sheet.width,
      cy: sheet.y + ry * sheet.height,
      sheetId: sheet.id,
      rx,
      ry,
      areaId: area.id,
      angle: (i % 4) * 90,
      source: prod ? 'point' : 'pending',
    })
  }

  // 房间汇总
  const rooms: Room[] = areas.map((a) => {
    const rpts = points.filter((p) => p.areaId === a.id)
    const byKey = new Map<string, { deviceType: string; product: any; count: number }>()
    for (const p of rpts) {
      const k = `${p.deviceType}:${p.productId ?? ''}`
      const cur = byKey.get(k)
      if (cur) cur.count++
      else
        byKey.set(k, {
          deviceType: p.deviceType,
          product: p.productId ? productById.get(p.productId) : null,
          count: 1,
        })
    }
    const lines = [...byKey.values()].map((g) => ({
      deviceType: g.deviceType,
      typeName: deviceTypeOf(g.deviceType)?.name ?? g.deviceType,
      product: g.product,
      count: g.count,
      subtotal: g.product ? g.product.price * g.count : 0,
    }))
    return {
      areaId: a.id,
      areaIds: [a.id],
      name: a.name,
      displayName: a.name,
      areaType: a.areaType,
      typeLabel: a.name,
      devices: [],
      total: rpts.length,
      met: [{ label: '基础照明', reason: '已配主灯与开关' }],
      missing: [],
      warnings: [],
      scenes: [
        `${a.name}回家模式：打开主灯与氛围灯带，联动窗帘缓开`,
        `${a.name}离家模式：关闭全部灯光与空调，进入安防布防`,
      ],
      score: 92,
      points: rpts,
      sheets: [sheets.find((s) => s.id === a.sheetId)!.name],
      lines,
      subtotal: lines.reduce((s, l) => s + l.subtotal, 0),
    } as unknown as Room
  })

  // 产品汇总
  const prodGroups = new Map<
    string,
    { product: any; deviceType: string; count: number; rooms: Set<string> }
  >()
  for (const p of points) {
    if (!p.productId) continue
    const prod = productById.get(p.productId)!
    const cur = prodGroups.get(p.productId)
    const rName = areas.find((a) => a.id === p.areaId)?.name ?? '公共区域'
    if (cur) {
      cur.count++
      cur.rooms.add(rName)
    } else {
      prodGroups.set(p.productId, {
        product: prod,
        deviceType: p.deviceType,
        count: 1,
        rooms: new Set([rName]),
      })
    }
  }
  const products = [...prodGroups.values()].map((g) => ({
    product: g.product,
    deviceType: g.deviceType,
    count: g.count,
    subtotal: g.product.price * g.count,
    rooms: [...g.rooms],
  }))

  const quoteItems = products.map((r, i) => ({
    id: `qi-${i + 1}`,
    product: r.product.id,
    deviceType: r.deviceType,
    name: r.product.name,
    sku: r.product.sku,
    unit: r.product.unit,
    quantity: r.count,
    price: r.product.price,
  }))

  const total = products.reduce((s, r) => s + r.subtotal, 0)
  return {
    project: {
      id: 'proj-villa-350',
      name: '湖山赋 350㎡ 三层大平层',
      customerName: '陈先生',
      community: '湖山赋',
      address: '1 栋 201',
      platform: 'Aqara Home',
      displayProfile: 'client',
    } as any,
    company: {
      name: '繁梦空间',
      slogan: '全屋智能设计',
      phone: '18800000000',
      logo: null,
      qrCode: null,
    } as any,
    owner: { name: '林设计师', phone: '18800000001' } as any,
    scope: 'all',
    sheets,
    floors: sheets.map((s, i) => ({ sheetId: s.id, floorName: `${i + 1}F` })),
    areas,
    points,
    rooms,
    products: products as any,
    productById,
    categories: [
      { slug: 'switch', name: '开关', color: '#2563eb', count: 45 },
      { slug: 'lighting', name: '灯具', color: '#d97706', count: 45 },
      { slug: 'sensor', name: '传感器', color: '#059669', count: 60 },
      { slug: 'network', name: '全屋 WiFi', color: '#0891b2', count: 45 },
    ] as any,
    total,
    pending: points.filter((p) => !p.productId).length,
    analysis: { score: 92, highlights: ['三层全覆盖 WiFi 6', '16 房间分场景控制'], warnings: [] },
    sceneLibrary: [],
    quote: withQuote
      ? ({
          id: 'q-1',
          title: '全屋智能正式报价 V2',
          items: quoteItems,
          fees: [{ name: '安装调试费', amount: 6800 }],
          discount: 1200,
          total: total + 6800 - 1200,
        } as any)
      : null,
    contract: null,
  } as unknown as ProjectDocsData
}

function buildPlanFigureFixture() {
  const areas: PlanArea[] = ROOM_SPECS.map(([name], i) => {
    const col = i % 4
    const row = Math.floor(i / 4)
    return {
      id: `pa-${i + 1}`,
      name,
      x0: 0.04 + col * 0.23,
      y0: 0.05 + row * 0.23,
      x1: 0.04 + col * 0.23 + 0.21,
      y1: 0.05 + row * 0.23 + 0.2,
    }
  })
  const points: PlanPoint[] = Array.from({ length: 300 }, (_, i) => {
    const dt = HOT_TYPES[i % HOT_TYPES.length]!
    const isStrip = dt === 'light-strip'
    const rx = 0.06 + ((i * 0.071) % 0.88)
    const ry = 0.07 + ((i * 0.053) % 0.86)
    return {
      id: `fp-${i + 1}`,
      deviceType: dt,
      code: `${dt.slice(0, 2).toUpperCase()}${i + 1}`,
      rx,
      ry,
      image: i % 2 === 0 ? `/api/media/file/p-${i % 20}.png` : null,
      angle: (i % 4) * 90,
      stripPath: isStrip
        ? [
            [rx, ry],
            [Math.min(0.95, rx + 0.08), ry],
          ]
        : undefined,
      stripLengthMm: isStrip ? 3200 : null,
    }
  })
  return { areas, points }
}

function buildPointMapFixture() {
  const sheets: SheetInfo[] = [0, 1, 2].map((idx) => ({
    id: `s-${idx + 1}`,
    elementId: `se-${idx + 1}`,
    index: idx,
    name: `${idx + 1}F`,
    x: idx * 1400,
    y: 0,
    width: 1200,
    height: 800,
    fileId: `f-${idx + 1}`,
    url: `/demo/f${idx + 1}.png`,
    missing: false,
  }))
  const areas: AreaInfo[] = ROOM_SPECS.map(([name, areaType], i) => ({
    id: `a-${i + 1}`,
    name,
    areaType,
    sheetId: sheets[i % 3]!.id,
    x: (i % 3) * 1400 + 50,
    y: 50,
    width: 300,
    height: 280,
    poly: null,
  }))
  const points: PointInfo[] = Array.from({ length: 300 }, (_, i) => {
    const a = areas[i % areas.length]!
    const dt = HOT_TYPES[i % HOT_TYPES.length]!
    return {
      id: `p-${i + 1}`,
      deviceType: dt,
      productId: `prod-${(i % 60) + 1}`,
      code: `P${i + 1}`,
      cx: a.x + 100,
      cy: a.y + 100,
      sheetId: a.sheetId,
      rx: 0.4,
      ry: 0.4,
      areaId: a.id,
      angle: 0,
    }
  })
  const doc: BoardDoc = {
    objects: [
      ...sheets.map((s): SheetObj => ({
        id: s.elementId,
        kind: 'sheet',
        sheetId: s.id,
        name: s.name,
        fileId: s.fileId,
        x: s.x,
        y: s.y,
        w: s.width,
        h: s.height,
        mmPerUnit: null,
      })),
      ...areas.map((a): AreaObj => ({
        id: a.id,
        kind: 'area',
        name: a.name,
        areaType: a.areaType,
        x: a.x,
        y: a.y,
        w: a.width,
        h: a.height,
      })),
      ...points.map((p): SymbolObj => ({
        id: p.id,
        kind: 'symbol',
        symbolId: p.deviceType,
        code: p.code,
        x: p.cx,
        y: p.cy,
        angle: 0,
        sizeCm: null,
        real: false,
        data: { deviceType: p.deviceType, productId: p.productId },
      })),
    ],
  }
  const products = Array.from({ length: 728 }, (_, i) => {
    const dt = HOT_TYPES[i % HOT_TYPES.length]!
    return {
      id: `cat-${i + 1}`,
      name: `智能设备型号 ${deviceTypeOf(dt)?.name ?? dt} Series-${i + 1}`,
      sku: `SKU-${String(i + 1).padStart(4, '0')}`,
      price: 199 + (i % 10) * 50,
      unit: '个',
      status: 'active',
      deviceType: dt,
      brand: ['Aqara', '米家', '绿米', 'Yeelight'][i % 4]!,
      brandLogo: null,
      image: null,
    }
  })
  return { doc, snap: { sheets, areas, points }, products }
}

describe('Issue #651 核心高频路径基准（300 点位 / 16 房间 / 3 层 / 728 产品）', () => {
  // 仅冻结 Date（保留 node:perf_hooks performance.now 真实计时），确保 deckHtml 封面日期在任意日期与时区（UTC / Asia/Shanghai）下均稳定为 2026.12.15
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-15T04:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('打印可复跑 Before/After 实测毫秒与字节级哈希', () => {
    const villaWithQuote = buildLargeVillaDocs(true)
    const villaNoQuote = buildLargeVillaDocs(false)
    const pf = buildPlanFigureFixture()
    const pm = buildPointMapFixture()

    // 1. buildDeck (with quote)
    const deckQuoteSample = buildDeck(villaWithQuote)
    const deckQuoteDigest = sha256(
      JSON.stringify({
        items: deckQuoteSample.items,
        sheets: deckQuoteSample.sheets.map((s) => ({
          id: s.sheet.id,
          subtotal: s.subtotal,
          types: s.types,
          points: s.points.map((p) => [p.id, p.no, p.room, p.ref, p.code]),
        })),
        zones: deckQuoteSample.zones.map((z) => [z.key, z.subtotal, z.points.length]),
        otherRooms: deckQuoteSample.otherRooms.map((r) => r.areaId),
        needs: deckQuoteSample.needs,
        exclusionText: deckQuoteSample.exclusionText,
      }),
    )
    const runBench = process.env.BENCH_HOTPATHS === '1'
    const benchMeasure = (fn: () => void, warmup = 6, runs = 35) =>
      runBench ? measure(fn, warmup, runs) : measure(fn, 0, 1)
    const mBuildDeckQuote = benchMeasure(() => {
      buildDeck(villaWithQuote)
    })

    // 2. buildDeck (no quote)
    const deckNoQuoteSample = buildDeck(villaNoQuote)
    const deckNoQuoteDigest = sha256(
      JSON.stringify({
        items: deckNoQuoteSample.items,
        sheets: deckNoQuoteSample.sheets.map((s) => ({
          id: s.sheet.id,
          subtotal: s.subtotal,
          points: s.points.map((p) => [p.id, p.no, p.room, p.ref]),
        })),
      }),
    )
    const mBuildDeckNoQuote = benchMeasure(() => {
      buildDeck(villaNoQuote)
    })

    // 3. Full proposal deck + construction deck SSR render
    const deckHtml = renderToStaticMarkup(
      createElement(
        'div',
        null,
        ...deckPages(villaWithQuote, DECK_THEMES.mono, { markers: 'symbol', insights: true }),
      ),
    )
    const constructionHtml = renderToStaticMarkup(
      createElement(
        'div',
        null,
        ...constructionDeckPages(villaWithQuote, 'symbol', true, '2026.12.15').map((fn, i) =>
          createElement('div', { key: i }, fn(i + 1)),
        ),
      ),
    )
    const mProposalSsr = benchMeasure(
      () => {
        const m = buildDeck(villaWithQuote)
        buildNetworkCamera(m)
        renderToStaticMarkup(
          createElement(
            'div',
            null,
            ...deckPages(villaWithQuote, DECK_THEMES.mono, { markers: 'symbol', insights: true }),
          ),
        )
        renderToStaticMarkup(
          createElement(
            'div',
            null,
            ...constructionDeckPages(villaWithQuote, 'symbol', true, '2026.12.15').map((fn, i) =>
              createElement('div', { key: i }, fn(i + 1)),
            ),
          ),
        )
      },
      3,
      15,
    )

    // 4. PlanFigure SSR (symbol + product modes, 300 points + 16 areas)
    const pfSymbolHtml = renderToStaticMarkup(
      createElement(PlanFigure, {
        sheetUrl: '/demo-plans/floor-1.png',
        sheetWidth: 1200,
        sheetHeight: 800,
        mmPerUnit: 20,
        points: pf.points,
        areas: pf.areas,
        mode: 'symbol',
        showAreas: true,
        showCodes: true,
      }),
    )
    const pfProductHtml = renderToStaticMarkup(
      createElement(PlanFigure, {
        sheetUrl: '/demo-plans/floor-1.png',
        sheetWidth: 1200,
        sheetHeight: 800,
        mmPerUnit: 20,
        points: pf.points,
        areas: pf.areas,
        mode: 'product',
        showAreas: true,
        showCodes: false,
      }),
    )
    const mPlanFigure = benchMeasure(
      () => {
        renderToStaticMarkup(
          createElement(PlanFigure, {
            sheetUrl: '/demo-plans/floor-1.png',
            sheetWidth: 1200,
            sheetHeight: 800,
            mmPerUnit: 20,
            points: pf.points,
            areas: pf.areas,
            mode: 'symbol',
            showAreas: true,
            showCodes: true,
          }),
        )
        renderToStaticMarkup(
          createElement(PlanFigure, {
            sheetUrl: '/demo-plans/floor-1.png',
            sheetWidth: 1200,
            sheetHeight: 800,
            mmPerUnit: 20,
            points: pf.points,
            areas: pf.areas,
            mode: 'product',
            showAreas: true,
            showCodes: false,
          }),
        )
      },
      5,
      30,
    )

    // 5. Point-Map Inspector optimized indexed path vs baseline equivalence
    const queries = [
      '灯',
      '开关',
      'aqara',
      'sku-01',
      '传感器',
      'ap',
      '窗帘',
      'yeelight',
      '插座',
      '中控',
    ]
    const runBaselinePointMap = () => {
      const activeByType = new Map<string, typeof pm.products>()
      for (const p of pm.products) {
        if (p.status !== 'active' || !p.deviceType) continue
        activeByType.set(p.deviceType, [...(activeByType.get(p.deviceType) ?? []), p])
      }
      let hits = 0
      for (let i = 0; i < pm.snap.points.length; i++) {
        const id = pm.snap.points[i]!.id
        const sym = pm.doc.objects.find((o) => o.kind === 'symbol' && o.id === id)
        const pt = sym ? pm.snap.points.find((p) => p.id === sym.id) : undefined
        const areaName = pt ? (pm.snap.areas.find((a) => a.id === pt.areaId)?.name ?? null) : null
        if (areaName) hits++
      }
      const nonLight = DEVICE_GROUPS.filter((g) => g.category.slug !== 'lighting')
      for (const q of queries) {
        for (const g of nonLight) {
          for (const t of g.types) {
            const ok =
              `${g.category.name}${t.name}`.toLowerCase().includes(q) ||
              (activeByType.get(t.value) ?? []).some((p) =>
                `${p.name} ${p.sku} ${p.brand}`.toLowerCase().includes(q),
              )
            if (ok) hits++
          }
        }
      }
      const areaGroups = [
        ...pm.snap.sheets.map((s) => ({
          key: s.id,
          name: s.name,
          items: pm.snap.areas.filter((a) => a.sheetId === s.id),
        })),
        { key: 'none', name: '图纸外', items: pm.snap.areas.filter((a) => !a.sheetId) },
      ].filter((g) => g.items.length)
      return hits + areaGroups.length + DEVICE_TYPE_ORDER.length
    }
    const runOptimizedPointMap = () => {
      const productIndex = indexActiveProductsByType(pm.products)
      const entityIndex = buildPointMapIndex(pm.doc, pm.snap)
      let hits = 0
      for (let i = 0; i < pm.snap.points.length; i++) {
        const id = pm.snap.points[i]!.id
        const sym = entityIndex.symbolById.get(id)
        const pt = sym ? entityIndex.pointById.get(sym.id) : undefined
        const areaName = pt?.areaId ? (entityIndex.areaById.get(pt.areaId)?.name ?? null) : null
        if (areaName) hits++
      }
      for (const q of queries) {
        for (const g of filterNonLightingDeviceGroups(q, productIndex)) {
          hits += g.types.length
        }
      }
      const areaGroups = groupAreasBySheet(pm.snap.sheets, pm.snap.areas)
      return hits + areaGroups.length + DEVICE_TYPE_ORDER.length
    }
    const pmBaselineDigest = runBaselinePointMap()
    const pmOptimizedDigest = runOptimizedPointMap()
    expect(pmOptimizedDigest).toBe(pmBaselineDigest)
    const mPointMapInspectorBaseline = benchMeasure(() => {
      runBaselinePointMap()
    })
    const mPointMapInspector = benchMeasure(() => {
      runOptimizedPointMap()
    })

    const report = {
      buildDeckQuote: { ...mBuildDeckQuote, digest: deckQuoteDigest },
      buildDeckNoQuote: { ...mBuildDeckNoQuote, digest: deckNoQuoteDigest },
      proposalFullSsr: {
        ...mProposalSsr,
        deckHtmlHash: sha256(deckHtml),
        constructionHtmlHash: sha256(constructionHtml),
      },
      planFigureSsr: {
        ...mPlanFigure,
        symbolHash: sha256(pfSymbolHtml),
        productHash: sha256(pfProductHtml),
      },
      pointMapInspectorBaseline: { ...mPointMapInspectorBaseline, digest: pmBaselineDigest },
      pointMapInspectorOptimized: { ...mPointMapInspector, digest: pmOptimizedDigest },
    }
    if (runBench) console.log('BENCH_JSON=' + JSON.stringify(report, null, 2))

    // 严格字节级 / 语义级等价性断言（#786 封面去顾问抬头 + 设备明细挂京东/淘宝布尔标记；#878 PlanFigure product 圆标 84→60 更新 productHash）
    expect(deckQuoteSample.sheets.length).toBe(3)
    expect(deckQuoteSample.items.length).toBe(56)
    expect(deckQuoteDigest).toBe('331f062c3c246462')
    expect(deckNoQuoteDigest).toBe('6e8a188264b2d8a6')
    expect(sha256(deckHtml)).toBe('40375d3791b0a775')
    expect(sha256(constructionHtml)).toBe('fe3948a28b30344f')
    expect(sha256(pfSymbolHtml)).toBe('541ef14d2f3fc709')
    expect(sha256(pfProductHtml)).toBe('d3b1b678cd47f90c')
    expect(pmOptimizedDigest).toBe(382)
  })
})
