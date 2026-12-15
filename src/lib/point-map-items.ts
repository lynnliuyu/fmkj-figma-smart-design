import { DEVICE_TYPE_ORDER, isDeviceType, isWifiApAlias } from '@/lib/device-types'
import {
  autoSelectProducts,
  isAutoSelectMismatchedProduct,
  isCeilingApProduct,
  isCompatibleDeviceType,
  isHighPowerLivingCeilingLight,
  isIndoorPreferredCameraProduct,
  isMultiUnitBundleProduct,
  isOutdoorCameraProduct,
  isOutdoorRoom,
  isSmallOrUtilityRoom,
  type RoomContext,
  type SelectableProduct,
  type SelectionTier,
} from '@/plugins/smart-select/auto-select'

/**
 * 点位 → 产品的统一解析规则（点位图统计、生成报价共用）：
 *   1. 点位指定了同设备类型的在售产品 → 用指定产品；
 *   2. 否则用项目默认型号（必须在售且设备类型一致）；
 *   3. 否则自动从产品库挑选该设备类型的在售默认产品（到报价台再按需更换型号）；
 *   4. 产品库中该设备类型没有任何在售产品时 → 记为「待选型」。
 * 旧点位只有 productId、没有 deviceType 时，设备类型取自产品。
 */

/** 点位 customData；symbolId / sizeCm / real 是画板新增的可选字段（灯光款式、真实尺寸、按比例落图），报价不使用 */
export type PointCustomData = {
  deviceType?: unknown
  productId?: unknown
  pointCode?: unknown
  categorySlug?: unknown
  symbolId?: unknown
  sizeCm?: unknown
  real?: unknown
  /** 运行时房间上下文（仅用于按空间匹配合理型号，不写入持久化点位 JSON） */
  room?: RoomContext | null
}
export type ResolvableProduct = {
  id: string
  deviceType: string | null
  name?: string
  sku?: string | null
  status?: string
  price?: number
  image?: unknown
}
export type ProjectDefaults = Record<string, string>

// Catalog entries can be mislabeled as an AP even when the name identifies a light.
function isMislabeledAp(product: ResolvableProduct) {
  return (
    (product.deviceType === 'ap-node' || product.deviceType === 'ceiling-ap') &&
    /灯|\b(?:lights?|lighting|lightbulbs?|lamps?)\b/i.test(product.name ?? '')
  )
}

function matchesDeviceType(product: ResolvableProduct | undefined, deviceType: string) {
  return (
    Boolean(product) &&
    isCompatibleDeviceType(product!.deviceType, deviceType) &&
    (product!.status ?? 'active') === 'active' &&
    !isMislabeledAp(product!)
  )
}

/**
 * 该产品是否可作为「设备类型级默认型号」或自动兜底候选：
 * 必须在售、设备类型匹配、非误标 AP，且未命中多灯/全屋套装（#482）或品类防错配护栏（#492）。
 * 历史项目曾由旧版自动选型保存的失效默认型号（如灯带→一体电源、吸顶灯→空气循环扇灯）也会被拦截。
 */
export function isValidAutoDefaultProduct(
  product: ResolvableProduct | undefined,
  deviceType: string,
  opts?: {
    room?: RoomContext | null
    excludeHighPowerLivingCeilingLight?: boolean
    excludeOutdoorCamera?: boolean
  },
): product is ResolvableProduct {
  return (
    matchesDeviceType(product, deviceType) &&
    !isMultiUnitBundleProduct({ name: product?.name ?? '' }) &&
    !isAutoSelectMismatchedProduct(
      { name: product?.name ?? '', deviceType: product?.deviceType, sku: product?.sku },
      deviceType,
      opts,
    )
  )
}

/**
 * 将自动选型结果合并回项目默认型号，同时清理落入 `missing` 的历史失效默认项。
 * `persisted` 为被清理的键显式写 `null`，确保浅合并 JSONB 的持久化层也能真正移除旧值。
 */
