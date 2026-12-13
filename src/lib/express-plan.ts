import type { CatalogProduct } from '@/lib/cached-data'
import { DEVICE_TYPE_ORDER, deviceTypeOf } from '@/lib/device-types'
import { computeDefaults, estimateArea, type NeedHouse } from '@/lib/need-defaults'
import {
  CAMERA_CHOICES,
  ECOSYSTEMS,
  HOUSE_TYPES,
  LIGHTING_DESIGNS,
  SCENE_CARDS,
  SCENES,
  SENSORS,
  STAGES,
  TIERS,
  type NeedCamera,
  type NeedLightingDesign,
  type NeedTier,
} from '@/lib/need-flow'
import {
  fillDefaultProducts,
  isPointData,
  parseDefaults,
  pointDeviceType,
  summarizePoints,
  type PointCustomData,
  type ProjectDefaults,
} from '@/lib/point-map-items'
import type { ProjectPlatform } from '@/lib/projects'
import type { SelectionTier } from '@/plugins/smart-select/auto-select'

/** 极速全自动出方案用户身份：业主 / 集成商 */
export const EXPRESS_ROLES = ['owner', 'integrator'] as const
export type ExpressRole = (typeof EXPRESS_ROLES)[number]

/** 极速全自动出方案智能档位：全智能 / 轻智能 */
export const EXPRESS_PRESETS = ['full', 'light'] as const
export type ExpressPreset = (typeof EXPRESS_PRESETS)[number]

/** 极速方案可勾选的 8 大子系统 */
export const EXPRESS_SUBSYSTEMS = [
  'wifi',
  'switch',
  'lighting',
  'sensor',
  'lock',
  'vrf',
  'curtain',
  'gateway',
] as const
export type ExpressSubsystem = (typeof EXPRESS_SUBSYSTEMS)[number]

export type ExpressSubsystemOption = {
  key: ExpressSubsystem
  label: string
  description: string
  defaultInFull: boolean
  defaultInLight: boolean
}

export const EXPRESS_SUBSYSTEM_OPTIONS: readonly ExpressSubsystemOption[] = [
  {
    key: 'wifi',
    label: '全屋 WiFi 覆盖',
    description: '面板 AP、吸顶 AP 与网络面板，保障全屋稳定漫游',
    defaultInFull: true,
    defaultInLight: true,
  },
  {
    key: 'switch',
    label: '智能开关面板',
    description: '各房间单开/双开/三开智能面板，支持本地控灯与场景联动',
    defaultInFull: true,
    defaultInLight: true,
  },
  {
    key: 'lighting',
    label: '智能照明灯光',
    description: '主灯、筒射灯与灯带组合布点',
    defaultInFull: true,
    defaultInLight: true,
  },
  {
    key: 'sensor',
    label: '安防与传感',
    description: '人体存在、烟雾、水浸、温湿度传感器与看护摄像头',
    defaultInFull: true,
    defaultInLight: true,
  },
  {
    key: 'lock',
    label: '智能门锁',
    description: '入户门锁与回家/离家安防联动',
    defaultInFull: true,
    defaultInLight: true,
  },
  {
    key: 'vrf',
    label: '暖通与空调控制',
    description: 'VRF 中央空调/地暖控制联动',
    defaultInFull: true,
    defaultInLight: false,
  },
  {
    key: 'curtain',
    label: '智能窗帘电机',
    description: '客厅/卧室电动窗帘轨道与日出/观影场景联动',
    defaultInFull: true,
    defaultInLight: false,
  },
  {
    key: 'gateway',
    label: '中枢网关与交互',
    description: '智能网关、中控屏与语音音箱',
    defaultInFull: true,
    defaultInLight: true,
  },
] as const

const LIGHT_DEFAULT_SET = new Set<ExpressSubsystem>(
  EXPRESS_SUBSYSTEM_OPTIONS.filter((o) => o.defaultInLight).map((o) => o.key),
)

export function isExpressRole(value: unknown): value is ExpressRole {
  return value === 'owner' || value === 'integrator'
}

export function isExpressPreset(value: unknown): value is ExpressPreset {
  return value === 'full' || value === 'light'
}

export function isExpressSubsystem(value: unknown): value is ExpressSubsystem {
  return typeof value === 'string' && (EXPRESS_SUBSYSTEMS as readonly string[]).includes(value)
}

