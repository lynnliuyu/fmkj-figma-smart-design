// @vitest-environment happy-dom
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  findByID: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  cookieStore: new Map<string, string>(),
  headers: new Map<string, string>(),
  user: null as { id: string; collection: string } | null,
  catalog: [] as Array<Record<string, unknown>>,
}))

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      mocks.cookieStore.has(name) ? { name, value: mocks.cookieStore.get(name)! } : undefined,
    set: (name: string, value: string) => {
      mocks.cookieStore.set(name, value)
    },
  })),
  headers: vi.fn(async () => ({
    get: (name: string) => mocks.headers.get(name.toLowerCase()) ?? null,
  })),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    find: mocks.find,
    findByID: mocks.findByID,
    create: mocks.create,
    update: mocks.update,
  })),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: vi.fn(async () => mocks.user),
  },
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: vi.fn(async () => mocks.catalog),
  loadCatalog: vi.fn(async () => mocks.catalog),
  getCompanyInfo: vi.fn(async () => ({ quoteNotes: null })),
  resolveMediaUrl: () => null,
}))

vi.mock('@/lib/project-guards', () => ({
  assertProjectEditable: vi.fn(async () => undefined),
  ARCHIVED_MESSAGE: '项目已归档',
  READONLY_COLLAB_MESSAGE: '只读权限',
  readableError: (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback),
}))

import { GET as getBackdrop } from '@/app/api/share/[token]/twin-3d/backdrop/route'
import { GET as getShareTwin3dData } from '@/app/api/share/[token]/twin-3d/data/route'
import { unlockShareLink } from '@/app/(frontend)/share/[token]/actions'
import { Projects } from '@/collections/Projects'
import { Quotes } from '@/collections/Quotes'
import { PlanDemo } from '@/components/landing/plan-demo'
import { ContractDocument } from '@/documents/contract-document'
import { MINIMAL_STYLE } from '@/documents/minimal'
import { buildExpressQuoteDraft, serializeExpressQuoteView } from '@/lib/express-plan'
import { hashSharePassword, parseInviteConfig, resolveRawInviteConfig } from '@/lib/project-access'
import { applyQuoteItemEdits, isPendingQuotePrice, quoteTotals } from '@/lib/quotes'
import { resetRateLimits } from '@/lib/rate-limit'
import { submitClientFeedback } from '@/lib/services/client-feedback-service'
import { saveQuoteInput, syncQuoteWithPointMap } from '@/lib/services/quote-service'
import {
  collectProjectBackdropAllowlist,
  findProjectIdByShareToken,
  toShareBackdropUrl,
} from '@/lib/share-link'
import { signShareUnlock, unlockCookieName } from '@/lib/share-unlock'
import { buildEeveeProjectTwinPayload, buildTwin3dIframeSrc } from '@/lib/twin3d-payload'
import { createDemoTwin3dShell } from '@/plugins/twin-3d'
import { loadPublicProposalTemplates } from '@/plugins/proposal/registry'
import { BUILTIN_PROPOSAL_TEMPLATES } from '@/plugins/proposal/templates'

const TOKEN = 'share-token-issue-526-valid'
const PROJ_UUID = '11111111-2222-3333-4444-555555555555'
const OTHER_UUID = '99999999-8888-7777-6666-555555555555'

const COMPANY = {
  name: '繁梦空间',
  slogan: '全屋智能方案',
  phone: '18800000000',
  email: 'hi@fmkj.top',
  address: '杭州市滨江区',
  qrCaption: null,
  quoteNotes: null,
  contractTerms: null,
  printProductImages: false,
  documentDefaults: {},
  disabledPlugins: [],
  logo: null,
  qrCode: null,
}

let tempMediaDir: string | null = null
const prevMediaDir = process.env.MEDIA_DIR

beforeEach(() => {
  vi.clearAllMocks()
  mocks.cookieStore.clear()
  mocks.headers.clear()
  mocks.user = null
  mocks.catalog = []
  resetRateLimits()
})

afterEach(() => {
  if (tempMediaDir) {
    fs.rmSync(tempMediaDir, { recursive: true, force: true })
    tempMediaDir = null
  }
  if (prevMediaDir === undefined) delete process.env.MEDIA_DIR
  else process.env.MEDIA_DIR = prevMediaDir
})

