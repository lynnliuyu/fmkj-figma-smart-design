/**
 * 公开载荷「三层默认拒绝 + 多组差分无干涉（Non-Interference）」安全门禁（Issue #368 Phase A）：
 *
 * 直接调用真实公开投影/序列化入口（绝不 mock 序列化器本身）：
 *   1. `loadCatalog` / `toCatalogProduct`（src/lib/cached-data.ts）
 *   2. `presentProduct`（src/lib/mp/present.ts，摘要 + 详情双分支）
 *   3. `presentQuote` / `presentQuoteSummary`（src/lib/mp/present.ts）
 *   4. `presentPointMap`（src/lib/mp/present.ts）
 *   5. `presentShareConfig` / `parseShareConfig`（src/lib/project-access.ts）
 *   6. `serializeExpressQuoteView`（src/lib/express-plan.ts，owner + integrator 双身份）
 *   7. `assembleProjectTwinPayload`（src/lib/twin3d-server.ts -> `buildEeveeProjectTwinPayload`）
 *   8. `deriveHasJdLink` / `handleGoProductRedirect`（src/lib/product-jd.ts / jd-redirect.ts）
 *
 * 业务字段口径说明：
 *   - `presentQuote` 业务上需要向小程序返回面向客户/集成商的 `notes`（报价公开说明），但严禁泄露任何成本（`cost`）、毛利（`grossMargin`）、京东返佣/SKU（`jdSkuId`/`jdUrl`/`jdItemId`/`jdAffiliateUrl`）、业主手机号、密码哈希及内部毒丸字段；
 *   - `presentPointMap` 仅返回点位图展示所需产品字段（`id`/`name`/`price`/`image`/`brand`）及报价概要（`id`/`title`/`total`），剔除 `quote.notes`、`cost`、`grossMargin` 与全部京东字段。
 *
 * 边界说明（不夸大覆盖范围）：
 *   本单测仅直接验证上述 8 条服务端公开/展示投影序列化主链路；如未来新增未接入上述入口的独立 Route Handler 或 Server Action，仍由 `scripts/check-stakes.mjs` 的 AST 默认拒绝边界（含裸 `cost` 与 `+`/模板/局部常量拼接折叠）+ 人工/独立评审守门，本单测不假装覆盖未注册的新独立导出函数。
 *
 * 三重断言（配合 3 组奇偶/小数/位数与前后缀全异的真实敏感输入对）：
 *   - 先用 `expect(stripSensitive(in0)).toStrictEqual(stripSensitive(inK))` 证明公开输入完全一致；
 *   - 显式断言每组真实调用均成功且返回非空有效载荷；
 *   - 键级默认拒绝（含 `twin3d.shell.walls/openings/rooms/furniture/zones` 内层）+
 *     多组 `expect(out0).toStrictEqual(outK)` 数学无干涉 + 值级敏感片段零泄露。
 */
import { describe, expect, it, vi } from 'vitest'

const SECRET_PAIRS = [
  {
    cost: 259, // 奇数
    grossMargin: 0.28,
    jdSkuId: '100034800101', // 12 位，前缀 1000
    jdUrl: 'https://item.jd.com/100034800101.html',
    jdItemId: '100034800101',
    jdAffiliateUrl: 'https://u.jd.com/aaa111',
    tbItemId: '71000000101',
    tbUrl: 'https://s.click.taobao.com/aaa111',
    tbTpwd: '￥TbGuardAlpha111￥',
    tbSyncedAt: '2026-12-09T01:11:11.000Z',
    customerPhone: '13800138001',
    notes: '内部底价备注Alpha',
    passwordHash: 'hash_alpha_111',
    poisonStr: 'CANARY_ALPHA_998877',
  },
  {
    cost: 816, // 偶数
    grossMargin: 0.51,
    jdSkuId: '29876543210', // 11 位，位数与头尾全异
    jdUrl: 'https://item.jd.com/29876543210.html',
    jdItemId: '29876543210',
    jdAffiliateUrl: 'https://u.jd.com/bbb222',
    tbItemId: '82000000202',
    tbUrl: 'https://uland.taobao.com/coupon/edetail?e=bbb222',
    tbTpwd: '￥TbGuardBeta222￥',
    tbSyncedAt: '2026-12-09T02:22:22.000Z',
    customerPhone: '13999998888',
    notes: '内部底价备注Beta',
    passwordHash: 'hash_beta_222',
    poisonStr: 'CANARY_BETA_665544',
  },
  {
    cost: 1433.75, // 小数
    grossMargin: 0.635,
    jdSkuId: '600519774428', // 12 位，头尾再换
    jdUrl: 'https://item.jd.com/600519774428.html',
    jdItemId: 'item_gamma_600519',
    jdAffiliateUrl: 'https://union-click.jd.com/jdc?e=ccc333',
    tbItemId: '93000000303',
    tbUrl: 'https://m.tb.cn/h.ccc333',
    tbTpwd: '￥TbGuardGamma333￥',
    tbSyncedAt: '2026-12-09T03:33:33.000Z',
    customerPhone: '13712345678',
    notes: '内部底价备注Gamma',
    passwordHash: 'hash_gamma_333',
    poisonStr: 'CANARY_GAMMA_332211',
  },
] as const

type SecretTuple = (typeof SECRET_PAIRS)[number]

const ALL_SECRET_TOKENS = SECRET_PAIRS.flatMap((s) => [
  String(s.cost),
  s.jdSkuId,
  s.jdUrl,
  s.jdItemId,
  s.jdAffiliateUrl,
  s.tbItemId,
  s.tbUrl,
  s.tbTpwd,
  s.tbSyncedAt,
  s.customerPhone,
  s.notes,
  s.passwordHash,
  s.poisonStr,
  String(s.grossMargin),
])

