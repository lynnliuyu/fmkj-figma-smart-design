/**
 * 业主 5 步一站式全屋智能规划共享纯函数引擎（Issue #790）：
 * - 零 React / DOM / Node / Payload 依赖，网页端与后续 Stage 2 微信小程序可直接 100% 同口径共用；
 * - 切换「无主灯 ↔ 有主灯」、开关「安防监控」「全屋 Wi-Fi」「电动窗帘」「智能门锁」「传感安防」时，
 *   确定性重算 2D 点位列表、分层数量、分品类明细报价与总价；
 * - 支持行内任意设备「更换同品类商品」覆盖并即时刷新单价、小计与总价。
 */

export type LightingMode = 'no_main_light' | 'main_light'
export type PlannerEcosystem = 'mijia' | 'aqara' | 'apple' | 'harmony'
export type PlannerModuleKey =
  | 'lighting'
  | 'switch'
  | 'camera'
  | 'wifi'
  | 'curtain'
  | 'lock'
  | 'sensor'
  | 'gateway'

export type PlannerModules = {
  lightingMode: LightingMode
  securityCamera: boolean
  wholeHomeWifi: boolean
  electricCurtain: boolean
  smartLock: boolean
  sensors: boolean
  ecosystem: PlannerEcosystem
}

export const DEFAULT_PLANNER_MODULES: PlannerModules = {
  lightingMode: 'no_main_light',
  securityCamera: true,
  wholeHomeWifi: true,
  electricCurtain: true,
  smartLock: true,
  sensors: true,
  ecosystem: 'mijia',
}

export const LIGHTING_MODE_OPTIONS: ReadonlyArray<{
  key: LightingMode
  label: string
  subtitle: string
}> = [
  {
    key: 'no_main_light',
    label: '无主灯方案',
    subtitle: '射灯 + 磁吸轨道 + 氛围灯带，层次更高级',
  },
  {
    key: 'main_light',
    label: '有主灯方案',
    subtitle: '智能吸顶主灯 + 基础辅光，高性价比好维护',
  },
]

export const PLANNER_ECOSYSTEM_OPTIONS: ReadonlyArray<{
  key: PlannerEcosystem
  label: string
  platformName: string
}> = [
  { key: 'mijia', label: '米家 / Xiaomi', platformName: '米家' },
  { key: 'aqara', label: 'Aqara 绿米', platformName: 'Aqara Home' },
  { key: 'apple', label: 'Apple Home', platformName: 'Apple Home' },
  { key: 'harmony', label: '华为鸿蒙', platformName: '华为鸿蒙智家' },
]

export const PLANNER_MODULE_COLORS: Record<PlannerModuleKey, string> = {
  lighting: '#D97706',
  switch: '#0071E3',
  camera: '#EF4444',
  wifi: '#0D9488',
  curtain: '#10B981',
  lock: '#18181B',
  sensor: '#8B5CF6',
  gateway: '#0284C7',
}

export const PLANNER_MODULE_LABELS: Record<PlannerModuleKey, string> = {
  lighting: '照明灯光',
  switch: '智能开关',
  camera: '安防监控',
  wifi: '全屋 Wi-Fi',
  curtain: '电动窗帘',
  lock: '智能门锁',
  sensor: '传感安防',
  gateway: '中枢网关',
}

export type PlannerRoom = {
  id: string
  name: string
  roomType: 'entry' | 'living' | 'dining' | 'master' | 'bedroom' | 'study' | 'kitchen' | 'bath'
  /** 画布坐标（默认 1000 × 680 规范坐标系） */
  x: number
  y: number
  width: number
  height: number
}

export const SAMPLE_PLAN_SIZE = { width: 1000, height: 680, areaSqm: 118 } as const