describe('Issue #526 D1 · 显式 pricePending 字段与 0 元赠品严格区分（合并 #417）', () => {
  it('Quotes beforeChange 排除 pricePending 行计入总价，填入正价时自动清零 pricePending，0 元赠品保持 false', async () => {
    const hooks = Quotes.hooks!.beforeChange as unknown as Array<
      (args: Record<string, unknown>) => Promise<Record<string, unknown>>
    >
    const recompute = hooks[1]!

    const res = await recompute({
      data: {
        items: [
          { name: '正价开关', price: 200, quantity: 2, pricePending: false },
          { name: '0元赠品面板', price: 0, quantity: 1, pricePending: false },
          { name: '集成商待报价筒灯', price: 0, quantity: 10, pricePending: true },
          { name: '刚补完价的电机', price: 680, quantity: 1, pricePending: true },
        ],
        fees: [{ amount: 100 }],
        discount: 50,
      },
    })

    const outItems = res.items as Array<{ name: string; pricePending?: boolean }>
    expect(outItems[1]!.pricePending).toBe(false)
    expect(outItems[2]!.pricePending).toBe(true)
    expect(outItems[3]!.pricePending).toBe(false)
    // 200*2 + 0*1 + (skip pending) + 680*1 = 1080; + 100 - 50 = 1130
    expect(res.productTotal).toBe(1080)
    expect(res.total).toBe(1130)
    expect(
      quoteTotals([
        { price: 300, quantity: 2, pricePending: true },
        { price: 100, quantity: 1, pricePending: false },
      ]).productTotal,
    ).toBe(100)
  })

  it('isPendingQuotePrice / applyQuoteItemEdits 区分显式 pricePending（含正价目录品集成商行与 #417 已删除自定义名）与 0 元赠品', () => {
    const pricedCatalog = { price: 299, status: 'active' }
    // Express 集成商：虽然目录有正价 299，但显式 pricePending: true → 必须判为待报价
    expect(isPendingQuotePrice({ name: '开关', price: 0, pricePending: true }, pricedCatalog)).toBe(
      true,
    )
    // #417：产品被删后带自定义名称但标了 pricePending: true → 判为待报价
    expect(
      isPendingQuotePrice({ name: '历史自定义开关', price: 0, pricePending: true }, false),
    ).toBe(true)
    // 真实 0 元赠品：price: 0 && pricePending: false → 正常计为 ¥0.00 赠品
    expect(
      isPendingQuotePrice({ name: '0元赠品开关', price: 0, pricePending: false }, pricedCatalog),
    ).toBe(false)
    // 填入正价后自动解除待报价
    expect(
      isPendingQuotePrice({ name: '开关', price: 199, pricePending: true }, pricedCatalog),
    ).toBe(false)

    const merged = applyQuoteItemEdits(
      [{ id: 'r1', name: '待报开关', price: 0, quantity: 2, pricePending: true }],
      [{ id: 'r1', price: 158 }],
    )
    expect(merged.ok).toBe(true)
    if (merged.ok) {
      expect(merged.items[0]!.pricePending).toBe(false)
    }
  })

  it('Express 集成商显式写入 pricePending: true；saveQuoteInput 填正价/换有价品清零并保留 0 元赠品；syncQuoteWithPointMap 保留缺价兜底 pricePending: true', async () => {
    const catalog = [
      {
        id: 'p-priced',
        name: '领普双开开关',
        shortName: '领普双开',
        sku: 'LP-S2',
        price: 189,
        marketPrice: 169,
        unit: '个',
        status: 'active',
        deviceType: 'switch-2',
        platforms: ['米家'],
        tags: [],
        hasJdLink: true,
        brand: { id: 'b1', name: '领普', slug: 'linptech', logo: null },
        category: { id: 'c1', name: '开关', slug: 'switch' },
        image: null,
        stock: 10,
        description: null,
        priceCheckedAt: null,
        jdPriceSyncedAt: null,
        updatedAt: '2026-12-13T00:00:00.000Z',
      },
      {
        id: 'p-unpriced',
        name: '定制无价面板',
        shortName: '定制面板',
        sku: 'CUSTOM-0',
        price: 0,
        marketPrice: null,
        unit: '个',
        status: 'active',
        deviceType: 'switch-2',
        platforms: ['米家'],
        tags: [],
        hasJdLink: false,
        brand: null,
        category: null,
        image: null,
        stock: 10,
        description: null,
        priceCheckedAt: null,
        jdPriceSyncedAt: null,
        updatedAt: '2026-12-13T00:00:00.000Z',
      },
    ]
    mocks.catalog = catalog
    const scene = {
      elements: [
        {
          id: 'pt-1',
          type: 'image',
          customData: { deviceType: 'switch-2', productId: 'p-priced', pointCode: 'K1' },
        },
      ],
    }

    const intDraft = buildExpressQuoteDraft({
      role: 'integrator',
      projectName: '金茂府',
      pointMap: scene,
      catalog: catalog as never,
      selectionTier: 'standard',
    })
    expect(intDraft.draft.items[0]).toMatchObject({ price: 0, pricePending: true })

    const ownerView = serializeExpressQuoteView({
      role: 'owner',
      quote: {
        id: 'q1',
        title: '业主报价',
        items: [
          {
            id: 'i1',
            product: 'p-priced',
            name: '领普双开开关',
            price: 0,
            pricePending: true,
            quantity: 2,
          },
        ],
      },
      catalogById: new Map(catalog.map((p) => [p.id, p as never])),
    })
    expect(ownerView.items[0]).toMatchObject({
      unitPrice: null,
      subtotal: null,
      priceLabel: '待报价',
    })
    expect(ownerView.total).toBe(0)

    // saveQuoteInput：填正价清零 pricePending；正价商品 price=0 & pricePending=false 保持赠品；显式 pricePending=true 落库保留
    mocks.findByID.mockResolvedValue({
      id: 'q-save',
      items: [
        {
          id: 'row-int',
          product: 'p-priced',
          deviceType: 'switch-2',
          price: 0,
          pricePending: true,
          quantity: 2,
        },
        {
          id: 'row-swap',
          product: 'p-unpriced',
          deviceType: 'switch-2',
          price: 0,
          pricePending: true,
          quantity: 1,
        },
      ],
    })
    mocks.update.mockResolvedValue({ total: 567 })
    const saved = await saveQuoteInput({ id: 'u1' } as never, 'q-save', {
      title: '测试报价',
      status: 'draft',
      discount: 0,
      notes: '',
      fees: [],
      items: [
        {
          id: 'row-int',
          product: 'p-priced',
          name: '已补价开关',
          price: 189,
          pricePending: true,
          quantity: 2,
        },
        {
          id: 'row-swap',
          product: 'p-priced',
          name: '换有价品',
          price: 189,
          pricePending: false,
          quantity: 1,
        },
        { product: 'p-priced', name: '0元赠品开关', price: 0, pricePending: false, quantity: 1 },
        { product: 'p-priced', name: '集成商待报价项', price: 0, pricePending: true, quantity: 3 },
      ],
    })
    expect(saved.ok).toBe(true)
    const persistedItems = mocks.update.mock.calls[0]![0].data.items as Array<{
      name: string
      price: number
      pricePending: boolean
    }>
    expect(persistedItems).toEqual([
      expect.objectContaining({ name: '已补价开关', price: 189, pricePending: false }),
      expect.objectContaining({ name: '换有价品', price: 189, pricePending: false }),
      expect.objectContaining({ name: '0元赠品开关', price: 0, pricePending: false }),
      expect.objectContaining({ name: '集成商待报价项', price: 0, pricePending: true }),
    ])

    // syncQuoteWithPointMap (#417)：已删除产品缺价行同步后必须标 pricePending: true
    mocks.update.mockClear()
    mocks.findByID.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === 'quotes') {
        return {
          id: 'q-sync',
          title: '同步报价',
          project: 'p-sync',
          items: [
            {
              id: 'old-deleted',
              product: 'deleted-prod-id',
              deviceType: 'switch-2',
              name: '历史已删自定义开关',
              sku: 'OLD-DEL',
              price: null,
              quantity: 1,
            },
          ],
        }
      }
      return {
        id: 'p-sync',
        name: '同步项目',
        platform: '米家',
        pointMap: scene,
        defaultProducts: null,
      }
    })
    mocks.update.mockResolvedValue({ total: 0 })
    const synced = await syncQuoteWithPointMap({ id: 'u1' } as never, 'q-sync')
    expect(synced.ok).toBe(true)
    const syncedItems = mocks.update.mock.calls[0]![0].data.items as Array<{
      name: string
      price: number
      pricePending: boolean
    }>
    expect(syncedItems[0]).toMatchObject({
      name: '历史已删自定义开关',
      price: 0,
      pricePending: true,
    })
  })

  it('合同附件（ContractDocument）与分享页（PlanDemo）准确展示「待报价」并排除总价，同时保留 0 元赠品 ¥0.00', () => {
    const contractHtml = renderToStaticMarkup(
      React.createElement(ContractDocument, {
        contract: {
          id: 'c1',
          number: 'HT-526',
          status: 'draft',
          amount: 258,
          customerName: '林先生',
          customerPhone: '13800138000',
          address: '滨江豪庭 1-801',
          payments: [],
        } as never,
        project: { id: 'p1', name: '滨江豪庭' } as never,
        quote: {
          id: 'q1',
          title: '全屋智能报价',
          productTotal: 258,
          feeTotal: 0,
          discount: 0,
          total: 258,
          items: [
            {
              id: '1',
              name: '智能筒灯',
              sku: 'DL-1',
              unit: '个',
              price: 129,
              quantity: 2,
              pricePending: false,
            },
            {
              id: '2',
              name: '配套赠送线材',
              sku: 'GIFT-1',
              unit: '套',
              price: 0,
              quantity: 1,
              pricePending: false,
            },
            {
              id: '3',
              name: '集成商待报中控屏',
              sku: 'PANEL-X',
              unit: '台',
              price: 0,
              quantity: 1,
              pricePending: true,
            },
          ],
          fees: [],
        } as never,
        style: MINIMAL_STYLE,
        company: COMPANY,
        layout: 'full',
      }),
    )
    expect(contractHtml).toContain('集成商待报中控屏')
    expect(contractHtml).toContain('待报价')
    expect(contractHtml).toContain('已定价合计')
    expect(contractHtml).toContain('¥258.00')
    expect(contractHtml).toContain('配套赠送线材')
    expect(contractHtml).toContain('¥0.00')
    expect(contractHtml).toContain('含 1 项待报价设备，未计入已定价合计')

    const planHtml = renderToStaticMarkup(
      React.createElement(PlanDemo, {
        data: {
          isDemo: false,
          project: {
            name: '真实客户宅',
            customer: '王女士',
            community: '金茂府',
            address: '',
            platform: '米家',
          },
          sheets: [
            {
              id: 's1',
              name: '一层',
              floor: '一层',
              url: '/demo-plans/gy-1f-light.png',
              points: [
                { id: 'pt1', type: 'switch-2', code: 'K1', rx: 0.3, ry: 0.4, room: '客厅' },
                { id: 'pt2', type: 'touch-panel', code: 'P1', rx: 0.6, ry: 0.4, room: '客厅' },
              ],
              areas: [],
            },
          ],
          pointCount: 2,
          roomCount: 1,
          quote: {
            title: '报价',
            status: 'draft',
            lines: [
              {
                type: 'switch-2',
                name: '0元赠品开关',
                sku: 'GIFT-S2',
                unit: '个',
                price: 0,
                qty: 1,
                image: null,
              },
            ],
            pendingPriceLines: [
              { type: 'touch-panel', name: '中控屏 Pro', sku: 'TP-PRO', unit: '台', quantity: 1 },
            ],
            fees: [],
            discount: 0,
            productTotal: 0,
            total: 0,
            quoteCount: 1,
          },
          library: { products: 100, brands: 10 },
        },
      }),
    )
    expect(planHtml).not.toContain('示例项目')
    expect(planHtml).toContain('中控屏 Pro')
    expect(planHtml).toContain('待报价')
    expect(planHtml).toContain('0元赠品开关')
  })
})