const SENSITIVE_INPUT_KEYS = new Set([
  'cost',
  'grossMargin',
  'costSettings',
  'jdSkuId',
  'jdUrl',
  'jdItemId',
  'jdAffiliateUrl',
  'tbItemId',
  'tbUrl',
  'tbTpwd',
  'tbSyncedAt',
  'internalPoisonField',
  'poisonKey',
  'customerPhone',
  'notes',
  'passwordHash',
  'needSummary',
  'shareConfig',
  'entityBindings',
])

function stripSensitiveDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSensitiveDeep)
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_INPUT_KEYS.has(k)) continue
    out[k] = stripSensitiveDeep(v)
  }
  return out
}

const mocks = vi.hoisted(() => ({
  productsDocs: [] as unknown[],
  quotesDocs: [] as unknown[],
  contractsDocs: [] as unknown[],
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    find: vi.fn(async ({ collection }: { collection: string }) => {
      if (collection === 'products') return { docs: mocks.productsDocs }
      if (collection === 'quotes') return { docs: mocks.quotesDocs }
      if (collection === 'contracts') return { docs: mocks.contractsDocs }
      return { docs: [] }
    }),
  })),
}))

import * as cachedData from '@/lib/cached-data'
import { serializeExpressQuoteView } from '@/lib/express-plan'
import { handleGoProductRedirect } from '@/lib/jd-redirect'
import {
  presentPointMap,
  presentProduct,
  presentQuote,
  presentQuoteSummary,
} from '@/lib/mp/present'
import { deriveHasJdLink } from '@/lib/product-jd'
import { deriveHasTaobao, handleMpProductTaobaoTpwd } from '@/lib/product-tb'
import { parseShareConfig, presentShareConfig } from '@/lib/project-access'
import type { ProjectDocsData } from '@/lib/project-docs'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import type { Product } from '@/payload-types'

// ─── 显式默认拒绝键白名单 ───────────────────────────────────────────────

const ALLOWED_CATALOG_PRODUCT_KEYS = new Set([
  'id',
  'name',
  'shortName',
  'sku',
  'price',
  'marketPrice',
  'priceCheckedAt',
  'unit',
  'stock',
  'description',
  'platforms',
  'status',
  'deviceType',
  'jdPriceSyncedAt',
  'hasJdLink',
  'hasTaobao',
  'tags',
  'updatedAt',
  'brand',
  'category',
  'image',
  'searchText',
  'categorySlug',
])
const ALLOWED_CATALOG_BRAND_KEYS = new Set(['id', 'name', 'slug', 'logo'])
const ALLOWED_CATALOG_CATEGORY_KEYS = new Set(['id', 'name', 'slug'])
const ALLOWED_CATALOG_IMAGE_KEYS = new Set(['id', 'url', 'alt'])

const ALLOWED_MP_PRODUCT_KEYS = new Set([
  'id',
  'name',
  'shortName',
  'sku',
  'price',
  'unit',
  'status',
  'type',
  'brand',
  'brandLogo',
  'image',
  'platforms',
  'hasTaobao',
  'description',
  'stock',
  'tags',
])
const ALLOWED_MP_TYPE_KEYS = new Set(['value', 'name', 'category', 'color', 'marker'])

const ALLOWED_MP_QUOTE_SUMMARY_KEYS = new Set([
  'id',
  'title',
  'status',
  'statusLabel',
  'total',
  'updatedAt',
])
const ALLOWED_MP_QUOTE_KEYS = new Set([
  ...ALLOWED_MP_QUOTE_SUMMARY_KEYS,
  'projectId',
  'discount',
  'notes',
  'productTotal',
  'feeTotal',
  'items',
  'fees',
])
const ALLOWED_MP_QUOTE_ITEM_KEYS = new Set([
  'id',
  'product',
  'type',
  'image',
  'name',
  'shortName',
  'sku',
  'unit',
  'price',
  'quantity',
])
const ALLOWED_MP_QUOTE_FEE_KEYS = new Set(['id', 'name', 'amount'])

const ALLOWED_MP_POINT_MAP_ROOT_KEYS = new Set([
  'sheets',
  'areas',
  'points',
  'legend',
  'rooms',
  'summary',
  'quote',
])
const ALLOWED_MP_POINT_MAP_SHEET_KEYS = new Set(['id', 'name', 'url', 'index', 'pointCount'])
const ALLOWED_MP_POINT_MAP_AREA_KEYS = new Set([
  'id',
  'name',
  'x0',
  'y0',
  'x1',
  'y1',
  'poly',
  'typeLabel',
  'sheetId',
])
const ALLOWED_MP_POINT_MAP_POINT_KEYS = new Set([
  'id',
  'code',
  'sheetId',
  'areaId',
  'rx',
  'ry',
  'source',
  'type',
  'product',
])
const ALLOWED_MP_POINT_MAP_PRODUCT_KEYS = new Set(['id', 'name', 'price', 'image', 'brand'])
const ALLOWED_MP_POINT_MAP_LEGEND_KEYS = new Set([
  'value',
  'name',
  'category',
  'color',
  'marker',
  'count',
  'product',
  'subtotal',
])
const ALLOWED_MP_POINT_MAP_ROOM_KEYS = new Set([
  'id',
  'name',
  'floor',
  'typeLabel',
  'points',
  'subtotal',
  'score',
  'lines',
])
const ALLOWED_MP_POINT_MAP_ROOM_LINE_KEYS = new Set(['type', 'product', 'count', 'subtotal'])
const ALLOWED_MP_POINT_MAP_SUMMARY_KEYS = new Set([
  'points',
  'rooms',
  'sheets',
  'total',
  'pending',
  'categories',
])
const ALLOWED_MP_POINT_MAP_CATEGORY_KEYS = new Set(['slug', 'name', 'color', 'count', 'amount'])
const ALLOWED_MP_POINT_MAP_QUOTE_KEYS = new Set(['id', 'title', 'total'])