/** 按「全智能 / 轻智能」返回默认勾选子系统清单（全智能全选 8 项；轻智能默认 6 项核心能力）。 */
export function getDefaultSubsystems(preset: ExpressPreset): ExpressSubsystem[] {
  if (preset === 'full') return [...EXPRESS_SUBSYSTEMS]
  return EXPRESS_SUBSYSTEMS.filter((k) => LIGHT_DEFAULT_SET.has(k))
}

/** 归一化自定义勾选列表：未传入时使用档位预设；传入列表时去重并按标准顺序排序。 */
export function normalizeExpressSubsystems(
  input: unknown,
  preset: ExpressPreset,
): ExpressSubsystem[] {
  if (input === undefined || input === null) return getDefaultSubsystems(preset)
  if (!Array.isArray(input)) return getDefaultSubsystems(preset)
  const picked = new Set(input.filter(isExpressSubsystem))
  return EXPRESS_SUBSYSTEMS.filter((k) => picked.has(k))
}

/** 设备类型 -> 极速方案子系统归属映射 */
export function expressSubsystemForDeviceType(deviceType: string): ExpressSubsystem | null {
  const cat = deviceTypeOf(deviceType)?.category
  switch (cat) {
    case 'network':
      return 'wifi'
    case 'switch':
      return 'switch'
    case 'lighting':
      return 'lighting'
    case 'sensor':
    case 'security':
      return 'sensor'
    case 'lock':
      return 'lock'
    case 'vrf':
      return 'vrf'
    case 'curtain':
      return 'curtain'
    case 'gateway':
      return 'gateway'
    default:
      return null
  }
}

export function isDeviceTypeInExpressSubsystems(
  deviceType: string,
  subsystems: readonly ExpressSubsystem[],
): boolean {
  const sub = expressSubsystemForDeviceType(deviceType)
  if (!sub) return false
  return subsystems.includes(sub)
}

export type ExpressNeedInput = {
  house?: {
    type?: string
    bedrooms?: number
    livingRooms?: number
    area?: number | null
    stage?: string
  }
  lighting?: { design?: string }
  level?: { tier?: string }
  security?: { camera?: string; sensors?: string[] }
  scenes?: string[]
  ecosystem?: { primary?: string }
}

const NEED_ECOSYSTEM_PLATFORM: Record<string, ProjectPlatform> = {
  mijia: '米家',
  aqara: 'Aqara Home',
  apple: 'Apple Home',
  harmony: '华为鸿蒙智家',
  knx: 'KNX',
}

export type ExpressResolvedPlan = {
  role: ExpressRole
  preset: ExpressPreset
  selectionTier: SelectionTier
  subsystems: ExpressSubsystem[]
  include3d: boolean
  platform: ProjectPlatform | null
  needSummary: string | null
  needHints: string[]
}

/**
 * 复用小程序 `need-flow.ts` / `need-defaults.ts` 口径，解析并推导极速出方案的完整配置：
 * - 显式传入的 `preset` 与 `subsystems` 优先；
 * - 业主侧附带 `needAnswers` 时，自动映射生态平台、灯光/暖通/窗帘/安防联动子系统并生成可读摘要。
 */
