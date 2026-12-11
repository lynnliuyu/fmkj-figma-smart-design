import type { PayloadRequest } from 'payload'

import { deviceTypeOf } from '@/lib/device-types'
import {
  BUDGET_BANDS,
  CAMERA_CHOICES,
  ECOSYSTEMS,
  HABITS,
  HOUSE_TYPES,
  LIGHTING_COLORS,
  LIGHTING_DESIGNS,
  PANEL_OPTIONS,
  SCENES,
  SCENE_CARDS,
  SENSORS,
  STAGES,
  TIERS,
  type NeedCamera,
  type NeedLightingDesign,
  type NeedTier,
} from '@/lib/need-flow'
import {
  computeDefaults,
  estimateArea,
  type DeviceDefault,
  type NeedHouse,
} from '@/lib/need-defaults'
import { computePricing, QUANTITY_FACTORS, type PricingResult } from '@/lib/need-pricing'
import { getPayloadClient } from '@/lib/payload'
import { stripTbFieldsWithFlag, TB_CATALOG_SELECT_FIELDS } from '@/lib/product-tb'
import type { ProjectPlatform } from '@/lib/projects'
import { autoSelectProducts } from '@/plugins/smart-select/auto-select'

/**
 * 需求单归一化（issue #194）：answers → 默认值 + 清单 + 计价。
 *
 * `structure`（预览）与 `submit`（生成草稿）**必须走同一个函数**，
 * 否则两处各算一遍会出现「预览价 ≠ 提交价」的漂移（已实测踩到）。
 */
type NeedDevice = DeviceDefault & {
  name: string
  unit: string
  recommendation: {
    productId: string
    brand: string
    name: string
    sku: string
    hasTaobao: boolean
  } | null
}

const SCENE_CONFIRMATION = {
  security: '请补充监控范围。已选的传感器会列入清单，摄像头仅在你明确选择监控后加入。',
  hvac: '请确认空调或地暖类型及现有设备，再确定控制器和数量。',
  av: '请确认要联动的影音设备与控制方式，再确定是否需要增配。',
  lock: '请确认门锁数量、门体与锁体规格，再确定型号。',
} as const

const SELECTION_PLATFORM = {
  mijia: { project: '米家', catalog: '米家' },
  apple: { project: 'Apple Home', catalog: 'Apple Home' },
  harmony: { project: '华为鸿蒙智家', catalog: '华为' },
  knx: { project: 'KNX', catalog: 'KNX' },
} as const

const NEED_DEVICE_NAMES: Record<string, string> = {
  'switch-2': '双键开关',
  'gas-sensor': '燃气传感器',
  'screen-switch': '带屏开关',
  'central-screen-wall': '墙挂中控屏',
  'central-screen-desk': '桌面中控屏',
  'smart-speaker': '语音音箱',
  'smart-ceiling-light': '智能主灯',
  'smart-downlight': '智能筒灯',
  'ambient-light-strip': '智能氛围灯带',
  'air-conditioning-control': '空调控制',
  'floor-heating-control': '地暖控制',
}
export const deviceName = (type: string) =>
  NEED_DEVICE_NAMES[type] ?? deviceTypeOf(type)?.name ?? '待确认设备'
const MAX_EDIT_QUANTITY = 1000

export type NeedBuildResult = {
  platform?: ProjectPlatform
  structured: {
    house: NeedHouse & { areaEstimated: boolean }
    lighting: NeedLightingDesign
    tier: NeedTier
    security: { camera: NeedCamera; sensors: string[] }
    sceneCards: string[]
    controlBasis: {
      curtain: boolean
      voice: boolean
      hvac: NonNullable<NeedControls['hvac']> | null
    }
    preferences: string[]
    budget: { label: string; min: number; max: number | null; message: string } | null
    maxDeviceQuantity: number
    rooms: ReturnType<typeof computeDefaults>['rooms']
    devices: NeedDevice[]
    pendingScenes: { key: keyof typeof SCENE_CONFIRMATION; label: string; hint: string }[]
    hints: string[]
    estimate: { min: number; max: number; basis: 'market' }
  }
  pricing: PricingResult
}