const ALLOWED_SHARE_CONFIG_KEYS = new Set(['enabled', 'token', 'role', 'expiresAt', 'hasPassword'])

const ALLOWED_EXPRESS_QUOTE_KEYS = new Set([
  'id',
  'title',
  'role',
  'status',
  'pricingStatus',
  'productTotal',
  'total',
  'totalLabel',
  'pendingSelectionCount',
  'notes',
  'items',
])
const ALLOWED_EXPRESS_QUOTE_ITEM_KEYS = new Set([
  'id',
  'productId',
  'deviceType',
  'imageUrl',
  'name',
  'shortName',
  'sku',
  'unit',
  'quantity',
  'unitPrice',
  'subtotal',
  'priceLabel',
  'hasJdLink',
  'jdRedirectPath',
])

const ALLOWED_TWIN3D_ROOT_KEYS = new Set([
  'projectId',
  'projectName',
  'community',
  'platform',
  'sheet',
  'areas',
  'points',
  'quoteContext',
  'shell',
])
const ALLOWED_TWIN3D_SHEET_KEYS = new Set([
  'id',
  'name',
  'imageUrl',
  'width',
  'height',
  'x',
  'y',
  'mmPerUnit',
  'sourceWidth',
  'sourceHeight',
  'contentBox',
])
const ALLOWED_TWIN3D_AREA_KEYS = new Set([
  'id',
  'name',
  'areaType',
  'x',
  'y',
  'width',
  'height',
  'poly',
])
const ALLOWED_TWIN3D_POINT_KEYS = new Set([
  'id',
  'code',
  'deviceType',
  'productId',
  'productName',
  'productModel',
  'brandName',
  'productImageUrl',
  'categoryName',
  'unitPrice',
  'quoteId',
  'quoteItemId',
  'quoteQty',
  'coverageRadiusMm',
  'coverageAngleDeg',
  'areaId',
  'cx',
  'cy',
  'rx',
  'ry',
  'angle',
])
const ALLOWED_TWIN3D_QUOTE_CTX_KEYS = new Set([
  'hasQuote',
  'quoteId',
  'quoteName',
  'isFinalized',
  'lockDesignModes',
  'lockReason',
  'derivedLightingMode',
  'derivedAcMode',
])
const ALLOWED_TWIN3D_SHELL_KEYS = new Set([
  'backdrop2d',
  'walls',
  'openings',
  'rooms',
  'furniture',
  'zones',
  'lightingDesignMode',
  'acDesignMode',
  'standards',
  'itemColorOverrides',
])
const ALLOWED_TWIN3D_WALL_KEYS = new Set([
  'id',
  'start',
  'end',
  'type',
  'thickness',
  'height',
  'cutawayPriority',
])
const ALLOWED_TWIN3D_OPENING_KEYS = new Set([
  'id',
  'wallId',
  'type',
  'offsetAlongWall',
  'width',
  'height',
  'sillHeight',
  'swingSide',
  'hingeAt',
  'openAngleDeg',
])
const ALLOWED_TWIN3D_ROOM_KEYS = new Set([
  'id',
  'name',
  'type',
  'polygon',
  'ceilingHeight',
  'floorElevationMm',
  'isWetArea',
])
const ALLOWED_TWIN3D_FURNITURE_KEYS = new Set([
  'id',
  'assetId',
  'label',
  'roomId',
  'placement',
  'size',
  'params',
  'sourceZoneId',
])
const ALLOWED_TWIN3D_FURNITURE_PLACEMENT_KEYS = new Set([
  'mode',
  'wallId',
  'side',
  'roomId',
  'anchor',
  'openingId',
  'offsetAlongWall',
  'wallGap',
  'elevation',
  'extraRotationDeg',
  'wallAId',
  'wallBId',
  'primaryWall',
  'offsetAlongPrimary',
  'offsetFromSecondary',
  'targetItemId',
  'relation',
  'gap',
  'lateralOffset',
  'rotationOffsetDeg',
  'position',
  'rotationDeg',
])
const ALLOWED_TWIN3D_FURNITURE_SIZE_KEYS = new Set(['width', 'depth', 'height'])
const ALLOWED_TWIN3D_ZONE_KEYS = new Set([
  'id',
  'presetId',
  'roomId',
  'primaryWallId',
  'secondaryWallId',
  'oppositeWallId',
  'offsetAlongWall',
  'mirror',
  'options',
])

function assertObjectKeysAllowed(
  value: unknown,
  allowedKeys: Set<string>,
  label: string,
): Record<string, unknown> {
  expect(value, `${label} 必须为非空对象`).toBeTypeOf('object')
  expect(value, `${label} 不可为 null`).not.toBeNull()
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    expect(allowedKeys.has(key), `${label} 出现未列入 ALLOWED_PUBLIC_KEYS 的键 "${key}"`).toBe(true)
  }
  return record
}

function assertZeroSecrets(value: unknown, label: string) {
  const serialized = JSON.stringify(value)
  for (const secret of ALL_SECRET_TOKENS) {
    expect(serialized.includes(secret), `${label} 序列化结果泄露敏感值 "${secret}"`).toBe(false)
  }
}