describe('Issue #526 D5 · 索引直查 + 私有底图代理 + /join 与 /share 解耦 + 零写库与密码安全红线', () => {
  it('Projects beforeChange 自动同步顶层 shareToken；findProjectIdByShareToken 走索引直查零 limit:1000 全表扫', async () => {
    const hook = (
      Projects.hooks!.beforeChange as unknown as Array<
        (args: Record<string, unknown>) => Promise<Record<string, unknown>>
      >
    )[0]!
    const out = await hook({
      data: { name: '测试', shareConfig: { enabled: true, token: TOKEN, role: 'read' } },
      operation: 'update',
      originalDoc: { status: 'active' },
      req: { user: { id: 'admin', collection: 'admins' } },
    })
    expect(out.shareToken).toBe(TOKEN)

    mocks.find.mockResolvedValue({
      docs: [{ id: 'p-indexed', shareToken: TOKEN, shareConfig: { enabled: true, token: TOKEN } }],
    })
    const pid = await findProjectIdByShareToken(TOKEN)
    expect(pid).toBe('p-indexed')
    expect(mocks.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'projects',
        where: { shareToken: { equals: TOKEN } },
        limit: 1,
      }),
    )
  })

  it('GET /api/share/[token]/twin-3d/backdrop 严格校验 token/过期/密码解锁与项目引用白名单，仅放行本项目底图', async () => {
    tempMediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eevee-backdrop-526-'))
    process.env.MEDIA_DIR = tempMediaDir
    const ownFile = `mcp-floor-${PROJ_UUID}-plan.png`
    const otherFile = `mcp-floor-${OTHER_UUID}-secret.png`
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01])
    fs.writeFileSync(path.join(tempMediaDir, ownFile), pngBytes)
    fs.writeFileSync(path.join(tempMediaDir, otherFile), pngBytes)

    const shell = {
      ...createDemoTwin3dShell(),
      backdrop2d: {
        imageUrl: `/api/media/file/${ownFile}`,
        widthPx: 1200,
        heightPx: 800,
        wallBoundsMm: { minX: 0, maxX: 12000, minY: 0, maxY: 8000 },
      },
    }
    const passwordHash = hashSharePassword('pass526')

    // 1. 无效 token → 404
    mocks.find.mockResolvedValueOnce({ docs: [] })
    const r404 = await getBackdrop(
      new Request(`http://localhost/api/share/invalid-token-1234/twin-3d/backdrop?file=${ownFile}`),
      { params: Promise.resolve({ token: 'invalid-token-1234' }) },
    )
    expect(r404.status).toBe(404)

    // 2. 过期 token → 403
    mocks.find.mockResolvedValueOnce({
      docs: [
        {
          id: PROJ_UUID,
          shareConfig: { enabled: true, token: TOKEN, expiresAt: '2000-01-01T00:00:00.000Z' },
          twin3d: shell,
        },
      ],
    })
    const rExpired = await getBackdrop(
      new Request(`http://localhost/api/share/${TOKEN}/twin-3d/backdrop?file=${ownFile}`),
      { params: Promise.resolve({ token: TOKEN }) },
    )
    expect(rExpired.status).toBe(403)

    // 3. 设了密码且未解锁 Cookie → 401
    mocks.find.mockResolvedValueOnce({
      docs: [
        {
          id: PROJ_UUID,
          shareConfig: { enabled: true, token: TOKEN, passwordHash },
          twin3d: shell,
        },
      ],
    })
    const rLocked = await getBackdrop(
      new Request(`http://localhost/api/share/${TOKEN}/twin-3d/backdrop?file=${ownFile}`),
      { params: Promise.resolve({ token: TOKEN }) },
    )
    expect(rLocked.status).toBe(401)

    // 解锁后：
    mocks.cookieStore.set(unlockCookieName(TOKEN), signShareUnlock(TOKEN, passwordHash))

    // 4. 越权请求他人项目私有底图 → 403
    mocks.find.mockResolvedValueOnce({
      docs: [
        {
          id: PROJ_UUID,
          shareConfig: { enabled: true, token: TOKEN, passwordHash },
          twin3d: shell,
        },
      ],
    })
    const rCrossProj = await getBackdrop(
      new Request(`http://localhost/api/share/${TOKEN}/twin-3d/backdrop?file=${otherFile}`),
      { params: Promise.resolve({ token: TOKEN }) },
    )
    expect(rCrossProj.status).toBe(403)

    // 5. 路径穿越 → 403
    mocks.find.mockResolvedValueOnce({
      docs: [
        {
          id: PROJ_UUID,
          shareConfig: { enabled: true, token: TOKEN, passwordHash },
          twin3d: shell,
        },
      ],
    })
    const rTraversal = await getBackdrop(
      new Request(`http://localhost/api/share/${TOKEN}/twin-3d/backdrop?file=..%2Fsecret.png`),
      { params: Promise.resolve({ token: TOKEN }) },
    )
    expect(rTraversal.status).toBe(403)

    // 6. 合法且已解锁请求本项目私有底图 → 200 + 私有安全响应头
    mocks.find
      .mockResolvedValueOnce({
        docs: [
          {
            id: PROJ_UUID,
            shareConfig: { enabled: true, token: TOKEN, passwordHash },
            twin3d: shell,
          },
        ],
      })
      .mockResolvedValueOnce({
        docs: [{ filename: ownFile, mimeType: 'image/png', url: `/api/media/file/${ownFile}` }],
      })
    const rOk = await getBackdrop(
      new Request(`http://localhost/api/share/${TOKEN}/twin-3d/backdrop?file=${ownFile}`),
      { params: Promise.resolve({ token: TOKEN }) },
    )
    expect(rOk.status).toBe(200)
    expect(rOk.headers.get('content-type')).toBe('image/png')
    expect(rOk.headers.get('cache-control')).toBe('private, no-store')
    expect(rOk.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await rOk.arrayBuffer())).toEqual(pngBytes)

    // 7. 3D 分享数据接口自动把本项目私有 mcp-floor-* 改写为代理路由，普通公开媒体保持不变，跨项目私图严格拒放
    expect(toShareBackdropUrl(TOKEN, `/api/media/file/${ownFile}`, PROJ_UUID)).toBe(
      `/api/share/${TOKEN}/twin-3d/backdrop?file=${encodeURIComponent(ownFile)}`,
    )
    expect(toShareBackdropUrl(TOKEN, `/api/media/file/${otherFile}`, PROJ_UUID)).toBeNull()
    expect(toShareBackdropUrl(TOKEN, '/api/media/file/public-img.png', PROJ_UUID)).toBe(
      '/api/media/file/public-img.png',
    )
    const allowlist = collectProjectBackdropAllowlist({ id: PROJ_UUID, twin3d: shell })
    expect(allowlist.allowedMediaFiles.has(ownFile)).toBe(true)
    expect(allowlist.allowedMediaFiles.has(otherFile)).toBe(false)

    // 7b. 纵深防御：即使项目 A 的 twin3d/pointMap 被恶意注入项目 B 的 mcp-floor-* 文件名，仍须返回 403 且禁止代理
    const poisonedShell = {
      ...shell,
      backdrop2d: {
        imageUrl: `/api/media/file/${otherFile}`,
        sourceWidth: 1200,
        sourceHeight: 800,
      },
    }
    const poisonedAllowlist = collectProjectBackdropAllowlist({
      id: PROJ_UUID,
      twin3d: poisonedShell,
    })
    expect(poisonedAllowlist.allowedMediaFiles.size).toBe(0)
    expect(poisonedAllowlist.primary).toBeNull()

    mocks.find.mockResolvedValueOnce({
      docs: [
        {
          id: PROJ_UUID,
          shareConfig: { enabled: true, token: TOKEN, passwordHash },
          twin3d: poisonedShell,
        },
      ],
    })
    const rPoisoned = await getBackdrop(
      new Request(`http://localhost/api/share/${TOKEN}/twin-3d/backdrop?file=${otherFile}`),
      { params: Promise.resolve({ token: TOKEN }) },
    )
    expect(rPoisoned.status).toBe(403)

    // 7c. 路径穿越与双重编码穿越（%2e%2e%2f / %252e%252e%252f / ..%5c）均严格 403
    for (const malicious of [
      '../etc/passwd',
      '%2e%2e%2fetc%2fpasswd',
      '%252e%252e%252fetc%252fpasswd',
      '..%5csecret.png',
    ]) {
      mocks.find.mockResolvedValueOnce({
        docs: [
          {
            id: PROJ_UUID,
            shareConfig: { enabled: true, token: TOKEN, passwordHash },
            twin3d: shell,
          },
        ],
      })
      const rTrav = await getBackdrop(
        new Request(`http://localhost/api/share/${TOKEN}/twin-3d/backdrop?file=${malicious}`),
        { params: Promise.resolve({ token: TOKEN }) },
      )
      expect(rTrav.status).toBe(403)
    }

    mocks.find
      .mockResolvedValueOnce({
        docs: [
          {
            id: PROJ_UUID,
            name: '私有底图项目',
            shareConfig: { enabled: true, token: TOKEN, passwordHash },
            pointMap: {
              elements: [
                {
                  id: 's1',
                  type: 'image',
                  x: 0,
                  y: 0,
                  width: 1200,
                  height: 800,
                  fileId: 'f1',
                  customData: { kind: 'sheet', sheetId: 'sh1', name: '一层' },
                },
              ],
              files: {
                f1: { id: 'f1', dataURL: `/api/media/file/${ownFile}`, mimeType: 'image/png' },
              },
            },
            twin3d: shell,
          },
        ],
      })
      .mockResolvedValueOnce({ docs: [] }) // quotes
      .mockResolvedValueOnce({ docs: [] }) // contracts
    const dataRes = await getShareTwin3dData(
      new Request(`http://localhost/api/share/${TOKEN}/twin-3d/data`),
      { params: Promise.resolve({ token: TOKEN }) },
    )
    expect(dataRes.status).toBe(200)
    const body = (await dataRes.json()) as {
      project: { sheet: { imageUrl: string }; shell: { backdrop2d: { imageUrl: string } } }
    }
    expect(body.project.sheet.imageUrl).toContain(`/api/share/${TOKEN}/twin-3d/backdrop?file=`)
    expect(body.project.shell.backdrop2d.imageUrl).toContain(
      `/api/share/${TOKEN}/twin-3d/backdrop?file=`,
    )
  })

  it('loadPublicProposalTemplates 严格纯只读（零 create/update 写库），库空时内存回退 BUILTIN_PROPOSAL_TEMPLATES', async () => {
    mocks.find.mockResolvedValue({ docs: [] })
    const list = await loadPublicProposalTemplates()
    expect(list).toEqual(BUILTIN_PROPOSAL_TEMPLATES)
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('unlockShareLink 接入限流防暴破并恒定时间校验密码；submitClientFeedback 强校验密码解锁 Cookie', async () => {
    const passwordHash = hashSharePassword('open-sesame')
    mocks.headers.set('x-forwarded-for', '198.51.100.22')
    mocks.find.mockResolvedValue({
      docs: [{ id: PROJ_UUID, shareConfig: { enabled: true, token: TOKEN, passwordHash } }],
    })

    // 连续 10 次错密码触发按 token 限流
    for (let i = 0; i < 10; i++) {
      const r = await unlockShareLink(TOKEN, 'wrong-pw')
      expect(r.ok).toBe(false)
    }
    const limited = await unlockShareLink(TOKEN, 'open-sesame')
    expect(limited).toEqual({ ok: false, error: '密码尝试过于频繁，请稍后再试' })

    // 清理限流后验证密码解锁与意向提交保护
    resetRateLimits()
    mocks.findByID.mockResolvedValue({
      id: PROJ_UUID,
      finalQuote: 'q1',
      shareConfig: { enabled: true, token: TOKEN, passwordHash },
    })
    mocks.find
      .mockResolvedValueOnce({
        docs: [{ id: PROJ_UUID, shareConfig: { enabled: true, token: TOKEN, passwordHash } }],
      })
      .mockResolvedValueOnce({
        docs: [{ id: 'q1', title: '方案一', status: 'sent', total: 1000, items: [] }],
      })

    // 未解锁时直接调 submitClientFeedback 必须被拦截
    const blocked = await submitClientFeedback(TOKEN, {
      quoteId: 'q1',
      deferredItemIds: [],
      decision: 'revise',
      customerName: '王先生',
      message: '请调整客厅开关',
      agree: true,
    })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.error).toContain('访问密码')
    expect(mocks.create).not.toHaveBeenCalled()

    // 通过 unlockShareLink 写入签名 Cookie 后，submitClientFeedback 放行
    mocks.find.mockResolvedValueOnce({
      docs: [{ id: PROJ_UUID, shareConfig: { enabled: true, token: TOKEN, passwordHash } }],
    })
    const unlocked = await unlockShareLink(TOKEN, 'open-sesame')
    expect(unlocked).toEqual({ ok: true })
    expect(mocks.cookieStore.get(unlockCookieName(TOKEN))).toBe(
      signShareUnlock(TOKEN, passwordHash),
    )

    mocks.find
      .mockResolvedValueOnce({
        docs: [{ id: PROJ_UUID, shareConfig: { enabled: true, token: TOKEN, passwordHash } }],
      })
      .mockResolvedValueOnce({
        docs: [{ id: 'q1', title: '方案一', status: 'sent', total: 1000, items: [] }],
      })
    mocks.create.mockResolvedValueOnce({ id: 'fb-1', customerName: '王先生' })
    const allowed = await submitClientFeedback(TOKEN, {
      quoteId: 'q1',
      deferredItemIds: [],
      decision: 'revise',
      customerName: '王先生',
      message: '请调整客厅开关',
      agree: true,
    })
    expect(allowed).toEqual({ ok: true, id: 'fb-1', intentTotal: 1000, deferredCount: 0 })
  })

  it('协作者 inviteConfig 与业主 shareConfig 解耦且兼容老项目回退读取', () => {
    const legacyShare = { enabled: true, token: TOKEN, role: 'read' as const }
    // 老项目未设 inviteConfig → 回退读 shareConfig
    expect(resolveRawInviteConfig({ shareConfig: legacyShare })).toEqual(legacyShare)
    // 拆分初始化 → 生成与 shareConfig.token 不同的独立凭证
    const freshInvite = parseInviteConfig(null, legacyShare)
    expect(freshInvite.token).not.toBe(TOKEN)
    expect(freshInvite.token.length).toBeGreaterThanOrEqual(12)
    // 已有独立 inviteConfig → 优先使用 inviteConfig，不受 shareConfig 变更影响
    expect(resolveRawInviteConfig({ inviteConfig: freshInvite, shareConfig: legacyShare })).toEqual(
      freshInvite,
    )
  })
})

