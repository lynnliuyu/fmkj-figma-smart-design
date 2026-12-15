/**
 * 需求小助手：问题定义、三入口、选项与对照演示素材（issue #194）。
 *
 * 设计约束（用户口径）：
 * - 六步问卷，可分步跳过；三条入口（场景/预算/问卷）写同一份 answers。
 * - 每个选项都要有「一句话解释 + 对照素材」，业主看得懂才选得出。
 * - 面积/房型/数量是**可改的估算默认**，不是施工标准。
 * - 网关必需；卧室默认 3 个开关；客厅默认 2–3 个可改；安防传感器按用户选择。
 *
 * 素材：`asset` 指向 `public/need-assets/` 下的文件（P2 落地）；
 * 缺失时 UI 只显示 `explain`，不阻塞流程。
 */

import lightingAssets from '../../public/need-assets/manifest.json'

function lightingAsset(file: keyof typeof lightingAssets) {
  return { asset: `/need-assets/${file}`, ...lightingAssets[file] }
}

export type NeedHouseType = 'flat' | 'duplex' | 'villa'
export type NeedStage = 'rough' | 'mep' | 'moved'
export type NeedLightingDesign = 'main' | 'none' | 'partial'
export type NeedLightingColor = 'warm' | 'tunable' | 'rgb'
export type NeedTier = 'light' | 'full'
export type NeedHabit = 'button' | 'voice' | 'mixed'
export type NeedCamera = 'none' | 'door' | 'indoor' | 'both'

export type NeedOption<T extends string = string> = {
  value: T
  label: string
  /** 一句话解释（业主语言，不用术语） */
  explain: string
  /** 对照演示素材（public/need-assets/…），P2 补齐前可为空 */
  asset?: string
  alt?: string
  caption?: string
  /** 该项是否影响默认值计算 */
  affectsDefaults?: boolean
}

const rows = (spec: string) =>
  spec
    .trim()
    .split('\n')
    .map((line) => line.split('|'))

const parseOpts = <T extends string = string>(spec: string): NeedOption<T>[] =>
  rows(spec).map(([value, label, explain, flag]) => ({
    value: value as T,
    label,
    explain,
    ...(flag === '*'
      ? { affectsDefaults: true }
      : flag?.startsWith('/')
        ? { asset: flag }
        : flag
          ? lightingAsset(flag as keyof typeof lightingAssets)
          : {}),
  }))

export type NeedStepKey =
  | 'house'
  | 'lighting'
  | 'level'
  | 'security'
  | 'panels'
  | 'scenes'
  | 'ecosystem'

/** 分步问卷，先填写户型。 */
export const NEED_STEPS: readonly {
  readonly key: NeedStepKey
  readonly title: string
  readonly hint: string
}[] = rows(`
house|房子基本情况|比如三间卧室和一个客厅。默认按 3 室 2 厅，面积不清楚可留空。
lighting|灯光设计|比如吃饭用明亮的主灯，晚上只开柔和的灯带。默认是主灯和暖光。
level|智能程度与习惯|只想一键关灯，可以选轻智能。默认按轻智能，保留手动和语音两种使用习惯。
security|安防与传感|比如门口有人时提醒，或厨房漏水时报警。可先跳过，未选监控会标为待确认。
panels|面板与交互|比如在门口的一块屏上看天气、关全屋灯。没想好可以跳过。
scenes|场景模式|比如出门时一键关灯，或睡前自动拉窗帘。不确定可以跳过。
ecosystem|生态与品牌|家里已有小米音箱或苹果设备，可以按习惯选。没决定时先用米家作参考。
`).map(([key, title, hint]) => ({ key: key as NeedStepKey, title, hint }))

export const HOUSE_TYPES = parseOpts<NeedHouseType>(`
flat|平层|一层，最常见|*
duplex|复式|两层带楼梯|*
villa|别墅|独栋/联排，面积大、楼层多|*
`)

export const STAGES = parseOpts<NeedStage>(`
rough|毛坯|还没动工，可预埋有线方案|*
mep|水电中|正在走水电，还能补线|*
moved|已入住|已住人，优先无线方案
`)