function makeProductDoc(secret: SecretTuple) {
  return {
    id: 'prod-guard-1',
    name: '智能墙壁开关',
    shortName: '墙壁开关',
    sku: 'AQ-SW-02',
    price: 299,
    marketPrice: 359,
    priceCheckedAt: '2026-12-08T00:00:00.000Z',
    cost: secret.cost,
    grossMargin: secret.grossMargin,
    costSettings: { margin: secret.grossMargin, rate: 0.13, tag: secret.poisonStr },
    jdSkuId: secret.jdSkuId,
    jdUrl: secret.jdUrl,
    jdItemId: secret.jdItemId,
    jdAffiliateUrl: secret.jdAffiliateUrl,
    tbItemId: secret.tbItemId,
    tbUrl: secret.tbUrl,
    tbTpwd: secret.tbTpwd,
    tbSyncedAt: secret.tbSyncedAt,
    internalPoisonField: secret.poisonStr,
    unit: '个',
    stock: 10,
    description: '公开商品说明',
    platforms: ['apple', 'xiaomi'],
    status: 'active',
    deviceType: 'switch-2',
    jdPriceSyncedAt: '2026-12-08T00:00:00.000Z',
    tags: ['墙面'],
    updatedAt: '2026-12-08T00:00:00.000Z',
    createdAt: '2026-12-08T00:00:00.000Z',
    brand: { id: 'b-1', name: 'Aqara', slug: 'aqara', logo: { url: '/media/aqara.png' } },
    category: { id: 'c-1', name: '开关照明', slug: 'lighting' },
    image: { id: 'm-1', url: '/media/sw.png', alt: '智能开关' },
  } as unknown as Product
}

function makeProjectDoc(secret: SecretTuple) {
  return {
    id: 'proj-guard-1',
    name: '公开 3D 示例空间',
    community: '示例小区',
    platform: 'apple',
    customerPhone: secret.customerPhone,
    notes: secret.notes,
    needSummary: { budget: secret.cost, secretTag: secret.poisonStr },
    shareConfig: { passwordHash: secret.passwordHash },
    costSettings: { margin: secret.grossMargin },
    defaultProducts: {},
    pointMap: {
      elements: [
        {
          id: 'sheet-el-1',
          type: 'image',
          x: 0,
          y: 0,
          width: 1200,
          height: 800,
          fileId: 'file-sheet-1',
          customData: {
            kind: 'sheet',
            sheetId: 'sh-1',
            name: '一层平面图',
          },
        },
        {
          id: 'area-el-1',
          type: 'rectangle',
          x: 50,
          y: 50,
          width: 400,
          height: 300,
          customData: {
            kind: 'area',
            name: '客厅',
            areaType: 'living',
          },
        },
        {
          id: 'pt-1',
          type: 'image',
          x: 100,
          y: 120,
          width: 24,
          height: 24,
          customData: {
            pointCode: 'SW-01',
            deviceType: 'switch-2',
            productId: 'prod-guard-1',
          },
        },
      ],
      files: {
        'file-sheet-1': {
          id: 'file-sheet-1',
          dataURL: '/media/sheet-1.png',
          mimeType: 'image/png',
        },
      },
    },
    twin3d: {
      walls: [
        {
          id: 'w1',
          start: [0, 0],
          end: [4000, 0],
          type: 'exterior',
          thickness: 240,
          height: 2800,
        },
      ],
      openings: [
        {
          id: 'op1',
          wallId: 'w1',
          type: 'entry_door',
          offsetAlongWall: 1200,
          width: 900,
          height: 2100,
        },
      ],
      rooms: [
        {
          id: 'r1',
          name: '客厅',
          type: 'living',
          polygon: [
            [0, 0],
            [4000, 0],
            [4000, 3000],
            [0, 3000],
          ],
          ceilingHeight: 2800,
          isWetArea: false,
        },
      ],
      furniture: [
        {
          id: 'f1',
          assetId: 'sofa-l-01',
          label: '主沙发',
          roomId: 'r1',
          placement: { mode: 'world', position: [1500, 1500], rotationDeg: 0 },
          size: { width: 2400, depth: 950, height: 780 },
        },
      ],
      zones: [
        {
          id: 'z1',
          presetId: 'living-sofa-wall',
          roomId: 'r1',
          primaryWallId: 'w1',
          offsetAlongWall: 800,
        },
      ],
      entityBindings: { secretBinding: secret.poisonStr },
    },
  }
}

function makeQuoteDoc(secret: SecretTuple) {
  return {
    id: 'q-guard-1',
    project: 'proj-guard-1',
    title: '公开报价单',
    status: 'accepted',
    updatedAt: '2026-12-08T00:00:00.000Z',
    notes: '公开报价说明',
    discount: 0,
    productTotal: 598,
    feeTotal: 50,
    total: 648,
    cost: secret.cost,
    grossMargin: secret.grossMargin,
    costSettings: { margin: secret.grossMargin },
    jdSkuId: secret.jdSkuId,
    jdUrl: secret.jdUrl,
    jdItemId: secret.jdItemId,
    jdAffiliateUrl: secret.jdAffiliateUrl,
    customerPhone: secret.customerPhone,
    passwordHash: secret.passwordHash,
    poisonKey: secret.poisonStr,
    items: [
      {
        id: 'qi-1',
        product: 'prod-guard-1',
        deviceType: 'switch-2',
        image: { id: 'm-1', url: '/media/sw.png', alt: '智能开关' },
        name: '智能墙壁开关',
        shortName: '墙壁开关',
        sku: 'AQ-SW-02',
        unit: '个',
        quantity: 2,
        price: 299,
        cost: secret.cost,
        grossMargin: secret.grossMargin,
        jdSkuId: secret.jdSkuId,
        jdUrl: secret.jdUrl,
        jdItemId: secret.jdItemId,
        jdAffiliateUrl: secret.jdAffiliateUrl,
        tbItemId: secret.tbItemId,
        tbUrl: secret.tbUrl,
        tbTpwd: secret.tbTpwd,
        tbSyncedAt: secret.tbSyncedAt,
        poisonKey: secret.poisonStr,
      },
    ],
    fees: [
      {
        id: 'fee-1',
        name: '基础调试费',
        amount: 50,
        cost: secret.cost,
        poisonKey: secret.poisonStr,
      },
    ],
  }
}

