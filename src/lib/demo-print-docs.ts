import type { QuoteViewMode } from '@/components/home-stage/stage-data'
import { analyzeProject, roomKey } from '@/lib/area-analysis'
import { inferAreaType } from '@/lib/area-types'
import { APP_NAME, APP_TAGLINE } from '@/lib/brand'
import type { CatalogProduct, CompanyInfo } from '@/lib/cached-data'
import { rmbUpper } from '@/lib/contracts'
import type { DemoHouseSlug, DemoProjectComputedState } from '@/lib/demo-project-overview'
import {
  categoryOfType,
  DEVICE_CATEGORIES,
  deviceTypeOf,
  isDeviceType,
  pointCodePrefix,
} from '@/lib/device-types'
import {
  moduleKeyOfDeviceType,
  PLANNER_MODULE_LABELS,
  type PlannerEcosystem,
  type PlannerModuleKey,
  type PlannerQuoteLine,
} from '@/lib/owner-planner'
import type { AreaInfo, SheetInfo } from '@/lib/point-scene'
import type { DocPoint, ProjectDocsData, Room } from '@/lib/project-docs'
import type { ManagedScene } from '@/lib/scenes'

/**
 * 公开示例项目打印页与方案书单源构建器（Issue #801 r2）：
 * - 100% 由 `loadPublicDemoCatalog()` + `computeDemoProjectState()` 的真实在售产品库结果驱动；
 * - 彻底零硬编码假 SKU / 假单价 / 假总额（无 `proposal-catalog.ts`、`XLSX-CLEAN-*` 或 `MI-SWITCH-*`）；
 * - 完整支持 `110㎡`（单层 10 区）与 `180㎡`（单层双车位独栋 15 区）及 `enabledCategories` 无损勾选同步。
 */

export const DEMO_PRINT_HOUSES: ReadonlyArray<{ value: DemoHouseSlug; label: string }> = [
  { value: '110', label: '110㎡ 平层' },
  { value: '180', label: '180㎡ 独栋' },
]

export const DEMO_PRINT_ECOSYSTEMS: ReadonlyArray<{
  value: PlannerEcosystem
  label: string
  platform: '米家' | 'Aqara Home'
}> = [
  { value: 'mijia', label: '米家实战版', platform: '米家' },
  { value: 'aqara', label: 'Aqara 旗舰版', platform: 'Aqara Home' },
]

export function demoQuoteNumber(house: DemoHouseSlug, eco: PlannerEcosystem): string {
  const ecoCode = eco === 'aqara' ? 'AQ' : 'MJ'
  return `FMKJ-Q-DEMO-${house}-${ecoCode}`
}

export const DEMO_DOC_COMPANY: CompanyInfo = {
  name: APP_NAME,
  slogan: APP_TAGLINE,
  phone: null,
  email: null,
  address: null,
  qrCaption: null,
  quoteNotes: null,
  contractTerms: null,
  printProductImages: false,
  documentDefaults: {},
  disabledPlugins: [],
  logo: { url: '/brand/fmkj-logo.svg', alt: APP_NAME, width: 96, height: 96 },
  qrCode: null,
}

const COMPILED_AT = '2026-12-21T00:00:00+08:00'
export const DEMO_COMPILED_DATE = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'long',
  timeZone: 'Asia/Shanghai',
}).format(new Date(COMPILED_AT))

/** 纯施工工艺标准说明（不含任何虚构价格或假 SKU） */
export const DEMO_CONSTRUCTION_STANDARDS = [
  {
    trade: '强电电工',
    title: '86 底盒零火线与加深预埋',
    hardSpecs: [
      '全部智能开关位与中控屏位预留「零线 + 火线」（零火布线）',
      '统一采用深度 ≥ 50mm 加深 86 底盒，便于隐藏继电器与理线散热',
    ],
    pitfallNote: '油漆腻子前使用盒盖保护底盒，避免水泥灰影响面板贴合。',
  },
  {
    trade: '木工 + 电工',
    title: '电动窗帘盒净宽与 220V 供电位',
    hardSpecs: [
      '单轨窗帘盒净宽 ≥ 150mm，双轨布+纱净宽 ≥ 220mm，净深 ≥ 180mm',
      '盒内侧端预留独立 220V 三孔暗装插座（距端头 150mm 内）',
    ],
    pitfallNote: '窗帘插座严禁与照明开关串联，避免关灯导致窗帘断电。',
  },
  {
    trade: '木工吊顶',
    title: '无主灯开孔与调光驱动检修口',
    hardSpecs: [
      '筒射灯按对应型号实测开孔预留，吊顶净空 ≥ 120mm',
      '低压灯带驱动电源集中放置于回风口或 300×300mm 检修口内',
    ],
    pitfallNote: '严禁将驱动电源直接封死在石膏板吊顶内。',
  },
  {
    trade: '弱电布线',
    title: '弱电箱扩容与六类网线 AP 预埋',
    hardSpecs: [
      '弱电箱净空建议 ≥ 400×300×120mm，预留 220V 插座与散热孔',
      '弱电箱直放六类（Cat6）网线至各吸顶 / 面板 AP 位置',
    ],
    pitfallNote: '吸顶 AP 走 PoE 单线供电，吊顶位预留网线余量即可。',
  },
] as const