export function mergeAutoSelectedDefaults(
  currentDefaults: ProjectDefaults,
  byId: Map<string, ResolvableProduct>,
  chosen: ReadonlyArray<{ deviceType: string; product: { id: string } }>,
  missing: readonly string[],
): {
  defaults: ProjectDefaults
  persisted: Record<string, string | null>
  cleared: string[]
} {
  const defaults: ProjectDefaults = { ...currentDefaults }
  const cleared: string[] = []
  for (const r of chosen) {
    defaults[r.deviceType] = r.product.id
  }
  for (const t of missing) {
    const existingId = defaults[t]
    if (existingId && !isValidAutoDefaultProduct(byId.get(existingId), t)) {
      delete defaults[t]
      cleared.push(t)
    }
  }
  const persisted: Record<string, string | null> = { ...defaults }
  for (const t of cleared) {
    persisted[t] = null
  }
  return { defaults, persisted, cleared }
}

export function parseDefaults(value: unknown): ProjectDefaults {
  const out: ProjectDefaults = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [k, v] of Object.entries(value)) {
    if (isDeviceType(k) && typeof v === 'string') {
      const clean = v.trim()
      if (clean) out[k] = clean
    }
  }
  return out
}

/**
 * 为尚未配置默认型号的设备类型自动补全产品库默认型号（优先按项目主平台和标准档位匹配），
 * 使点位图无需配置产品型号，进入报价台即可直接看到完整明细并更换型号。
 */
export function fillDefaultProducts(
  defaults: ProjectDefaults,
  catalog: SelectableProduct[],
  platform?: string | null,
  tier: SelectionTier = 'standard',
  opts?: { roomContextsByType?: Partial<Record<string, ReadonlyArray<RoomContext>>> },
): ProjectDefaults {
  const out: ProjectDefaults = { ...defaults }
  const byId = new Map(catalog.map((p) => [p.id, p]))
  const ceilingRooms = opts?.roomContextsByType?.['ceiling-light']
  const ceilingOnlySmallRooms = Boolean(
    ceilingRooms && ceilingRooms.length > 0 && ceilingRooms.every((r) => isSmallOrUtilityRoom(r)),
  )
  const cameraRooms = opts?.roomContextsByType?.camera
  const cameraOnlyOutdoorRooms = Boolean(
    cameraRooms && cameraRooms.length > 0 && cameraRooms.every((r) => isOutdoorRoom(r)),
  )
  const missing = DEVICE_TYPE_ORDER.filter((t) => {
    const id = out[t]
    const p = id ? byId.get(id) : undefined
    const valid = isValidAutoDefaultProduct(p, t, {
      excludeHighPowerLivingCeilingLight: t === 'ceiling-light' && ceilingOnlySmallRooms,
      excludeOutdoorCamera: t === 'camera' && !cameraOnlyOutdoorRooms,
    })
    if (valid) return false
    if (id) delete out[t]
    return true
  })
  if (!missing.length) return out
  const { chosen } = autoSelectProducts(
    catalog.filter(
      (product) =>
        !isMislabeledAp(product) &&
        !isMultiUnitBundleProduct(product) &&
        !isAutoSelectMismatchedProduct(product),
    ),
    missing,
    { platform, tier, roomContextsByType: opts?.roomContextsByType },
  )
  for (const c of chosen) out[c.deviceType] = c.product.id
  return out
}

/** 是否是点位元素（新点位带 deviceType，旧点位带非空白 productId） */
export const isPointData = (cd: PointCustomData | undefined | null) =>
  Boolean(
    cd &&
    (isDeviceType(cd.deviceType) ||
      isWifiApAlias(cd.deviceType) ||
      (typeof cd.productId === 'string' && cd.productId.trim().length > 0)),
  )

export function pointDeviceType(cd: PointCustomData, byId: Map<string, ResolvableProduct>): string {
  if (isDeviceType(cd.deviceType)) return cd.deviceType
  if (isWifiApAlias(cd.deviceType)) return 'ap-node'
  const p = typeof cd.productId === 'string' ? byId.get(cd.productId) : undefined
  return p?.deviceType && isDeviceType(p.deviceType) ? p.deviceType : 'other'
}

export type ResolvedPoint = {
  deviceType: string
  productId: string | null
  source: 'point' | 'default' | 'pending'
}