function makePointMapInput(secret: SecretTuple) {
  const poisonedCatalogProd = {
    ...cachedData.toCatalogProduct(makeProductDoc(secret)),
    cost: secret.cost,
    grossMargin: secret.grossMargin,
    jdSkuId: secret.jdSkuId,
    jdUrl: secret.jdUrl,
    jdItemId: secret.jdItemId,
    jdAffiliateUrl: secret.jdAffiliateUrl,
    tbItemId: secret.tbItemId,
    tbUrl: secret.tbUrl,
    tbTpwd: secret.tbTpwd,
    tbSyncedAt: secret.tbSyncedAt,
    internalPoisonField: secret.poisonStr,
  }
  const sheet = {
    id: 'sh-1',
    elementId: 'sheet-el-1',
    index: 0,
    name: '一层平面图',
    x: 0,
    y: 0,
    width: 1200,
    height: 800,
    fileId: 'file-sheet-1',
    url: '/media/sheet-1.png',
    missing: false,
  }
  return {
    sheets: [sheet],
    areas: [
      {
        id: 'area-el-1',
        name: '客厅',
        areaType: 'living',
        sheetId: 'sh-1',
        x: 50,
        y: 50,
        width: 400,
        height: 300,
        poly: null,
      },
    ],
    points: [
      {
        id: 'pt-1',
        code: 'SW-01',
        deviceType: 'switch-2',
        productId: 'prod-guard-1',
        cx: 100,
        cy: 120,
        rx: 0.0833,
        ry: 0.15,
        sheetId: 'sh-1',
        areaId: 'area-el-1',
        source: 'point',
      },
    ],
    productById: new Map([['prod-guard-1', poisonedCatalogProd]]),
    rooms: [
      {
        areaId: 'area-el-1',
        areaType: 'living',
        name: '客厅',
        floorName: '一层',
        displayName: '一层 · 客厅',
        typeLabel: '客厅',
        sheets: ['sh-1'],
        points: [],
        total: 1,
        subtotal: 299,
        score: 90,
        lines: [
          {
            deviceType: 'switch-2',
            typeName: '二位开关',
            product: poisonedCatalogProd,
            count: 1,
            unitPrice: 299,
            subtotal: 299,
            codes: ['SW-01'],
          },
        ],
      },
    ],
    total: 1,
    pending: 0,
    categories: [
      {
        slug: 'lighting',
        name: '开关照明',
        color: '#f59e0b',
        count: 1,
        amount: 299,
        products: [],
      },
    ],
    quote: {
      id: 'q-guard-1',
      title: '公开报价单',
      total: 648,
      notes: secret.notes,
      cost: secret.cost,
      grossMargin: secret.grossMargin,
      jdSkuId: secret.jdSkuId,
      jdAffiliateUrl: secret.jdAffiliateUrl,
      poisonKey: secret.poisonStr,
    },
    cost: secret.cost,
    jdSkuId: secret.jdSkuId,
    poisonKey: secret.poisonStr,
  } as unknown as ProjectDocsData
}