async function readNeedCatalog(req?: Partial<PayloadRequest>) {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'products',
    where: { status: { equals: 'active' } },
    limit: 2000,
    depth: 1,
    overrideAccess: true,
    select: {
      name: true,
      sku: true,
      status: true,
      deviceType: true,
      tags: true,
      brand: true,
      platforms: true,
      price: true,
      stock: true,
      unit: true,
      image: true,
      marketPrice: true,
      priceSource: true,
      ...TB_CATALOG_SELECT_FIELDS,
    },
    populate: { brands: { name: true }, media: { filename: true } },
    req,
  })
  return docs.map(
    (doc) =>
      stripTbFieldsWithFlag(doc as unknown as Record<string, unknown>) as (typeof docs)[number] & {
        hasTaobao: boolean
      },
  )
}

/** 从在售目录取每类设备的京东日常价中位数。 */
type Catalog = Awaited<ReturnType<typeof readNeedCatalog>>
type NeedAnswers = ReturnType<typeof parseAnswers>

function marketPriceByDeviceType(catalog: Catalog) {
  const byType = new Map<string, { price: number; name: string; source: string | null }[]>()
  for (const p of catalog) {
    if (!p.deviceType || !p.marketPrice || p.marketPrice <= 0) continue
    const quotes = byType.get(p.deviceType) ?? []
    quotes.push({ price: p.marketPrice, name: p.name, source: p.priceSource ?? null })
    byType.set(p.deviceType, quotes)
  }
  const out: Record<string, { price: number | null; name: string; source: string | null }> = {}
  for (const [type, quotes] of byType) {
    quotes.sort((a, b) => a.price - b.price)
    out[type] = quotes[Math.floor(quotes.length / 2)]!
  }
  return out
}

function roomCount(value: unknown, fallback: number) {
  const count = Number(value ?? fallback)
  // A draft can also come from the anonymous API. Keep room generation bounded.
  return Number.isFinite(count) ? Math.min(100, Math.max(0, Math.trunc(count))) : fallback
}

function choices(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item) => typeof item === 'string'))].slice(0, 8)
    : []
}

export type NeedControls = {
  curtain?: boolean
  voice?: boolean
  hvac?: 'none' | 'ac' | 'heating' | 'both'
}

export function parseNeedControls(value: unknown): NeedControls {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const { curtain, voice, hvac } = value as Record<string, unknown>
  return {
    ...(typeof curtain === 'boolean' ? { curtain } : {}),
    ...(typeof voice === 'boolean' ? { voice } : {}),
    ...(hvac === 'none' || hvac === 'ac' || hvac === 'heating' || hvac === 'both' ? { hvac } : {}),
  }
}