export const LIGHTING_DESIGNS = parseOpts<NeedLightingDesign>(`
main|传统主灯|一盏大灯照亮整间，便宜、施工简单|lighting-main-vs-none.png
none|全屋无主灯|用筒灯/灯带/射灯分层照明，氛围好、造价高|lighting-main-vs-none.png
partial|客厅无主灯，其余主灯|客厅做氛围，卧室书房省预算|lighting-main-vs-none.png
`)

export const LIGHTING_COLORS = parseOpts<NeedLightingColor>(`
warm|单色暖光|固定 3000K 左右，最便宜|color-temp-3up.png
tunable|冷暖可调|2700K–6500K 可调，日常够用|color-temp-3up.png
rgb|多彩可调|能变颜色，适合氛围与观影|color-rgb.gif
`)

export const TIERS = parseOpts<NeedTier>(`
light|轻智能|灯、窗帘、门锁能手机/语音控制，预算友好|/need-assets/tier-matrix.png
full|全屋智能|全屋联动、场景自动化、传感器齐全|/need-assets/tier-matrix.png
`)

export const HABITS = parseOpts<NeedHabit>(`
button|手按为主|习惯按开关，智能只做补充|/need-assets/interaction.gif
voice|语音为主|一句话搞定，适合老人小孩|/need-assets/interaction.gif
mixed|混合|手按 + 语音 + 自动，最常见
`)

export const CAMERA_CHOICES = parseOpts<NeedCamera>(`
none|不需要|不装监控
door|仅门口|看门口，兼顾门铃|*
indoor|仅室内|看客厅/儿童房|*
both|门口 + 室内|最全，费用最高|*
`)

/** 传感器：按用户选择（用户明确要求「按用户选择」，不做强制勾选） */
export const SENSORS = parseOpts(`
water|水浸|漏水报警，厨房/卫生间/阳台建议装|*
smoke|烟雾|火灾早期报警|*
gas|燃气|燃气泄漏报警，厨房建议装|*
contact|门窗磁|门窗被打开时提醒
presence|人体存在|人来自动亮灯，比红外更准
`)

export const PANEL_OPTIONS = {
  screenSwitch: { label: '开关带屏', explain: '能看温湿度/场景，单价比普通开关贵' },
  centralScreen: [
    { value: 'none', label: '不需要', explain: '用手机和语音就够' },
    { value: 'wall', label: '客厅墙挂', explain: '全家共用的中控屏' },
    { value: 'desk', label: '桌面摆放', explain: '可移动，放床头/书桌' },
  ],
  lock: { label: '智能门锁', explain: '指纹/密码开门，开锁可触发回家模式' },
  dryer: { label: '智能晾衣', explain: '升降、烘干、杀菌' },
} as const

export const SCENES = parseOpts(`
home|回家|开门后玄关灯亮、客厅灯渐亮、窗帘打开|/need-assets/scene-home.png
away|离家|一键全关灯、窗帘合、非必要插座断电|/need-assets/scene-away.png
sleep|睡眠|主灯灭、灯带 5%、空调睡眠模式|/need-assets/scene-sleep.png
movie|观影|灯光调暗、窗帘关闭、影音启动|/need-assets/scene-movie.png
wake|起床|灯光渐亮、窗帘缓开、播报天气
dining|用餐|餐厅暖光、氛围灯点亮
eco|节能|无人房间自动关灯关空调
guest|访客|门口提醒、临时密码、玄关引导灯
`)

export type NeedEcosystemKey = 'apple' | 'mijia' | 'harmony' | 'orvibo' | 'knx' | 'ha'

/**
 * 生态对比（P3 知识库同一份数据；这里先给结构化字段供 UI 与 AI 共用）。
 * 不逼业主二选一：支持「主体 + 面板层」混合。
 */
