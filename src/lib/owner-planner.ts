/**
 * 业主 5 步一站式全屋智能规划共享纯函数引擎（Issue #790）：
 * - 零 React / DOM / Node / Payload 依赖，网页端与后续 Stage 2 微信小程序可直接 100% 同口径共用；
 * - 严禁任何假商品、假型号或假价格：仅匹配真实 `Products` 在售库数据；未匹配点位如实标注 `pricePending: true`（「待选型」）；
 * - 切换「无主灯 ↔ 有主灯」、开关「安防监控」「全屋 Wi-Fi」「电动窗帘」「智能门锁」「传感安防」时，
 *   确定性重算 2D 点位列表、分层数量、分品类明细报价与总价。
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

export const PLANNER_MODULE_KEYS: readonly PlannerModuleKey[] = [
  'lighting',
  'switch',
  'camera',
  'wifi',
  'curtain',
  'lock',
  'sensor',
  'gateway',
]

export type PlannerModules = {
  lightingMode: LightingMode
  securityCamera: boolean
  wholeHomeWifi: boolean
  electricCurtain: boolean
  smartLock: boolean
  sensors: boolean
  ecosystem: PlannerEcosystem
  /**
   * 无损启用类别集合（Issue #799）：
   * - 在项目详情页与小程序取消勾选某类别时，绝不删除原有 `pointMap` 点位坐标或已换商品绑定；
   * - 仅将已勾选类别显示于 2D 图 / 外引线并计入 Postgres 草稿 `Quote`，重新勾选即刻无损恢复。
   */
  enabledCategories?: PlannerModuleKey[]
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
  lock: '#64748B',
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

/** 仅用于未上传图纸时的「空态规则预览布局」（不含任何虚构报价或假商品）。 */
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
  /** 仅当真实匹配到在售 Products 记录时有值；未匹配为 null（严禁虚构 ID/型号/价格） */
  productId: string | null
  productName: string
  sku: string
  brand: string | null
  unitPriceYuan: number | null
  subtotalYuan: number | null
  pricePending: boolean
  imageUrl: string | null
  hasJdLink: boolean
  hasTaobaoUrl: boolean
  hasTaobaoTpwd: boolean
  candidateCount: number
}

export type PlannerQuoteSummary = {
  lines: PlannerQuoteLine[]
  totalPoints: number
  totalDevices: number
  /** 仅统计真实已定价在售商品的小计之和 */
  totalPriceYuan: number
  /** 尚未匹配到真实在售商品（或未定价）的品类行数 */
  pendingLineCount: number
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
  'panel-light': '面板灯',
  'switch-3': '三键智能开关',
  'switch-2': '双键智能开关',
  camera: '智能安防摄像头',
  'ap-node': '全屋 Wi-Fi 6 AP 节点',
  'ac-router': '全屋主路由控制器',
  'curtain-track': '静音电动窗帘电轨',
  'smart-lock': '全自动智能门锁',
  'motion-sensor': '人体存在传感器',
  'water-sensor': '水浸报警传感器',
  'smoke-sensor': '烟雾报警器',
  gateway: '多模中枢网关',
  'touch-panel': '触控面板',
  speaker: '智能音箱',
}

const deviceTypeToCategoryAliases: Record<string, string[]> = {
  spotlight: ['spotlight'],
  downlight: ['downlight'],
  'track-light': ['track-light'],
  'light-strip': ['light-strip'],
  'ceiling-light': ['ceiling-light'],
  'switch-3': ['switch-3'],
  'switch-2': ['switch-2'],
  camera: ['camera'],
  'ap-node': ['ap-node', 'ceiling-ap'],
  'ceiling-ap': ['ceiling-ap', 'ap-node'],
  'network-panel': ['network-panel'],
  'ac-router': ['ac-router'],
  'curtain-track': ['curtain-track'],
  'smart-lock': ['smart-lock'],
  'motion-sensor': ['motion-sensor'],
  'water-sensor': ['water-sensor'],
  'smoke-sensor': ['smoke-sensor'],
  gateway: ['gateway', 'touch-panel'],
}