export function parseAnswers(answers: Record<string, unknown>) {
  const houseRaw = (answers.house ?? {}) as Partial<NeedHouse>
  const area = Number(houseRaw.area)
  const house: NeedHouse = {
    type: HOUSE_TYPES.find(({ value }) => value === houseRaw.type)?.value ?? 'flat',
    bedrooms: roomCount(houseRaw.bedrooms, 3),
    livingRooms: roomCount(houseRaw.livingRooms, 2),
    area: Number.isFinite(area) && area > 0 ? Math.min(area, 10000) : null,
    stage: STAGES.find(({ value }) => value === houseRaw.stage)?.value ?? 'rough',
  }
  const security = answers.security as
    | { camera?: unknown; cameraConfirmed?: unknown; sensors?: unknown }
    | undefined
  const cameraChoice = CAMERA_CHOICES.find((option) => option.value === security?.camera)
  const ecosystem = (answers.ecosystem as { primary?: unknown } | undefined)?.primary
  const lighting = (answers.lighting ?? {}) as { design?: unknown; color?: unknown }
  const level = (answers.level ?? {}) as { tier?: unknown; prefer?: unknown }
  const panels = (answers.panels ?? {}) as {
    screenSwitch?: unknown
    centralScreen?: unknown
    lock?: unknown
  }
  const platform =
    typeof ecosystem === 'string' && Object.hasOwn(SELECTION_PLATFORM, ecosystem)
      ? SELECTION_PLATFORM[ecosystem as keyof typeof SELECTION_PLATFORM]
      : undefined
  const selectedScenes = new Set(choices(answers.scenes))
  return {
    house,
    lighting: LIGHTING_DESIGNS.find(({ value }) => value === lighting.design)?.value ?? 'main',
    color: LIGHTING_COLORS.find(({ value }) => value === lighting.color)?.value ?? 'warm',
    colorSelected: LIGHTING_COLORS.some(({ value }) => value === lighting.color),
    tier: TIERS.find(({ value }) => value === level.tier)?.value ?? 'light',
    habit: HABITS.find(({ value }) => value === level.prefer)?.value ?? 'mixed',
    screenSwitch: panels.screenSwitch === true,
    centralScreen:
      PANEL_OPTIONS.centralScreen.find(({ value }) => value === panels.centralScreen)?.value ??
      'none',
    scenes: SCENES.filter(({ value }) => selectedScenes.has(value)),
    budgetBand: BUDGET_BANDS.find(({ value }) => value === answers.budgetBand),
    ecosystem: ECOSYSTEMS.find(({ value }) => value === ecosystem),
    sensors: choices(security?.sensors).filter((value) =>
      SENSORS.some((option) => option.value === value),
    ),
    camera: cameraChoice?.value ?? 'none',
    // 只有用户真的点过监控选项才算确认。页面初始值 `camera:'none'` 是「还没问过」，
    // 不能当成「明确不需要」，否则安防待确认永远不出现。
    cameraConfirmed: security?.cameraConfirmed === true,
    sceneCards: choices(answers.sceneCards).filter((value) =>
      SCENE_CARDS.some((option) => option.value === value),
    ),
    lockRequested: panels.lock === true,
    platform,
    projectPlatform:
      platform?.project ??
      (ECOSYSTEMS.some((choice) => choice.value === ecosystem) ? ('待定' as const) : undefined),
    controls: parseNeedControls(answers.controls),
    edits: (answers.deviceEdits ?? {}) as Record<string, number>,
  }
}

type NeedSku = { catalogTypes: string[]; feature: RegExp }
const switchScreen = /带屏开关|屏显开关|开关.{0,8}(?:带屏|屏显)|screen[- ]?switch/i
const colorFeatures = {
  warm: /暖光|暖白|3000K|2700K|warm/i,
  tunable: /冷暖|双色温|可调色温|tunable/i,
  rgb: /RGB|多彩|彩光|全彩/i,
}

const FIXED_NEED_SKUS: Record<string, NeedSku> = {
  'screen-switch': { catalogTypes: ['touch-panel', 'switch-2'], feature: switchScreen },
  'central-screen-wall': {
    catalogTypes: ['touch-panel'],
    feature: /墙挂|壁挂|墙装|嵌墙|wall[- ]?mount/i,
  },
  'central-screen-desk': {
    catalogTypes: ['touch-panel'],
    feature: /桌面|座充|底座|desktop|tabletop/i,
  },
  'smart-speaker': { catalogTypes: ['speaker'], feature: /语音|voice|小爱|小度|天猫精灵|HomePod/i },
}
const COLOR_SKU_TYPES: Record<string, string[]> = {
  'smart-ceiling-light': ['ceiling-light', 'pendant-light'],
  'smart-downlight': ['downlight', 'spotlight'],
  'ambient-light-strip': ['light-strip'],
}

function needSku(type: string, input: NeedAnswers): NeedSku | undefined {
  return (
    FIXED_NEED_SKUS[type] ??
    (COLOR_SKU_TYPES[type]
      ? { catalogTypes: COLOR_SKU_TYPES[type], feature: colorFeatures[input.color] }
      : undefined)
  )
}

type MarketPriceMap = Record<string, { price: number | null; name: string; source: string | null }>

