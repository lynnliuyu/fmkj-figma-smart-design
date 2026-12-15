// @vitest-environment happy-dom
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildBoardSceneFixture } from '@/test-utils/twin3d-fixtures'
import {
  catalogItem,
  expectText,
  makeCompanyInfo,
  makeSingleFloorShowcase,
  showcaseLine,
  showcasePt as pt,
} from '@/test-utils/commerce-fixtures'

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
vi.mock('@/lib/app-auth', () => ({ appAuth: { getCurrentUser: vi.fn(async () => mocks.user) } }))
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
const COMPANY = makeCompanyInfo({
  slogan: '全屋智能方案',
  phone: '18800000000',
  qrCaption: null,
  printProductImages: false,
})

const callBackdrop = (file: string, token = TOKEN) =>
  getBackdrop(new Request(`http://localhost/api/share/${token}/twin-3d/backdrop?file=${file}`), {
    params: Promise.resolve({ token }),
  })

const qItem = (
  id: string | undefined,
  name: string,
  price: number,
  quantity: number,
  pricePending: boolean,
  over: Record<string, unknown> = {},
) => ({ ...(id ? { id } : {}), name, price, quantity, pricePending, ...over })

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
    const recompute = (
      Quotes.hooks!.beforeChange as unknown as Array<
        (args: Record<string, unknown>) => Promise<Record<string, unknown>>
      >
    )[1]!

    const res = await recompute({
      data: {
        items: [
          qItem(undefined, '正价开关', 200, 2, false),
          qItem(undefined, '0元赠品面板', 0, 1, false),
          qItem(undefined, '集成商待报价筒灯', 0, 10, true),
          qItem(undefined, '刚补完价的电机', 680, 1, true),
        ],
        fees: [{ amount: 100 }],
        discount: 50,
      },
    })

    const outItems = res.items as Array<{ pricePending?: boolean }>
    expect(outItems.slice(1).map((i) => i.pricePending)).toEqual([false, true, false])
    expect(res).toMatchObject({ productTotal: 1080, total: 1130 })
    expect(
      quoteTotals([
        { price: 300, quantity: 2, pricePending: true },
        { price: 100, quantity: 1, pricePending: false },
      ]).productTotal,
    ).toBe(100)
  })

  it('isPendingQuotePrice / applyQuoteItemEdits 区分显式 pricePending（含正价目录品集成商行与 #417 已删除自定义名）与 0 元赠品', () => {
    const priced = { price: 299, status: 'active' }
    expect(isPendingQuotePrice({ name: '开关', price: 0, pricePending: true }, priced)).toBe(true)
    expect(
      isPendingQuotePrice({ name: '历史自定义开关', price: 0, pricePending: true }, false),
    ).toBe(true)
    expect(
      isPendingQuotePrice({ name: '0元赠品开关', price: 0, pricePending: false }, priced),
    ).toBe(false)
    expect(isPendingQuotePrice({ name: '开关', price: 199, pricePending: true }, priced)).toBe(
      false,
    )

    const merged = applyQuoteItemEdits(
      [qItem('r1', '待报开关', 0, 2, true)],
      [{ id: 'r1', price: 158 }],
    )
    expect(merged.ok).toBe(true)
    if (merged.ok) expect(merged.items[0]!.pricePending).toBe(false)
  })

  it('Express 集成商显式写入 pricePending: true；saveQuoteInput 填正价/换有价品清零并保留 0 元赠品；syncQuoteWithPointMap 保留缺价兜底 pricePending: true', async () => {
    const catalog = [
      catalogItem('p-priced', '领普双开开关', 'LP-S2', 189, {
        shortName: '领普双开',
        marketPrice: 169,
        unit: '个',
        stock: 10,
        hasJdLink: true,
        brand: { id: 'b1', name: '领普', slug: 'linptech', logo: null },
        category: { id: 'c1', name: '开关', slug: 'switch' },
      }),
      catalogItem('p-unpriced', '定制无价面板', 'CUSTOM-0', 0, {
        shortName: '定制面板',
        unit: '个',
        stock: 10,
      }),
    ]
    mocks.catalog = catalog as unknown as Array<Record<string, unknown>>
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
      catalog,
      selectionTier: 'standard',
    })
    expect(intDraft.draft.items[0]).toMatchObject({ price: 0, pricePending: true })

    const ownerView = serializeExpressQuoteView({
      role: 'owner',
      quote: {
        id: 'q1',
        title: '业主报价',
        items: [qItem('i1', '领普双开开关', 0, 2, true, { product: 'p-priced' })],
      },
      catalogById: new Map(catalog.map((p) => [p.id, p])),
    })
    expect(ownerView.items[0]).toMatchObject({
      unitPrice: null,
      subtotal: null,
      priceLabel: '待报价',
    })
    expect(ownerView.total).toBe(0)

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
        qItem('row-int', '已补价开关', 189, 2, true, { product: 'p-priced' }),
        qItem('row-swap', '换有价品', 189, 1, false, { product: 'p-priced' }),
        qItem(undefined, '0元赠品开关', 0, 1, false, { product: 'p-priced' }),
        qItem(undefined, '集成商待报价项', 0, 3, true, { product: 'p-priced' }),
      ],
    })
    expect(saved.ok).toBe(true)
    expect(mocks.update.mock.calls[0]![0].data.items).toEqual([
      expect.objectContaining({ name: '已补价开关', price: 189, pricePending: false }),
      expect.objectContaining({ name: '换有价品', price: 189, pricePending: false }),
      expect.objectContaining({ name: '0元赠品开关', price: 0, pricePending: false }),
      expect.objectContaining({ name: '集成商待报价项', price: 0, pricePending: true }),
    ])

    mocks.update.mockClear()
    mocks.findByID.mockImplementation(async ({ collection }: { collection: string }) =>
      collection === 'quotes'
        ? {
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
        : {
            id: 'p-sync',
            name: '同步项目',
            platform: '米家',
            pointMap: scene,
            defaultProducts: null,
          },
    )
    mocks.update.mockResolvedValue({ total: 0 })
    expect((await syncQuoteWithPointMap({ id: 'u1' } as never, 'q-sync')).ok).toBe(true)
    expect(mocks.update.mock.calls[0]![0].data.items[0]).toMatchObject({
      name: '历史已删自定义开关',
      price: 0,
      pricePending: true,
    })
  })

  it('合同附件（ContractDocument）与分享页（PlanDemo）准确展示「待报价」并排除总价，同时保留 0 元赠品 ¥0.00', () => {
    const contract = {
      id: 'c1',
      number: 'HT-526',
      status: 'draft',
      amount: 258,
      customerName: '林先生',
      customerPhone: '13800138000',
      address: '滨江豪庭 1-801',
      payments: [],
    } as never
    const quote = {
      id: 'q1',
      title: '全屋智能报价',
      productTotal: 258,
      feeTotal: 0,
      discount: 0,
      total: 258,
      items: [
        qItem('1', '智能筒灯', 129, 2, false, { sku: 'DL-1', unit: '个' }),
        qItem('2', '配套赠送线材', 0, 1, false, { sku: 'GIFT-1', unit: '套' }),
        qItem('3', '集成商待报中控屏', 0, 1, true, { sku: 'PANEL-X', unit: '台' }),
      ],
      fees: [],
    } as never
    const contractHtml = renderToStaticMarkup(
      <ContractDocument
        contract={contract}
        project={{ id: 'p1', name: '滨江豪庭' } as never}
        quote={quote}
        style={MINIMAL_STYLE}
        company={COMPANY}
        layout="full"
      />,
    )
    expectText(contractHtml, [
      '集成商待报中控屏',
      '待报价',
      '已定价合计',
      '¥258.00',
      '配套赠送线材',
      '¥0.00',
      '含 1 项待报价设备，未计入已定价合计',
    ])

    const planHtml = renderToStaticMarkup(
      <PlanDemo
        data={makeSingleFloorShowcase({
          title: '报价',
          sheet: { id: 's1' },
          points: [
            pt('pt1', 'switch-2', 'K1', 0.3, 0.4, '客厅'),
            pt('pt2', 'touch-panel', 'P1', 0.6, 0.4, '客厅'),
          ],
          lines: [showcaseLine('switch-2', '0元赠品开关', 'GIFT-S2', 0)],
          pendingPriceLines: [
            { type: 'touch-panel', name: '中控屏 Pro', sku: 'TP-PRO', unit: '台', quantity: 1 },
          ],
          over: {
            project: {
              name: '真实客户宅',
              customer: '王女士',
              community: '金茂府',
              address: '',
              platform: '米家',
            },
            library: { products: 100, brands: 10 },
          },
        })}
      />,
    )
    expectText(planHtml, ['中控屏 Pro', '待报价', '0元赠品开关'], ['示例项目'])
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
    expect(await findProjectIdByShareToken(TOKEN)).toBe('p-indexed')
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
    const shareDoc = (over: Record<string, unknown> = {}) => ({
      docs: [
        {
          id: PROJ_UUID,
          shareConfig: { enabled: true, token: TOKEN, passwordHash },
          twin3d: shell,
          ...over,
        },
      ],
    })
    const expectStatus = async (
      file: string,
      status: number,
      doc: unknown = shareDoc(),
      tok = TOKEN,
    ) => {
      mocks.find.mockResolvedValueOnce(doc)
      expect((await callBackdrop(file, tok)).status).toBe(status)
    }

    await expectStatus(ownFile, 404, { docs: [] }, 'invalid-token-1234')
    await expectStatus(
      ownFile,
      403,
      shareDoc({
        shareConfig: { enabled: true, token: TOKEN, expiresAt: '2000-01-01T00:00:00.000Z' },
      }),
    )
    await expectStatus(ownFile, 401)

    mocks.cookieStore.set(unlockCookieName(TOKEN), signShareUnlock(TOKEN, passwordHash))
    await expectStatus(otherFile, 403)
    await expectStatus('..%2Fsecret.png', 403)

    mocks.find.mockResolvedValueOnce(shareDoc()).mockResolvedValueOnce({
      docs: [{ filename: ownFile, mimeType: 'image/png', url: `/api/media/file/${ownFile}` }],
    })
    const rOk = await callBackdrop(ownFile)
    expect(rOk.status).toBe(200)
    expect(rOk.headers.get('content-type')).toBe('image/png')
    expect(rOk.headers.get('cache-control')).toBe('private, no-store')
    expect(rOk.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await rOk.arrayBuffer())).toEqual(pngBytes)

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
    await expectStatus(otherFile, 403, shareDoc({ twin3d: poisonedShell }))

    for (const bad of [
      '../etc/passwd',
      '%2e%2e%2fetc%2fpasswd',
      '%252e%252e%252fetc%252fpasswd',
      '..%5csecret.png',
    ]) {
      await expectStatus(bad, 403)
    }

    mocks.find
      .mockResolvedValueOnce(
        shareDoc({
          name: '私有底图项目',
          pointMap: buildBoardSceneFixture({
            sheetName: '一层',
            fileId: 'f1',
            imageUrl: `/api/media/file/${ownFile}`,
          }),
        }),
      )
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [] })
    const dataRes = await getShareTwin3dData(
      new Request(`http://localhost/api/share/${TOKEN}/twin-3d/data`),
      { params: Promise.resolve({ token: TOKEN }) },
    )
    expect(dataRes.status).toBe(200)
    const body = (await dataRes.json()) as {
      project: { sheet: { imageUrl: string }; shell: { backdrop2d: { imageUrl: string } } }
    }
    const prefix = `/api/share/${TOKEN}/twin-3d/backdrop?file=`
    expect(body.project.sheet.imageUrl).toContain(prefix)
    expect(body.project.shell.backdrop2d.imageUrl).toContain(prefix)
  })

  it('loadPublicProposalTemplates 严格纯只读（零 create/update 写库），库空时内存回退 BUILTIN_PROPOSAL_TEMPLATES', async () => {
    mocks.find.mockResolvedValue({ docs: [] })
    expect(await loadPublicProposalTemplates()).toEqual(BUILTIN_PROPOSAL_TEMPLATES)
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('unlockShareLink 接入限流防暴破并恒定时间校验密码；submitClientFeedback 强校验密码解锁 Cookie', async () => {
    const passwordHash = hashSharePassword('open-sesame')
    const projDoc = { id: PROJ_UUID, shareConfig: { enabled: true, token: TOKEN, passwordHash } }
    const quoteDoc = { id: 'q1', title: '方案一', status: 'sent', total: 1000, items: [] }
    const feedback = {
      quoteId: 'q1',
      deferredItemIds: [] as string[],
      decision: 'revise' as const,
      customerName: '王先生',
      message: '请调整客厅开关',
      agree: true,
    }
    mocks.headers.set('x-forwarded-for', '198.51.100.22')
    mocks.find.mockResolvedValue({ docs: [projDoc] })

    for (let i = 0; i < 10; i++) expect((await unlockShareLink(TOKEN, 'wrong-pw')).ok).toBe(false)
    expect(await unlockShareLink(TOKEN, 'open-sesame')).toEqual({
      ok: false,
      error: '密码尝试过于频繁，请稍后再试',
    })

    resetRateLimits()
    mocks.findByID.mockResolvedValue({ ...projDoc, finalQuote: 'q1' })
    const queueLookup = () =>
      mocks.find
        .mockResolvedValueOnce({ docs: [projDoc] })
        .mockResolvedValueOnce({ docs: [quoteDoc] })

    queueLookup()
    const blocked = await submitClientFeedback(TOKEN, feedback)
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.error).toContain('访问密码')
    expect(mocks.create).not.toHaveBeenCalled()

    mocks.find.mockResolvedValueOnce({ docs: [projDoc] })
    expect(await unlockShareLink(TOKEN, 'open-sesame')).toEqual({ ok: true })
    expect(mocks.cookieStore.get(unlockCookieName(TOKEN))).toBe(
      signShareUnlock(TOKEN, passwordHash),
    )

    queueLookup()
    mocks.create.mockResolvedValueOnce({ id: 'fb-1', customerName: '王先生' })
    expect(await submitClientFeedback(TOKEN, feedback)).toEqual({
      ok: true,
      id: 'fb-1',
      intentTotal: 1000,
      deferredCount: 0,
    })
  })

  it('协作者 inviteConfig 与业主 shareConfig 解耦且兼容老项目回退读取', () => {
    const legacyShare = { enabled: true, token: TOKEN, role: 'read' as const }
    expect(resolveRawInviteConfig({ shareConfig: legacyShare })).toEqual(legacyShare)
    const freshInvite = parseInviteConfig(null, legacyShare)
    expect(freshInvite.token).not.toBe(TOKEN)
    expect(freshInvite.token.length).toBeGreaterThanOrEqual(12)
    expect(resolveRawInviteConfig({ inviteConfig: freshInvite, shareConfig: legacyShare })).toEqual(
      freshInvite,
    )
  })
})

describe('Issue #526 D3 · 分享页 3D 宿主透传 perm=sandbox 与 pricePending->unitPrice:null', () => {
  it('buildTwin3dIframeSrc 默认 share 模式透传 perm=sandbox，显式 readonly 兼容 readonly=1&perm=view；待报价行 unitPrice 为 null', () => {
    expectText(
      buildTwin3dIframeSrc({ mode: 'share', hostOrigin: 'https://fmkj.top', title: '汤臣一品' }),
      ['share=1', 'perm=sandbox'],
      ['readonly=1'],
    )
    expectText(
      buildTwin3dIframeSrc({ mode: 'share', hostOrigin: 'https://fmkj.top', readonly: true }),
      ['share=1', 'perm=view', 'readonly=1'],
    )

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
            qItem('qi1', '双开开关', 0, 1, true, { product: 'prod-1', deviceType: 'switch-2' }),
          ],
        },
      ],
      redactForShare: true,
    })
    expect(twinPayload?.points?.[0]?.unitPrice).toBeNull()
  })
})
