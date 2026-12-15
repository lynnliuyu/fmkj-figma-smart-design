/**
 * 设备类型字典：产品库、点位图、报价共用的唯一分类来源。
 *
 * 类别（11 个）→ 设备类型 → 产品。产品必须属于一个设备类型，类别由设备类型自动带出；
 * 点位图放置的是设备类型，报价时再落到具体产品（点位指定 > 项目默认型号）。
 * 类别 slug 与「产品分类」集合中的文档一一对应，不要随意修改。
 */

export type DeviceCategory = {
  slug: string
  name: string
  /** 点位代号前缀，例如开关 K1、K2 */
  code: string
  color: string
  sortOrder: number
}

export const DEVICE_CATEGORIES = [
  { slug: 'switch', name: '开关', code: 'K', color: '#2563eb', sortOrder: 10 },
  { slug: 'socket', name: '插座', code: 'Z', color: '#0d9488', sortOrder: 20 },
  { slug: 'lighting', name: '灯具', code: 'L', color: '#d97706', sortOrder: 30 },
  { slug: 'sensor', name: '传感器', code: 'S', color: '#059669', sortOrder: 40 },
  { slug: 'lock', name: '门锁', code: 'D', color: '#475569', sortOrder: 50 },
  { slug: 'security', name: '监控', code: 'V', color: '#dc2626', sortOrder: 60 },
  { slug: 'curtain', name: '窗帘', code: 'C', color: '#db2777', sortOrder: 70 },
  { slug: 'gateway', name: '网关中控', code: 'G', color: '#7c3aed', sortOrder: 80 },
  { slug: 'network', name: '全屋 WiFi', code: 'N', color: '#0891b2', sortOrder: 90 },
  { slug: 'vrf', name: 'VRF 控制器', code: 'AC', color: '#ea580c', sortOrder: 100 },
  { slug: 'other', name: '其他', code: 'Q', color: '#525252', sortOrder: 110 },
] as const satisfies readonly DeviceCategory[]

export type CategorySlug = (typeof DEVICE_CATEGORIES)[number]['slug']

type DeviceTypeBase<S extends string = string> = {
  value: string
  name: string
  category: CategorySlug
  symbol: S
  code?: string
  /** 开关键数；只有开关类有 */
  keys?: number
  /** 产品名称推断设备类型时使用的关键词（按字典顺序匹配，越具体越靠前） */
  keywords: RegExp
}

function dt<const V extends string, const S extends string = V>(
  value: V,
  name: string,
  category: CategorySlug,
  keywords: RegExp,
  extra?: { symbol?: S; code?: string; keys?: number },
): DeviceTypeBase<S> & { readonly value: V; readonly symbol: S } {
  const { symbol, ...rest } = extra ?? {}
  return { value, name, category, symbol: (symbol ?? value) as S, ...rest, keywords }
}

export const DEVICE_TYPES = [
  dt('ev-charger', '电动汽车充电桩', 'other', /充电桩|家充|wallbox|evse|ev charger/i, {
    symbol: 'other',
    code: 'EV',
  }),
  dt('garage-door-ctrl', '车库门控制器', 'other', /车库门|车库卷帘|garage[ _-]door/i, {
    symbol: 'other',
  }),
  dt('switch-4', '四开', 'switch', /四开|四键|4键|4开/, { symbol: 'switch', keys: 4 }),
  dt('switch-3', '三开', 'switch', /三开|三键|3键|3开/, { symbol: 'switch', keys: 3 }),
  dt('switch-2', '双开', 'switch', /双开|双键|二开|2键|2开/, { symbol: 'switch', keys: 2 }),
  dt('switch-1', '单开', 'switch', /单开|单键|一开|1键|1开|开关/, { symbol: 'switch', keys: 1 }),
  dt('socket-usb', 'USB 插座', 'socket', /usb.*插座|插座.*usb/i),
  dt('socket-double', '双插', 'socket', /双插|双联插座/),
  dt('socket', '五孔', 'socket', /五孔|插座/),
  dt('spotlight', '射灯', 'lighting', /射灯|格栅/),
  dt('track-light', '轨道灯', 'lighting', /轨道灯|磁吸/),
  dt('downlight', '筒灯', 'lighting', /筒灯/),
  dt('ceiling-light', '吸顶灯', 'lighting', /吸顶灯/),
  dt('pendant-light', '吊灯', 'lighting', /吊灯/),
  dt('wall-light', '壁灯', 'lighting', /壁灯/),
  dt('panel-light', '面板灯', 'lighting', /面板灯|平板灯/),
  dt('light-strip', '灯带', 'lighting', /灯带|灯条|线性灯/),
  dt('other-light', '其他灯具', 'lighting', /青空灯|灯泡|灯管|tube/i),
  dt('motion-sensor', '人体', 'sensor', /人体|人在|存在|移动/),
  dt('smoke-sensor', '烟雾', 'sensor', /烟雾|烟感/),
  dt('water-sensor', '水浸', 'sensor', /水浸|漏水/),
  dt('temp-sensor', '温湿度', 'sensor', /温湿度|温度/),
  dt('contact-sensor', '门磁', 'sensor', /门窗传感|门磁|窗磁/),
  dt('smart-lock', '智能门锁', 'lock', /门锁|指纹锁|智能锁/, { symbol: 'lock' }),
  dt('doorbell', '门铃', 'lock', /门铃|猫眼/),
  dt('camera', '摄像头', 'security', /摄像|监控|云台/),
  dt('curtain-track', '窗帘电轨', 'curtain', /窗帘|电轨|开合帘/, { symbol: 'curtain' }),
  dt('speaker', '智能音箱', 'gateway', /音箱|音响/),
  dt('touch-panel', '中控屏', 'gateway', /中控屏|妙控屏|智能面板|缤纷面板|触控屏|智能屏/),
  dt('gateway', '智能网关', 'gateway', /网关|中控/, { symbol: 'hub' }),
  dt('ac-router', 'AC 路由', 'network', /路由|AC控制器|ac 路由/i, { symbol: 'router' }),
  dt('ceiling-ap', '吸顶AP', 'network', /吸顶 ?AP|吸顶式 ?AP|天花 ?AP/i, { symbol: 'mesh' }),
  dt('ap-node', 'AP 节点', 'network', /\bAP\b|mesh|面板 ?AP/i, { symbol: 'mesh' }),
  dt('network-panel', '网络面板', 'network', /网络面板|网口|信息面板/, { symbol: 'data' }),
  dt('vrf-controller', 'VRF 控制器', 'vrf', /vrf|空调网关|多联机|中央空调/i, {
    symbol: 'ac-wall',
  }),
  dt('other', '其他设备', 'other', /$^/),
] as const satisfies readonly DeviceTypeBase[]