function estimateNeed(
  input: NeedAnswers,
  catalog: Catalog,
  baseMarketPrices: MarketPriceMap,
  area: number,
  tier: NeedTier,
  coverage: 'essential' | 'balanced' | 'expanded',
) {
  const expanded = coverage === 'expanded'
  const { house, lighting, sensors, camera, cameraConfirmed, sceneCards, scenes, edits, platform } =
    input
  const hasScene = (...keys: string[]) => scenes.some(({ value }) => keys.includes(value))
  const wantsCurtain =
    input.controls.curtain ??
    (sceneCards.includes('curtain') ||
      hasScene('home', 'away', 'wake', 'movie') ||
      (Number.isSafeInteger(edits?.['curtain-track']) && edits['curtain-track'] > 0))
  const defaults = computeDefaults({
    house,
    lighting,
    tier,
    sensors,
    camera: cameraConfirmed ? camera : 'none',
    wantsCurtain,
  })
  const living = defaults.rooms.filter((room) => room.key === 'living')
  const windowRooms = defaults.rooms.filter((room) => room.hasWindow).length
  const draftDevices = defaults.devices.map((device) => ({ ...device }))
  const add = (deviceType: string, qty: number, reason: string) => {
    if (qty > 0) draftDevices.push({ deviceType, qty, reason, editable: true })
  }

  if (
    wantsCurtain &&
    input.budgetBand &&
    !expanded &&
    input.controls.curtain !== true &&
    !sceneCards.includes('curtain')
  ) {
    const curtains = draftDevices.find((device) => device.deviceType === 'curtain-track')!
    curtains.qty = Math.min(coverage === 'balanced' ? 4 : 2, windowRooms)
    curtains.reason = '按预算优先覆盖常用房间的联动窗帘'
  }
  if (input.screenSwitch) {
    const switches = draftDevices.find((device) => device.deviceType === 'switch-2')!
    const screens = Math.min(
      switches.qty,
      expanded ? house.bedrooms + 2 : Math.max(1, living.length),
    )
    switches.qty -= screens
    add('screen-switch', screens, '替换部分普通开关，保留总开关点位')
  }
  if (input.centralScreen !== 'none') {
    add(
      `central-screen-${input.centralScreen}`,
      1,
      input.centralScreen === 'wall' ? '客厅墙挂，家人共用' : '桌面摆放，确认供电和摆放位置',
    )
  }
  if (input.controls.voice ?? (input.habit === 'voice' || hasScene('wake')))
    add('smart-speaker', expanded ? 2 : 1, '用于语音控制或起床播报')

  const layeredArea = lighting === 'none' ? area : lighting === 'partial' ? area * 0.3 : 0
  if (layeredArea)
    add(
      'smart-downlight',
      Math.max(1, Math.ceil(layeredArea / (expanded ? 5 : 8))),
      '按无主灯覆盖区域估算',
    )
  if (
    lighting !== 'none' &&
    (input.colorSelected || sceneCards.includes('lighting') || scenes.length || input.budgetBand)
  ) {
    const mainRooms = defaults.rooms.filter(({ key }) => lighting === 'main' || key !== 'living')
    add(
      'smart-ceiling-light',
      input.budgetBand && !expanded
        ? Math.min(coverage === 'balanced' ? 6 : 3, mainRooms.length)
        : mainRooms.length,
      '主灯区域按房间估算',
    )
  }
  if (layeredArea || hasScene('sleep', 'movie', 'dining')) {
    const stripArea = layeredArea || area * 0.15
    add(
      'ambient-light-strip',
      Math.max(1, Math.round(Math.sqrt(stripArea) * 4 * QUANTITY_FACTORS.lightStripRatio)),
      '按氛围照明区域估算灯带米数',
    )
  }

  if (input.controls.hvac === 'ac' || input.controls.hvac === 'both')
    add('air-conditioning-control', 1, '按一套控制需求暂列，匹配设备前请确认空调类型与协议')
  if (input.controls.hvac === 'heating' || input.controls.hvac === 'both')
    add('floor-heating-control', 1, '按一套控制需求暂列，匹配设备前请确认回路与温控器')

  const editMap = edits && typeof edits === 'object' && !Array.isArray(edits) ? edits : {}
  for (const deviceType of ['smart-downlight', 'ambient-light-strip', 'screen-switch']) {
    if (
      !draftDevices.some((device) => device.deviceType === deviceType) &&
      Number.isSafeInteger(editMap[deviceType])
    ) {
      add(deviceType, editMap[deviceType], '按业主确认的数量')
    }
  }
  const devices = draftDevices.map((d) => {
    const edited =
      d.editable &&
      Object.hasOwn(editMap, d.deviceType) &&
      Number.isSafeInteger(editMap[d.deviceType])
    const qty = edited ? Math.min(MAX_EDIT_QUANTITY, Math.max(0, editMap[d.deviceType])) : d.qty
    // 业主在详细需求里改过数量时，说明文字必须与显示的数量一致，不能继续说「默认几间」。
    return { ...d, qty, reason: edited ? `按你填写的数量（推荐 ${d.qty}）` : d.reason }
  })
  const selectable = devices.flatMap(({ deviceType, qty }) => {
    if (!qty || ['camera', 'motion-sensor'].includes(deviceType) || !platform) return []
    const sku = needSku(deviceType, input)
    return catalog.flatMap((p) => {
      const brand = typeof p.brand === 'object' && p.brand?.name.trim() ? p.brand : null
      const attributes = [p.name, p.sku, ...(p.tags ?? [])].join(' ')
      if (
        !brand ||
        !p.sku.trim() ||
        p.status !== 'active' ||
        (p.stock ?? 0) < qty ||
        !p.platforms?.includes(platform.catalog)
      )
        return []
      if (
        sku
          ? !sku.catalogTypes.includes(p.deviceType ?? '') || !sku.feature.test(attributes)
          : p.deviceType !== deviceType
      )
        return []
      if (deviceType === 'switch-2' && switchScreen.test(attributes)) return []
      if (deviceType === 'ambient-light-strip' && p.unit !== '米' && !/每米|按米/.test(attributes))
        return []
      const price = p.marketPrice && p.marketPrice > 0 ? p.marketPrice : 0
      return [{ ...p, brand, platforms: p.platforms, deviceType, image: p.image ?? null, price }]
    })
  })
  const { chosen } = autoSelectProducts(
    selectable,
    devices.map((device) => device.deviceType),
    {
      platform: platform?.project,
      tier: tier === 'light' ? 'economy' : expanded ? 'premium' : 'standard',
    },
  )
  const recommendations = new Map(
    chosen.map(({ deviceType, product }) => [
      deviceType,
      selectable.find((item) => item.id === product.id && item.deviceType === deviceType)!,
    ]),
  )
  const marketPriceByType: MarketPriceMap = { ...baseMarketPrices }
  for (const { deviceType } of devices) {
    const item = recommendations.get(deviceType)
    if (
      item ||
      needSku(deviceType, input) ||
      (platform && !['camera', 'motion-sensor'].includes(deviceType))
    ) {
      marketPriceByType[deviceType] = {
        name: deviceName(deviceType),
        price: item?.price || null,
        source: item?.priceSource ?? null,
      }
    }
  }
  const quantity = (type: string) => devices.find((d) => d.deviceType === type)?.qty ?? 0
  const pricing = computePricing({
    devices,
    marketPriceByType,
    area,
    profile: {
      curtainTrackMeters:
        Math.round(quantity('curtain-track') * 3 * QUANTITY_FACTORS.curtainTrackPerWindow * 10) /
        10,
      lightStripMeters: quantity('ambient-light-strip'),
      magneticTrackMeters: layeredArea / QUANTITY_FACTORS.magneticTrackDivisor,
    },
  })
  return {
    defaults,
    tier,
    pricing,
    devices: devices.map((d) => {
      const item = recommendations.get(d.deviceType)
      return {
        ...d,
        name: deviceName(d.deviceType),
        unit: d.deviceType === 'ambient-light-strip' ? '米' : '',
        recommendation: item
          ? {
              productId: String(item.id),
              brand: item.brand.name,
              name: item.name,
              sku: item.sku,
              hasTaobao: Boolean(item.hasTaobao),
            }
          : null,
      }
    }),
  }
}

