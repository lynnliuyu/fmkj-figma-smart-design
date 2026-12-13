import { describe, expect, it } from 'vitest'

import type { CatalogProduct } from '@/lib/cached-data'
import { MANUAL_QUOTE_PRODUCT_TAG, quoteTotals } from '@/lib/quotes'

import {
  buildMergedSyncQuoteItems,
  formatScopedQuoteTitle,
  type PreservedQuoteRow,
  type StoredQuoteItem,
  type SyncEntry,
} from './sync-merge'

const catProd = (
  over: Partial<CatalogProduct> & { id: string; name: string; price: number },
): CatalogProduct => ({
  shortName: null,
  sku: `SKU-${over.id}`,
  unit: '个',
  stock: null,
  description: null,
  status: 'active',
  tags: [],
  deviceType: null,
  brand: null,
  category: null,
  platforms: ['米家'],
  image: null,
  hasJdLink: false,
  updatedAt: '2026-12-13T00:00:00.000Z',
  ...over,
})

describe('sync-merge（#564 / PR #574 红线回归：普通增项保留、切范围人工改价还原与服务端幂等）', () => {
  const swA = catProd({ id: 'sw-a', name: '开关 A', price: 200, deviceType: 'switch-2' })
  const swB = catProd({ id: 'sw-b', name: '开关 B', price: 180, deviceType: 'switch-2' })
  const dl = catProd({ id: 'dl-1', name: '筒灯 1', price: 50, deviceType: 'downlight' })
  const dlB = catProd({ id: 'dl-b', name: '筒灯 B', price: 65, deviceType: 'downlight' })
  const strip = catProd({ id: 'ls-1', name: '待查价灯带', price: 0, deviceType: 'light-strip' })
  const gw = catProd({ id: 'gw-1', name: '网关', price: 300, deviceType: 'gateway' })
  const extraAddon = catProd({
    id: 'sp-extra',
    name: '普通目录音箱增项',
    price: 155,
    deviceType: 'speaker',
  })
  const manualOnly = catProd({
    id: 'manual-1',
    name: '定制桥架施工包',
    price: 0,
    status: 'inactive',
    tags: [MANUAL_QUOTE_PRODUCT_TAG],
    deviceType: 'other',
  })
  const byId = new Map([swA, swB, dl, dlB, strip, gw, extraAddon, manualOnly].map((p) => [p.id, p]))

  const stored = (
    over: Partial<StoredQuoteItem> & { name: string; price: number; quantity: number },
  ): StoredQuoteItem =>
    ({
      id: over.id ?? `row-${over.name}`,
      product: null,
      deviceType: null,
      image: null,
      shortName: null,
      sku: null,
      unit: '个',
      pricePending: false,
      ...over,
    }) as StoredQuoteItem

  it('红线 1：点位图不变且含普通目录增项（¥155）时原样保留且 changed=false（0 写库）；点位新增时保留增项', () => {
    const storedItems: StoredQuoteItem[] = [
      stored({
        id: 'r-sw',
        product: swA.id,
        deviceType: 'switch-2',
        name: swA.name,
        sku: swA.sku,
        price: 200,
        quantity: 1,
      }),
      stored({
        id: 'r-addon',
        product: extraAddon.id,
        deviceType: 'speaker',
        name: extraAddon.name,
        sku: extraAddon.sku,
        price: 155,
        quantity: 1,
      }),
    ]
    const entries1: SyncEntry[] = [
      { p: swA, row: { count: 1, fromDefault: 0, deviceType: 'switch-2' } },
    ]
    const unchanged = buildMergedSyncQuoteItems({
      storedItems,
      entries: entries1,
      summaryProducts: new Map([[swA.id, entries1[0]!.row]]),
      byId,
      scope: 'all',
    })
    expect(unchanged.changed).toBe(false)
    expect(unchanged.items).toHaveLength(2)
    expect(quoteTotals(unchanged.items).total).toBe(355)

    // 点位图开关 1 → 2，同步后更新开关数量并完整保留 ¥155 普通目录增项
    const entries2: SyncEntry[] = [
      { p: swA, row: { count: 2, fromDefault: 0, deviceType: 'switch-2' } },
    ]
    const updated = buildMergedSyncQuoteItems({
      storedItems,
      entries: entries2,
      summaryProducts: new Map([[swA.id, entries2[0]!.row]]),
      byId,
      scope: 'all',
    })
    expect(updated.changed).toBe(true)
    expect(updated.items.find((i) => i.product === swA.id)?.quantity).toBe(2)
    expect(updated.items.find((i) => i.product === extraAddon.id)?.price).toBe(155)
    expect(quoteTotals(updated.items).total).toBe(555)
  })

  it('红线 2：全部 → 不含灯具 → 全部点位切回后，完整还原手改筒灯单价 ¥43.25、待报价灯带与 0 元赠品网关', () => {
    const initialStored: StoredQuoteItem[] = [
      stored({
        id: 'r-sw',
        product: swB.id,
        deviceType: 'switch-2',
        name: swB.name,
        sku: swB.sku,
        price: 129.75,
        quantity: 2,
      }),
      stored({
        id: 'r-dl',
        product: dl.id,
        deviceType: 'downlight',
        name: dl.name,
        sku: dl.sku,
        price: 43.25,
        quantity: 1,
      }),
      stored({
        id: 'r-ls',
        product: strip.id,
        deviceType: 'light-strip',
        name: strip.name,
        sku: strip.sku,
        price: 0,
        pricePending: true,
        quantity: 1,
      }),
      stored({
        id: 'r-gw',
        product: gw.id,
        deviceType: 'gateway',
        name: gw.name,
        sku: gw.sku,
        price: 0,
        pricePending: false,
        quantity: 1,
      }),
    ]
    const preservedRows: PreservedQuoteRow[] = initialStored.map((r) => ({
      product: String(r.product),
      deviceType: r.deviceType ?? null,
      name: r.name,
      shortName: r.shortName ?? null,
      sku: r.sku ?? null,
      unit: r.unit ?? null,
      price: r.price,
      pricePending: Boolean((r as { pricePending?: boolean }).pricePending),
    }))

    // Step 1: 切到「不含灯具」→ 仅保留开关 B（¥129.75×2）与 0 元赠品网关，移除筒灯与灯带
    const noLightEntries: SyncEntry[] = [
      { p: swA, row: { count: 2, fromDefault: 0, deviceType: 'switch-2' } },
      { p: gw, row: { count: 1, fromDefault: 0, deviceType: 'gateway' } },
    ]
    const afterNoLight = buildMergedSyncQuoteItems({
      storedItems: initialStored,
      entries: noLightEntries,
      summaryProducts: new Map(noLightEntries.map((e) => [e.p.id, e.row])),
      byId,
      scope: 'no-light',
      preservedRows,
    })
    expect(afterNoLight.changed).toBe(true)
    expect(afterNoLight.items.map((i) => i.deviceType)).toEqual(['switch-2', 'gateway'])
    expect(quoteTotals(afterNoLight.items, [{ amount: 35.5 }], 8.5).total).toBe(286.5)

    // Step 2: 切回「全部点位」→ 通过 preservedRows 精准还原筒灯手改价 ¥43.25（绝不回退 ¥50！）与灯带 pricePending=true
    const allEntries: SyncEntry[] = [
      { p: swA, row: { count: 2, fromDefault: 0, deviceType: 'switch-2' } },
      { p: dl, row: { count: 1, fromDefault: 0, deviceType: 'downlight' } },
      { p: strip, row: { count: 1, fromDefault: 0, deviceType: 'light-strip' } },
      { p: gw, row: { count: 1, fromDefault: 0, deviceType: 'gateway' } },
    ]
    const storedAfterNoLight = afterNoLight.items.map((item, idx) =>
      stored({
        ...item,
        id: `after-${idx}`,
        deviceType: item.deviceType as StoredQuoteItem['deviceType'],
      }),
    )
    const afterBackToAll = buildMergedSyncQuoteItems({
      storedItems: storedAfterNoLight,
      entries: allEntries,
      summaryProducts: new Map(allEntries.map((e) => [e.p.id, e.row])),
      byId,
      scope: 'all',
      preservedRows,
    })
    expect(afterBackToAll.changed).toBe(true)
    const restoredDl = afterBackToAll.items.find((i) => i.deviceType === 'downlight')
    const restoredStrip = afterBackToAll.items.find((i) => i.deviceType === 'light-strip')
    const restoredGw = afterBackToAll.items.find((i) => i.deviceType === 'gateway')
    expect(restoredDl?.price).toBe(43.25)
    expect(restoredDl?.pricePending).toBe(false)
    expect(restoredStrip?.price).toBe(0)
    expect(restoredStrip?.pricePending).toBe(true)
    expect(restoredGw?.price).toBe(0)
    expect(restoredGw?.pricePending).toBe(false)
    expect(quoteTotals(afterBackToAll.items, [{ amount: 35.5 }], 8.5).total).toBe(329.75)
    expect(formatScopedQuoteTitle('测试报价（不含灯具）', 'all')).toBe('测试报价')
  })

  it('校验 preservedRows 安全护栏：允许同品类换型 B，拒绝跨品类替换与待查价商品绕过 pricePending', () => {
    const entries: SyncEntry[] = [
      { p: dl, row: { count: 2, fromDefault: 0, deviceType: 'downlight' } },
      { p: strip, row: { count: 1, fromDefault: 0, deviceType: 'light-strip' } },
    ]
    const res = buildMergedSyncQuoteItems({
      storedItems: [],
      entries,
      summaryProducts: new Map(entries.map((e) => [e.p.id, e.row])),
      byId,
      scope: 'all',
      preservedRows: [
        // 同品类换型 B + 改价 → 允许还原
        {
          product: dlB.id,
          deviceType: 'downlight',
          name: dlB.name,
          shortName: null,
          sku: dlB.sku,
          unit: '个',
          price: 58.5,
          pricePending: false,
        },
        // 待查价商品企图传 price=0 且 pricePending=false → 必须强制 pricePending=true
        {
          product: strip.id,
          deviceType: 'light-strip',
          name: strip.name,
          shortName: null,
          sku: strip.sku,
          unit: '套',
          price: 0,
          pricePending: false,
        },
      ],
    })
    expect(res.items[0]).toMatchObject({
      product: dlB.id,
      price: 58.5,
      quantity: 2,
      pricePending: false,
    })
    expect(res.items[1]).toMatchObject({
      product: strip.id,
      price: 0,
      quantity: 1,
      pricePending: true,
    })
  })
})