/** 内置示例户型（118㎡ 三居两厅），方便未准备图纸的业主一键零门槛体验 5 步全流程。 */
export const SAMPLE_FLOORPLAN_ROOMS: readonly PlannerRoom[] = [
  { id: 'r-entry', name: '玄关', roomType: 'entry', x: 60, y: 60, width: 170, height: 150 },
  { id: 'r-living', name: '客厅', roomType: 'living', x: 240, y: 60, width: 390, height: 300 },
  { id: 'r-dining', name: '餐厅', roomType: 'dining', x: 640, y: 60, width: 300, height: 220 },
  { id: 'r-kitchen', name: '厨房', roomType: 'kitchen', x: 640, y: 290, width: 300, height: 150 },
  { id: 'r-study', name: '书房', roomType: 'study', x: 60, y: 220, width: 170, height: 220 },
  { id: 'r-master', name: '主卧', roomType: 'master', x: 60, y: 450, width: 340, height: 180 },
  { id: 'r-bath', name: '主卫', roomType: 'bath', x: 410, y: 450, width: 160, height: 180 },
  { id: 'r-bed2', name: '次卧', roomType: 'bedroom', x: 580, y: 450, width: 360, height: 180 },
]

export type PlannerPoint = {
  id: string
  code: string
  roomId: string
  roomName: string
  deviceType: string
  label: string
  moduleKey: PlannerModuleKey
  /** 归一化 0–1 坐标 */
  rx: number
  ry: number
}

export type PlannerCatalogItem = {
  id: string
  name: string
  sku: string
  deviceType: string
  priceYuan: number
  unit: string
  brand?: string | null
  imageUrl?: string | null
  hasJdLink?: boolean
  hasTaobaoUrl?: boolean
  hasTaobaoTpwd?: boolean
}

export type PlannerQuoteLine = {
  lineKey: string
  deviceType: string
  deviceLabel: string
  moduleKey: PlannerModuleKey
  roomSummary: string
  quantity: number
  unit: string
  productId: string
  productName: string
  sku: string
  brand: string | null
  unitPriceYuan: number
  subtotalYuan: number
  imageUrl: string | null
  hasJdLink: boolean
  hasTaobaoUrl: boolean
  hasTaobaoTpwd: boolean
  /** 是否存在真实库商品可点击「更换商品」挑选替代型号 */
  candidateCount: number
}

export type PlannerQuoteSummary = {
  lines: PlannerQuoteLine[]
  totalPoints: number
  totalDevices: number
  totalPriceYuan: number
  countsByModule: Record<PlannerModuleKey, number>
  lightingLabel: string
  ecosystemLabel: string
}

const DEVICE_LABELS: Record<string, string> = {
  spotlight: '防眩射灯',
  downlight: '智能筒灯',
  'track-light': '磁吸轨道灯',
  'light-strip': '线性氛围灯带',
  'ceiling-light': '智能吸顶主灯',
  'switch-3': '三键智能开关',
  'switch-2': '双键智能开关',
  camera: '智能安防摄像头',
  'ap-panel': '全屋 Wi-Fi 6 AP 面板',
  'mesh-router': '全屋主路由网关',
  'curtain-motor': '静音电动窗帘套装',
  'smart-lock': '全自动智能门锁',
  'presence-sensor': '毫米波人体存在传感器',
  'water-sensor': '水浸报警传感器',
  'smoke-sensor': '烟雾报警器',
  gateway: '多模中枢网关',
}

