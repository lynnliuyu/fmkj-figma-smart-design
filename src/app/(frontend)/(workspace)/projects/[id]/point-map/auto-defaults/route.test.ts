import { beforeEach, describe, expect, it, vi } from 'vitest'

import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createPoint, createSheet } from '@/board/packs/smart-home/ops'
import type { CatalogProduct } from '@/lib/cached-data'
import { compactScene } from '@/lib/point-scene'
import { summarizePointMapForQuote } from '@/lib/services/quote-service'

const { getCurrentUserMock, getPluginFlagsMock, getCatalogMock, findByIDMock, updateMock } =
  vi.hoisted(() => ({
    getCurrentUserMock: vi.fn(),
    getPluginFlagsMock: vi.fn(),
    getCatalogMock: vi.fn(),
    findByIDMock: vi.fn(),
    updateMock: vi.fn(),
  }))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: getCurrentUserMock },
}))

vi.mock('@/plugins/state', () => ({
  getPluginFlags: getPluginFlagsMock,
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: getCatalogMock,
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => ({
    findByID: findByIDMock,
    update: updateMock,
  }),
}))

import { POST } from './route'

const BASE_ITEM = {
  shortName: null,
  stock: null,
  description: null,
  status: 'active',
  platforms: ['米家'],
  tags: [] as string[],
  updatedAt: '2026-12-12T00:00:00.000Z',
  category: { id: 'c-lt', name: '灯具', slug: 'lighting' },
}

const CATALOG: CatalogProduct[] = [
  {
    ...BASE_ITEM,
    id: 'prod-dl',
    name: '真智能筒灯 7W',
    sku: 'DL-159',
    price: 159,
    unit: '盏',
    deviceType: 'downlight',
    brand: { id: 'b-yl', name: '易来/yeelight', slug: 'yeelight', logo: null },
    image: { id: 'img-dl', url: '/media/dl.png', alt: '真智能筒灯 7W' },
  },
  {
    ...BASE_ITEM,
    id: 'prod-ceiling-real',
    name: 'Yeelight 纤玉智能吸顶灯 36W',
    sku: 'CL-399',
    price: 399,
    unit: '盏',
    deviceType: 'ceiling-light',
    brand: { id: 'b-yl', name: '易来/yeelight', slug: 'yeelight', logo: null },
    image: { id: 'img-cl', url: '/media/cl.png', alt: 'Yeelight 纤玉智能吸顶灯 36W' },
  },
  {
    ...BASE_ITEM,
    id: 'prod-ceiling-fan',
    name: '苏米空气循环扇灯Mesh2.0',
    sku: 'SM-FAN-899',
    price: 899,
    unit: '盏',
    deviceType: 'ceiling-light',
    brand: { id: 'b-sm', name: '苏米', slug: 'sumi', logo: null },
    image: { id: 'img-fan', url: '/media/fan.png', alt: '苏米空气循环扇灯Mesh2.0' },
  },
  {
    ...BASE_ITEM,
    id: 'prod-strip-power',
    name: '苏米线性灯一体电源Mesh2.0',
    sku: 'SM-PS-299',
    price: 299,
    unit: '个',
    deviceType: 'light-strip',
    brand: { id: 'b-sm', name: '苏米', slug: 'sumi', logo: null },
    image: { id: 'img-ps', url: '/media/ps.png', alt: '苏米线性灯一体电源Mesh2.0' },
  },
]

function makeThreePointScene() {
  const sh = createSheet({ objects: [] }, { name: '一层', fileId: 'f1' })
  const d1 = createPoint(
    sh.doc,
    { symbolId: 'downlight', sizeCm: null, real: false, data: { deviceType: 'downlight' } },
    { x: 120, y: 120 },
  ).doc
  const d2 = createPoint(
    d1,
    {
      symbolId: 'ceiling-light',
      sizeCm: null,
      real: false,
      data: { deviceType: 'ceiling-light' },
    },
    { x: 240, y: 120 },
  ).doc
  const d3 = createPoint(
    d2,
    { symbolId: 'light-strip', sizeCm: null, real: false, data: { deviceType: 'light-strip' } },
    { x: 360, y: 120 },
  ).doc
  return compactScene(encodeDoc(d3), {
    f1: { id: 'f1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png', created: 1 },
  })
}

