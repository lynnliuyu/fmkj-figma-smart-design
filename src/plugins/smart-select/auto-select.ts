/**
 * 智能选型：按项目主平台和档次，为每个设备类型挑一个默认型号。
 *
 * 1. 候选：在售、设备类型一致；优先有售价、有产品图的产品。
 * 2. 平台：按项目主平台逐级放宽（例如 Aqara Home：Aqara 品牌 → Apple Home / Matter → 通用 → 全部）。
 * 3. 档次：在候选里按售价取分位（经济 20%、标准 50%、高端 85%）。
 * 4. 品牌统一：同一类别里尽量用同一个品牌（价格相差不超过 40% 时换成主品牌）。
 */
import { categoryOfType } from '@/lib/device-types'

export const SELECTION_TIERS = [
  { value: 'economy', label: '经济', percentile: 0.2 },
  { value: 'standard', label: '标准', percentile: 0.5 },
  { value: 'premium', label: '高端', percentile: 0.85 },
] as const
export type SelectionTier = (typeof SELECTION_TIERS)[number]['value']
export const isSelectionTier = (v: unknown): v is SelectionTier =>
  SELECTION_TIERS.some((t) => t.value === v)

export type SelectableProduct = {
  id: string
  name: string
  sku?: string | null
  price: number
  status?: string
  deviceType: string | null
  platforms: string[]
  brand: { name: string } | null
  image: unknown
}

export const CEILING_AP_HINT_RE = /吸顶|天花|ceiling/i
const MISLABELED_AP_LIGHT_RE = /灯|\b(?:lights?|lighting|lightbulbs?|lamps?)\b/i

/**
 * 判断产品是否为可匹配「吸顶AP（ceiling-ap）」的有效吸顶 AP 商品：
 * - 精确登记为 `ceiling-ap`，或
 * - 存量库登记在 `ap-node` 下但名称或 SKU 明确为吸顶款（如 `H3C-BE3600-CEILING` ¥699）。
 */
export function isCeilingApProduct(
  product: Pick<SelectableProduct, 'name' | 'deviceType'> & { sku?: string | null },
): boolean {
  if (MISLABELED_AP_LIGHT_RE.test(product.name ?? '')) return false
  if (product.deviceType === 'ceiling-ap') return true
  if (product.deviceType !== 'ap-node') return false
  return CEILING_AP_HINT_RE.test(`${product.name ?? ''} ${product.sku ?? ''}`)
}

/**
 * 判断商品 `deviceType` 是否兼容目标点位 `deviceType`：
 * 除精确相等外，将 `ceiling-ap` 与存量 `ap-node` 打通，消灭同一项目里「吸顶AP 待选型」与「AP 节点有型号」的割裂。
 */
export function isCompatibleDeviceType(
  productDeviceType: string | null | undefined,
  targetDeviceType: string,
): boolean {
  if (!productDeviceType) return false
  if (productDeviceType === targetDeviceType) return true
  return targetDeviceType === 'ceiling-ap' && productDeviceType === 'ap-node'
}

/**
 * 识别多空间/多灯具全屋组合套装 SKU（如「3室2厅 客厅灯*1+主卧*2+次卧*1+餐吊灯」「全屋灯具套装」「筒灯2只装」「两盏装客厅吊灯」「客厅＋卧室套装」「5件套」）：
 * 这类打包商品绝不可自动匹配给单个点位，避免单盏灯按整屋或整组套价乘以点位数导致报价翻倍虚增。
 * 保留单点位成套配件与常规单品（如「电动窗帘轨道套装」「弱电箱理线套装」「双开零火开关」「三开面板」「单火双键」「双头格栅射灯」「客厅/卧室吸顶灯」）。
 */
const ROOM_TOKEN =
  '(?:客厅|主卧|次卧|卧室|客卧|儿童房|餐厅|客餐厅|书房|阳台|玄关|厨房|卫生间|过道|走廊)'

const MULTI_ROOM_LAYOUT_RE =
  /[一二三四五六七八九十两\d]+\s*[室房卧]\s*[一二三四五六七八九十两\d]*\s*厅/
const WHOLE_HOME_BUNDLE_RE =
  /(?:全屋|整屋|全宅|整套).{0,6}(?:套装|套餐|组合|灯具|照明|打包)|(?:多灯|灯具组合|照明组合|全屋灯).{0,4}(?:套装|套餐)?/