const DEMO_AUTOMATION_SCENES = [
  {
    id: 'scene-welcome',
    name: '归家欢迎',
    summary: '入户门锁开启后联动玄关与客餐厅迎宾照明、窗帘展开。',
    tagline: '高频日常',
    steps: ['门锁解锁并撤防', '玄关与客餐厅柔和亮灯', '客厅窗帘展开至舒适采光位'],
  },
  {
    id: 'scene-cinema',
    name: '家庭影院',
    summary: '一键调暗主照明、闭合电动窗帘并保留柔和氛围灯带。',
    tagline: '影音氛围',
    steps: ['主射灯渐暗关闭', '保留电视背景低位灯带', '电动窗帘静音合拢'],
  },
  {
    id: 'scene-night',
    name: '柔和起夜',
    summary: '夜间人体存在感应触发低亮度起夜微光，离场后自动缓灭。',
    tagline: '无感呵护',
    steps: ['保持顶灯关闭防刺眼', '低位氛围光柔和亮起', '无人后平滑缓灭'],
  },
  {
    id: 'scene-away',
    name: '离家布防',
    summary: '玄关一键熄灯、合拢窗帘并开启全屋安防警戒状态。',
    tagline: '安全节能',
    steps: ['全屋照明一键熄灭', '电动窗帘闭合节能', '入户门锁落锁布防'],
  },
] as const

export type DemoQuoteDocRow = {
  key: string
  name: string
  brand: string
  model: string
  spec: string
  quantity: number
  unit: string
  placement?: string
  pricePending: boolean
  unitPrice: number | null
  subtotal: number | null
}

export type DemoQuoteDoc = {
  house: DemoHouseSlug
  number: string
  date: string
  project: { name: string; areaSqm: number; dimensions: string }
  ecosystem: string
  ecosystemValue: PlannerEcosystem
  mode: QuoteViewMode
  floorCount: number
  roomCount: number
  totalPoints: number
  pendingLineCount: number
  items: DemoQuoteDocRow[]
  systems: Array<{
    name: string
    moduleKey: PlannerModuleKey
    rows: DemoQuoteDocRow[]
    subtotal: number | null
  }>
  floors: Array<{
    id: string
    name: string
    floorTag: string
    visiblePoints: number
    totalPoints: number
    rooms: Array<{
      name: string
      pointCount: number
      rows: DemoQuoteDocRow[]
      subtotal: number | null
    }>
  }>
  hardware: number | null
  total: number | null
  upperTotal: string | null
}

function toDocRow(
  line: PlannerQuoteLine,
  quantity: number,
  owner: boolean,
  placement?: string,
): DemoQuoteDocRow {
  const unitPrice =
    owner && !line.pricePending && line.unitPriceYuan !== null ? line.unitPriceYuan : null
  return {
    key: placement ? `${line.lineKey}:${placement}` : line.lineKey,
    name: line.deviceLabel,
    brand: line.brand ?? '待定',
    model: line.pricePending ? '待选型' : line.sku,
    spec: line.pricePending ? line.productName : line.productName,
    quantity,
    unit: line.unit,
    placement,
    pricePending: line.pricePending,
    unitPrice,
    subtotal: unitPrice !== null ? unitPrice * quantity : null,
  }
}