export function resolveExpressPlanConfig(input: {
  role?: unknown
  preset?: unknown
  subsystems?: unknown
  include3d?: unknown
  platform?: unknown
  needAnswers?: unknown
}): ExpressResolvedPlan {
  const role: ExpressRole = isExpressRole(input.role) ? input.role : 'owner'
  const rawNeed =
    input.needAnswers && typeof input.needAnswers === 'object' && !Array.isArray(input.needAnswers)
      ? (input.needAnswers as ExpressNeedInput)
      : null

  const rawTier = rawNeed?.level?.tier
  const needTier: NeedTier | null = TIERS.some((t) => t.value === rawTier)
    ? (rawTier as NeedTier)
    : null
  const preset: ExpressPreset = isExpressPreset(input.preset)
    ? input.preset
    : needTier === 'full'
      ? 'full'
      : 'light'

  let platform: ProjectPlatform | null =
    typeof input.platform === 'string' && input.platform.trim()
      ? (input.platform.trim() as ProjectPlatform)
      : null

  let subsystems: ExpressSubsystem[]
  let needSummary: string | null = null
  let needHints: string[] = []

  if (rawNeed) {
    const houseType = HOUSE_TYPES.find((h) => h.value === rawNeed.house?.type)?.value ?? 'flat'
    const stage = STAGES.find((s) => s.value === rawNeed.house?.stage)?.value ?? 'rough'
    const bedrooms = Number.isFinite(Number(rawNeed.house?.bedrooms))
      ? Math.min(20, Math.max(0, Math.trunc(Number(rawNeed.house?.bedrooms))))
      : 3
    const livingRooms = Number.isFinite(Number(rawNeed.house?.livingRooms))
      ? Math.min(10, Math.max(0, Math.trunc(Number(rawNeed.house?.livingRooms))))
      : 2
    const areaRaw = Number(rawNeed.house?.area)
    const area = Number.isFinite(areaRaw) && areaRaw > 0 ? Math.min(10000, areaRaw) : null
    const house: NeedHouse = { type: houseType, bedrooms, livingRooms, area, stage }

    const lightingDesign: NeedLightingDesign =
      LIGHTING_DESIGNS.find((l) => l.value === rawNeed.lighting?.design)?.value ?? 'main'
    const camera: NeedCamera =
      CAMERA_CHOICES.find((c) => c.value === rawNeed.security?.camera)?.value ?? 'none'
    const sensors = Array.isArray(rawNeed.security?.sensors)
      ? rawNeed.security.sensors.filter(
          (s): s is string => typeof s === 'string' && SENSORS.some((o) => o.value === s),
        )
      : []
    const scenes = Array.isArray(rawNeed.scenes)
      ? rawNeed.scenes.filter((s): s is string => typeof s === 'string')
      : []
    const ecoKey = typeof rawNeed.ecosystem?.primary === 'string' ? rawNeed.ecosystem.primary : ''
    if (!platform && Object.hasOwn(NEED_ECOSYSTEM_PLATFORM, ecoKey)) {
      platform = NEED_ECOSYSTEM_PLATFORM[ecoKey]!
    }

    const defaults = computeDefaults({
      house,
      lighting: lightingDesign,
      tier: preset,
      sensors,
      camera,
      wantsCurtain: scenes.includes('curtain'),
    })
    needHints = defaults.hints

    const ecoLabel =
      ECOSYSTEMS.find((e) => e.value === ecoKey)?.label ??
      (Object.hasOwn(NEED_ECOSYSTEM_PLATFORM, ecoKey) ? NEED_ECOSYSTEM_PLATFORM[ecoKey] : null)
    const houseLabel = HOUSE_TYPES.find((h) => h.value === houseType)?.label ?? '平层'
    const stageLabel = STAGES.find((s) => s.value === stage)?.label ?? '毛坯'
    const lightingLabel = LIGHTING_DESIGNS.find((l) => l.value === lightingDesign)?.label ?? '主灯'
    const sceneLabels = scenes
      .map(
        (s) =>
          SCENES.find((o) => o.value === s)?.label ?? SCENE_CARDS.find((o) => o.value === s)?.label,
      )
      .filter((x): x is string => Boolean(x))

    needSummary = [
      `户型与阶段：${houseLabel}（${bedrooms} 室 ${livingRooms} 厅，约 ${area ?? estimateArea(house)}㎡，${stageLabel}）`,
      `灯光与智能档位：${lightingLabel} / ${preset === 'full' ? '全智能' : '轻智能'}`,
      ecoLabel ? `偏好生态：${ecoLabel}` : null,
      sceneLabels.length ? `关注场景：${sceneLabels.join('、')}` : null,
      defaults.hints.length ? `需求提示：${defaults.hints.join('；')}` : null,
    ]
      .filter(Boolean)
      .join('\n')

    if (input.subsystems !== undefined && input.subsystems !== null) {
      subsystems = normalizeExpressSubsystems(input.subsystems, preset)
    } else {
      const derived = new Set(getDefaultSubsystems(preset))
      if (scenes.includes('curtain')) derived.add('curtain')
      if (scenes.includes('hvac')) derived.add('vrf')
      if (scenes.includes('lock')) derived.add('lock')
      if (sensors.length > 0 || camera !== 'none' || scenes.includes('security')) {
        derived.add('sensor')
      }
      if (
        lightingDesign === 'none' ||
        lightingDesign === 'partial' ||
        scenes.includes('lighting')
      ) {
        derived.add('lighting')
      }
      derived.add('gateway')
      subsystems = EXPRESS_SUBSYSTEMS.filter((k) => derived.has(k))
    }
  } else {
    subsystems = normalizeExpressSubsystems(input.subsystems, preset)
  }

  return {
    role,
    preset,
    selectionTier: preset === 'full' ? 'standard' : 'economy',
    subsystems,
    include3d: input.include3d === true,
    platform,
    needSummary,
    needHints,
  }
}