describe('公开载荷默认拒绝键白名单 + 3 组差分无干涉（Non-Interference）门禁', () => {
  it('3 组测试输入的非敏感公开字段逐字段完全相等', () => {
    const prodDocs = SECRET_PAIRS.map(makeProductDoc)
    const projDocs = SECRET_PAIRS.map(makeProjectDoc)
    const quoteDocs = SECRET_PAIRS.map(makeQuoteDoc)
    const pointMapDocs = SECRET_PAIRS.map(makePointMapInput)
    for (let i = 1; i < SECRET_PAIRS.length; i += 1) {
      expect(stripSensitiveDeep(prodDocs[0])).toStrictEqual(stripSensitiveDeep(prodDocs[i]))
      expect(stripSensitiveDeep(projDocs[0])).toStrictEqual(stripSensitiveDeep(projDocs[i]))
      expect(stripSensitiveDeep(quoteDocs[0])).toStrictEqual(stripSensitiveDeep(quoteDocs[i]))
      expect(stripSensitiveDeep(pointMapDocs[0])).toStrictEqual(stripSensitiveDeep(pointMapDocs[i]))
    }
  })

  it('loadCatalog & toCatalogProduct 满足 3 组差分无干涉与键级默认拒绝', async () => {
    const loadOutputs = []
    const directOutputs = []
    for (const secret of SECRET_PAIRS) {
      const doc = makeProductDoc(secret)
      mocks.productsDocs = [doc]
      const loaded = await cachedData.loadCatalog()
      expect(loaded).toHaveLength(1)
      expect(loaded[0]?.id).toBe('prod-guard-1')
      expect(loaded[0]?.hasJdLink).toBe(true)
      expect(loaded[0]?.hasTaobao).toBe(true)
      loadOutputs.push(loaded)
      directOutputs.push(cachedData.toCatalogProduct(doc))
    }

    for (let i = 1; i < SECRET_PAIRS.length; i += 1) {
      expect(loadOutputs[0]).toStrictEqual(loadOutputs[i])
      expect(directOutputs[0]).toStrictEqual(directOutputs[i])
    }

    const rec = assertObjectKeysAllowed(
      directOutputs[0],
      ALLOWED_CATALOG_PRODUCT_KEYS,
      'toCatalogProduct',
    )
    if (rec.brand)
      assertObjectKeysAllowed(rec.brand, ALLOWED_CATALOG_BRAND_KEYS, 'toCatalogProduct.brand')
    if (rec.category)
      assertObjectKeysAllowed(
        rec.category,
        ALLOWED_CATALOG_CATEGORY_KEYS,
        'toCatalogProduct.category',
      )
    if (rec.image)
      assertObjectKeysAllowed(rec.image, ALLOWED_CATALOG_IMAGE_KEYS, 'toCatalogProduct.image')
    assertZeroSecrets(directOutputs[0], 'toCatalogProduct')
  })

  it('presentProduct (摘要与详情) 满足 3 组差分无干涉与键级默认拒绝', () => {
    const poisoned = SECRET_PAIRS.map(
      (s) =>
        ({
          ...cachedData.toCatalogProduct(makeProductDoc(s)),
          cost: s.cost,
          grossMargin: s.grossMargin,
          jdSkuId: s.jdSkuId,
          jdUrl: s.jdUrl,
          jdItemId: s.jdItemId,
          jdAffiliateUrl: s.jdAffiliateUrl,
          tbItemId: s.tbItemId,
          tbUrl: s.tbUrl,
          tbTpwd: s.tbTpwd,
          tbSyncedAt: s.tbSyncedAt,
          customerPhone: s.customerPhone,
          notes: s.notes,
        }) as unknown as cachedData.CatalogProduct,
    )

    for (const detail of [false, true]) {
      const outs = poisoned.map((p) => {
        const res = presentProduct(p, detail)
        expect(res.id).toBe('prod-guard-1')
        return res
      })
      for (let i = 1; i < outs.length; i += 1) {
        expect(outs[0]).toStrictEqual(outs[i])
      }
      const rec = assertObjectKeysAllowed(
        outs[0],
        ALLOWED_MP_PRODUCT_KEYS,
        `presentProduct(${detail})`,
      )
      assertObjectKeysAllowed(rec.type, ALLOWED_MP_TYPE_KEYS, `presentProduct(${detail}).type`)
      assertZeroSecrets(outs[0], `presentProduct(${detail})`)
    }
  })

  it('serializeExpressQuoteView (owner & integrator) 满足 3 组差分无干涉与键级默认拒绝', () => {
    for (const role of ['owner', 'integrator'] as const) {
      const outs = SECRET_PAIRS.map((secret) => {
        const cat = cachedData.toCatalogProduct(makeProductDoc(secret))
        const view = serializeExpressQuoteView({
          role,
          quote: makeQuoteDoc(secret) as never,
          catalogById: new Map([[cat.id, cat]]),
        })
        expect(view.id).toBe('q-guard-1')
        expect(view.items).toHaveLength(1)
        return view
      })

      for (let i = 1; i < outs.length; i += 1) {
        expect(outs[0]).toStrictEqual(outs[i])
      }

      const rootRec = assertObjectKeysAllowed(
        outs[0],
        ALLOWED_EXPRESS_QUOTE_KEYS,
        `serializeExpressQuoteView(${role})`,
      )
      for (const item of rootRec.items as unknown[]) {
        assertObjectKeysAllowed(
          item,
          ALLOWED_EXPRESS_QUOTE_ITEM_KEYS,
          `serializeExpressQuoteView(${role}).items[*]`,
        )
      }
      if (role === 'owner') {
        expect(outs[0].items[0]?.hasJdLink).toBe(true)
        expect(outs[0].items[0]?.jdRedirectPath).toBe('/go/p/prod-guard-1')
      } else {
        expect(outs[0].items[0]?.unitPrice).toBeNull()
        expect(outs[0].items[0]?.hasJdLink).toBe(false)
        expect(outs[0].items[0]?.jdRedirectPath).toBeNull()
      }
      assertZeroSecrets(outs[0], `serializeExpressQuoteView(${role})`)
    }
  })

  it('assembleProjectTwinPayload (redactForShare=true) 满足 3 组差分无干涉且严格校验 twin3d.shell 内层元素白名单', async () => {
    const outs = []
    for (const secret of SECRET_PAIRS) {
      vi.spyOn(cachedData, 'getCatalog').mockResolvedValueOnce([
        cachedData.toCatalogProduct(makeProductDoc(secret)),
      ])
      mocks.quotesDocs = [makeQuoteDoc(secret)]
      mocks.contractsDocs = [{ quote: 'q-guard-1' }]
      const out = await assembleProjectTwinPayload({
        redactForShare: true,
        project: makeProjectDoc(secret) as never,
      })
      expect(out).not.toBeNull()
      expect(out?.projectId).toBe('proj-guard-1')
      expect(out?.points?.length).toBeGreaterThan(0)
      outs.push(out)
    }

    for (let i = 1; i < outs.length; i += 1) {
      expect(outs[0]).toStrictEqual(outs[i])
    }

    const rootRec = assertObjectKeysAllowed(
      outs[0],
      ALLOWED_TWIN3D_ROOT_KEYS,
      'assembleProjectTwinPayload',
    )
    if (rootRec.sheet) {
      assertObjectKeysAllowed(rootRec.sheet, ALLOWED_TWIN3D_SHEET_KEYS, 'twin3d.sheet')
    }
    for (const area of rootRec.areas as unknown[]) {
      assertObjectKeysAllowed(area, ALLOWED_TWIN3D_AREA_KEYS, 'twin3d.areas[*]')
    }
    for (const pt of rootRec.points as unknown[]) {
      assertObjectKeysAllowed(pt, ALLOWED_TWIN3D_POINT_KEYS, 'twin3d.points[*]')
    }
    assertObjectKeysAllowed(
      rootRec.quoteContext,
      ALLOWED_TWIN3D_QUOTE_CTX_KEYS,
      'twin3d.quoteContext',
    )

    const shellRec = assertObjectKeysAllowed(
      rootRec.shell,
      ALLOWED_TWIN3D_SHELL_KEYS,
      'twin3d.shell',
    )
    expect((shellRec.walls as unknown[]).length).toBeGreaterThan(0)
    expect((shellRec.openings as unknown[]).length).toBeGreaterThan(0)
    expect((shellRec.rooms as unknown[]).length).toBeGreaterThan(0)
    expect((shellRec.furniture as unknown[]).length).toBeGreaterThan(0)
    expect((shellRec.zones as unknown[]).length).toBeGreaterThan(0)

    for (const wall of shellRec.walls as unknown[]) {
      assertObjectKeysAllowed(wall, ALLOWED_TWIN3D_WALL_KEYS, 'twin3d.shell.walls[*]')
    }
    for (const opening of shellRec.openings as unknown[]) {
      assertObjectKeysAllowed(opening, ALLOWED_TWIN3D_OPENING_KEYS, 'twin3d.shell.openings[*]')
    }
    for (const room of shellRec.rooms as unknown[]) {
      assertObjectKeysAllowed(room, ALLOWED_TWIN3D_ROOM_KEYS, 'twin3d.shell.rooms[*]')
    }
    for (const item of shellRec.furniture as Array<Record<string, unknown>>) {
      const fRec = assertObjectKeysAllowed(
        item,
        ALLOWED_TWIN3D_FURNITURE_KEYS,
        'twin3d.shell.furniture[*]',
      )
      assertObjectKeysAllowed(
        fRec.placement,
        ALLOWED_TWIN3D_FURNITURE_PLACEMENT_KEYS,
        'twin3d.shell.furniture[*].placement',
      )
      if (fRec.size) {
        assertObjectKeysAllowed(
          fRec.size,
          ALLOWED_TWIN3D_FURNITURE_SIZE_KEYS,
          'twin3d.shell.furniture[*].size',
        )
      }
    }
    for (const zone of shellRec.zones as unknown[]) {
      assertObjectKeysAllowed(zone, ALLOWED_TWIN3D_ZONE_KEYS, 'twin3d.shell.zones[*]')
    }
    assertZeroSecrets(outs[0], 'assembleProjectTwinPayload')
  })

  it('deriveHasJdLink 与 handleGoProductRedirect 满足无干涉布尔/302 契约', async () => {
    const flags = SECRET_PAIRS.map((s) => deriveHasJdLink(makeProductDoc(s) as never))
    for (const f of flags) expect(f).toBe(true)

    const res = await handleGoProductRedirect('prod-guard-1', async () => ({
      status: 'active',
      jdAffiliateUrl: SECRET_PAIRS[0].jdAffiliateUrl,
      jdUrl: SECRET_PAIRS[0].jdUrl,
      jdSkuId: SECRET_PAIRS[0].jdSkuId,
    }))
    expect(res.status).toBe(302)
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(await res.text()).toBe('')
  })

  it('deriveHasTaobao 与 handleMpProductTaobaoTpwd 满足无干涉布尔与三隐私头契约', async () => {
    const flags = SECRET_PAIRS.map((s) => deriveHasTaobao(makeProductDoc(s) as never))
    for (const f of flags) expect(f).toBe(true)

    const res = await handleMpProductTaobaoTpwd('prod-guard-1', async () => ({
      name: '智能墙壁开关',
      status: 'active',
      tbTpwd: SECRET_PAIRS[0].tbTpwd,
    }))
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toStrictEqual({
      ok: true,
      tpwd: SECRET_PAIRS[0].tbTpwd,
      productName: '智能墙壁开关',
    })
  })

  it('presentQuote 与 presentQuoteSummary 满足 3 组差分无干涉与键级默认拒绝', () => {
    const summaryOuts = SECRET_PAIRS.map((s) => {
      const res = presentQuoteSummary(makeQuoteDoc(s) as never)
      expect(res.id).toBe('q-guard-1')
      expect(res.total).toBe(648)
      return res
    })
    const quoteOuts = SECRET_PAIRS.map((s) => {
      const res = presentQuote(makeQuoteDoc(s) as never)
      expect(res.id).toBe('q-guard-1')
      expect(res.notes).toBe('公开报价说明')
      expect(res.items).toHaveLength(1)
      expect(res.fees).toHaveLength(1)
      return res
    })

    for (let i = 1; i < SECRET_PAIRS.length; i += 1) {
      expect(summaryOuts[0]).toStrictEqual(summaryOuts[i])
      expect(quoteOuts[0]).toStrictEqual(quoteOuts[i])
    }

    assertObjectKeysAllowed(summaryOuts[0], ALLOWED_MP_QUOTE_SUMMARY_KEYS, 'presentQuoteSummary')
    assertZeroSecrets(summaryOuts[0], 'presentQuoteSummary')

    const qRoot = assertObjectKeysAllowed(quoteOuts[0], ALLOWED_MP_QUOTE_KEYS, 'presentQuote')
    for (const item of qRoot.items as Array<Record<string, unknown>>) {
      const itemRec = assertObjectKeysAllowed(
        item,
        ALLOWED_MP_QUOTE_ITEM_KEYS,
        'presentQuote.items[*]',
      )
      assertObjectKeysAllowed(itemRec.type, ALLOWED_MP_TYPE_KEYS, 'presentQuote.items[*].type')
    }
    for (const fee of qRoot.fees as unknown[]) {
      assertObjectKeysAllowed(fee, ALLOWED_MP_QUOTE_FEE_KEYS, 'presentQuote.fees[*]')
    }
    assertZeroSecrets(quoteOuts[0], 'presentQuote')
  })

  it('presentPointMap 满足 3 组差分无干涉与多层嵌套键级默认拒绝', () => {
    const outs = SECRET_PAIRS.map((s) => {
      const res = presentPointMap(makePointMapInput(s))
      expect(res.sheets).toHaveLength(1)
      expect(res.areas).toHaveLength(1)
      expect(res.points).toHaveLength(1)
      expect(res.rooms).toHaveLength(1)
      expect(res.quote?.id).toBe('q-guard-1')
      return res
    })

    for (let i = 1; i < outs.length; i += 1) {
      expect(outs[0]).toStrictEqual(outs[i])
    }

    const root = assertObjectKeysAllowed(outs[0], ALLOWED_MP_POINT_MAP_ROOT_KEYS, 'presentPointMap')
    for (const sh of root.sheets as unknown[]) {
      assertObjectKeysAllowed(sh, ALLOWED_MP_POINT_MAP_SHEET_KEYS, 'presentPointMap.sheets[*]')
    }
    for (const ar of root.areas as unknown[]) {
      assertObjectKeysAllowed(ar, ALLOWED_MP_POINT_MAP_AREA_KEYS, 'presentPointMap.areas[*]')
    }
    for (const pt of root.points as Array<Record<string, unknown>>) {
      const ptRec = assertObjectKeysAllowed(
        pt,
        ALLOWED_MP_POINT_MAP_POINT_KEYS,
        'presentPointMap.points[*]',
      )
      assertObjectKeysAllowed(ptRec.type, ALLOWED_MP_TYPE_KEYS, 'presentPointMap.points[*].type')
      if (ptRec.product) {
        assertObjectKeysAllowed(
          ptRec.product,
          ALLOWED_MP_POINT_MAP_PRODUCT_KEYS,
          'presentPointMap.points[*].product',
        )
      }
    }
    for (const leg of root.legend as unknown[]) {
      assertObjectKeysAllowed(leg, ALLOWED_MP_POINT_MAP_LEGEND_KEYS, 'presentPointMap.legend[*]')
    }
    for (const rm of root.rooms as Array<Record<string, unknown>>) {
      const rmRec = assertObjectKeysAllowed(
        rm,
        ALLOWED_MP_POINT_MAP_ROOM_KEYS,
        'presentPointMap.rooms[*]',
      )
      for (const ln of rmRec.lines as Array<Record<string, unknown>>) {
        const lnRec = assertObjectKeysAllowed(
          ln,
          ALLOWED_MP_POINT_MAP_ROOM_LINE_KEYS,
          'presentPointMap.rooms[*].lines[*]',
        )
        assertObjectKeysAllowed(
          lnRec.type,
          ALLOWED_MP_TYPE_KEYS,
          'presentPointMap.rooms[*].lines[*].type',
        )
      }
    }
    const summaryRec = assertObjectKeysAllowed(
      root.summary,
      ALLOWED_MP_POINT_MAP_SUMMARY_KEYS,
      'presentPointMap.summary',
    )
    for (const cat of summaryRec.categories as unknown[]) {
      assertObjectKeysAllowed(
        cat,
        ALLOWED_MP_POINT_MAP_CATEGORY_KEYS,
        'presentPointMap.summary.categories[*]',
      )
    }
    if (root.quote) {
      assertObjectKeysAllowed(root.quote, ALLOWED_MP_POINT_MAP_QUOTE_KEYS, 'presentPointMap.quote')
    }
    assertZeroSecrets(outs[0], 'presentPointMap')
  })

  it('presentShareConfig (经 parseShareConfig) 满足 3 组差分无干涉并剔除 passwordHash', () => {
    const rawInputs = SECRET_PAIRS.map((s) => ({
      enabled: true,
      token: 'share_guard_token_1234',
      role: 'read',
      expiresAt: null,
      passwordHash: s.passwordHash,
      cost: s.cost,
      jdSkuId: s.jdSkuId,
      poisonKey: s.poisonStr,
    }))
    for (let i = 1; i < rawInputs.length; i += 1) {
      expect(stripSensitiveDeep(rawInputs[0])).toStrictEqual(stripSensitiveDeep(rawInputs[i]))
    }

    const outs = rawInputs.map((raw) => {
      const out = presentShareConfig(parseShareConfig(raw))
      expect(out.token).toBe('share_guard_token_1234')
      expect(out.hasPassword).toBe(true)
      return out
    })
    for (let i = 1; i < outs.length; i += 1) {
      expect(outs[0]).toStrictEqual(outs[i])
    }
    assertObjectKeysAllowed(outs[0], ALLOWED_SHARE_CONFIG_KEYS, 'presentShareConfig')
    assertZeroSecrets(outs[0], 'presentShareConfig')
  })
})
