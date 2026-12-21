import {
  buildFloorCallouts,
  createOverviewProductLookup,
  resolveOverviewPointProduct,
  type OverviewCatalogProductInput,
} from '@/app/(frontend)/(workspace)/projects/[id]/overview-callouts'
import type { OverviewFloorSheet } from '@/app/(frontend)/(workspace)/projects/[id]/overview-summary'
import type { PlanArea, PlanPoint } from '@/components/plan-figure'
import { REFERENCE_RESIDENCE_PLAN_ID } from '@/components/home-stage/stage-data'
import { VILLA_PLAN_ID } from '@/components/home-stage/villa-stage-data'
import { BUILTIN_DEMO_SHEETS } from '@/lib/builtin-demo-sheets'
import { deviceTypeOf } from '@/lib/device-types'
import {
  getCatalogCandidates,
  moduleKeyOfDeviceType,
  PLANNER_ECOSYSTEM_OPTIONS,
  PLANNER_MODULE_KEYS,
  type PlannerCatalogItem,
  type PlannerEcosystem,
  type PlannerModuleKey,
  type PlannerPoint,
  type PlannerQuoteLine,
  type PlannerQuoteSummary,
  type PlannerRoom,
} from '@/lib/owner-planner'

export type DemoHouseSlug = '110' | '180'
export type DemoBackPath = '/demo/110' | '/demo/180'

export function parseDemoHouseSlug(raw: unknown): DemoHouseSlug {
  return raw === '180' ? '180' : '110'
}

export function parseDemoEcosystem(raw: unknown): PlannerEcosystem {
  return raw === 'aqara' ? 'aqara' : 'mijia'
}