export async function buildNeedResult(
  answers: Record<string, unknown>,
  req?: Partial<PayloadRequest>,
): Promise<NeedBuildResult> {
  const input = parseAnswers(answers)
  const {
    house,
    lighting,
    color,
    habit,
    sceneCards,
    scenes,
    camera,
    cameraConfirmed,
    sensors,
    lockRequested,
    projectPlatform,
    budgetBand,
  } = input
  const catalog = await readNeedCatalog(req)
  const baseMarketPrices = marketPriceByDeviceType(catalog)
  const area = house.area ?? estimateArea(house)
  const basic = estimateNeed(input, catalog, baseMarketPrices, area, input.tier, 'essential')
  const candidates = budgetBand
    ? [
        basic,
        estimateNeed(input, catalog, baseMarketPrices, area, 'full', 'balanced'),
        estimateNeed(input, catalog, baseMarketPrices, area, 'full', 'expanded'),
      ]
    : [basic]
  const cap = budgetBand?.max ?? Infinity
  // An unpriced optional upgrade cannot be judged against the budget.
  const fit = candidates.filter(
    ({ pricing }) => pricing.pendingPrice.length === 0 && pricing.totals.total <= cap,
  )
  const selected = fit.at(-1) ?? basic
  const { defaults, devices, pricing, tier } = selected
  const budget = budgetBand
    ? {
        label: budgetBand.label,
        min: budgetBand.min,
        max: budgetBand.max,
        message:
          pricing.totals.total > cap
            ? '已知费用超出预算，保留已选需求，请和顾问调整。'
            : pricing.pendingPrice.length
              ? '有设备待查价，暂无法确认是否符合预算。'
              : pricing.totals.total < budgetBand.min
                ? '当前方案低于预算区间，可按需加配。'
                : '已知费用符合预算区间。',
      }
    : null
  const preferences = [
    ...(input.ecosystem ? [`生态：${input.ecosystem.label}`] : []),
    `光色：${LIGHTING_COLORS.find(({ value }) => value === color)!.label}`,
    `交互：${HABITS.find(({ value }) => value === habit)!.label}`,
    ...(input.controls.voice === undefined
      ? []
      : [input.controls.voice ? '语音：需要语音控制' : '语音：暂不需要']),
    ...(input.controls.curtain === undefined
      ? []
      : [input.controls.curtain ? '窗帘：需要智能控制' : '窗帘：暂不需要']),
    ...(input.controls.hvac === 'none' ? ['暖通：暂不需要'] : []),
    ...(input.screenSwitch ? ['带屏开关'] : []),
    ...(input.centralScreen !== 'none'
      ? [PANEL_OPTIONS.centralScreen.find(({ value }) => value === input.centralScreen)!.label]
      : []),
    ...(scenes.length ? [`联动：${scenes.map(({ label }) => label).join('、')}`] : []),
  ]
  const requestedScenes = new Set(sceneCards)
  if (scenes.some(({ value }) => value === 'movie')) requestedScenes.add('av')
  if (scenes.some(({ value }) => value === 'guest')) requestedScenes.add('lock')
  if (scenes.some(({ value }) => value === 'eco' || value === 'sleep')) requestedScenes.add('hvac')
  const pendingScenes = SCENE_CARDS.flatMap(({ value, label }) => {
    if (!Object.hasOwn(SCENE_CONFIRMATION, value)) return []
    const key = value as keyof typeof SCENE_CONFIRMATION
    if (
      key === 'security'
        ? requestedScenes.has(key) && !cameraConfirmed
        : key === 'hvac'
          ? input.controls.hvac !== 'none' &&
            (requestedScenes.has(key) || Boolean(input.controls.hvac))
          : requestedScenes.has(key) || (key === 'lock' && lockRequested)
    ) {
      return [{ key, label, hint: SCENE_CONFIRMATION[key] }]
    }
    return []
  })
  return {
    platform: projectPlatform,
    structured: {
      house: { ...house, area, areaEstimated: house.area === null },
      lighting,
      tier,
      security: { camera, sensors },
      sceneCards,
      controlBasis: {
        curtain: devices.some((device) => device.deviceType === 'curtain-track' && device.qty > 0),
        voice: devices.some((device) => device.deviceType === 'smart-speaker' && device.qty > 0),
        hvac: input.controls.hvac ?? null,
      },
      preferences,
      budget,
      maxDeviceQuantity: MAX_EDIT_QUANTITY,
      rooms: defaults.rooms,
      devices,
      pendingScenes,
      hints: defaults.hints,
      estimate: {
        min: pricing.totals.total,
        max: pricing.totals.total,
        basis: 'market' as const,
      },
    },
    pricing: {
      ...pricing,
      // 待查价设备对外一律用中文类别名，落库与各接口共用同一口径（#242）。
      // 计价本身仍按 deviceType，这里只换展示名。
      pendingPrice: pricing.pendingPrice.map((item) => ({
        ...item,
        name: deviceName(item.deviceType),
      })),
    },
  }
}