/** 严格校验来自请求体或数据库的 `enabledCategories` 类别集合。 */
export function normalizeEnabledCategories(raw: unknown): PlannerModuleKey[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const allowed = new Set<PlannerModuleKey>(PLANNER_MODULE_KEYS)
  const out: PlannerModuleKey[] = []
  const seen = new Set<PlannerModuleKey>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const key = item.trim() as PlannerModuleKey
    if (!allowed.has(key) || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out
}

/** 规范设备类型 → 规划模块类别映射（全站单一事实源）。 */
export function moduleKeyOfDeviceType(deviceType: string | null | undefined): PlannerModuleKey {
  const dt = (deviceType || 'other').toLowerCase()
  if (dt.includes('camera') || dt.includes('ipc')) return 'camera'
  if (dt.includes('ap') || dt.includes('router') || dt.includes('wifi') || dt.includes('network')) {
    return 'wifi'
  }
  if (dt.includes('curtain') || dt.includes('blind')) return 'curtain'
  if (dt.includes('lock') || dt.includes('doorbell')) return 'lock'
  if (dt.includes('sensor') || dt.includes('pir') || dt.includes('leak') || dt.includes('smoke')) {
    return 'sensor'
  }
  if (
    dt.includes('gateway') ||
    dt.includes('hub') ||
    dt.includes('touch-panel') ||
    dt.includes('ev-charger') ||
    dt.includes('garage-door')
  ) {
    return 'gateway'
  }
  if (dt.includes('switch')) return 'switch'
  return 'lighting'
}

/** 从 `PlannerModules` 派生当前启用的类别集合。 */
export function getEnabledCategoriesFromModules(modules: PlannerModules): PlannerModuleKey[] {
  if (Array.isArray(modules.enabledCategories)) {
    return normalizeEnabledCategories(modules.enabledCategories) ?? [...PLANNER_MODULE_KEYS]
  }
  const out: PlannerModuleKey[] = ['lighting', 'switch', 'gateway']
  if (modules.securityCamera) out.push('camera')
  if (modules.wholeHomeWifi) out.push('wifi')
  if (modules.electricCurtain) out.push('curtain')
  if (modules.smartLock) out.push('lock')
  if (modules.sensors) out.push('sensor')
  return out
}

/** 判断某类别是否在当前无损启用集合内（未设置时默认全选显示）。 */
export function isPlannerCategoryEnabled(
  enabledCategories: readonly PlannerModuleKey[] | null | undefined,
  moduleKey: PlannerModuleKey,
): boolean {
  if (!enabledCategories) return true
  return enabledCategories.includes(moduleKey)
}

/**
 * 从 `pointMap.appState.ownerPlannerModules.enabledCategories` 读取项目无损启用类别集合。
 * 未设置（存量项目）时返回 `null`，表示兼容保留全部点位类别。
 */
export function readEnabledCategoriesFromPointMap(pointMap: unknown): PlannerModuleKey[] | null {
  if (!pointMap || typeof pointMap !== 'object' || Array.isArray(pointMap)) return null
  const appState = (pointMap as { appState?: unknown }).appState
  if (!appState || typeof appState !== 'object' || Array.isArray(appState)) return null
  const rawModules = (appState as { ownerPlannerModules?: unknown }).ownerPlannerModules
  if (!rawModules || typeof rawModules !== 'object' || Array.isArray(rawModules)) return null
  const rawEnabled = (rawModules as { enabledCategories?: unknown }).enabledCategories
  if (!Array.isArray(rawEnabled)) return null
  return normalizeEnabledCategories(rawEnabled) ?? null
}

/** 按项目 `enabledCategories` 无损过滤含 `deviceType` 的点位集合（未设置时原样返回）。 */
export function filterByEnabledCategories<T extends { deviceType?: string | null }>(
  items: readonly T[],
  pointMap: unknown,
): T[] {
  const enabled = readEnabledCategoriesFromPointMap(pointMap)
  if (!enabled) return [...items]
  const set = new Set(enabled)
  return items.filter((item) => set.has(moduleKeyOfDeviceType(item.deviceType)))
}

/** 按当前已启用类别过滤映射为 `#787` 安装调试发单品类。 */
export function plannerEnabledCategoriesToInstallOrder(
  enabledCategories: readonly PlannerModuleKey[],
): string[] {
  const set = new Set(enabledCategories)
  const cats = new Set<string>()
  if (set.has('switch')) cats.add('switches')
  if (set.has('lighting')) {
    cats.add('lighting')
    cats.add('light_strips')
  }
  if (set.has('camera')) cats.add('cameras')
  if (set.has('wifi')) cats.add('network')
  if (set.has('curtain')) cats.add('curtain_tracks')
  if (set.has('lock')) cats.add('locks')
  if (set.has('sensor')) cats.add('sensors')
  if (set.has('gateway')) cats.add('panels')
  return Array.from(cats)
}

/** 严格校验来自请求体或数据库的 `PlannerModules` 对象。 */
export function validatePlannerModulesInput(raw: unknown): PlannerModules | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const lightingMode: LightingMode | null =
    r.lightingMode === 'no_main_light' || r.lightingMode === 'main_light' ? r.lightingMode : null
  const ecosystem: PlannerEcosystem | null =
    r.ecosystem === 'mijia' ||
    r.ecosystem === 'aqara' ||
    r.ecosystem === 'apple' ||
    r.ecosystem === 'harmony'
      ? r.ecosystem
      : null
  if (!lightingMode || !ecosystem) return null
  const enabledCategories = normalizeEnabledCategories(r.enabledCategories)
  return {
    lightingMode,
    securityCamera: Boolean(r.securityCamera),
    wholeHomeWifi: Boolean(r.wholeHomeWifi),
    electricCurtain: Boolean(r.electricCurtain),
    smartLock: Boolean(r.smartLock),
    sensors: Boolean(r.sensors),
    ecosystem,
    ...(enabledCategories !== undefined ? { enabledCategories } : {}),
  }
}