export type DeviceTypeValue = (typeof DEVICE_TYPES)[number]['value']
export type SymbolKey = (typeof DEVICE_TYPES)[number]['symbol']
export type DeviceType = DeviceTypeBase<SymbolKey>

const typeByValue = new Map<string, DeviceType>(DEVICE_TYPES.map((t) => [t.value, t]))
const categoryBySlug = new Map<string, DeviceCategory>(DEVICE_CATEGORIES.map((c) => [c.slug, c]))

export const isDeviceType = (v: unknown): v is DeviceTypeValue =>
  typeof v === 'string' && typeByValue.has(v)
export const isWifiApAlias = (v: unknown): boolean =>
  typeof v === 'string' && /^(?:wi[\s-]?fi[\s-]?)?ap$/i.test(v.trim())
export const deviceTypeOf = (v: string | null | undefined): DeviceType | undefined =>
  v ? typeByValue.get(v) : undefined
export const categoryOf = (slug: string | null | undefined): DeviceCategory | undefined =>
  slug ? categoryBySlug.get(slug) : undefined
export const categoryOfType = (v: string | null | undefined): DeviceCategory | undefined =>
  categoryOf(deviceTypeOf(v)?.category)
export const pointCodePrefix = (v: string | null | undefined): string =>
  deviceTypeOf(v)?.code ?? categoryOfType(v)?.code ?? 'Q'

/** 显示名，例如「开关 · 双开」 */
export const deviceTypeLabel = (v: string | null | undefined) => {
  const t = deviceTypeOf(v)
  if (!t) return '未分类'
  return `${categoryOf(t.category)?.name ?? ''} · ${t.name}`
}

/** 字典顺序（展示面板、下拉、统计时统一使用） */
export const DEVICE_TYPE_ORDER: string[] = DEVICE_CATEGORIES.flatMap((c) =>
  DEVICE_TYPES.filter((t) => t.category === c.slug)
    .slice()
    .sort((a, b) => ('keys' in a && 'keys' in b ? (a.keys ?? 0) - (b.keys ?? 0) : 0))
    .map((t) => t.value),
)

/** 按类别分组的设备类型（开关按键数从少到多） */
export const DEVICE_GROUPS = DEVICE_CATEGORIES.map((c) => ({
  category: c as DeviceCategory,
  types: DEVICE_TYPE_ORDER.map((v) => typeByValue.get(v)!).filter((t) => t.category === c.slug),
}))

/** Payload select 选项：标签带类别前缀，后台下拉按字典顺序排列 */
export const DEVICE_TYPE_OPTIONS = DEVICE_TYPE_ORDER.map((value) => ({
  value,
  label: deviceTypeLabel(value),
}))

/** 根据产品名称推断设备类型（只用于存量数据整理和兜底，不代替人工选择） */
export function inferDeviceType(name: string, legacyCategorySlug?: string | null): DeviceTypeValue {
  // 按名称最具体的规则优先；开关类只在原分类为开关或名称里有「开关」时才匹配，避免「双键」误伤其他品类
  for (const t of DEVICE_TYPES) {
    if (t.category === 'switch' && legacyCategorySlug !== 'switch' && !/开关/.test(name)) continue
    if (t.keywords.test(name)) return t.value
  }
  return 'other'
}

export const symbolUrl = (key: SymbolKey) => `/point-symbols/${key}.svg`
export const symbolOfType = (v: string | null | undefined): SymbolKey =>
  deviceTypeOf(v)?.symbol ?? 'other'