/** 内置参考兜底 SKU（仅在当前品类暂无已定价库商品时参与估算显示，绝不伪造电商链接）。 */
const FALLBACK_CATALOG_BY_TYPE: Record<string, PlannerCatalogItem> = {
  spotlight: {
    id: 'ref-spotlight',
    name: '智能防眩射灯 7W（色温可调）',
    sku: 'REF-SPOT-7W',
    deviceType: 'spotlight',
    priceYuan: 129,
    unit: '盏',
    brand: '参考选型',
  },
  downlight: {
    id: 'ref-downlight',
    name: '智能柔光筒灯 9W（色温可调）',
    sku: 'REF-DOWN-9W',
    deviceType: 'downlight',
    priceYuan: 99,
    unit: '盏',
    brand: '参考选型',
  },
  'track-light': {
    id: 'ref-track-light',
    name: '磁吸轨道灯套装（含 2m 轨道）',
    sku: 'REF-TRACK-2M',
    deviceType: 'track-light',
    priceYuan: 699,
    unit: '套',
    brand: '参考选型',
  },
  'light-strip': {
    id: 'ref-light-strip',
    name: 'COB 无频闪线性灯带（5m 含驱动）',
    sku: 'REF-STRIP-5M',
    deviceType: 'light-strip',
    priceYuan: 269,
    unit: '条',
    brand: '参考选型',
  },
  'ceiling-light': {
    id: 'ref-ceiling-light',
    name: '智能全光谱吸顶主灯（调光调色）',
    sku: 'REF-CEIL-48W',
    deviceType: 'ceiling-light',
    priceYuan: 599,
    unit: '盏',
    brand: '参考选型',
  },
  'switch-3': {
    id: 'ref-switch-3',
    name: '零火版三键智能开关面板',
    sku: 'REF-SW3',
    deviceType: 'switch-3',
    priceYuan: 169,
    unit: '个',
    brand: '参考选型',
  },
  'switch-2': {
    id: 'ref-switch-2',
    name: '零火版双键智能开关面板',
    sku: 'REF-SW2',
    deviceType: 'switch-2',
    priceYuan: 149,
    unit: '个',
    brand: '参考选型',
  },
  camera: {
    id: 'ref-camera',
    name: '2.5K 云台安防摄像头',
    sku: 'REF-CAM-25K',
    deviceType: 'camera',
    priceYuan: 249,
    unit: '台',
    brand: '参考选型',
  },
  'ap-panel': {
    id: 'ref-ap-panel',
    name: 'Wi-Fi 6 PoE 入墙 AP 面板',
    sku: 'REF-AP-WIFI6',
    deviceType: 'ap-panel',
    priceYuan: 459,
    unit: '台',
    brand: '参考选型',
  },
  'mesh-router': {
    id: 'ref-mesh-router',
    name: 'AC+PoE 一体主路由控制器',
    sku: 'REF-AC-POE',
    deviceType: 'mesh-router',
    priceYuan: 799,
    unit: '台',
    brand: '参考选型',
  },
  'curtain-motor': {
    id: 'ref-curtain-motor',
    name: '静音智能窗帘电机（含 3m 轨道）',
    sku: 'REF-CURTAIN-3M',
    deviceType: 'curtain-motor',
    priceYuan: 699,
    unit: '套',
    brand: '参考选型',
  },
  'smart-lock': {
    id: 'ref-smart-lock',
    name: '3D 人脸识别全自动智能门锁',
    sku: 'REF-LOCK-PRO',
    deviceType: 'smart-lock',
    priceYuan: 1599,
    unit: '把',
    brand: '参考选型',
  },
  'presence-sensor': {
    id: 'ref-presence-sensor',
    name: '毫米波人体存在传感器',
    sku: 'REF-PIR-MMW',
    deviceType: 'presence-sensor',
    priceYuan: 189,
    unit: '个',
    brand: '参考选型',
  },
  'water-sensor': {
    id: 'ref-water-sensor',
    name: '厨房/卫生间水浸传感器',
    sku: 'REF-WATER',
    deviceType: 'water-sensor',
    priceYuan: 79,
    unit: '个',
    brand: '参考选型',
  },
  'smoke-sensor': {
    id: 'ref-smoke-sensor',
    name: '厨房联网烟雾报警器',
    sku: 'REF-SMOKE',
    deviceType: 'smoke-sensor',
    priceYuan: 119,
    unit: '个',
    brand: '参考选型',
  },
  gateway: {
    id: 'ref-gateway',
    name: '有线多模智能中枢网关',
    sku: 'REF-GW-HUB',
    deviceType: 'gateway',
    priceYuan: 299,
    unit: '台',
    brand: '参考选型',
  },
}