export function parseDemoEnabledCategories(
  raw: unknown,
  presentCategories?: readonly PlannerModuleKey[],
): PlannerModuleKey[] | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed === '') return []
  const allowed = new Set<PlannerModuleKey>(presentCategories ?? PLANNER_MODULE_KEYS)
  const out: PlannerModuleKey[] = []
  const seen = new Set<PlannerModuleKey>()
  for (const seg of trimmed.split(',')) {
    const key = seg.trim() as PlannerModuleKey
    if (!allowed.has(key) || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out
}

export function parseDemoOverrides(raw: unknown): Record<string, string> {
  if (typeof raw !== 'string' || !raw.trim()) return {}
  const out: Record<string, string> = {}
  for (const entry of raw.split(',')) {
    const sep = entry.indexOf(':')
    if (sep <= 0) continue
    const dt = entry.slice(0, sep).trim()
    const pid = entry.slice(sep + 1).trim()
    if (!dt || !pid || dt.length > 40 || pid.length > 64) continue
    out[dt] = pid
  }
  return out
}

export function buildDemoPrintHref(
  kind: 'quote' | 'proposal',
  opts: {
    house: DemoHouseSlug
    eco: PlannerEcosystem
    enabledCategories?: readonly PlannerModuleKey[]
    presentCategories?: readonly PlannerModuleKey[]
    overrides?: Readonly<Record<string, string>>
    mode?: 'owner' | 'integrator'
    from?: DemoBackPath
    embed?: boolean
  },
): string {
  const params = new URLSearchParams()
  params.set('house', opts.house)
  params.set('eco', opts.eco === 'aqara' ? 'aqara' : 'mijia')
  if (kind === 'quote') params.set('mode', opts.mode === 'integrator' ? 'integrator' : 'owner')
  if (
    opts.enabledCategories &&
    (!opts.presentCategories || opts.enabledCategories.length !== opts.presentCategories.length)
  ) {
    params.set('cats', opts.enabledCategories.join(','))
  }
  if (opts.overrides) {
    const pairs = Object.entries(opts.overrides)
      .filter(([dt, pid]) => dt.trim() && pid.trim())
      .map(([dt, pid]) => `${dt.trim()}:${pid.trim()}`)
    if (pairs.length > 0) params.set('overrides', pairs.join(','))
  }
  if (opts.from) params.set('from', opts.from)
  if (opts.embed) params.set('embed', '1')
  return `/demo/print/${kind}?${params.toString()}`
}

export function sanitizeDemoReturnPath(raw: unknown): { href: string; label: string } {
  if (raw === '/demo/110') return { href: '/demo/110', label: '返回 110㎡ 示例项目' }
  if (raw === '/demo/180') return { href: '/demo/180', label: '返回 180㎡ 示例项目' }
  if (raw === '/home') return { href: '/home', label: '返回首页' }
  if (raw === '/') return { href: '/', label: '返回 3D 演示' }
  return { href: '/', label: '返回首页' }
}

/** 解析示例项目详情页（/demo/110、/demo/180）的精确来源返回链接，支持 `/home` 与 `/`。 */
export function resolveDemoOverviewBack(
  slug: DemoHouseSlug,
  rawFrom: unknown,
): { href: string; label: string } {
  if (rawFrom === '/home') return { href: '/home', label: '返回首页' }
  if (rawFrom === '/') {
    return slug === '180'
      ? { href: `/?demo=${VILLA_PLAN_ID}`, label: '返回 180㎡ 独栋 3D' }
      : { href: '/', label: '返回 3D 演示' }
  }
  const spec = DEMO_PROJECT_SPECS[slug]
  return { href: spec.backHref, label: spec.backLabel }
}

/** 严格判定真实在售商品（Issue #805）：允许真实 `id + name + priceYuan > 0` 正价商品正常匹配，仅排除占位假名/待选型或非正价商品。 */
export function isValidDemoCatalogSelection(item: PlannerCatalogItem | null | undefined): boolean {
  if (!item) return false
  const id = typeof item.id === 'string' ? item.id.trim() : ''
  const name = typeof item.name === 'string' ? item.name.trim() : ''
  if (!id || !name || name === '待选型' || /^REF-/i.test(name)) return false
  if (typeof item.sku === 'string' && /^REF-/i.test(item.sku.trim())) return false
  return item.priceYuan != null && Number.isFinite(item.priceYuan) && item.priceYuan > 0
}

const DEMO_110_IMAGE = {
  url: '/brand/reference-floorplan-2d.jpg',
  width: 736,
  height: 981,
  // 与 twin-3d/src/demos/referenceResidence.ts 实测像素轮廓 100% 对齐
  west: 64,
  east: 679,
  north: 166,
  south: 775,
  maxMmX: 10695,
  maxMmY: 10595,
} as const

function mmToRx(mmX: number): number {
  const px =
    DEMO_110_IMAGE.west +
    (mmX / DEMO_110_IMAGE.maxMmX) * (DEMO_110_IMAGE.east - DEMO_110_IMAGE.west)
  return Math.round((px / DEMO_110_IMAGE.width) * 10000) / 10000
}

function mmToRy(mmY: number): number {
  const py =
    DEMO_110_IMAGE.north +
    (mmY / DEMO_110_IMAGE.maxMmY) * (DEMO_110_IMAGE.south - DEMO_110_IMAGE.north)
  return Math.round((py / DEMO_110_IMAGE.height) * 10000) / 10000
}

type RawDemoPoint = {
  id: string
  deviceType: string
  code: string
  rx: number
  ry: number
  roomId: string
  roomName: string
}

type RawDemoArea = {
  id: string
  name: string
  rx0: number
  ry0: number
  rx1: number
  ry1: number
}

type RawDemoFloor = {
  id: string
  name: string
  floorTag: string
  url: string
  width: number
  height: number
  areas: RawDemoArea[]
  points: RawDemoPoint[]
}

export type DemoProjectSpec = {
  slug: DemoHouseSlug
  planId: typeof REFERENCE_RESIDENCE_PLAN_ID | typeof VILLA_PLAN_ID
  title: string
  metaLine: string
  dimensionsLabel: string
  areaSqm: number
  backHref: string
  backLabel: string
  defaultEcosystem: PlannerEcosystem
  floors: RawDemoFloor[]
}

const DEMO_110_ROOMS: ReadonlyArray<{
  id: string
  name: string
  roomType: PlannerRoom['roomType']
  mm: [number, number, number, number]
}> = [
  { id: 'bedroom_2', name: '次卧', roomType: 'bedroom', mm: [120, 120, 3170, 3530] },
  { id: 'public_bath', name: '公卫', roomType: 'bath', mm: [3290, 120, 4690, 2590] },
  { id: 'master_bath', name: '主卫', roomType: 'bath', mm: [4810, 120, 6690, 2090] },
  { id: 'master_bedroom', name: '主卧', roomType: 'master', mm: [6810, 120, 10575, 3540] },
  { id: 'kitchen', name: '厨房', roomType: 'kitchen', mm: [120, 3650, 3230, 6690] },
  { id: 'dining_room', name: '餐厅', roomType: 'dining', mm: [3230, 2710, 6700, 7150] },
  { id: 'living_room', name: '客厅', roomType: 'living', mm: [6700, 3660, 10575, 7150] },
  { id: 'homemaking_cloak', name: '家政/鞋帽间', roomType: 'entry', mm: [120, 6810, 3490, 8330] },
  { id: 'entrance_art', name: '玄关', roomType: 'entry', mm: [3550, 7150, 6890, 9030] },
  { id: 'multifunction_room', name: '多功能房', roomType: 'study', mm: [7010, 7240, 10575, 10475] },
]

const DEMO_110_POINTS: RawDemoPoint[] = (
  [
    // 客厅
    ['living-dl1', 'downlight', 'L1', 7450, 4450, 'living_room', '客厅'],
    ['living-dl2', 'downlight', 'L2', 8850, 4450, 'living_room', '客厅'],
    ['living-dl3', 'downlight', 'L3', 7450, 6250, 'living_room', '客厅'],
    ['living-dl4', 'downlight', 'L4', 8850, 6250, 'living_room', '客厅'],
    ['living-strip', 'light-strip', 'L5', 8550, 5350, 'living_room', '客厅'],
    ['living-sw4', 'switch-4', 'K1', 6980, 6900, 'living_room', '客厅'],
    ['living-curtain', 'curtain-track', 'C1', 10220, 5400, 'living_room', '客厅'],
    ['living-sensor', 'motion-sensor', 'S1', 9450, 4850, 'living_room', '客厅'],
    ['living-router', 'ac-router', 'N1', 9900, 6650, 'living_room', '客厅'],
    // 餐厅（岛台）
    ['dining-dl1', 'downlight', 'L6', 4450, 4450, 'dining_room', '餐厅'],
    ['dining-dl2', 'downlight', 'L7', 5850, 4450, 'dining_room', '餐厅'],
    ['dining-strip', 'light-strip', 'L8', 5150, 5050, 'dining_room', '餐厅'],
    ['dining-panel', 'touch-panel', 'G1', 4200, 6250, 'dining_room', '餐厅'],
    ['dining-sw3', 'switch-3', 'K2', 4520, 6250, 'dining_room', '餐厅'],
    ['dining-ap', 'ap-node', 'N2', 5150, 3900, 'dining_room', '餐厅'],
    ['dining-hub', 'gateway', 'G2', 5950, 6250, 'dining_room', '餐厅'],
    // 主卧
    ['master-dl1', 'downlight', 'L9', 7650, 1250, 'master_bedroom', '主卧'],
    ['master-dl2', 'downlight', 'L10', 9650, 1250, 'master_bedroom', '主卧'],
    ['master-dl3', 'downlight', 'L11', 7650, 2750, 'master_bedroom', '主卧'],
    ['master-dl4', 'downlight', 'L12', 9650, 2750, 'master_bedroom', '主卧'],
    ['master-strip', 'light-strip', 'L13', 8680, 650, 'master_bedroom', '主卧'],
    ['master-sw3', 'switch-3', 'K3', 6450, 3420, 'master_bedroom', '主卧'],
    ['master-sw1', 'switch-1', 'K4', 7180, 620, 'master_bedroom', '主卧'],
    ['master-curtain', 'curtain-track', 'C2', 10220, 1850, 'master_bedroom', '主卧'],
    ['master-ap', 'ap-node', 'N3', 8950, 3220, 'master_bedroom', '主卧'],
    // 多功能房
    ['multi-dl1', 'downlight', 'L14', 8050, 8250, 'multifunction_room', '多功能房'],
    ['multi-dl2', 'downlight', 'L15', 9650, 9550, 'multifunction_room', '多功能房'],
    ['multi-strip', 'light-strip', 'L16', 8800, 7900, 'multifunction_room', '多功能房'],
    ['multi-sw3', 'switch-3', 'K5', 7180, 7850, 'multifunction_room', '多功能房'],
    ['multi-curtain', 'curtain-track', 'C3', 10220, 9120, 'multifunction_room', '多功能房'],
    ['multi-ap', 'ap-node', 'N4', 7850, 9750, 'multifunction_room', '多功能房'],
    // 次卧
    ['bed2-dl1', 'downlight', 'L17', 1150, 1250, 'bedroom_2', '次卧'],
    ['bed2-dl2', 'downlight', 'L18', 2450, 2350, 'bedroom_2', '次卧'],
    ['bed2-sw2', 'switch-2', 'K6', 2800, 3360, 'bedroom_2', '次卧'],
    ['bed2-sw1', 'switch-1', 'K7', 2320, 520, 'bedroom_2', '次卧'],
    ['bed2-curtain', 'curtain-track', 'C4', 360, 1750, 'bedroom_2', '次卧'],
    ['bed2-ap', 'ap-node', 'N5', 1450, 3150, 'bedroom_2', '次卧'],
    // 厨房
    ['kit-dl1', 'downlight', 'L19', 1150, 4650, 'kitchen', '厨房'],
    ['kit-dl2', 'downlight', 'L20', 2250, 5750, 'kitchen', '厨房'],
    ['kit-strip', 'light-strip', 'L21', 1650, 6250, 'kitchen', '厨房'],
    ['kit-sw2', 'switch-2', 'K8', 3000, 6500, 'kitchen', '厨房'],
    ['kit-leak', 'water-sensor', 'S2', 650, 4200, 'kitchen', '厨房'],
    ['kit-smoke', 'smoke-sensor', 'S3', 1750, 5050, 'kitchen', '厨房'],
    ['kit-ap', 'ap-node', 'N6', 2650, 4350, 'kitchen', '厨房'],
    // 玄关
    ['entry-lock', 'smart-lock', 'D1', 4250, 8900, 'entrance_art', '玄关'],
    ['entry-dl', 'downlight', 'L22', 5250, 8050, 'entrance_art', '玄关'],
    ['entry-sw4', 'switch-4', 'K9', 4950, 8680, 'entrance_art', '玄关'],
    ['entry-sensor', 'motion-sensor', 'S4', 5850, 7750, 'entrance_art', '玄关'],
    ['entry-ap', 'ap-node', 'N7', 6450, 8450, 'entrance_art', '玄关'],
    // 主卫 / 公卫 / 家政
    ['mbath-dl', 'downlight', 'L23', 5750, 1150, 'master_bath', '主卫'],
    ['mbath-sw1', 'switch-1', 'K10', 6250, 2000, 'master_bath', '主卫'],
    ['mbath-sensor', 'motion-sensor', 'S5', 5250, 750, 'master_bath', '主卫'],
    ['pbath-dl', 'downlight', 'L24', 3980, 1250, 'public_bath', '公卫'],
    ['pbath-sw2', 'switch-2', 'K11', 4150, 2480, 'public_bath', '公卫'],
    ['pbath-sensor', 'motion-sensor', 'S6', 3750, 1950, 'public_bath', '公卫'],
    ['home-dl', 'downlight', 'L25', 1650, 7450, 'homemaking_cloak', '家政/鞋帽间'],
    ['home-sw1', 'switch-1', 'K12', 2750, 7250, 'homemaking_cloak', '家政/鞋帽间'],
    ['home-leak', 'water-sensor', 'S7', 850, 7950, 'homemaking_cloak', '家政/鞋帽间'],
  ] as const
).map(([id, deviceType, code, mmX, mmY, roomId, roomName]) => ({
  id,
  deviceType,
  code,
  rx: mmToRx(mmX),
  ry: mmToRy(mmY),
  roomId,
  roomName,
}))

const DEMO_180_FLOORS: RawDemoFloor[] = BUILTIN_DEMO_SHEETS.map((sheet, idx) => ({
  id: sheet.id,
  name: sheet.name,
  floorTag: `${idx + 1}F`,
  url: sheet.url,
  width: 2400,
  height: 1600,
  areas: sheet.areas.map((a) => ({
    id: a.id,
    name: a.name,
    rx0: a.x0,
    ry0: a.y0,
    rx1: a.x1,
    ry1: a.y1,
  })),
  points: sheet.points.map((p) => {
    const roomName = p.room ?? '未分区'
    return {
      id: p.id,
      deviceType: p.type,
      code: p.code,
      rx: p.rx,
      ry: p.ry,
      roomId: sheet.areas.find((a) => a.name === roomName)?.id ?? roomName,
      roomName,
    }
  }),
}))

export const DEMO_PROJECT_SPECS: Record<DemoHouseSlug, DemoProjectSpec> = {
  '110': {
    slug: '110',
    planId: REFERENCE_RESIDENCE_PLAN_ID,
    title: '110㎡ 平层示例项目',
    metaLine: '10.7m × 10.6m · 改善三居 · 10 间功能区',
    dimensionsLabel: '10,695 × 10,595 mm',
    areaSqm: 113.4,
    backHref: '/',
    backLabel: '返回 110㎡ 首页',
    defaultEcosystem: 'mijia',
    floors: [
      {
        id: 'demo-110-1f',
        name: '110㎡ 平层 · 平面与智能点位图',
        floorTag: '1F',
        url: DEMO_110_IMAGE.url,
        width: DEMO_110_IMAGE.width,
        height: DEMO_110_IMAGE.height,
        areas: DEMO_110_ROOMS.map((r) => ({
          id: r.id,
          name: r.name,
          rx0: mmToRx(r.mm[0]),
          ry0: mmToRy(r.mm[1]),
          rx1: mmToRx(r.mm[2]),
          ry1: mmToRy(r.mm[3]),
        })),
        points: DEMO_110_POINTS,
      },
    ],
  },
  '180': {
    slug: '180',
    planId: VILLA_PLAN_ID,
    title: '180㎡ 独栋示例项目',
    metaLine: '三层独栋 · 含 1F / 2F / 3F 开关布置图',
    dimensionsLabel: '三层独栋 · 1F / 2F / 3F',
    areaSqm: 180,
    backHref: `/?demo=${VILLA_PLAN_ID}`,
    backLabel: '返回 180㎡ 独栋首页',
    defaultEcosystem: 'mijia',
    floors: DEMO_180_FLOORS,
  },
}

const SAFE_DEMO_IMAGE_PREFIXES = ['/api/media/file/', '/demo-plans/', '/brands/', '/ecosystem/']

/** 严控示例页图片 URL：只允许受控静态图或非私有 `/api/media/file/`，拦截 `mcp-floor-*` 与非法协议。 */
export function sanitizeDemoAssetUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (trimmed === DEMO_110_IMAGE.url) return trimmed
  if (/^\/api\/media\/file\/mcp-floor-/i.test(trimmed)) return null
  if (trimmed.includes('..') || /[\u0000-\u001f]/.test(trimmed)) return null
  if (SAFE_DEMO_IMAGE_PREFIXES.some((pre) => trimmed.startsWith(pre))) return trimmed
  return null
}