/** 根据房间名推断房间语义类型，供真实项目户型区域复用。 */
export function inferPlannerRoomType(
  name: string,
  areaType?: string | null,
): PlannerRoom['roomType'] {
  const hint = `${areaType ?? ''} ${name}`.toLowerCase()
  if (/entry|玄关|门厅|入户/.test(hint)) return 'entry'
  if (/living|客厅|起居/.test(hint)) return 'living'
  if (/dining|餐厅|饭厅/.test(hint)) return 'dining'
  if (/kitchen|厨房/.test(hint)) return 'kitchen'
  if (/bath|卫|浴|厕/.test(hint)) return 'bath'
  if (/study|书房|办公/.test(hint)) return 'study'
  if (/master|主卧/.test(hint)) return 'master'
  return 'bedroom'
}

/** 生成可读的模块化需求摘要（写回 `projects.needSummary`）。 */
export function plannerModulesToSummary(modules: PlannerModules): string {
  const lighting = modules.lightingMode === 'no_main_light' ? '无主灯方案' : '有主灯方案'
  const eco =
    PLANNER_ECOSYSTEM_OPTIONS.find((o) => o.key === modules.ecosystem)?.platformName ?? '米家'
  const mods: string[] = []
  if (modules.securityCamera) mods.push('安防监控')
  if (modules.wholeHomeWifi) mods.push('全屋 Wi-Fi')
  if (modules.electricCurtain) mods.push('电动窗帘')
  if (modules.smartLock) mods.push('智能门锁')
  if (modules.sensors) mods.push('传感安防')
  return `规划配置：${lighting} · 生态：${eco}\n启用模块：${mods.length ? mods.join('、') : '仅基础照明与开关'}`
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
        add(room, 'switch-3', 'switch', 0.14, 0.45, 'K')
      } else if (room.roomType === 'study') {
        add(room, 'spotlight', 'lighting', 0.45, 0.4, 'L')
        add(room, 'light-strip', 'lighting', 0.5, 0.8, 'L')
        add(room, 'switch-2', 'switch', 0.18, 0.44, 'K')
      } else if (room.roomType === 'entry') {
        add(room, 'downlight', 'lighting', 0.56, 0.5, 'L')
        add(room, 'switch-2', 'switch', 0.84, 0.8, 'K')
      } else {
        add(room, 'downlight', 'lighting', 0.5, 0.45, 'L')
        add(room, 'switch-2', 'switch', 0.16, 0.52, 'K')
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
        add(room, 'switch-2', 'switch', 0.18, 0.68, 'K')
      }
    }

    // 2. 安防监控（开/关）
    if (modules.securityCamera && (room.roomType === 'entry' || room.roomType === 'living')) {
      add(room, 'camera', 'camera', room.roomType === 'entry' ? 0.55 : 0.86, 0.22, 'V')
    }

    // 3. 全屋 Wi-Fi（开/关）
    if (modules.wholeHomeWifi) {
      if (room.roomType === 'living') {
        add(room, 'ac-router', 'wifi', 0.14, 0.22, 'N')
        add(room, 'ap-node', 'wifi', 0.86, 0.74, 'N')
      } else if (room.roomType === 'master' || room.roomType === 'study') {
        add(room, 'ap-node', 'wifi', 0.78, 0.72, 'N')
      }
    }

    // 4. 电动窗帘（开/关）
    if (
      modules.electricCurtain &&
      (room.roomType === 'living' || room.roomType === 'master' || room.roomType === 'bedroom')
    ) {
      add(room, 'curtain-track', 'curtain', 0.5, 0.12, 'C')
    }

    // 5. 智能门锁（开/关）
    if (modules.smartLock && room.roomType === 'entry') {
      add(room, 'smart-lock', 'lock', 0.18, 0.72, 'D')
    }

    // 6. 传感安防（开/关）
    if (modules.sensors) {
      if (room.roomType === 'entry') {
        add(room, 'motion-sensor', 'sensor', 0.82, 0.38, 'S')
      } else if (room.roomType === 'bath') {
        add(room, 'motion-sensor', 'sensor', 0.76, 0.28, 'S')
      }
      if (room.roomType === 'kitchen') {
        add(room, 'smoke-sensor', 'sensor', 0.35, 0.35, 'S')
        add(room, 'water-sensor', 'sensor', 0.72, 0.72, 'S')
      }
      if (room.roomType === 'bath') {
        add(room, 'water-sensor', 'sensor', 0.3, 0.75, 'S')
      }
    }

    // 7. 中枢网关（客厅核心必备 1 台）
    if (room.roomType === 'living') {
      add(room, 'gateway', 'gateway', 0.28, 0.78, 'G')
    }
  }

  return points
}