export function buildDemoQuoteDocsFromState(
  state: DemoProjectComputedState,
  mode: QuoteViewMode,
): DemoQuoteDoc {
  const owner = mode === 'owner'
  const eco: PlannerEcosystem = state.quote.ecosystemLabel.includes('Aqara') ? 'aqara' : 'mijia'
  const lineByType = new Map(state.quote.lines.map((l) => [l.deviceType, l]))
  const items = state.quote.lines.map((line) => toDocRow(line, line.quantity, owner))

  // 按模块系统分组（严格同源）
  const systemsMap = new Map<PlannerModuleKey, PlannerQuoteLine[]>()
  for (const line of state.quote.lines) {
    const arr = systemsMap.get(line.moduleKey) ?? []
    arr.push(line)
    systemsMap.set(line.moduleKey, arr)
  }
  const systems = Array.from(systemsMap.entries()).map(([moduleKey, lines]) => {
    const rows = lines.map((l) => toDocRow(l, l.quantity, owner))
    const pricedSum = rows.reduce((sum, r) => sum + (r.subtotal ?? 0), 0)
    const hasPriced = rows.some((r) => r.subtotal !== null)
    return {
      name: PLANNER_MODULE_LABELS[moduleKey],
      moduleKey,
      rows,
      subtotal: owner && hasPriced ? pricedSum : null,
    }
  })

  // 按真实楼层与房间统计设备（110㎡ 单层 10 区，180㎡ 单层双车位独栋 15 区）
  const floors = state.floors.map((floor, idx) => {
    const summary = state.floorSummaries[idx]
    const rawFloor = state.spec.floors[idx]
    const enabledSet = new Set(state.enabledCategories)
    const byRoomType = new Map<string, Map<string, number>>()
    for (const pt of rawFloor?.points ?? []) {
      if (!enabledSet.has(moduleKeyOfDeviceType(pt.deviceType))) continue
      const roomMap = byRoomType.get(pt.roomName) ?? new Map<string, number>()
      roomMap.set(pt.deviceType, (roomMap.get(pt.deviceType) ?? 0) + 1)
      byRoomType.set(pt.roomName, roomMap)
    }

    const rooms = Array.from(byRoomType.entries()).map(([roomName, typeCounts]) => {
      const rows: DemoQuoteDocRow[] = []
      let pointCount = 0
      for (const [deviceType, qty] of typeCounts.entries()) {
        pointCount += qty
        const line = lineByType.get(deviceType)
        if (!line) continue
        rows.push(toDocRow(line, qty, owner, `${floor.floorTag} · ${roomName}`))
      }
      const hasPriced = rows.some((r) => r.subtotal !== null)
      const subtotal =
        owner && hasPriced ? rows.reduce((sum, r) => sum + (r.subtotal ?? 0), 0) : null
      return { name: roomName, pointCount, rows, subtotal }
    })

    return {
      id: floor.id,
      name: floor.name,
      floorTag: floor.floorTag,
      visiblePoints: summary?.visiblePoints ?? floor.pointCount,
      totalPoints: summary?.totalPoints ?? floor.pointCount,
      rooms,
    }
  })

  const hasAnyPriced = state.quote.totalPriceYuan > 0
  const pricedTotal = owner && hasAnyPriced ? state.quote.totalPriceYuan : null

  return {
    house: state.spec.slug,
    number: demoQuoteNumber(state.spec.slug, eco),
    date: DEMO_COMPILED_DATE,
    project: {
      name: state.spec.title,
      areaSqm: state.spec.areaSqm,
      dimensions: state.spec.dimensionsLabel,
    },
    ecosystem: state.quote.ecosystemLabel,
    ecosystemValue: eco,
    mode,
    floorCount: state.floors.length,
    roomCount: floors.reduce((sum, f) => sum + f.rooms.length, 0),
    totalPoints: state.quote.totalDevices,
    pendingLineCount: state.quote.pendingLineCount,
    items,
    systems,
    floors,
    hardware: pricedTotal,
    total: pricedTotal,
    upperTotal: pricedTotal !== null ? rmbUpper(pricedTotal) : null,
  }
}