const deviceTypeToCategoryAliases: Record<string, string[]> = {
  spotlight: ['spotlight', 'downlight'],
  downlight: ['downlight', 'spotlight'],
  'track-light': ['track-light', 'magnetic-track'],
  'light-strip': ['light-strip', 'strip', 'led-strip'],
  'ceiling-light': ['ceiling-light', 'main-light'],
  'switch-3': ['switch-3', 'switch-2', 'switch-1', 'switch'],
  'switch-2': ['switch-2', 'switch-3', 'switch-1', 'switch'],
  camera: ['camera', 'ipc', 'doorbell'],
  'ap-panel': ['ap-panel', 'ap-node', 'wifi-ap'],
  'mesh-router': ['mesh-router', 'router', 'ac-poe'],
  'curtain-motor': ['curtain-motor', 'curtain', 'blind'],
  'smart-lock': ['smart-lock', 'lock'],
  'presence-sensor': ['presence-sensor', 'motion-sensor', 'pir'],
  'water-sensor': ['water-sensor', 'leak'],
  'smoke-sensor': ['smoke-sensor', 'smoke', 'gas'],
  gateway: ['gateway', 'hub'],
}

/** 按房间布局与模块化开关确定性生成 2D 智能点位列表。 */
export function buildModularPlanPoints(
  rooms: readonly PlannerRoom[],
  modules: PlannerModules,
  canvasWidth: number = SAMPLE_PLAN_SIZE.width,
  canvasHeight: number = SAMPLE_PLAN_SIZE.height,
): PlannerPoint[] {
  const points: PlannerPoint[] = []
  let seq = 1
  const add = (
    room: PlannerRoom,
    deviceType: string,
    moduleKey: PlannerModuleKey,
    fx: number,
    fy: number,
    prefix: string,
  ) => {
    const rx = Math.min(0.98, Math.max(0.02, (room.x + room.width * fx) / canvasWidth))
    const ry = Math.min(0.98, Math.max(0.02, (room.y + room.height * fy) / canvasHeight))
    points.push({
      id: `pt-${seq}`,
      code: `${prefix}${seq}`,
      roomId: room.id,
      roomName: room.name,
      deviceType,
      label: DEVICE_LABELS[deviceType] ?? deviceType,
      moduleKey,
      rx: Math.round(rx * 10000) / 10000,
      ry: Math.round(ry * 10000) / 10000,
    })
    seq += 1
  }

  for (const room of rooms) {
    // 1. 照明方案：无主灯 vs 有主灯
    if (modules.lightingMode === 'no_main_light') {
      if (room.roomType === 'living') {
        add(room, 'track-light', 'lighting', 0.5, 0.45, 'L')
        add(room, 'spotlight', 'lighting', 0.25, 0.3, 'L')
        add(room, 'spotlight', 'lighting', 0.75, 0.3, 'L')
        add(room, 'light-strip', 'lighting', 0.5, 0.82, 'L')
        add(room, 'switch-3', 'switch', 0.12, 0.65, 'K')
      } else if (room.roomType === 'dining') {
        add(room, 'spotlight', 'lighting', 0.35, 0.45, 'L')
        add(room, 'spotlight', 'lighting', 0.65, 0.45, 'L')
        add(room, 'switch-2', 'switch', 0.14, 0.72, 'K')
      } else if (room.roomType === 'master' || room.roomType === 'bedroom') {
        add(room, 'downlight', 'lighting', 0.35, 0.4, 'L')
        add(room, 'downlight', 'lighting', 0.65, 0.4, 'L')
        add(room, 'light-strip', 'lighting', 0.5, 0.82, 'L')
        add(room, 'switch-3', 'switch', 0.14, 0.25, 'K')
      } else if (room.roomType === 'study') {
        add(room, 'spotlight', 'lighting', 0.45, 0.4, 'L')
        add(room, 'light-strip', 'lighting', 0.5, 0.8, 'L')
        add(room, 'switch-2', 'switch', 0.18, 0.22, 'K')
      } else if (room.roomType === 'entry') {
        add(room, 'downlight', 'lighting', 0.5, 0.45, 'L')
        add(room, 'switch-2', 'switch', 0.82, 0.72, 'K')
      } else {
        add(room, 'downlight', 'lighting', 0.5, 0.45, 'L')
        add(room, 'switch-2', 'switch', 0.16, 0.5, 'K')
      }
    } else {
      if (room.roomType === 'living' || room.roomType === 'master' || room.roomType === 'bedroom') {
        add(room, 'ceiling-light', 'lighting', 0.5, 0.48, 'M')
        add(room, 'switch-2', 'switch', 0.14, 0.6, 'K')
      } else if (room.roomType === 'dining' || room.roomType === 'study') {
        add(room, 'ceiling-light', 'lighting', 0.5, 0.45, 'M')
        add(room, 'switch-2', 'switch', 0.16, 0.35, 'K')
      } else {
        add(room, 'downlight', 'lighting', 0.5, 0.45, 'M')
        add(room, 'switch-2', 'switch', 0.2, 0.65, 'K')
      }
    }

    // 2. 安防监控（开/关）
    if (modules.securityCamera && (room.roomType === 'entry' || room.roomType === 'living')) {
      add(room, 'camera', 'camera', room.roomType === 'entry' ? 0.32 : 0.86, 0.18, 'V')
    }

    // 3. 全屋 Wi-Fi（开/关）
    if (modules.wholeHomeWifi) {
      if (room.roomType === 'living') {
        add(room, 'mesh-router', 'wifi', 0.14, 0.22, 'N')
        add(room, 'ap-panel', 'wifi', 0.86, 0.74, 'N')
      } else if (room.roomType === 'master' || room.roomType === 'study') {
        add(room, 'ap-panel', 'wifi', 0.78, 0.72, 'N')
      }
    }

    // 4. 电动窗帘（开/关）
    if (
      modules.electricCurtain &&
      (room.roomType === 'living' || room.roomType === 'master' || room.roomType === 'bedroom')
    ) {
      add(room, 'curtain-motor', 'curtain', 0.5, 0.12, 'C')
    }

    // 5. 智能门锁（开/关）
    if (modules.smartLock && room.roomType === 'entry') {
      add(room, 'smart-lock', 'lock', 0.14, 0.5, 'D')
    }

    // 6. 传感安防（开/关）
    if (modules.sensors) {
      if (room.roomType === 'entry' || room.roomType === 'bath') {
        add(room, 'presence-sensor', 'sensor', 0.68, 0.28, 'S')
      }
      if (room.roomType === 'kitchen') {
        add(room, 'smoke-sensor', 'sensor', 0.35, 0.35, 'S')
        add(room, 'water-sensor', 'sensor', 0.72, 0.72, 'S')
      }
      if (room.roomType === 'bath') {
        add(room, 'water-sensor', 'sensor', 0.3, 0.75, 'S')
      }
    }

    // 7. 中枢网关（默认玄关或客厅核心必备 1 台）
    if (room.roomType === 'living') {
      add(room, 'gateway', 'gateway', 0.28, 0.78, 'G')
    }
  }

  return points
}