/** 找出某个设备类型在真实商品库中的候选列表（严格同品类，零假商品）。
 * 排序优先级（Issue #805）：
 * ① 同生态 + 正价（priceYuan > 0）→ ② 跨生态 + 正价（priceYuan > 0）→ ③ 同生态其余 → ④ 跨生态其余；
 * 同优先级内按价格升序、ID 稳定排序，严禁 0 元商品压过真实正价商品。
 */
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

  const ecoKeyword =
    ecosystem === 'mijia'
      ? /米家|小米|xiaomi|mijia/i
      : ecosystem === 'aqara'
        ? /aqara|绿米/i
        : ecosystem === 'apple'
          ? /apple|homekit|aqara/i
          : ecosystem === 'harmony'
            ? /华为|鸿蒙|hilink/i
            : null

  const rankOf = (item: PlannerCatalogItem): number => {
    const priced = Number.isFinite(item.priceYuan) && item.priceYuan > 0
    const sameEco = ecoKeyword ? ecoKeyword.test(`${item.brand ?? ''} ${item.name}`) : true
    if (priced && sameEco) return 0
    if (priced && !sameEco) return 1
    if (!priced && sameEco) return 2
    return 3
  }

  return [...matches].sort((a, b) => {
    const rankDiff = rankOf(a) - rankOf(b)
    if (rankDiff !== 0) return rankDiff
    const priceDiff = (a.priceYuan ?? 0) - (b.priceYuan ?? 0)
    if (priceDiff !== 0) return priceDiff
    return a.id.localeCompare(b.id)
  })
}