export function resolvePoint(
  cd: PointCustomData,
  byId: Map<string, ResolvableProduct>,
  defaults: ProjectDefaults,
): ResolvedPoint {
  const deviceType = pointDeviceType(cd, byId)
  const own = typeof cd.productId === 'string' ? byId.get(cd.productId) : undefined
  if (own && matchesDeviceType(own, deviceType))
    return { deviceType, productId: own.id, source: 'point' }
  const def = defaults[deviceType] ? byId.get(defaults[deviceType]) : undefined
  if (def && isValidAutoDefaultProduct(def, deviceType, { room: cd.room }))
    return { deviceType, productId: def.id, source: 'default' }
  // 未配置项目默认型号（或历史默认型号命中防错配/套装/小空间客厅主灯护栏）时，自动兜底同设备类型的单件合规在售产品（优先精确匹配/吸顶AP专用款、中小功率通用灯、有价格、有图片）
  let fallback: ResolvableProduct | undefined
  const apMatchRank = (p: ResolvableProduct) => {
    if (deviceType !== 'ceiling-ap') return 0
    if (p.deviceType === 'ceiling-ap') return 2
    return isCeilingApProduct({ name: p.name ?? '', deviceType: p.deviceType, sku: p.sku }) ? 1 : 0
  }
  for (const p of byId.values()) {
    if (!isValidAutoDefaultProduct(p, deviceType, { room: cd.room })) continue
    if (!fallback) {
      fallback = p
      continue
    }
    if (deviceType === 'ceiling-ap') {
      const fbRank = apMatchRank(fallback)
      const curRank = apMatchRank(p)
      if (curRank > fbRank) {
        fallback = p
        continue
      }
      if (curRank < fbRank) continue
    }
    if (deviceType === 'ceiling-light') {
      const fbHigh = isHighPowerLivingCeilingLight({ name: fallback.name ?? '' })
      const curHigh = isHighPowerLivingCeilingLight({ name: p.name ?? '' })
      if (fbHigh && !curHigh) {
        fallback = p
        continue
      }
      if (!fbHigh && curHigh) continue
    }
    if (deviceType === 'camera') {
      const outdoorRoom = isOutdoorRoom(cd.room)
      const camRank = (item: ResolvableProduct) => {
        const meta = { name: item.name ?? '', sku: item.sku }
        if (outdoorRoom) return isOutdoorCameraProduct(meta) ? 1 : 0
        if (isOutdoorCameraProduct(meta)) return 0
        return isIndoorPreferredCameraProduct(meta) ? 2 : 1
      }
      const fbRank = camRank(fallback)
      const curRank = camRank(p)
      if (curRank > fbRank) {
        fallback = p
        continue
      }
      if (curRank < fbRank) continue
    }
    const fbHasPrice =
      typeof fallback.price === 'number' && Number.isFinite(fallback.price) && fallback.price > 0
    const curHasPrice = typeof p.price === 'number' && Number.isFinite(p.price) && p.price > 0
    if (!fbHasPrice && curHasPrice) {
      fallback = p
      continue
    }
    if (fbHasPrice === curHasPrice && !fallback.image && p.image) {
      fallback = p
    }
  }
  if (fallback) return { deviceType, productId: fallback.id, source: 'default' }
  return { deviceType, productId: null, source: 'pending' }
}

/** 汇总：每个产品的数量（及其中来自默认型号的数量），以及各设备类型的待选型数量 */
export function summarizePoints(
  points: PointCustomData[],
  byId: Map<string, ResolvableProduct>,
  defaults: ProjectDefaults,
) {
  const products = new Map<string, { count: number; fromDefault: number; deviceType: string }>()
  const pending = new Map<string, number>()
  const byType = new Map<string, number>()
  for (const cd of points) {
    const r = resolvePoint(cd, byId, defaults)
    byType.set(r.deviceType, (byType.get(r.deviceType) ?? 0) + 1)
    if (!r.productId) {
      pending.set(r.deviceType, (pending.get(r.deviceType) ?? 0) + 1)
      continue
    }
    const row = products.get(r.productId) ?? { count: 0, fromDefault: 0, deviceType: r.deviceType }
    row.count++
    if (r.source === 'default') row.fromDefault++
    products.set(r.productId, row)
  }
  return {
    products,
    pending,
    byType,
    pendingTotal: [...pending.values()].reduce((s, n) => s + n, 0),
  }
}