const MULTI_ITEM_FORMULA_RE = /(?:[*×xX]\s*\d+\s*[+＋]|[+＋]\s*[^+＋\s]{1,20}\s*[*×xX]\s*\d+)/
const MULTI_ROOM_PLUS_RE = new RegExp(`${ROOM_TOKEN}[^+＋]{0,12}[+＋][^+＋]{0,16}${ROOM_TOKEN}`)
const MULTI_ROOM_BUNDLE_RE = new RegExp(
  `${ROOM_TOKEN}[^+＋&＆和与、/]{0,10}[+＋&＆和与、/][^+＋&＆和与、/]{0,14}${ROOM_TOKEN}.{0,16}(?:套装|套餐|组合|打包|全套)`,
)
const MULTI_FIXTURE_PLUS_RE =
  /(?:吸顶灯|吊灯|餐吊灯|筒灯|射灯|壁灯|灯带|风扇灯|轨道灯|客厅灯|卧室灯|主卧灯|次卧灯|书房灯|阳台灯|主灯)[^+＋]{0,10}[+＋][^+＋]{0,10}(?:吸顶灯|吊灯|餐吊灯|筒灯|射灯|壁灯|灯带|风扇灯|轨道灯|客厅灯|卧室灯|主卧灯|次卧灯|书房灯|阳台灯|主灯)/
const MULTI_UNIT_PACK_RE =
  /(?:(?:[2-9]|[1-9]\d+|[二两双三四五六七八九十])\s*(?:(?:只|盏|个|支|颗|件|台|枚)\s*(?:装|\/\s*(?:套|组|盒|箱|包))|件套|灯套装|灯套餐|灯组合|套组)|(?:多(?:只|盏|个|支|颗|件)|量贩|整箱)装|(?:\*|×)\s*(?:[2-9]|[1-9]\d+)\s*(?:只|盏|个|支|颗|件|台|枚)|\b(?:[2-9]|[1-9]\d+)\s*-?\s*(?:pack|pcs|pieces)\b)/i

export function isMultiUnitBundleProduct(
  product: Pick<SelectableProduct, 'name'> & { description?: string | null },
): boolean {
  const name = (product.name ?? '').trim()
  if (!name) return false
  return (
    MULTI_ROOM_LAYOUT_RE.test(name) ||
    WHOLE_HOME_BUNDLE_RE.test(name) ||
    MULTI_ITEM_FORMULA_RE.test(name) ||
    MULTI_ROOM_PLUS_RE.test(name) ||
    MULTI_ROOM_BUNDLE_RE.test(name) ||
    MULTI_FIXTURE_PLUS_RE.test(name) ||
    MULTI_UNIT_PACK_RE.test(name)
  )
}

export type RoomContext = {
  areaType?: string | null
  name?: string | null
}

const SMALL_OR_UTILITY_AREA_TYPES = new Set([
  'laundry',
  'utility',
  'bathroom',
  'balcony',
  'corridor',
  'entrance',
  'closet',
  'porch',
  'stairs',
])
const SMALL_OR_UTILITY_ROOM_NAME_RE =
  /洗衣|洗烘|家政|储藏|杂物|设备间|锅炉|卫生间|主卫|客卫|公卫|洗手间|浴室|阳台|过道|走廊|走道|玄关|门厅|衣帽间|衣柜间|更衣|门廊|楼梯|lavander[ií]a|lavadero|despensa|ba[nñ]o|vestidor/iu
const LIVING_ROOM_NAME_RE = /客厅|客餐厅|起居|会客|living/i
const OUTDOOR_AREA_TYPES = new Set([
  'courtyard',
  'yard',
  'garden',
  'terrace',
  'patio',
  'outdoor',
  'exterior',
  'driveway',
  'pool',
])
const OUTDOOR_ROOM_NAME_RE =
  /庭院|院子|花园|露台|室外|户外|门外|入户外|外墙|大门外|车库外|车位外|露天|泳池|围墙|院落|天井|patio|terrace|garden|yard|courtyard|outdoor|exterior/iu

/** 判断空间是否属于室外区域（庭院、露台、门外、室外、车库外等）。 */
export function isOutdoorRoom(room?: RoomContext | null): boolean {
  if (!room) return false
  const areaType = (room.areaType ?? '').trim().toLowerCase()
  const name = (room.name ?? '').trim()
  if (areaType && OUTDOOR_AREA_TYPES.has(areaType)) return true
  return Boolean(name && OUTDOOR_ROOM_NAME_RE.test(name))
}