/**
 * 为尚未绑定默认商品的设备类型自动配齐 1 款真实正价在售默认产品（Issue #805）：
 * - 尊重已有用户选型（`defaults[deviceType]` 非空时绝不覆盖）；
 * - 严格通过 `getCatalogCandidates()` 选择 ① 同生态正价 → ② 跨生态精确同品类正价商品；
 * - 若真实库该品类完全无正价在售商品，保持空缺（交由报价如实标「待选型」）。
 */
export function fillMissingPlannerDefaults(
  existingDefaults: Readonly<Record<string, string>>,
  deviceTypes: Iterable<string>,
  catalog: readonly PlannerCatalogItem[],
  ecosystem?: PlannerEcosystem,
): Record<string, string> {
  const next: Record<string, string> = { ...existingDefaults }
  const seen = new Set<string>()
  for (const rawDt of deviceTypes) {
    const dt = rawDt.trim()
    if (!dt || seen.has(dt)) continue
    seen.add(dt)
    if (next[dt]) continue
    const candidates = getCatalogCandidates(dt, catalog, ecosystem)
    const firstPriced = candidates.find(
      (c) => Number.isFinite(c.priceYuan) && c.priceYuan > 0 && c.id && c.name?.trim(),
    )
    if (firstPriced) {
      next[dt] = firstPriced.id
    }
  }
  return next
}