/** 仅允许公开白名单字段进入示例项目客户端（绝不含成本价、原始电商链接或口令）。 */
function toSafeCatalogInput(item: PlannerCatalogItem): OverviewCatalogProductInput {
  return {
    id: item.id,
    name: item.name,
    sku: item.sku,
    deviceType: item.deviceType,
    status: 'active',
    brandName: item.brand ?? null,
    imageUrl: sanitizeDemoAssetUrl(item.imageUrl ?? null),
    hasJdLink: Boolean(item.hasJdLink),
    hasTaobaoUrl: Boolean(item.hasTaobaoUrl),
    hasTaobaoTpwd: Boolean(item.hasTaobaoTpwd),
  }
}

export type DemoFloorSummary = {
  id: string
  floorTag: string
  name: string
  totalPoints: number
  visiblePoints: number
  roomSummaries: Array<{ name: string; count: number }>
}

export type DemoProjectComputedState = {
  spec: DemoProjectSpec
  floors: OverviewFloorSheet[]
  floorSummaries: DemoFloorSummary[]
  presentCategories: PlannerModuleKey[]
  enabledCategories: PlannerModuleKey[]
  countsByCategory: Record<PlannerModuleKey, number>
  quote: PlannerQuoteSummary
  totalRawPoints: number
  exportRooms: PlannerRoom[]
  exportPoints: PlannerPoint[]
}