const OUTDOOR_CAMERA_RE = /室外|户外|枪机|outdoor/i
const INDOOR_CAMERA_PREFERRED_RE = /室内|云台|画屏|看护|宝宝|宠物|全景|360/i

/** 判断监控 SKU 是否为室外机型（名称或 SKU 含室外/户外/枪机）。 */
export function isOutdoorCameraProduct(
  product: Pick<SelectableProduct, 'name'> & { sku?: string | null },
): boolean {
  const text = `${product.name ?? ''} ${product.sku ?? ''}`.trim()
  return Boolean(text && OUTDOOR_CAMERA_RE.test(text))
}

/** 判断监控 SKU 是否为优先推荐的室内机型（云台/画屏/看护/室内等非室外款）。 */
export function isIndoorPreferredCameraProduct(
  product: Pick<SelectableProduct, 'name'> & { sku?: string | null },
): boolean {
  if (isOutdoorCameraProduct(product)) return false
  const name = (product.name ?? '').trim()
  return Boolean(name && INDOOR_CAMERA_PREFERRED_RE.test(name))
}

/** 判断空间是否属于小空间/功能间（洗衣房、储藏间、家政间、卫生间、阳台、过道、玄关、衣帽间等）。 */
export function isSmallOrUtilityRoom(room?: RoomContext | null): boolean {
  if (!room) return false
  const areaType = (room.areaType ?? '').trim().toLowerCase()
  const name = (room.name ?? '').trim()
  if (areaType && SMALL_OR_UTILITY_AREA_TYPES.has(areaType)) return true
  if (areaType === 'living' || LIVING_ROOM_NAME_RE.test(name)) return false
  return Boolean(name && SMALL_OR_UTILITY_ROOM_NAME_RE.test(name))
}

const HIGH_POWER_LIVING_CEILING_NAME_RE =
  /客厅(?:主|大)?(?:吸顶)?灯|大客厅|客餐厅(?:主|大)?(?:吸顶)?灯/
const WATTAGE_RE = /(?:^|[^\d.])(\d{2,4})\s*[wW瓦](?![a-zA-Z0-9])/g

/**
 * 判断吸顶灯 SKU 是否为大功率客厅主灯（名称含「客厅灯 / 客厅主灯 / 客厅吸顶灯 / 大客厅」或标称功率 >= 80W，
 * 如 `160W Yeelight YLXDD-0292 客厅灯`）。
 * 常规卧室/小空间通用吸顶灯（如「客厅/卧室吸顶灯 36W」「米家吸顶灯卧室版」「纤玉智能吸顶灯 36W」）不会被误判。
 */
export function isHighPowerLivingCeilingLight(
  product: Pick<SelectableProduct, 'name'> & { deviceType?: string | null },
): boolean {
  const name = (product.name ?? '').trim()
  if (!name) return false
  if (HIGH_POWER_LIVING_CEILING_NAME_RE.test(name)) return true
  WATTAGE_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = WATTAGE_RE.exec(name)) !== null) {
    const watts = Number(match[1])
    if (Number.isFinite(watts) && watts >= 80) return true
  }
  return false
}

/**
 * 自动选型品类防错配过滤 (#492 / #584)：
 * 1. 灯带 / 灯槽 / 线性灯（`light-strip`）绝不把纯配件（电源、驱动、变压器、控制器、盒、模块、铝槽）
 *    当作灯带本体塞给点位（例如「苏米线性灯一体电源Mesh2.0」）；库内无本体宁可留作「待选型」。
 * 2. 普通吸顶灯（`ceiling-light`）绝不把带风扇功能的扇灯/风扇/吊扇/循环扇（例如「苏米空气循环扇灯Mesh2.0」）
 *    塞给普通卧室/保姆房吸顶灯，防止单房虚增高价风扇灯。
 * 3. 小空间/功能间（洗衣房、储藏间、家政间、卫生间、阳台、过道、玄关、衣帽间）禁止默认匹配大功率客厅主灯（`客厅灯` / `>= 80W`）。
 * 仅拦截自动选型与自动兜底，不影响设计师在报价单或点位属性栏里主动手动指定。
 */
const LIGHT_STRIP_ACCESSORY_RE = /电源|驱动|变压器|控制器|盒|模块|铝槽/
const CEILING_LIGHT_FAN_RE = /扇灯|风扇|吊扇|循环扇/