describe('Issue #526 D3 · 分享页 3D 宿主透传 perm=sandbox 与 pricePending->unitPrice:null', () => {
  it('buildTwin3dIframeSrc 默认 share 模式透传 perm=sandbox，显式 readonly 兼容 readonly=1&perm=view；待报价行 unitPrice 为 null', () => {
    const sandboxSrc = buildTwin3dIframeSrc({
      mode: 'share',
      hostOrigin: 'https://fmkj.top',
      title: '汤臣一品',
    })
    expect(sandboxSrc).toContain('share=1')
    expect(sandboxSrc).toContain('perm=sandbox')
    expect(sandboxSrc).not.toContain('readonly=1')

    const roSrc = buildTwin3dIframeSrc({
      mode: 'share',
      hostOrigin: 'https://fmkj.top',
      readonly: true,
    })
    expect(roSrc).toContain('share=1')
    expect(roSrc).toContain('perm=view')
    expect(roSrc).toContain('readonly=1')

    const twinPayload = buildEeveeProjectTwinPayload({
      project: {
        id: 'p-d3',
        name: '待报价3D项目',
        pointMap: {
          elements: [
            {
              id: 'pt-sw',
              type: 'image',
              x: 200,
              y: 200,
              width: 24,
              height: 24,
              customData: { deviceType: 'switch-2', pointCode: 'K1', productId: 'prod-1' },
            },
          ],
          files: {},
        },
        twin3d: createDemoTwin3dShell(),
      },
      products: [
        { id: 'prod-1', name: '双开开关', deviceType: 'switch-2', status: 'active', price: 299 },
      ],
      quotes: [
        {
          id: 'q1',
          title: '集成商报价',
          status: 'draft',
          items: [
            {
              id: 'qi1',
              product: 'prod-1',
              deviceType: 'switch-2',
              name: '双开开关',
              price: 0,
              pricePending: true,
              quantity: 1,
            },
          ],
        },
      ],
      redactForShare: true,
    })
    expect(twinPayload?.points?.[0]?.unitPrice).toBeNull()
  })
})