/** 找出某个设备类型在真实商品库中的候选列表（用于行内「更换商品」抽屉）。 */
export function getCatalogCandidates(
  deviceType: string,
  catalog: readonly PlannerCatalogItem[],
  ecosystem?: PlannerEcosystem,
): PlannerCatalogItem[] {
  const aliases = deviceTypeToCategoryAliases[deviceType] ?? [deviceType]
  const matches = catalog.filter((item) => {
    const dt = (item.deviceType || '').toLowerCase()
    return aliases.some((alias) => dt === alias || dt.includes(alias))
  })

  if (!ecosystem) return matches
  const ecoKeyword =
    ecosystem === 'mijia'
      ? /米家|小米|xiaomi|mijia/i
      : ecosystem === 'aqara'
        ? /aqara|绿米/i
        : ecosystem === 'apple'
          ? /apple|homekit|aqara/i
          : /华为|鸿蒙|hilink/i

  // 生态匹配商品排在前面，但不剔除通用设备
  return [...matches].sort((a, b) => {
    const am = ecoKeyword.test(`${a.brand ?? ''} ${a.name}`) ? 1 : 0
    const bm = ecoKeyword.test(`${b.brand ?? ''} ${b.name}`) ? 1 : 0
    if (am !== bm) return bm - am
    return a.priceYuan - b.priceYuan
  })
}