export function isAutoSelectMismatchedProduct(
  product: Pick<SelectableProduct, 'name'> & { deviceType?: string | null; sku?: string | null },
  targetDeviceType?: string | null,
  opts?: {
    room?: RoomContext | null
    excludeHighPowerLivingCeilingLight?: boolean
    excludeOutdoorCamera?: boolean
  },
): boolean {
  const name = (product.name ?? '').trim()
  if (!name) return false
  const deviceType = (targetDeviceType ?? product.deviceType ?? '').trim()
  if (
    deviceType === 'light-strip' ||
    deviceType === 'linear-light' ||
    /灯带|灯槽|线性灯/.test(deviceType)
  ) {
    return LIGHT_STRIP_ACCESSORY_RE.test(name)
  }
  if (deviceType === 'ceiling-light' || deviceType === '吸顶灯') {
    if (CEILING_LIGHT_FAN_RE.test(name)) return true
    if (
      (opts?.excludeHighPowerLivingCeilingLight || isSmallOrUtilityRoom(opts?.room)) &&
      isHighPowerLivingCeilingLight(product)
    ) {
      return true
    }
  }
  if (deviceType === 'camera' || deviceType === '监控' || deviceType === '摄像头') {
    if (
      (opts?.excludeOutdoorCamera || (opts?.room && !isOutdoorRoom(opts.room))) &&
      isOutdoorCameraProduct(product)
    ) {
      return true
    }
  }
  return false
}

type Pref = { brands?: RegExp; platforms?: string[] }
/** 项目主平台 → 逐级放宽的候选条件 */
export const PLATFORM_PREFS: Record<string, Pref[]> = {
  米家: [{ platforms: ['米家'] }, { platforms: ['通用', 'Matter'] }],
  'Aqara Home': [
    { brands: /aqara/i },
    { platforms: ['Apple Home', 'Matter'] },
    { platforms: ['通用'] },
  ],
  'Apple Home': [{ platforms: ['Apple Home', 'Matter'] }, { platforms: ['通用'] }],
  华为鸿蒙智家: [{ platforms: ['华为'] }, { platforms: ['通用'] }],
  KNX: [{ platforms: ['KNX'] }, { platforms: ['通用'] }],
  Control4: [{ platforms: ['通用'] }],
  '网络/弱电': [{ platforms: ['通用'] }],
}

const matches = (p: SelectableProduct, pref: Pref) =>
  (!pref.brands || pref.brands.test(p.brand?.name ?? '')) &&
  (!pref.platforms || p.platforms.some((x) => pref.platforms!.includes(x)))

function candidates(
  all: SelectableProduct[],
  deviceType: string,
  platform: string | null | undefined,
  roomContexts?: ReadonlyArray<RoomContext>,
) {
  const isCeilingLight = deviceType === 'ceiling-light'
  const onlySmallRooms =
    isCeilingLight &&
    Boolean(
      roomContexts && roomContexts.length > 0 && roomContexts.every((r) => isSmallOrUtilityRoom(r)),
    )
  const onlyLivingRooms =
    isCeilingLight &&
    Boolean(
      roomContexts &&
      roomContexts.length > 0 &&
      roomContexts.every(
        (r) =>
          (r.areaType ?? '').trim().toLowerCase() === 'living' ||
          LIVING_ROOM_NAME_RE.test((r.name ?? '').trim()),
      ),
    )

  const isCamera = deviceType === 'camera'
  const onlyOutdoorCameraRooms =
    isCamera &&
    Boolean(roomContexts && roomContexts.length > 0 && roomContexts.every((r) => isOutdoorRoom(r)))
  const excludeOutdoorCamera = isCamera && !onlyOutdoorCameraRooms

  const baseFilter = (p: SelectableProduct) =>
    (p.status ?? 'active') === 'active' &&
    !isMultiUnitBundleProduct(p) &&
    !isAutoSelectMismatchedProduct(p, deviceType, {
      excludeHighPowerLivingCeilingLight: onlySmallRooms,
      excludeOutdoorCamera,
    })

  let pool = all.filter((p) => p.deviceType === deviceType && baseFilter(p))
  // 全屋 WiFi · 吸顶AP 兼容映射（Issue #591）：
  // 库内若无独立登记为 `ceiling-ap` 的商品，优先命中 `ap-node` 中的吸顶款（如 H3C-BE3600-CEILING ¥699），
  // 若仍无吸顶命名款再降级兼容在售 `ap-node`，消灭同方案割裂与待选型。
  if (!pool.length && deviceType === 'ceiling-ap') {
    const ceilingNamedAps = all.filter((p) => isCeilingApProduct(p) && baseFilter(p))
    pool = ceilingNamedAps.length
      ? ceilingNamedAps
      : all.filter(
          (p) =>
            p.deviceType === 'ap-node' &&
            !MISLABELED_AP_LIGHT_RE.test(p.name ?? '') &&
            baseFilter(p),
        )
  }
  // 项目级默认吸顶灯若非纯客厅场景，优先使用中小功率通用吸顶灯，防止 160W 大客厅灯成为全屋默认型号
  if (isCeilingLight && !onlySmallRooms && !onlyLivingRooms) {
    const generalPool = pool.filter((p) => !isHighPowerLivingCeilingLight(p))
    if (generalPool.length) pool = generalPool
  }
  if (!pool.length) return { pool, level: -1 }
  const priced = pool.filter((p) => p.price > 0)
  if (priced.length) pool = priced
  const withImage = pool.filter((p) => !!p.image)
  if (withImage.length) pool = withImage
  const narrowCameraPool = (items: SelectableProduct[]) => {
    if (!isCamera || items.length <= 1) return items
    if (onlyOutdoorCameraRooms) {
      const outdoorOnly = items.filter((p) => isOutdoorCameraProduct(p))
      return outdoorOnly.length ? outdoorOnly : items
    }
    const indoorPreferred = items.filter((p) => isIndoorPreferredCameraProduct(p))
    return indoorPreferred.length ? indoorPreferred : items
  }
  const prefs = (platform && PLATFORM_PREFS[platform]) || []
  for (const [level, pref] of prefs.entries()) {
    const hit = pool.filter((p) => matches(p, pref))
    if (hit.length) return { pool: narrowCameraPool(hit), level }
  }
  return { pool: narrowCameraPool(pool), level: prefs.length }
}