export function buildDemoProposalDocsDataFromState(
  state: DemoProjectComputedState,
): ProjectDocsData {
  const eco: PlannerEcosystem = state.quote.ecosystemLabel.includes('Aqara') ? 'aqara' : 'mijia'
  const platform = DEMO_PRINT_ECOSYSTEMS.find((e) => e.value === eco)?.platform ?? '米家'
  const number = demoQuoteNumber(state.spec.slug, eco)
  const productById = new Map<string, CatalogProduct>()
  const lineByType = new Map(state.quote.lines.map((l) => [l.deviceType, l]))
  const enabledSet = new Set(state.enabledCategories)

  const sheets: SheetInfo[] = state.floors.map((f, index) => ({
    id: f.id,
    elementId: f.id,
    index,
    name: f.name,
    x: 0,
    y: 0,
    width: f.width,
    height: f.height,
    fileId: null,
    url: f.url,
    missing: false,
    // 110㎡ 底图已印有清晰中英文房名，避免重复叠加 SVG 房名压墙；180㎡ 仅标数字编号 1..15，保留安全锚点房名
    hasStandardizedBackdrop: state.spec.slug === '110',
  }))

  const areas: AreaInfo[] = []
  const points: DocPoint[] = []
  const codesByPrefix = new Map<string, number>()

  for (const line of state.quote.lines) {
    const productKey = line.productId ?? `pending:${line.deviceType}`
    const unitPrice = !line.pricePending && line.unitPriceYuan !== null ? line.unitPriceYuan : 0
    const product: CatalogProduct = {
      id: productKey,
      name: line.pricePending ? `${line.deviceLabel}（待选型）` : line.productName,
      sku: line.pricePending ? '待选型' : line.sku,
      price: unitPrice,
      unit: line.unit,
      stock: null,
      description: line.pricePending ? line.productName : line.deviceLabel,
      platforms: [platform],
      status: 'active',
      deviceType: line.deviceType,
      tags: [],
      updatedAt: COMPILED_AT,
      hasJdLink: !line.pricePending && Boolean(line.productId && line.hasJdLink),
      hasTaobaoUrl: !line.pricePending && Boolean(line.productId && line.hasTaobaoUrl),
      hasTaobao: !line.pricePending && Boolean(line.productId && line.hasTaobaoTpwd),
      brand: line.brand ? { id: line.brand, name: line.brand, slug: line.brand, logo: null } : null,
      category: null,
      image: line.imageUrl
        ? { id: `img-${productKey}`, url: line.imageUrl, alt: line.productName }
        : null,
    }
    productById.set(product.id, product)
  }

  for (let i = 0; i < state.floors.length; i++) {
    const floor = state.floors[i]!
    const rawFloor = state.spec.floors[i]!
    for (const area of rawFloor.areas) {
      areas.push({
        id: `${floor.id}:${area.id}`,
        name: area.name,
        areaType: inferAreaType(area.name),
        sheetId: floor.id,
        x: area.rx0 * floor.width,
        y: area.ry0 * floor.height,
        width: (area.rx1 - area.rx0) * floor.width,
        height: (area.ry1 - area.ry0) * floor.height,
        poly: null,
      })
    }
    for (const pt of rawFloor.points) {
      if (!enabledSet.has(moduleKeyOfDeviceType(pt.deviceType))) continue
      const line = lineByType.get(pt.deviceType)
      const productKey = line?.productId ?? `pending:${pt.deviceType}`
      const prefix = pointCodePrefix(pt.deviceType)
      const next = (codesByPrefix.get(prefix) ?? 0) + 1
      codesByPrefix.set(prefix, next)
      points.push({
        id: pt.id,
        code: pt.code || `${prefix}${String(next).padStart(2, '0')}`,
        productId: productKey,
        deviceType: pt.deviceType,
        source: 'point',
        areaId: `${floor.id}:${pt.roomId}`,
        sheetId: floor.id,
        cx: pt.rx * floor.width,
        cy: pt.ry * floor.height,
        rx: pt.rx,
        ry: pt.ry,
      })
    }
  }

  const analysis = analyzeProject(areas, points, sheets)
  const products = state.quote.lines.map((line) => {
    const productKey = line.productId ?? `pending:${line.deviceType}`
    const product = productById.get(productKey)!
    return {
      product,
      deviceType: line.deviceType,
      count: line.quantity,
      subtotal: !line.pricePending && line.subtotalYuan !== null ? line.subtotalYuan : 0,
      rooms: line.roomSummary ? line.roomSummary.split(' / ') : [],
    }
  })

  const sceneLibrary: ManagedScene[] = DEMO_AUTOMATION_SCENES.map((s) => ({
    id: s.id,
    name: s.name,
    summary: s.summary,
    headline: null,
    subtitle: null,
    tagline: s.tagline,
    steps: [...s.steps],
    image: null,
    scope: 'room',
    chapter: 'arrive',
    roomTypes: [],
    requiredDevices: [],
    anyDevices: [],
  }))

  const areaSheetIdById = new Map(areas.map((a) => [a.id, a.sheetId]))
  const rooms: Room[] = analysis.areas.map((area) => {
    const floorSheetId = areaSheetIdById.get(area.areaId) ?? null
    const floor = state.floors.find((f) => f.id === floorSheetId)
    const roomPoints = points.filter((p) => p.areaId === area.areaId)
    const byType = new Map<string, number>()
    for (const pt of roomPoints) {
      byType.set(pt.deviceType, (byType.get(pt.deviceType) ?? 0) + 1)
    }
    const lines = Array.from(byType.entries()).map(([deviceType, count]) => {
      const line = lineByType.get(deviceType)
      const productKey = line?.productId ?? `pending:${deviceType}`
      const product = productById.get(productKey) ?? null
      const unitPrice =
        line && !line.pricePending && line.unitPriceYuan !== null ? line.unitPriceYuan : 0
      const subtotal = unitPrice * count
      return {
        deviceType,
        typeName: deviceTypeOf(deviceType)?.name ?? deviceType,
        product,
        count,
        unitPrice,
        subtotal,
        codes: roomPoints.filter((p) => p.deviceType === deviceType).map((p) => p.code),
      }
    })
    return {
      ...area,
      floorName: floor?.floorTag ?? '全屋',
      displayName: area.name,
      sheets: floor ? [floor.name] : [],
      points: roomPoints,
      lines,
      subtotal: lines.reduce((sum, l) => sum + l.subtotal, 0),
      scenes: [],
      warnings: [],
    }
  })

  const hardware = state.quote.totalPriceYuan
  const dates = { createdAt: COMPILED_AT, updatedAt: COMPILED_AT }
  const pendingCount = points.filter((p) => {
    const l = lineByType.get(p.deviceType)
    return !l || l.pricePending
  }).length
  type QuoteDeviceType = NonNullable<
    NonNullable<ProjectDocsData['quote']>['items']
  >[number]['deviceType']

  return {
    project: {
      ...dates,
      id: `demo-${state.spec.slug}`,
      name: state.spec.title,
      customerName: '示例项目',
      platform,
      status: 'active',
    },
    owner: null,
    company: DEMO_DOC_COMPANY,
    sceneLibrary,
    sceneSource: 'builtin',
    sheets,
    areas,
    points,
    rooms,
    floors: state.floors.map((f, idx) => ({
      sheetId: f.id,
      sheetName: f.name,
      floorName: f.floorTag,
      roomCount: state.spec.floors[idx]?.areas.length ?? 0,
      pointCount: f.pointCount,
      subtotal: rooms
        .filter((r) => areaSheetIdById.get(r.areaId) === f.id)
        .reduce((sum, r) => sum + r.subtotal, 0),
    })),
    roomKey,
    analysis: {
      ...analysis,
      warnings: [
        state.quote.pendingLineCount > 0
          ? `当前含 ${state.quote.pendingLineCount} 类设备待选型（实时产品库暂未匹配正价 SKU），安装位置及布线须在现场复核。`
          : '本方案设备单价实时取自当前在售产品库公开零售价，安装位置及布线须在现场复核。',
        ...analysis.warnings,
      ],
    },
    products,
    productById,
    categories: DEVICE_CATEGORIES.map((category) => ({
      ...category,
      count: points.filter((p) => categoryOfType(p.deviceType)?.slug === category.slug).length,
      amount: products
        .filter((row) => categoryOfType(row.deviceType)?.slug === category.slug)
        .reduce((sum, row) => sum + row.subtotal, 0),
    })).filter(({ count }) => count > 0),
    total: hardware,
    pending: pendingCount,
    quote: {
      ...dates,
      id: number,
      project: `demo-${state.spec.slug}`,
      title: `${state.spec.title} · ${number}`,
      status: 'draft' as const,
      items: state.quote.lines.map((l) => ({
        product: l.productId ?? `pending:${l.deviceType}`,
        name: l.pricePending ? `${l.deviceLabel}（待选型）` : l.productName,
        sku: l.pricePending ? '待选型' : l.sku,
        unit: l.unit,
        deviceType: (isDeviceType(l.deviceType) ? l.deviceType : 'other') as QuoteDeviceType,
        price: l.pricePending ? 0 : (l.unitPriceYuan ?? 0),
        quantity: l.quantity,
      })),
      fees: [],
      productTotal: hardware,
      feeTotal: 0,
      total: hardware,
    },
    quotes: [],
    contract: {
      ...dates,
      id: `${number}-draft`,
      number,
      status: 'draft',
      project: `demo-${state.spec.slug}`,
      quote: number,
      amount: hardware,
      payments: [],
    },
    projectList: [],
    scope: 'all',
    finalQuoteId: null,
    finalQuoteSource: null,
    proposalTemplate: null,
  }
}