/** 根据点位列表 + 真实商品库 + 用户行内换品覆盖，实时计算报价明细与总价。 */
export function computeModularQuote(
  points: readonly PlannerPoint[],
  catalog: readonly PlannerCatalogItem[],
  selectedOverrides: Record<string, string>,
  modules: PlannerModules,
): PlannerQuoteSummary {
  const countsByModule: Record<PlannerModuleKey, number> = {
    lighting: 0,
    switch: 0,
    camera: 0,
    wifi: 0,
    curtain: 0,
    lock: 0,
    sensor: 0,
    gateway: 0,
  }

  const grouped = new Map<
    string,
    { deviceType: string; moduleKey: PlannerModuleKey; rooms: Set<string>; quantity: number }
  >()

  for (const pt of points) {
    countsByModule[pt.moduleKey] += 1
    const existing = grouped.get(pt.deviceType)
    if (existing) {
      existing.quantity += 1
      existing.rooms.add(pt.roomName)
    } else {
      grouped.set(pt.deviceType, {
        deviceType: pt.deviceType,
        moduleKey: pt.moduleKey,
        rooms: new Set([pt.roomName]),
        quantity: 1,
      })
    }
  }

  const lines: PlannerQuoteLine[] = []
  let totalDevices = 0
  let totalPriceYuan = 0

  for (const [deviceType, entry] of grouped.entries()) {
    const candidates = getCatalogCandidates(deviceType, catalog, modules.ecosystem)
    const overrideId = selectedOverrides[deviceType]
    const chosenFromCatalog =
      (overrideId ? catalog.find((c) => c.id === overrideId) : undefined) ?? candidates[0]
    const fallback = FALLBACK_CATALOG_BY_TYPE[deviceType] ?? {
      id: `ref-${deviceType}`,
      name: DEVICE_LABELS[deviceType] ?? deviceType,
      sku: `REF-${deviceType.toUpperCase()}`,
      deviceType,
      priceYuan: 199,
      unit: '个',
      brand: '参考选型',
    }
    const picked = chosenFromCatalog ?? fallback
    const unitPriceYuan = Math.max(0, Math.round(picked.priceYuan))
    const subtotalYuan = unitPriceYuan * entry.quantity
    totalDevices += entry.quantity
    totalPriceYuan += subtotalYuan

    lines.push({
      lineKey: deviceType,
      deviceType,
      deviceLabel: DEVICE_LABELS[deviceType] ?? deviceType,
      moduleKey: entry.moduleKey,
      roomSummary: Array.from(entry.rooms).slice(0, 4).join(' / '),
      quantity: entry.quantity,
      unit: picked.unit || '个',
      productId: picked.id,
      productName: picked.name,
      sku: picked.sku,
      brand: picked.brand ?? null,
      unitPriceYuan,
      subtotalYuan,
      imageUrl: picked.imageUrl ?? null,
      hasJdLink: Boolean(chosenFromCatalog?.hasJdLink),
      hasTaobaoUrl: Boolean(chosenFromCatalog?.hasTaobaoUrl),
      hasTaobaoTpwd: Boolean(chosenFromCatalog?.hasTaobaoTpwd),
      candidateCount: candidates.length,
    })
  }

  const lightingLabel = modules.lightingMode === 'no_main_light' ? '无主灯方案' : '有主灯方案'
  const ecosystemLabel =
    PLANNER_ECOSYSTEM_OPTIONS.find((o) => o.key === modules.ecosystem)?.label ?? '米家 / Xiaomi'

  return {
    lines,
    totalPoints: points.length,
    totalDevices,
    totalPriceYuan,
    countsByModule,
    lightingLabel,
    ecosystemLabel,
  }
}