export type ExpressCreditEstimate = {
  standardizeCost: number
  aiPlanQuoteCost: number
  twin3dCost: number
  totalCost: number
}

/** 选项 A 计费明细：2D 规范复刻 + AI 布点报价仅收底图规范复刻积分，勾选 3D 再叠加 3D 积分 */
export function computeExpressCreditEstimate(opts: {
  include3d: boolean
  standardizeCost: number
  twin3dGenerateCost: number
}): ExpressCreditEstimate {
  const twin3dCost = opts.include3d ? opts.twin3dGenerateCost : 0
  return {
    standardizeCost: opts.standardizeCost,
    aiPlanQuoteCost: 0,
    twin3dCost,
    totalCost: opts.standardizeCost + twin3dCost,
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** 业主侧参考单价：优先公开京东参考价 `marketPrice`，缺省回退公开售价 `price` */
export function pickOwnerCatalogUnitPrice(
  product: Pick<CatalogProduct, 'price' | 'marketPrice'>,
): number {
  if (
    typeof product.marketPrice === 'number' &&
    Number.isFinite(product.marketPrice) &&
    product.marketPrice > 0
  ) {
    return round2(product.marketPrice)
  }
  if (typeof product.price === 'number' && Number.isFinite(product.price) && product.price > 0) {
    return round2(product.price)
  }
  return 0
}

export type ExpressQuoteDraftItem = {
  product: string
  deviceType: string
  image: string | null
  name: string
  shortName: string | null
  sku: string
  unit: string
  price: number
  pricePending: boolean
  quantity: number
}

export type ExpressQuoteDraft = {
  title: string
  items: ExpressQuoteDraftItem[]
  pendingSelectionCount: number
  notes: string
}

/**
 * 依据点位图与产品库构建身份定制报价草稿（入库前）：
 * - `owner`：采用产品库公开售价/京东参考价；
 * - `integrator`：入库 `price: 0` 占位以满足集合非负数值约束，对外展示层统一留空为 `null / 待定价`。
 */
export function buildExpressQuoteDraft(opts: {
  role: ExpressRole
  projectName: string
  pointMap: unknown
  defaultProducts?: unknown
  platform?: string | null
  catalog: CatalogProduct[]
  selectionTier: SelectionTier
}): { draft: ExpressQuoteDraft; defaults: ProjectDefaults } {
  const byId = new Map(opts.catalog.map((p) => [p.id, p]))
  const defaults = fillDefaultProducts(
    parseDefaults(opts.defaultProducts),
    opts.catalog,
    opts.platform,
    opts.selectionTier,
  )
  const elements = ((opts.pointMap as { elements?: unknown[] } | null)?.elements ?? []) as {
    isDeleted?: boolean
    customData?: PointCustomData
  }[]
  const points = elements
    .filter((el) => !el?.isDeleted && isPointData(el?.customData))
    .map((el) => el.customData!)

  const summary = summarizePoints(points, byId, defaults)
  const items: ExpressQuoteDraftItem[] = [...summary.products.entries()]
    .map(([id, row]) => ({ p: byId.get(id)!, row }))
    .filter(({ p }) => Boolean(p))
    .sort(
      (a, b) =>
        DEVICE_TYPE_ORDER.indexOf(a.p.deviceType ?? a.row.deviceType) -
        DEVICE_TYPE_ORDER.indexOf(b.p.deviceType ?? b.row.deviceType),
    )
    .map(({ p, row }) => {
      const unitPrice = opts.role === 'owner' ? pickOwnerCatalogUnitPrice(p) : 0
      const pricePending = opts.role === 'integrator' || !(unitPrice > 0)
      return {
        product: p.id,
        deviceType: p.deviceType ?? row.deviceType,
        image: p.image?.id ?? null,
        name: p.name,
        shortName: p.shortName ?? null,
        sku: p.sku,
        unit: p.unit,
        price: pricePending ? 0 : unitPrice,
        pricePending,
        quantity: row.count,
      }
    })

  const cleanName =
    opts.projectName
      .replace(/^【[^】]*】/, '')
      .trim()
      .slice(0, 80) || '极速方案'
  const title =
    opts.role === 'owner'
      ? `${cleanName} 智能家居报价（业主参考）`
      : `${cleanName} 智能设备清单（集成商待定价）`
  const notes =
    opts.role === 'owner'
      ? '由极速方案生成，设备单价为公开市场/京东参考价，可点击前往京东查看详情。'
      : '由极速方案生成，单价与总价留空，请在 Eevee 桌面专业版内自行核算定价。'

  return {
    draft: {
      title,
      items,
      pendingSelectionCount: summary.pendingTotal,
      notes,
    },
    defaults,
  }
}

export type ExpressQuoteItemView = {
  id: string | null
  productId: string | null
  deviceType: string | null
  imageUrl: string | null
  name: string
  shortName: string | null
  sku: string
  unit: string
  quantity: number
  unitPrice: number | null
  subtotal: number | null
  priceLabel: string
  hasJdLink: boolean
  jdRedirectPath: string | null
}

export type ExpressQuoteView = {
  id: string
  title: string
  role: ExpressRole
  status: string
  pricingStatus: 'priced' | 'unpriced'
  productTotal: number | null
  total: number | null
  totalLabel: string
  pendingSelectionCount: number
  notes: string | null
  items: ExpressQuoteItemView[]
}

export type SerializableQuoteSource = {
  id: string
  title: string
  status?: string | null
  notes?: string | null
  items?: Array<{
    id?: string | null
    product?: unknown
    deviceType?: string | null
    image?: unknown
    name?: string | null
    shortName?: string | null
    sku?: string | null
    unit?: string | null
    price?: number | null
    pricePending?: boolean | null
    quantity?: number | null
  }> | null
}

const relStringId = (v: unknown): string | null => {
  if (typeof v === 'string' && v.trim()) return v.trim()
  if (v && typeof v === 'object' && 'id' in (v as object)) {
    const id = (v as { id?: unknown }).id
    return typeof id === 'string' && id.trim()
      ? id.trim()
      : typeof id === 'number'
        ? String(id)
        : null
  }
  return null
}

/**
 * 极速方案对外报价单白名单序列化（#341 / #348 零隐私泄露）：
 * - `owner`：输出公开参考单价、小计与同域隐蔽跳转标记 `hasJdLink` + `/go/p/[id]`，
 *   绝不下发 `jdSkuId` / `jdUrl` / `jdAffiliateUrl` / `cost`；
 * - `integrator`：强制将 `unitPrice`、`subtotal`、`productTotal`、`total` 置为 `null`（`待定价`），
 *   `hasJdLink: false`、`jdRedirectPath: null`。
 */
export function serializeExpressQuoteView(opts: {
  role: ExpressRole
  quote: SerializableQuoteSource
  catalogById: Map<string, CatalogProduct>
  pendingSelectionCount?: number
}): ExpressQuoteView {
  const rawItems = opts.quote.items ?? []
  const items: ExpressQuoteItemView[] = rawItems.map((row) => {
    const productId = relStringId(row.product)
    const catProduct = productId ? opts.catalogById.get(productId) : undefined
    const quantity =
      typeof row.quantity === 'number' && Number.isFinite(row.quantity) ? row.quantity : 0

    if (opts.role === 'integrator') {
      return {
        id: row.id ? String(row.id) : null,
        productId,
        deviceType: row.deviceType ?? catProduct?.deviceType ?? null,
        imageUrl: catProduct?.image?.url ?? null,
        name: row.name || catProduct?.name || '智能设备',
        shortName: row.shortName ?? catProduct?.shortName ?? null,
        sku: row.sku ?? catProduct?.sku ?? '',
        unit: row.unit ?? catProduct?.unit ?? '个',
        quantity,
        unitPrice: null,
        subtotal: null,
        priceLabel: '待定价',
        hasJdLink: false,
        jdRedirectPath: null,
      }
    }

    const hasPositiveStoredPrice =
      typeof row.price === 'number' && Number.isFinite(row.price) && row.price > 0
    if (row.pricePending === true && !hasPositiveStoredPrice) {
      const hasJdLink = Boolean(productId && catProduct?.hasJdLink)
      return {
        id: row.id ? String(row.id) : null,
        productId,
        deviceType: row.deviceType ?? catProduct?.deviceType ?? null,
        imageUrl: catProduct?.image?.url ?? null,
        name: row.name || catProduct?.name || '智能设备',
        shortName: row.shortName ?? catProduct?.shortName ?? null,
        sku: row.sku ?? catProduct?.sku ?? '',
        unit: row.unit ?? catProduct?.unit ?? '个',
        quantity,
        unitPrice: null,
        subtotal: null,
        priceLabel: '待报价',
        hasJdLink,
        jdRedirectPath: hasJdLink && productId ? `/go/p/${productId}` : null,
      }
    }

    const storedPrice = hasPositiveStoredPrice
      ? round2(row.price!)
      : catProduct
        ? pickOwnerCatalogUnitPrice(catProduct)
        : 0
    const subtotal = round2(storedPrice * quantity)
    const hasJdLink = Boolean(productId && catProduct?.hasJdLink)

    return {
      id: row.id ? String(row.id) : null,
      productId,
      deviceType: row.deviceType ?? catProduct?.deviceType ?? null,
      imageUrl: catProduct?.image?.url ?? null,
      name: row.name || catProduct?.name || '智能设备',
      shortName: row.shortName ?? catProduct?.shortName ?? null,
      sku: row.sku ?? catProduct?.sku ?? '',
      unit: row.unit ?? catProduct?.unit ?? '个',
      quantity,
      unitPrice: storedPrice,
      subtotal,
      priceLabel: storedPrice > 0 ? `¥${storedPrice.toLocaleString('zh-CN')}` : '待报价',
      hasJdLink,
      jdRedirectPath: hasJdLink && productId ? `/go/p/${productId}` : null,
    }
  })

  if (opts.role === 'integrator') {
    return {
      id: String(opts.quote.id),
      title: opts.quote.title,
      role: 'integrator',
      status: opts.quote.status ?? 'draft',
      pricingStatus: 'unpriced',
      productTotal: null,
      total: null,
      totalLabel: '待定价',
      pendingSelectionCount: opts.pendingSelectionCount ?? 0,
      notes: opts.quote.notes ?? null,
      items,
    }
  }

  const productTotal = round2(items.reduce((sum, item) => sum + (item.subtotal ?? 0), 0))
  return {
    id: String(opts.quote.id),
    title: opts.quote.title,
    role: 'owner',
    status: opts.quote.status ?? 'draft',
    pricingStatus: 'priced',
    productTotal,
    total: productTotal,
    totalLabel: `¥${productTotal.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    pendingSelectionCount: opts.pendingSelectionCount ?? 0,
    notes: opts.quote.notes ?? null,
    items,
  }
}

/** Point-map summary points count helper (shared cleanly between runner & GET route) */
export function extractExpressFloorplanSummary(pointMap: unknown): {
  pointCount: number
  areaCount: number
  countsBySubsystem: Record<ExpressSubsystem, number>
} {
  const elements = ((pointMap as { elements?: unknown[] } | null)?.elements ?? []) as {
    isDeleted?: boolean
    customData?: PointCustomData & { kind?: unknown }
  }[]
  const countsBySubsystem: Record<ExpressSubsystem, number> = {
    wifi: 0,
    switch: 0,
    lighting: 0,
    sensor: 0,
    lock: 0,
    vrf: 0,
    curtain: 0,
    gateway: 0,
  }
  let pointCount = 0
  let areaCount = 0
  const emptyById = new Map()
  for (const el of elements) {
    if (!el || el.isDeleted) continue
    if (el.customData?.kind === 'area') {
      areaCount++
      continue
    }
    if (isPointData(el.customData)) {
      pointCount++
      const dt = pointDeviceType(el.customData!, emptyById)
      const sub = expressSubsystemForDeviceType(dt)
      if (sub) countsBySubsystem[sub]++
    }
  }
  return { pointCount, areaCount, countsBySubsystem }
}