/**
 * 根据点位列表 + 真实 `Products` 库 + 用户行内换品覆盖（`defaultProducts`），实时计算报价明细。
 * 绝不编造任何假商品或假价格：未匹配到在售正价商品的品类如实标记 `pricePending: true`（「待选型」）。
 */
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
  let pendingLineCount = 0

  for (const [deviceType, entry] of grouped.entries()) {
    const candidates = getCatalogCandidates(deviceType, catalog, modules.ecosystem)
    const overrideId = selectedOverrides[deviceType]
    const chosen =
      (overrideId ? catalog.find((c) => c.id === overrideId) : undefined) ?? candidates[0] ?? null

    totalDevices += entry.quantity

    if (!chosen || !(chosen.priceYuan > 0)) {
      pendingLineCount += 1
      lines.push({
        lineKey: deviceType,
        deviceType,
        deviceLabel: DEVICE_LABELS[deviceType] ?? deviceType,
        moduleKey: entry.moduleKey,
        roomSummary: Array.from(entry.rooms).slice(0, 4).join(' / '),
        quantity: entry.quantity,
        unit: chosen?.unit || '个',
        productId: chosen?.id ?? null,
        productName: chosen
          ? chosen.name
          : deviceType === 'switch-3'
            ? '待选型（暂无 3 键在售 SKU）'
            : '待选型（暂未匹配在售商品）',
        sku: chosen?.sku ?? '待选型',
        brand: chosen?.brand ?? null,
        unitPriceYuan: null,
        subtotalYuan: null,
        pricePending: true,
        imageUrl: chosen?.imageUrl ?? null,
        hasJdLink: Boolean(chosen?.hasJdLink),
        hasTaobaoUrl: Boolean(chosen?.hasTaobaoUrl),
        hasTaobaoTpwd: Boolean(chosen?.hasTaobaoTpwd),
        candidateCount: candidates.length,
      })
      continue
    }

    const unitPriceYuan = Math.round(chosen.priceYuan)
    const subtotalYuan = unitPriceYuan * entry.quantity
    totalPriceYuan += subtotalYuan

    lines.push({
      lineKey: deviceType,
      deviceType,
      deviceLabel: DEVICE_LABELS[deviceType] ?? deviceType,
      moduleKey: entry.moduleKey,
      roomSummary: Array.from(entry.rooms).slice(0, 4).join(' / '),
      quantity: entry.quantity,
      unit: chosen.unit || '个',
      productId: chosen.id,
      productName: chosen.name,
      sku: chosen.sku,
      brand: chosen.brand ?? null,
      unitPriceYuan,
      subtotalYuan,
      pricePending: false,
      imageUrl: chosen.imageUrl ?? null,
      hasJdLink: Boolean(chosen.hasJdLink),
      hasTaobaoUrl: Boolean(chosen.hasTaobaoUrl),
      hasTaobaoTpwd: Boolean(chosen.hasTaobaoTpwd),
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
    pendingLineCount,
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

/** 生成可下载的 CSV 报价单内容（带 UTF-8 BOM；未匹配商品如实写「待选型」）。 */
export function buildQuoteCsv(summary: PlannerQuoteSummary, projectName: string): string {
  const esc = (v: string | number) => {
    const raw = String(v)
    // 防 CSV 公式注入：对以 = / + / - / @ / \t / \r 开头的文本前置单引号
    const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
    return `"${safe.replaceAll('"', '""')}"`
  }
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
    l.unitPriceYuan ?? '待选型',
    l.subtotalYuan ?? '待选型',
  ])
  rows.push([
    projectName,
    summary.pendingLineCount > 0
      ? `已定价合计（另有 ${summary.pendingLineCount} 项待选型）`
      : '合计',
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
  const roomById = new Map(rooms.map((r) => [r.id, r]))
  const roomRects = rooms
    .map(
      (r) =>
        `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="2" rx="6" />`,
    )
    .join('\n')
  const roomLabels = rooms
    .map(
      (r) =>
        `<text x="${r.x + 14}" y="${r.y + 26}" text-anchor="start" font-size="18" font-weight="500" fill="#64748B" stroke="#FFFFFF" stroke-width="3" paint-order="stroke" font-family="system-ui, sans-serif">${esc(r.name)}</text>`,
    )
    .join('\n')
  const ptNodes = points
    .map((p) => {
      const cx = Math.round(p.rx * width * 10) / 10
      const cy = Math.round(p.ry * height * 10) / 10
      const color = PLANNER_MODULE_COLORS[p.moduleKey]
      const room = roomById.get(p.roomId)
      const nearRoomLabel = Boolean(room && cx - room.x < 78 && cy - room.y < 60)
      const labelY = nearRoomLabel ? cy + 21 : cy - 14
      return (
        `<g><circle cx="${cx}" cy="${cy}" r="10" fill="${color}" stroke="#FFFFFF" stroke-width="2.5" />` +
        `<text x="${cx}" y="${labelY}" text-anchor="middle" font-size="11" font-weight="600" fill="#1E293B" stroke="#FFFFFF" stroke-width="3" paint-order="stroke" font-family="ui-monospace, monospace">${esc(p.code)}</text></g>`
      )
    })
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background:#FFFFFF">\n<text x="60" y="34" font-size="18" font-weight="600" fill="#0F172A" font-family="system-ui, sans-serif">${esc(projectName)} · 2D 智能点位图（共 ${points.length} 个点位）</text>\n<g data-layer="rooms">\n${roomRects}\n</g>\n<g data-layer="points">\n${ptNodes}\n</g>\n<g data-layer="room-labels">\n${roomLabels}\n</g>\n</svg>`
}