/** 映射为 `#787` 安装调试发单页品类参数。 */
export function plannerCategoriesForInstallOrder(modules: PlannerModules): string[] {
  const cats = new Set<string>(['switches', 'network', 'panels'])
  if (modules.lightingMode === 'no_main_light') {
    cats.add('lighting')
    cats.add('light_strips')
  } else {
    cats.add('lighting')
  }
  if (modules.securityCamera) cats.add('cameras')
  if (modules.wholeHomeWifi) cats.add('network')
  if (modules.electricCurtain) cats.add('curtain_tracks')
  if (modules.smartLock) cats.add('locks')
  if (modules.sensors) cats.add('sensors')
  return Array.from(cats)
}

/** 映射为 `/api/express/runs` 的子系统数组。 */
export function plannerModulesToExpressSubsystems(modules: PlannerModules): string[] {
  const list = ['switch', 'lighting', 'gateway']
  if (modules.wholeHomeWifi) list.push('wifi')
  if (modules.securityCamera || modules.sensors) list.push('sensor')
  if (modules.electricCurtain) list.push('curtain')
  if (modules.smartLock) list.push('lock')
  return list
}

/** 生成可下载的 CSV 报价单内容（带 UTF-8 BOM，Excel 双击打开不乱码）。 */
export function buildQuoteCsv(summary: PlannerQuoteSummary, projectName: string): string {
  const esc = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`
  const header = [
    '项目名称',
    '设备分类',
    '选型商品',
    '型号',
    '覆盖房间',
    '数量',
    '单位',
    '参考单价(元)',
    '小计(元)',
  ]
  const rows = summary.lines.map((l) => [
    projectName,
    l.deviceLabel,
    l.productName,
    l.sku,
    l.roomSummary,
    l.quantity,
    l.unit,
    l.unitPriceYuan,
    l.subtotalYuan,
  ])
  rows.push([
    projectName,
    '合计',
    `${summary.lightingLabel} · ${summary.ecosystemLabel}`,
    `${summary.totalPoints} 点位`,
    '',
    summary.totalDevices,
    '件',
    '',
    summary.totalPriceYuan,
  ])
  return `\uFEFF${[header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')}`
}

/** 生成可下载的清晰 2D 点位图 SVG 字符串。 */
export function buildPlanSvg(
  rooms: readonly PlannerRoom[],
  points: readonly PlannerPoint[],
  projectName: string,
  width: number = SAMPLE_PLAN_SIZE.width,
  height: number = SAMPLE_PLAN_SIZE.height,
): string {
  const esc = (v: string) =>
    v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const roomNodes = rooms
    .map(
      (r) =>
        `<g><rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="2" rx="6" />` +
        `<text x="${r.x + 14}" y="${r.y + 26}" text-anchor="start" font-size="18" font-weight="500" fill="#64748B" stroke="#FFFFFF" stroke-width="3" paint-order="stroke" font-family="system-ui, sans-serif">${esc(r.name)}</text></g>`,
    )
    .join('\n')
  const ptNodes = points
    .map((p) => {
      const cx = Math.round(p.rx * width * 10) / 10
      const cy = Math.round(p.ry * height * 10) / 10
      const color = PLANNER_MODULE_COLORS[p.moduleKey]
      return (
        `<g><circle cx="${cx}" cy="${cy}" r="10" fill="${color}" stroke="#FFFFFF" stroke-width="2.5" />` +
        `<text x="${cx}" y="${cy - 14}" text-anchor="middle" font-size="11" font-weight="600" fill="#1E293B" stroke="#FFFFFF" stroke-width="3" paint-order="stroke" font-family="ui-monospace, monospace">${esc(p.code)}</text></g>`
      )
    })
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background:#FFFFFF">\n<text x="60" y="34" font-size="18" font-weight="600" fill="#0F172A" font-family="system-ui, sans-serif">${esc(projectName)} · 2D 智能点位图（共 ${points.length} 个点位）</text>\n${roomNodes}\n${ptNodes}\n</svg>`
}