/**
 * 纯函数计算示例项目状态：
 * 1. 严格匹配真实 `Products` 公开零售价（零假价格/假 SKU，绝不静默降级开关位数）；
 * 2. 无损类别过滤：取消勾选仅隐藏 2D 点位/外引线并实时重算报价与统计，不丢失任何底层点位。
 */
export function computeDemoProjectState(
  slug: DemoHouseSlug,
  catalog: readonly PlannerCatalogItem[],
  ecosystem: PlannerEcosystem,
  enabledCategories?: readonly PlannerModuleKey[],
  selectedOverrides: Readonly<Record<string, string>> = {},
): DemoProjectComputedState {
  const spec = DEMO_PROJECT_SPECS[slug]
  const countsByCategory: Record<PlannerModuleKey, number> = {
    lighting: 0,
    switch: 0,
    camera: 0,
    wifi: 0,
    curtain: 0,
    lock: 0,
    sensor: 0,
    gateway: 0,
  }

  let totalRawPoints = 0
  for (const floor of spec.floors) {
    for (const pt of floor.points) {
      countsByCategory[moduleKeyOfDeviceType(pt.deviceType)] += 1
      totalRawPoints += 1
    }
  }

  const presentCategories = PLANNER_MODULE_KEYS.filter((k) => countsByCategory[k] > 0)
  const activeCategories = enabledCategories
    ? enabledCategories.filter((k) => presentCategories.includes(k))
    : presentCategories
  const enabledSet = new Set(activeCategories)

  // 基于真实 Products 目录为每个设备类型确定性选出首选在售商品（优先尊重用户页内换品；严格经 getCatalogCandidates 优先正价，未命中诚实标「待选型」）
  const chosenByType = new Map<string, PlannerCatalogItem>()
  const uniqueTypes = new Set<string>()
  for (const floor of spec.floors) {
    for (const pt of floor.points) uniqueTypes.add(pt.deviceType)
  }
  for (const dt of uniqueTypes) {
    const candidates = getCatalogCandidates(dt, catalog, ecosystem)
    const overrideId = selectedOverrides[dt]
    const overrideMatch = overrideId
      ? candidates.find((c) => c.id === overrideId && isValidDemoCatalogSelection(c))
      : undefined
    const firstValid = overrideMatch ?? candidates.find((c) => isValidDemoCatalogSelection(c))
    if (firstValid) chosenByType.set(dt, firstValid)
  }

  const safeLookup = createOverviewProductLookup({
    catalog: catalog.map(toSafeCatalogInput),
    defaultProducts: Object.fromEntries(
      Array.from(chosenByType.entries()).map(([dt, prod]) => [dt, prod.id]),
    ),
    sanitizeImageUrl: sanitizeDemoAssetUrl,
  })

  const floors: OverviewFloorSheet[] = []
  const floorSummaries: DemoFloorSummary[] = []
  const grouped = new Map<
    string,
    { deviceType: string; moduleKey: PlannerModuleKey; rooms: Set<string>; quantity: number }
  >()
  const exportPoints: PlannerPoint[] = []
  const exportRooms: PlannerRoom[] = []

  const firstFloor = spec.floors[0]
  if (firstFloor) {
    for (const a of firstFloor.areas) {
      exportRooms.push({
        id: a.id,
        name: a.name,
        roomType: 'living',
        x: Math.round(a.rx0 * firstFloor.width),
        y: Math.round(a.ry0 * firstFloor.height),
        width: Math.max(40, Math.round((a.rx1 - a.rx0) * firstFloor.width)),
        height: Math.max(40, Math.round((a.ry1 - a.ry0) * firstFloor.height)),
      })
    }
  }

  for (const floor of spec.floors) {
    const resolvedAll = floor.points.map((pt) => ({
      raw: pt,
      moduleKey: moduleKeyOfDeviceType(pt.deviceType),
      product: resolveOverviewPointProduct({ deviceType: pt.deviceType }, safeLookup),
    }))
    const visible = resolvedAll.filter((entry) => enabledSet.has(entry.moduleKey))

    const roomCounts = new Map<string, number>()
    for (const entry of visible) {
      const { raw, moduleKey } = entry
      roomCounts.set(raw.roomName, (roomCounts.get(raw.roomName) ?? 0) + 1)
      const g = grouped.get(raw.deviceType)
      if (g) {
        g.quantity += 1
        g.rooms.add(raw.roomName)
      } else {
        grouped.set(raw.deviceType, {
          deviceType: raw.deviceType,
          moduleKey,
          rooms: new Set([raw.roomName]),
          quantity: 1,
        })
      }
      if (floor === firstFloor) {
        exportPoints.push({
          id: raw.id,
          code: raw.code,
          roomId: raw.roomId,
          roomName: raw.roomName,
          deviceType: raw.deviceType,
          label: deviceTypeOf(raw.deviceType)?.name ?? raw.deviceType,
          moduleKey,
          rx: raw.rx,
          ry: raw.ry,
        })
      }
    }

    const planPoints: PlanPoint[] = visible.map(({ raw, product }) => ({
      id: raw.id,
      deviceType: raw.deviceType,
      code: raw.code,
      rx: raw.rx,
      ry: raw.ry,
      image: product?.imageUrl ?? null,
    }))
    const planAreas: PlanArea[] = floor.areas.map((a) => ({
      id: a.id,
      name: a.name,
      x0: a.rx0 * floor.width,
      y0: a.ry0 * floor.height,
      x1: a.rx1 * floor.width,
      y1: a.ry1 * floor.height,
    }))

    floors.push({
      id: floor.id,
      name: floor.name,
      floorTag: floor.floorTag,
      url: floor.url,
      width: floor.width,
      height: floor.height,
      mmPerUnit: null,
      hasTwin3d: true,
      pointCount: planPoints.length,
      areaCount: planAreas.length,
      points: planPoints,
      areas: planAreas,
      callouts: buildFloorCallouts(
        visible.map(({ raw, product }) => ({
          id: raw.id,
          deviceType: raw.deviceType,
          rx: raw.rx,
          ry: raw.ry,
          product,
        })),
      ),
    })

    floorSummaries.push({
      id: floor.id,
      floorTag: floor.floorTag,
      name: floor.name,
      totalPoints: floor.points.length,
      visiblePoints: visible.length,
      roomSummaries: Array.from(roomCounts.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
    })
  }

  const lines: PlannerQuoteLine[] = []
  let totalDevices = 0
  let totalPriceYuan = 0
  let pendingLineCount = 0

  for (const [deviceType, entry] of grouped.entries()) {
    const candidates = getCatalogCandidates(deviceType, catalog, ecosystem)
    const chosen = chosenByType.get(deviceType) ?? null
    const typeLabel = deviceTypeOf(deviceType)?.name ?? deviceType
    totalDevices += entry.quantity

    if (!isValidDemoCatalogSelection(chosen)) {
      pendingLineCount += 1
      const missingGangNote =
        deviceType === 'switch-3'
          ? '待选型（暂无 3 键在售 SKU）'
          : deviceType === 'switch-4'
            ? '待选型（暂无 4 键在售 SKU）'
            : deviceType === 'switch-1'
              ? '待选型（暂无 1 键在售 SKU）'
              : '待选型（产品库暂未匹配）'
      lines.push({
        lineKey: deviceType,
        deviceType,
        deviceLabel: typeLabel,
        moduleKey: entry.moduleKey,
        roomSummary: Array.from(entry.rooms).slice(0, 4).join(' / '),
        quantity: entry.quantity,
        unit: chosen?.unit || '个',
        productId: null,
        productName: missingGangNote,
        sku: '待选型',
        brand: null,
        unitPriceYuan: null,
        subtotalYuan: null,
        pricePending: true,
        imageUrl: null,
        hasJdLink: false,
        hasTaobaoUrl: false,
        hasTaobaoTpwd: false,
        candidateCount: candidates.length,
      })
      continue
    }
    const valid = chosen!
    const unitPriceYuan = Math.round(valid.priceYuan)
    const subtotalYuan = unitPriceYuan * entry.quantity
    totalPriceYuan += subtotalYuan
    lines.push({
      lineKey: deviceType,
      deviceType,
      deviceLabel: typeLabel,
      moduleKey: entry.moduleKey,
      roomSummary: Array.from(entry.rooms).slice(0, 4).join(' / '),
      quantity: entry.quantity,
      unit: valid.unit || '个',
      productId: valid.id,
      productName: valid.name,
      sku: valid.sku?.trim() || '—',
      brand: valid.brand ?? null,
      unitPriceYuan,
      subtotalYuan,
      pricePending: false,
      imageUrl: sanitizeDemoAssetUrl(valid.imageUrl ?? null),
      hasJdLink: Boolean(valid.hasJdLink),
      hasTaobaoUrl: Boolean(valid.hasTaobaoUrl),
      hasTaobaoTpwd: Boolean(valid.hasTaobaoTpwd),
      candidateCount: candidates.length,
    })
  }

  // 按已定价优先、小计降序排列，便于用户第一眼看清主要预算构成
  lines.sort((a, b) => {
    const pricedDiff = Number(b.subtotalYuan !== null) - Number(a.subtotalYuan !== null)
    if (pricedDiff !== 0) return pricedDiff
    return (b.subtotalYuan ?? 0) - (a.subtotalYuan ?? 0) || b.quantity - a.quantity
  })

  const ecoLabel =
    PLANNER_ECOSYSTEM_OPTIONS.find((o) => o.key === ecosystem)?.label ?? '米家 / Xiaomi'

  return {
    spec,
    floors,
    floorSummaries,
    presentCategories,
    enabledCategories: activeCategories,
    countsByCategory,
    totalRawPoints,
    exportRooms,
    exportPoints,
    quote: {
      lines,
      totalPoints: totalDevices,
      totalDevices,
      totalPriceYuan,
      pendingLineCount,
      countsByModule: countsByCategory,
      lightingLabel: '无主灯方案',
      ecosystemLabel: ecoLabel,
    },
  }
}