/** 生成给销售看的项目备注（人类可读） */
// 销售备注给人工阅读，不能出现 rough / switch-2 这类内部代号。
const labelMap = (opts: readonly { value: string; label: string }[]): Record<string, string> =>
  Object.fromEntries(opts.map((o) => [o.value, o.label]))
const STAGE_LABEL = labelMap(STAGES)
const LIGHTING_LABEL = labelMap(LIGHTING_DESIGNS)
const TIER_LABEL = labelMap(TIERS)
const SCENE_LABEL = labelMap(SCENE_CARDS)
const HOUSE_LABEL: Record<string, string> = { flat: '平层', duplex: '复式', villa: '别墅' }

export function needSummary(result: NeedBuildResult) {
  const { structured, pricing } = result
  const { house } = structured
  const houseLabel = HOUSE_LABEL[house.type] ?? '平层'
  const stage = STAGE_LABEL[house.stage] ?? house.stage
  const lighting = LIGHTING_LABEL[structured.lighting] ?? structured.lighting
  const tier = TIER_LABEL[structured.tier] ?? structured.tier
  const scenes = structured.sceneCards.map((v) => SCENE_LABEL[v] ?? v)
  return [
    '【来自业主需求单 · 待销售接管】',
    `【业主需求单】${houseLabel} ${house.bedrooms}室${house.livingRooms}厅`,
    `面积：${house.area}㎡${house.areaEstimated ? '（估算，可改）' : ''}｜装修阶段：${stage}`,
    `灯光：${lighting}｜档次：${tier}`,
    ...structured.preferences,
    ...(structured.budget
      ? [`预算：${structured.budget.label}元。${structured.budget.message}`]
      : []),
    `场景：${scenes.join('、') || '未选'}`,
    `设备：${structured.devices
      .filter((d) => d.qty > 0)
      .map(
        (d) =>
          `${d.name}×${d.qty}${d.recommendation ? `（推荐 ${d.recommendation.brand} ${d.recommendation.sku}）` : '（待选型）'}`,
      )
      .join('、')}`,
    ...structured.pendingScenes.map((scene) => `${scene.label}待确认：${scene.hint}`),
    `估算：设备 ¥${pricing.totals.equipment} + 安装 ¥${pricing.totals.install} = ¥${pricing.totals.total}`,
    `不含：${pricing.exclusions.join('、')}`,
    ...(pricing.pendingPrice.length
      ? [`待查价：${pricing.pendingPrice.map((p) => p.name).join('、')}`]
      : []),
    ...(pricing.commissioning.confirmed ? [] : ['调试费待确认，未计入合计']),
  ].join('\n')
}