describe('POST /projects/[id]/point-map/auto-defaults 存量历史默认型号清理与新旧项目报价一致 (#492 r2)', () => {
  beforeEach(() => {
    getCurrentUserMock.mockReset()
    getPluginFlagsMock.mockReset()
    getCatalogMock.mockReset()
    findByIDMock.mockReset()
    updateMock.mockReset()

    getCurrentUserMock.mockResolvedValue({ id: 'user-1', email: 'designer@fmkj.local' })
    getPluginFlagsMock.mockResolvedValue({ 'smart-select': true })
    getCatalogMock.mockResolvedValue(CATALOG)
    updateMock.mockResolvedValue({ id: 'proj-legacy' })
  })

  it('旧项目曾保存电源/循环扇灯作为默认型号，执行 overwrite=false 后立即替换吸顶灯并清除失效灯带默认，与新项目报价同为 ¥558.00 · 2 件 + 1 待选型', async () => {
    const pointMap = makeThreePointScene()
    findByIDMock.mockResolvedValue({
      id: 'proj-legacy',
      owner: 'user-1',
      platform: '米家',
      pointMap,
      defaultProducts: {
        downlight: 'prod-dl',
        'ceiling-light': 'prod-ceiling-fan',
        'light-strip': 'prod-strip-power',
      },
    })

    const req = new Request('http://127.0.0.1:3000/projects/proj-legacy/point-map/auto-defaults', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier: 'standard', overwrite: false, scope: 'all' }),
    })
    const res = await POST(req, { params: Promise.resolve({ id: 'proj-legacy' }) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      ok: boolean
      defaults: Record<string, string>
      changed: { deviceType: string; productId: string }[]
      missing: string[]
    }

    expect(body.ok).toBe(true)
    expect(body.defaults).toEqual({
      downlight: 'prod-dl',
      'ceiling-light': 'prod-ceiling-real',
    })
    expect(body.changed).toEqual([
      expect.objectContaining({
        deviceType: 'ceiling-light',
        productId: 'prod-ceiling-real',
      }),
    ])
    expect(body.missing).toEqual(['light-strip'])

    // 持久化显式将失效的 light-strip 默认写为 null，防止浅合并 JSON 残留旧电源
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'projects',
        id: 'proj-legacy',
        data: {
          defaultProducts: {
            downlight: 'prod-dl',
            'ceiling-light': 'prod-ceiling-real',
            'light-strip': null,
          },
        },
      }),
    )

    // 同一套点位图对比：新项目 vs 旧项目（无论是否已重跑 auto-defaults）生成报价金额与待选型数完全一致
    const freshSummary = summarizePointMapForQuote(pointMap, null, '米家', CATALOG, 'all')
    const legacyAfterAuto = summarizePointMapForQuote(
      pointMap,
      body.defaults,
      '米家',
      CATALOG,
      'all',
    )
    const legacyDirect = summarizePointMapForQuote(
      pointMap,
      {
        downlight: 'prod-dl',
        'ceiling-light': 'prod-ceiling-fan',
        'light-strip': 'prod-strip-power',
      },
      '米家',
      CATALOG,
      'all',
    )

    for (const q of [freshSummary, legacyAfterAuto, legacyDirect]) {
      const total = q.entries.reduce((sum, e) => sum + e.p.price * e.row.count, 0)
      const count = q.entries.reduce((sum, e) => sum + e.row.count, 0)
      expect(total).toBe(558)
      expect(count).toBe(2)
      expect(q.summary.pendingTotal).toBe(1)
      expect(q.summary.pending.get('light-strip')).toBe(1)
      expect(q.entries.map((e) => e.p.id).sort()).toEqual(['prod-ceiling-real', 'prod-dl'])
    }
  })

  it('旧项目仅剩失效灯带默认且无其他待补类型时，overwrite=false 仍会清除该失效默认并落库', async () => {
    const sh = createSheet({ objects: [] }, { name: '一层', fileId: 'f1' })
    const doc = createPoint(
      sh.doc,
      { symbolId: 'light-strip', sizeCm: null, real: false, data: { deviceType: 'light-strip' } },
      { x: 180, y: 180 },
    ).doc
    const pointMap = compactScene(encodeDoc(doc), {
      f1: { id: 'f1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png', created: 1 },
    })
    findByIDMock.mockResolvedValue({
      id: 'proj-strip-only',
      owner: 'user-1',
      platform: '米家',
      pointMap,
      defaultProducts: { 'light-strip': 'prod-strip-power' },
    })

    const req = new Request(
      'http://127.0.0.1:3000/projects/proj-strip-only/point-map/auto-defaults',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: 'standard', overwrite: false }),
      },
    )
    const res = await POST(req, { params: Promise.resolve({ id: 'proj-strip-only' }) })
    const body = (await res.json()) as {
      ok: boolean
      defaults: Record<string, string>
      changed: unknown[]
      missing: string[]
    }

    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.defaults).toEqual({})
    expect(body.changed).toEqual([])
    expect(body.missing).toEqual(['light-strip'])
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { defaultProducts: { 'light-strip': null } },
      }),
    )
  })
})