export const ECOSYSTEMS: readonly {
  readonly value: NeedEcosystemKey
  readonly explain: string
  readonly label: string
  readonly positioning: string
  readonly pros: string
  readonly cons: string
  readonly who: string
}[] = rows(`
apple|Apple Home|苹果生态，稳定省心|隐私好、稳定、界面统一|设备选择少且贵、需 Apple 中枢|全家用 iPhone、预算充足
mijia|米家|设备最多最便宜|品类全、价格低、上手快|跨品牌体验参差、依赖云端|预算敏感、愿意折腾
harmony|华为鸿蒙智家|稳定优先|连接稳定、售后强|生态在成长、溢价明显|重稳定、要品牌背书
orvibo|欧瑞博|面板颜值派|面板好看、整体方案完整|相对封闭、价格偏高|重颜值和整体感
knx|KNX|有线楼控标准|最稳定、寿命长、可扩展|造价最高、必须预埋、需专业施工|别墅/大宅、正在水电阶段
ha|Home Assistant|极客本地化|完全本地、可玩性高|需自己维护、不适合普通业主|技术型业主
`).map(([value, label, positioning, pros, cons, who]) => ({
  value: value as NeedEcosystemKey,
  explain: positioning,
  label,
  positioning,
  pros,
  cons,
  who,
}))

export const ECOSYSTEM_NOTES = {
  matter:
    'Matter 是跨生态的「通用插头」：选 Matter 设备，将来换平台也能继续用，不会被某个品牌锁死。',
  protocols: [
    { key: 'zigbee', text: 'Zigbee：省电、要网关，设备多时稳定' },
    { key: 'ble-mesh', text: '蓝牙 Mesh：便宜、响应稍慢，适合灯和开关' },
    { key: 'thread', text: 'Thread：低功耗 mesh，需要边界路由（如 HomePod/部分网关）' },
    { key: 'wifi', text: 'WiFi：不用网关，但费电、占路由器连接数' },
    { key: 'knx', text: 'KNX：有线，必须装修时预埋，最稳定也最贵' },
  ],
  hybrid: '多数家庭是「Aqara/米家 做设备主体 + Apple Home 做面板层」：不必二选一，可以混着用。',
} as const

export type NeedEntryKey = 'scene' | 'budget' | 'wizard'

/** 三条入口 */
export const NEED_ENTRIES: readonly {
  readonly key: NeedEntryKey
  readonly title: string
  readonly desc: string
  readonly icon: 'sparkles' | 'wallet' | 'list'
}[] = [
  {
    key: 'scene',
    title: '按场景选',
    desc: '点几个场景卡片，自动带出设备与数量',
    icon: 'sparkles',
  },
  {
    key: 'budget',
    title: '预算偏好',
    desc: '按预算比较设备覆盖范围和已知费用',
    icon: 'wallet',
  },
  { key: 'wizard', title: '六步问卷', desc: '一步步问清楚，最完整', icon: 'list' },
]

export type SceneCardKey = 'lighting' | 'security' | 'curtain' | 'hvac' | 'av' | 'lock'

/** 场景卡片 → 关注的能力（用于三入口互通与默认值推导） */
export const SCENE_CARDS: readonly {
  readonly value: SceneCardKey
  readonly label: string
  readonly explain: string
}[] = rows(`
lighting|照明|灯能调光、能定时、能一键全关
security|安防|门窗、漏水、烟雾、燃气能报警
curtain|窗帘|窗帘自动开合，可与场景联动
hvac|暖通|空调/地暖远程控制与定时
av|影音|观影模式一键联动灯光窗帘
lock|门锁|指纹开门，开锁触发回家模式
`).map(([value, label, explain]) => ({ value: value as SceneCardKey, label, explain }))

/** 预算档位（估算用，不是报价） */
export const BUDGET_BANDS = [
  { value: 'b1', label: '1–2 万', min: 10000, max: 20000 },
  { value: 'b2', label: '2–4 万', min: 20000, max: 40000 },
  { value: 'b3', label: '4–8 万', min: 40000, max: 80000 },
  { value: 'b4', label: '8 万以上', min: 80000, max: null },
] as const