const pickAt = (pool: SelectableProduct[], percentile: number) => {
  const sorted = pool.slice().sort((a, b) => a.price - b.price || a.name.localeCompare(b.name))
  return sorted[Math.round(percentile * (sorted.length - 1))]
}

export type SelectionResult = {
  deviceType: string
  product: SelectableProduct
  platformMatched: boolean
}

export function autoSelectProducts(
  all: SelectableProduct[],
  deviceTypes: string[],
  opts: {
    platform?: string | null
    tier: SelectionTier
    roomContextsByType?: Partial<Record<string, ReadonlyArray<RoomContext>>>
  },
) {
  const percentile = SELECTION_TIERS.find((t) => t.value === opts.tier)?.percentile ?? 0.5
  const prefs = (opts.platform && PLATFORM_PREFS[opts.platform]) || []
  const chosen = new Map<string, SelectionResult>()
  const pools = new Map<string, SelectableProduct[]>()
  const missing: string[] = []
  for (const t of deviceTypes) {
    const { pool, level } = candidates(all, t, opts.platform, opts.roomContextsByType?.[t])
    if (!pool.length) {
      missing.push(t)
      continue
    }
    pools.set(t, pool)
    chosen.set(t, {
      deviceType: t,
      product: pickAt(pool, percentile),
      platformMatched: prefs.length === 0 || level < prefs.length,
    })
  }
  // 品牌统一：每个类别找出用得最多的品牌，价格相近时把其他类型也换成这个品牌
  const byCategory = new Map<string, SelectionResult[]>()
  for (const r of chosen.values()) {
    const c = categoryOfType(r.deviceType)?.slug ?? 'other'
    byCategory.set(c, [...(byCategory.get(c) ?? []), r])
  }
  for (const rows of byCategory.values()) {
    if (rows.length < 2) continue
    const counts = new Map<string, number>()
    for (const r of rows)
      counts.set(r.product.brand?.name ?? '', (counts.get(r.product.brand?.name ?? '') ?? 0) + 1)
    const [main] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
    if (!main) continue
    for (const r of rows) {
      if (r.product.brand?.name === main) continue
      const alt = (pools.get(r.deviceType) ?? []).filter((p) => p.brand?.name === main)
      if (!alt.length) continue
      const best = alt.reduce((a, b) =>
        Math.abs(b.price - r.product.price) < Math.abs(a.price - r.product.price) ? b : a,
      )
      if (Math.abs(best.price - r.product.price) <= Math.max(30, r.product.price * 0.4))
        chosen.set(r.deviceType, { ...r, product: best })
    }
  }
  return { chosen: [...chosen.values()], missing }
}
