/**
 * 《未来智能家蓝图》全人话真数据叙事与预算守恒模型（Issue #890）：
 * - 100% 由本屋真实房间、真实点位与真实报价动态生成，严禁虚构未配置设备的假功能；
 * - 无门锁绝不提指纹开锁，无窗帘绝不提自动拉帘，无水浸/烟感绝不提漏水/烟雾报警，无摄像头绝不提视频隐私；
 * - 预算结构占比桶按分（整数）精确汇总，严格守恒 `sum(amount) === deck.deviceTotal + deck.serviceTotal`。
 */
import { categoryOfType, deviceTypeOf } from '@/lib/device-types'
import { resolveRoomType } from '@/components/room-icon-badge'
import type { AreaType } from '@/lib/area-types'
import type { ProjectDocsData } from '@/lib/project-docs'

import type { DeckItem, DeckModel, DeckPoint } from '../deck/model'
import type { OwnerDeckPoint, OwnerWiringReminder } from './model'

export type OwnerStoryDeviceChip = {
  deviceType: string
  label: string
  count: number
  imageUrl: string | null
}

export type OwnerValuePillar = {
  key: 'convenience' | 'lighting' | 'safety' | 'foundation'
  title: string
  headline: string
  detail: string
  footprint: string
}

export type OwnerDayMoment = {
  id: string
  key: 'morning' | 'leave' | 'guard' | 'home' | 'evening' | 'night'
  time: string
  title: string
  painPoint: string
  experience: string
  devices: OwnerStoryDeviceChip[]
  roomsLabel: string
}

export type OwnerRoomStory = {
  key: string
  floorName: string
  roomName: string
  areaType: AreaType
  theme: string
  highlights: string[]
  devices: OwnerStoryDeviceChip[]
  totalPoints: number
}

export type OwnerDesignPrinciple = {
  key: 'stability' | 'usability' | 'safety-privacy' | 'maintenance'
  indexLabel: string
  title: string
  pitfall: string
  solution: string
  benefit: string
  basisLabel: string
}

export type OwnerBudgetBucketKey =
  | 'lighting'
  | 'control'
  | 'security'
  | 'curtain'
  | 'network-hub'
  | 'comfort'
  | 'service'

export type OwnerBudgetBucket = {
  key: OwnerBudgetBucketKey
  label: string
  hint: string
  color: string
  amount: number
  percent: number
  itemCount: number
}

const SWITCH_TYPES = new Set(['switch-1', 'switch-2', 'switch-3', 'switch-4'])
const MAIN_LIGHT_TYPES = new Set([
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'track-light',
  'wall-light',
  'panel-light',
  'other-light',
])
const ALL_LIGHT_CHIP_ORDER = [
  'light-strip',
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'wall-light',
  'track-light',
  'panel-light',
  'other-light',
]
const NET_TYPES = new Set(['ac-router', 'ap-node', 'ceiling-ap', 'network-panel'])
const SAFETY_TYPES = new Set([
  'water-sensor',
  'smoke-sensor',
  'contact-sensor',
  'smart-lock',
  'camera',
  'doorbell',
])

const safeNonNegative = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}
/** 统一按分四舍五入（+1e-9 规避 IEEE754 如 1.005 * 100 === 100.49999999999999 舍错 1 分）。 */
export const toCents = (amount: number): number => Math.round(amount * 100 + 1e-9)

/** 房间按日常居家动线排序：玄关 → 客厅 → 餐厅 → 厨房 → 主卧 → 次卧/儿童 → 书房/影音 → 卫浴 → 阳台/其余 */
const ROOM_ROUTE_ORDER: Record<AreaType, number> = {
  entrance: 1,
  porch: 2,
  living: 3,
  dining: 4,
  kitchen: 5,
  bedroom: 6,
  kids: 7,
  study: 8,
  theater: 9,
  leisure: 10,
  bathroom: 11,
  balcony: 12,
  terrace: 13,
  laundry: 14,
  closet: 15,
  corridor: 16,
  stairs: 17,
  garage: 18,
  utility: 19,
  other: 20,
}

const ROOM_SHORT_NAME: Readonly<Record<string, string>> = {
  'switch-1': '单键开关',
  'switch-2': '双键开关',
  'switch-3': '三键开关',
  'switch-4': '四键开关',
  'touch-panel': '中控屏',
  downlight: '筒灯',
  spotlight: '射灯',
  'light-strip': '灯带',
  'ceiling-light': '吸顶灯',
  'pendant-light': '吊灯',
  'wall-light': '壁灯',
  'track-light': '轨道灯',
  'panel-light': '平板灯',
  'curtain-track': '电动窗帘',
  'motion-sensor': '人体存在',
  'water-sensor': '水浸',
  'smoke-sensor': '烟感',
  'contact-sensor': '门窗磁',
  'temp-sensor': '温湿度',
  'smart-lock': '智能门锁',
  doorbell: '可视门铃',
  camera: '摄像机',
  'ceiling-ap': '吸顶 AP',
  'ap-node': 'AP 节点',
  'ac-router': '主路由',
  'network-panel': '网络面板',
  gateway: '中枢网关',
  'vrf-controller': '空调网关',
  speaker: '智能音箱',
  socket: '智能插座',
}

const shortDeviceLabel = (deviceType: string) =>
  ROOM_SHORT_NAME[deviceType] ?? deviceTypeOf(deviceType)?.name ?? '智能设备'

function countByType(points: readonly DeckPoint[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const p of points) m.set(p.deviceType, (m.get(p.deviceType) ?? 0) + 1)
  return m
}

function hasAny(counts: Map<string, number>, types: Iterable<string>): boolean {
  for (const t of types) {
    if ((counts.get(t) ?? 0) > 0) return true
  }
  return false
}

function sumTypes(counts: Map<string, number>, types: Iterable<string>): number {
  let s = 0
  for (const t of types) s += counts.get(t) ?? 0
  return s
}

function pickChips(
  counts: Map<string, number>,
  imageByType: Readonly<Record<string, string>>,
  types: readonly string[],
  max = 4,
): OwnerStoryDeviceChip[] {
  const out: OwnerStoryDeviceChip[] = []
  for (const t of types) {
    const count = counts.get(t) ?? 0
    if (count <= 0) continue
    out.push({
      deviceType: t,
      label: shortDeviceLabel(t),
      count,
      imageUrl: imageByType[t] ?? null,
    })
    if (out.length >= max) break
  }
  return out
}

function roomsWithTypes(
  points: readonly DeckPoint[],
  types: readonly string[],
  preferAreaTypes?: readonly AreaType[],
): string {
  const set = new Set(types)
  const roomCounts = new Map<string, number>()
  for (const p of points) {
    if (!set.has(p.deviceType)) continue
    const r = p.room?.trim()
    if (!r || r === '公共区域') continue
    roomCounts.set(r, (roomCounts.get(r) ?? 0) + 1)
  }
  const sortRooms = (names: string[]) =>
    names.sort(
      (a, b) =>
        ROOM_ROUTE_ORDER[resolveRoomType(a)] - ROOM_ROUTE_ORDER[resolveRoomType(b)] ||
        (a.includes('主卧') ? 0 : 1) - (b.includes('主卧') ? 0 : 1) ||
        (roomCounts.get(b) ?? 0) - (roomCounts.get(a) ?? 0) ||
        a.localeCompare(b, 'zh-CN'),
    )

  let ordered = sortRooms([...roomCounts.keys()])
  if (preferAreaTypes?.length) {
    const preferSet = new Set<AreaType>(preferAreaTypes)
    const preferred = ordered.filter((r) => preferSet.has(resolveRoomType(r)))
    if (preferred.length > 0) ordered = preferred
  }
  if (ordered.length === 0) return '全屋联动'
  if (ordered.length <= 3) return ordered.join('、')
  return `${ordered.slice(0, 3).join('、')}等 ${ordered.length} 个空间`
}

function buildOneLiner(roomCount: number, counts: Map<string, number>): string {
  const highlights: string[] = []
  if (hasAny(counts, ['smart-lock', 'contact-sensor', 'doorbell'])) highlights.push('进门迎宾')
  if (hasAny(counts, ['motion-sensor'])) highlights.push('无感起夜')
  if (hasAny(counts, ['water-sensor', 'smoke-sensor'])) highlights.push('水火预警')
  if (hasAny(counts, ['curtain-track'])) highlights.push('定时窗帘')
  if (hasAny(counts, NET_TYPES)) highlights.push('全屋好网')
  if (
    highlights.length === 0 &&
    hasAny(counts, [...SWITCH_TYPES, ...MAIN_LIGHT_TYPES, 'light-strip'])
  ) {
    highlights.push('一键场景灯光')
  }
  const spacePart = roomCount > 0 ? `覆盖 ${roomCount} 个日常空间，` : ''
  const highlightPart =
    highlights.length > 0 ? `把${highlights.slice(0, 3).join('、')}` : '把常用灯光控制'
  return `${spacePart}${highlightPart}一次融进居住动线，好住、省心、不折腾。`
}

/** P01：4 张「生活获得感」卡（严守本屋实有设备，零虚构） */
export function buildValuePillars(
  points: readonly OwnerDeckPoint[],
  roomCount: number,
): { oneLiner: string; pillars: OwnerValuePillar[] } {
  const counts = countByType(points)
  const hasSwitch = hasAny(counts, SWITCH_TYPES)
  const hasLight = hasAny(counts, [...MAIN_LIGHT_TYPES, 'light-strip'])
  const hasCurtain = hasAny(counts, ['curtain-track'])
  const hasLock = hasAny(counts, ['smart-lock'])
  const hasDoorbell = hasAny(counts, ['doorbell'])
  const hasMotion = hasAny(counts, ['motion-sensor'])
  const hasWater = hasAny(counts, ['water-sensor'])
  const hasSmoke = hasAny(counts, ['smoke-sensor'])
  const hasContact = hasAny(counts, ['contact-sensor'])
  const hasRealCamera = hasAny(counts, ['camera'])
  const hasNet = hasAny(counts, NET_TYPES)
  const hasGateway = hasAny(counts, ['gateway'])
  const hasPanel = hasAny(counts, ['touch-panel'])
  const hasVrf = hasAny(counts, ['vrf-controller'])

  const pillars: OwnerValuePillar[] = []

  // 1) 便捷省心
  const convParts: string[] = []
  if (hasLock) convParts.push('开门自动亮灯')
  if (hasCurtain) convParts.push('窗帘早开晚合')
  if (hasPanel) convParts.push('墙面大屏一键切换场景')
  else if (hasSwitch) convParts.push('出门一键关全屋灯')
  pillars.push({
    key: 'convenience',
    title: '便捷省心',
    headline: hasLock || hasCurtain ? '动动脚就能完成的事，不再用手' : '全屋灯光，一键收放自如',
    detail:
      convParts.length > 0
        ? `围绕${convParts.join('、')}设计日常动线，少跑腿、少忘关。`
        : '按常用动线整理控制逻辑，回家与睡前操作更顺手。',
    footprint: `${Math.max(1, roomCount)} 个空间`,
  })

  // 2) 健康好光
  const lightCount = sumTypes(counts, [...MAIN_LIGHT_TYPES, 'light-strip'])
  if (hasLight || hasMotion) {
    const lightParts: string[] = []
    if (hasAny(counts, ['downlight', 'spotlight'])) lightParts.push('重点洗墙与柔和基础光')
    if (hasAny(counts, ['light-strip'])) lightParts.push('低位氛围灯带')
    if (hasMotion) lightParts.push('起夜柔和微光不晃眼')
    pillars.push({
      key: 'lighting',
      title: '健康好光',
      headline: hasMotion ? '白天明亮通透，深夜柔和护眼' : '见光不见灯，层次更舒服',
      detail: `结合${lightParts.join('、') || '分区照明设计'}，会客、用餐、休息各有舒服的光。`,
      footprint: lightCount > 0 ? `${lightCount} 处照明` : '动线感应',
    })
  }

  // 3) 主动安全（仅在确有安全相关设备时提安全告警；否则诚实切换为「可靠好维护」）
  const safetyCount = sumTypes(counts, SAFETY_TYPES)
  if (safetyCount > 0) {
    const items: string[] = []
    if (hasWater) items.push('漏水告警')
    if (hasSmoke) items.push('烟雾预警')
    if (hasContact) items.push('门窗异动提醒')
    if (hasRealCamera) items.push('视频看护')
    if (hasDoorbell) items.push('门前动态提醒')
    if (hasLock) items.push('门锁异常提醒')
    pillars.push({
      key: 'safety',
      title: '主动安全',
      headline: '看不见的角落，替你 24 小时盯紧',
      detail: `通过${items.join('、')}，出门或熟睡时异常早发现、早推送手机。`,
      footprint: `${safetyCount} 处守护`,
    })
  } else {
    pillars.push({
      key: 'safety',
      title: '长久可靠',
      headline: '老人小孩照常按开关就管用',
      detail: '保留传统直觉式墙壁按键手感，不逼全家人学复杂手机操作。',
      footprint: `${sumTypes(counts, SWITCH_TYPES) || points.length} 处交互`,
    })
  }

  // 4) 稳态基座
  const baseParts: string[] = []
  if (hasNet) baseParts.push('独立 AP 覆盖')
  if (hasGateway) baseParts.push('有线中枢本地运行')
  if (hasSwitch) baseParts.push('零火线稳定供电')
  if (hasVrf) baseParts.push('空调总线直连')
  pillars.push({
    key: 'foundation',
    title: '稳态基座',
    headline: hasGateway ? '断网也不瘫痪，住十年都稳' : '先打好水电底子，不留返工坑',
    detail:
      baseParts.length > 0
        ? `底层采用${baseParts.join('、')}，比拼凑式单品更稳更安静。`
        : '提前规划电源与安装位置，留出将来平滑扩展的空间。',
    footprint: hasNet
      ? `${sumTypes(counts, NET_TYPES)} 处网络`
      : hasGateway
        ? '本地中枢'
        : '预留规范',
  })

  return { oneLiner: buildOneLiner(roomCount, counts), pillars: pillars.slice(0, 4) }
}

/** P02：「你家的一天」24 小时真实智能生活故事轴（严守实有设备，无对应设备绝不硬凑） */
export function buildDayMoments(
  points: readonly OwnerDeckPoint[],
  imageByType: Readonly<Record<string, string>>,
): OwnerDayMoment[] {
  const counts = countByType(points)
  const hasSwitch = hasAny(counts, SWITCH_TYPES)
  const hasMainLight = hasAny(counts, MAIN_LIGHT_TYPES)
  const hasStrip = hasAny(counts, ['light-strip'])
  const hasAnyLight = hasMainLight || hasStrip || hasSwitch
  const hasCurtain = hasAny(counts, ['curtain-track'])
  const hasLock = hasAny(counts, ['smart-lock'])
  const hasDoorbell = hasAny(counts, ['doorbell'])
  const hasContact = hasAny(counts, ['contact-sensor'])
  const hasMotion = hasAny(counts, ['motion-sensor'])
  const hasWater = hasAny(counts, ['water-sensor'])
  const hasSmoke = hasAny(counts, ['smoke-sensor'])
  const hasRealCamera = hasAny(counts, ['camera'])
  const hasPanel = hasAny(counts, ['touch-panel'])
  const hasSpeaker = hasAny(counts, ['speaker'])
  const hasVrf = hasAny(counts, ['vrf-controller'])
  const hasBedroomCurtain = points.some(
    (p) =>
      p.deviceType === 'curtain-track' &&
      ['bedroom', 'kids'].includes(resolveRoomType(p.room ?? '')),
  )

  const moments: OwnerDayMoment[] = []

  // 07:30 晨起唤醒
  if (hasCurtain || (hasSpeaker && hasAnyLight)) {
    const expParts: string[] = []
    if (hasBedroomCurtain) expParts.push('卧室电动窗帘按设定时间缓缓拉开，用自然光线柔和唤醒')
    else if (hasCurtain) expParts.push('电动窗帘按设定时间缓缓拉开，自然光照进室内')
    if (hasSpeaker) expParts.push('音箱同步轻声播报天气与出门提醒')
    else if (hasMainLight || hasStrip) expParts.push('如遇阴天，柔光按早间模式温和补亮')
    const used = ['curtain-track', 'speaker', ...ALL_LIGHT_CHIP_ORDER, 'switch-1', 'switch-2']
    moments.push({
      id: 'day-morning',
      key: 'morning',
      time: '07:30',
      title: '晨起自然醒',
      painPoint: '告别刺耳闹钟和摸黑找开关',
      experience: `${expParts.join('，')}，起床更有精神。`,
      devices: pickChips(counts, imageByType, used, 3),
      roomsLabel: roomsWithTypes(
        points,
        hasCurtain ? ['curtain-track'] : ['speaker', ...ALL_LIGHT_CHIP_ORDER],
        hasBedroomCurtain ? ['bedroom', 'kids'] : undefined,
      ),
    })
  } else if (hasAnyLight) {
    const used = [...ALL_LIGHT_CHIP_ORDER, 'switch-1', 'switch-2', 'switch-3', 'switch-4']
    moments.push({
      id: 'day-morning',
      key: 'morning',
      time: '07:30',
      title: '轻松开启早晨',
      painPoint: '告别起床时全屋大灯骤亮刺眼',
      experience: '按预设早晨模式柔和点亮动线灯具，洗漱穿衣光线更舒适。',
      devices: pickChips(counts, imageByType, used, 3),
      roomsLabel: roomsWithTypes(points, used, ['bedroom', 'kids', 'bathroom']),
    })
  }

  // 08:30 安心离家
  if (hasAnyLight && (hasLock || hasContact || hasCurtain || hasPanel || hasRealCamera)) {
    const triggerText = hasLock
      ? '出门反锁入户门锁'
      : hasPanel
        ? '玄关中控屏轻点「离家」'
        : '玄关一键触发离家'
    const actions: string[] = ['关闭全屋照明']
    if (hasCurtain) actions.push('合拢电动窗帘')
    if (hasVrf) actions.push('切换空调离家节能')
    if (hasRealCamera || hasContact) actions.push('开启门窗与安防提醒')
    const used = [
      'smart-lock',
      'touch-panel',
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
      'curtain-track',
      'vrf-controller',
      'camera',
      'contact-sensor',
    ]
    moments.push({
      id: 'day-leave',
      key: 'leave',
      time: '08:30',
      title: '安心一键离家',
      painPoint: '再也不用换完鞋又跑回卧室查灯',
      experience: `${triggerText}，系统自动${actions.join('、')}，省心又省电。`,
      devices: pickChips(counts, imageByType, used, 3),
      roomsLabel: '全屋联动',
    })
  }

  // 12:30 离家守护（严格区分 camera 与 doorbell，零硬编码假痛点）
  if (hasWater || hasSmoke || hasRealCamera || hasDoorbell || hasContact) {
    const checks: string[] = []
    const pains: string[] = []
    const used: string[] = []
    if (hasWater) {
      checks.push('厨卫渗漏')
      pains.push('漏水')
      used.push('water-sensor')
    }
    if (hasSmoke) {
      checks.push('厨房烟雾')
      pains.push('忘关火起烟')
      used.push('smoke-sensor')
    }
    if (hasContact) {
      checks.push('门窗异常开启')
      pains.push('门窗没关严')
      used.push('contact-sensor')
    }
    if (hasRealCamera) {
      checks.push('室内外画面异动')
      pains.push('陌生异动')
      used.push('camera')
    }
    if (hasDoorbell) {
      checks.push('门前异常停留')
      if (!hasRealCamera) pains.push('门前访客动态')
      used.push('doorbell')
    }
    const followUp = hasRealCamera
      ? '并留存关键事件画面'
      : hasDoorbell
        ? '并提醒查看门前动态'
        : '并标明具体空间位置'
    moments.push({
      id: 'day-guard',
      key: 'guard',
      time: '12:30',
      title: '白天静默守护',
      painPoint: `上班出差最怕家里${pains.join('、')}`,
      experience: `全天盯紧${checks.join('、')}，一旦发现异常立即推送手机${followUp}。`,
      devices: pickChips(counts, imageByType, used, 3),
      roomsLabel: roomsWithTypes(points, used),
    })
  }

  // 18:30 温暖归家
  if ((hasLock || hasDoorbell || hasContact) && hasAnyLight) {
    const howOpen = hasLock
      ? '打开入户门锁的一刻'
      : hasContact
        ? '推开入户门的瞬间'
        : '入户门铃/猫眼感应归家'
    const res: string[] = ['玄关与常用区域柔和亮灯']
    if (hasCurtain) res.push('客厅窗帘按日落时段自动开合')
    if (hasVrf) res.push('空调切回舒适模式')
    const used = [
      'smart-lock',
      'doorbell',
      'contact-sensor',
      ...ALL_LIGHT_CHIP_ORDER,
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
      'curtain-track',
      'vrf-controller',
    ]
    moments.push({
      id: 'day-home',
      key: 'home',
      time: '18:30',
      title: '温暖归家迎宾',
      painPoint: '拎满菜和快递时摸黑找玄关开关',
      experience: `${howOpen}，${res.join('、')}，把疲惫留在门外。`,
      devices: pickChips(counts, imageByType, used, 3),
      roomsLabel: roomsWithTypes(
        points,
        ['smart-lock', 'doorbell', 'contact-sensor', ...ALL_LIGHT_CHIP_ORDER],
        ['entrance', 'porch', 'living'],
      ),
    })
  }

  // 20:00 餐客与观影
  if ((hasCurtain && (hasMainLight || hasStrip || hasSwitch)) || (hasMainLight && hasStrip)) {
    const actions: string[] = []
    if (hasMainLight) actions.push('主灯渐暗退场')
    else if (hasSwitch) actions.push('关闭客厅主照明回路')
    if (hasStrip) actions.push('只留柔和低位氛围灯带')
    if (hasCurtain) actions.push('电动窗帘静音合拢')
    const used = [
      'touch-panel',
      'curtain-track',
      ...ALL_LIGHT_CHIP_ORDER,
      'switch-2',
      'switch-3',
      'switch-4',
    ]
    moments.push({
      id: 'day-evening',
      key: 'evening',
      time: '20:00',
      title: '餐客聚会与观影',
      painPoint: hasCurtain ? '看电影前要挨个关灯、拉窗帘太扫兴' : '看电影或聚餐前要逐个调灯太麻烦',
      experience: `${hasPanel ? '轻点中控屏' : '一键切换'}「观影」氛围，${actions.join('、')}，秒变沉浸影厅。`,
      devices: pickChips(counts, imageByType, used, 3),
      roomsLabel: roomsWithTypes(
        points,
        ['curtain-track', ...ALL_LIGHT_CHIP_ORDER],
        ['living', 'dining', 'theater'],
      ),
    })
  }

  // 23:30 晚安与深夜起夜
  if (hasMotion && hasAnyLight) {
    const used = [
      'motion-sensor',
      ...ALL_LIGHT_CHIP_ORDER,
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
    ]
    moments.push({
      id: 'day-night',
      key: 'night',
      time: '23:30',
      title: '晚安与深夜起夜',
      painPoint: '冬天不想下床关灯，半夜开顶灯又晃醒家人',
      experience: `睡前一键收灯；深夜有人经过时自动${hasStrip ? '点亮柔和微光灯带' : '开启低位护眼照明'}，离开后静默熄灭。`,
      devices: pickChips(counts, imageByType, used, 3),
      roomsLabel: roomsWithTypes(points, ['motion-sensor']),
    })
  } else if (hasAnyLight) {
    const used = [...ALL_LIGHT_CHIP_ORDER, 'switch-1', 'switch-2', 'switch-3', 'switch-4']
    moments.push({
      id: 'day-night',
      key: 'night',
      time: '23:30',
      title: '晚安一键息灯',
      painPoint: '冬天睡前还要下床跑遍客厅关灯',
      experience: '躺在床上就近轻按床头开关即可关闭对应区域灯光，安心入睡。',
      devices: pickChips(counts, imageByType, used, 3),
      roomsLabel: roomsWithTypes(points, used, ['bedroom', 'kids']),
    })
  }

  return moments.slice(0, 6)
}

function buildRoomCopy(
  areaType: AreaType,
  counts: Map<string, number>,
): { theme: string; highlights: string[] } {
  const hasSwitch = hasAny(counts, SWITCH_TYPES)
  const hasMainLight = hasAny(counts, MAIN_LIGHT_TYPES)
  const hasStrip = hasAny(counts, ['light-strip'])
  const hasCurtain = hasAny(counts, ['curtain-track'])
  const hasMotion = hasAny(counts, ['motion-sensor'])
  const hasWater = hasAny(counts, ['water-sensor'])
  const hasSmoke = hasAny(counts, ['smoke-sensor'])
  const hasLock = hasAny(counts, ['smart-lock'])
  const hasDoorbell = hasAny(counts, ['doorbell'])
  const hasContact = hasAny(counts, ['contact-sensor'])
  const hasCamera = hasAny(counts, ['camera'])
  const hasNet = hasAny(counts, NET_TYPES)
  const hasPanel = hasAny(counts, ['touch-panel'])
  const hasGateway = hasAny(counts, ['gateway'])
  const hasVrf = hasAny(counts, ['vrf-controller'])
  const hasTemp = hasAny(counts, ['temp-sensor'])
  const hasSpeaker = hasAny(counts, ['speaker'])

  const highlights: string[] = []
  let theme = ''

  if (areaType === 'entrance' || areaType === 'porch') {
    theme = hasLock
      ? '推门就亮灯，出门一键安心收尾'
      : hasPanel
        ? '全屋总控门户，进出顺手切换'
        : '入户第一束光，拎满东西不摸黑'
    if (hasLock) highlights.push('门锁联动迎宾亮灯，告别拎重物摸黑找开关。')
    if (hasDoorbell) highlights.push('门前异常停留与访客画面直推手机，独居更踏实。')
    if (hasSwitch || hasPanel) highlights.push('玄关集控位出门轻按一次，告别逐屋查灯。')
    if (hasContact) highlights.push('入户门未关好或异常开启时即时提醒家人。')
  } else if (areaType === 'kitchen') {
    theme =
      hasWater && hasSmoke
        ? '备菜明亮不背光，水火安全全天有人盯'
        : hasWater
          ? '明亮好做饭，台盆下漏水早预警'
          : hasSmoke
            ? '清晰料理光线，烟雾异常第一时间提醒'
            : '清爽明亮的操作光，下厨不刺眼不背光'
    if (hasMainLight || hasStrip) highlights.push('重点照亮切菜区与台面，夜晚下厨光线均匀通透。')
    if (hasWater) highlights.push('水浸探头贴地守在净水器/水槽下，渗漏秒推送。')
    if (hasSmoke) highlights.push('烟雾报警器持续值守，异常浓烟及时发出告警。')
    if (hasSwitch) {
      highlights.push(
        hasSpeaker
          ? '墙壁开关支持手按与语音联动，油手时更顺心。'
          : '墙壁开关面板利落好擦洗，手按直达主副灯回路。',
      )
    }
  } else if (areaType === 'bathroom') {
    theme = hasMotion
      ? hasWater
        ? '湿手免按开关、起夜不晃眼、漏水早预警'
        : '人来灯亮、人走缓灭，深夜如厕不刺眼'
      : hasWater
        ? '明亮防潮照明，干湿区渗漏早知道'
        : '清爽防眩照明，早晚洗漱更舒适'
    if (hasMotion) highlights.push('人体存在感应控制灯光，湿手免摸开关、久坐不误关。')
    if (hasWater) highlights.push('洗衣机/洗手台旁贴地防漏水，泡地板前及时知晓。')
    if (hasMainLight || hasSwitch) highlights.push('按日夜时段匹配亮度，清晨清醒、深夜柔和。')
  } else if (areaType === 'bedroom' || areaType === 'kids') {
    theme = hasCurtain
      ? '冬天不用下床关灯，晨光按时叫醒你'
      : hasMotion
        ? '躺下就近全关，半夜起身微光不晃眼'
        : '睡前顺手关灯，休息光线更温柔'
    if (hasCurtain) highlights.push('电动窗帘按作息自动早开晚合，周末也能安心睡懒觉。')
    if (hasSwitch) highlights.push('床头与门口同步控制，冬天再也不用钻出被窝关灯。')
    if (hasMotion) highlights.push('夜间下床自动亮起柔和微光，不打扰枕边人。')
    if (hasTemp) highlights.push('实时掌握室内温湿度，换季照顾老人孩子更贴心。')
  } else if (areaType === 'living' || areaType === 'dining' || areaType === 'theater') {
    theme = hasCurtain
      ? '会客明亮、观影一键入戏的家庭主场'
      : hasMainLight && hasStrip
        ? '见光不见灯，会客与放松随心切氛围'
        : '全家高频活动区，灯光与控制更顺手'
    if (hasMainLight || hasStrip) highlights.push('基础照明搭配氛围层次，吃饭显色好、看剧不反光。')
    if (hasCurtain) highlights.push('电动窗帘一键开合，白天防晒护家具、晚上秒遮光。')
    if (hasPanel) highlights.push('大屏中控集中呈现常用场景，老人小孩一眼会点。')
    if (hasVrf) highlights.push('空调接入统一场景，回家前或聚会时温度更舒适。')
    if (hasSpeaker) highlights.push('开放台面轻声唤一句，不用找手机也能切灯光。')
  } else if (areaType === 'study') {
    theme = '专注办公光线均匀，久坐不累眼'
    if (hasMainLight || hasStrip) highlights.push('分层照明减少屏幕反光，晚间阅读办公更舒适。')
    if (hasCurtain) highlights.push('西晒时段自动半合遮光，保持屏幕清晰柔和。')
  } else if (areaType === 'balcony' || areaType === 'terrace' || areaType === 'laundry') {
    theme = hasWater ? '晾晒洗衣顺手，管路漏水早发现' : '日常家务区照明清晰，进出更方便'
    if (hasWater) highlights.push('洗衣机排水口附近布防，渗漏异常第一时间提醒。')
    if (hasMainLight || hasSwitch) highlights.push('夜晚晾衣收衣光线充足，联动开关随手即关。')
  } else if (areaType === 'garage' || areaType === 'utility') {
    theme = '暗区自动补光，出入与收纳更安心'
    if (hasMotion || hasMainLight) highlights.push('进出空间即时照亮，双手搬东西也不摸黑。')
    if (hasWater) highlights.push('设备管路旁贴地检测渗水，减少隐蔽角落隐患。')
  } else {
    theme = hasCurtain
      ? '兼顾采光遮光与灵活照明的百变空间'
      : hasMotion
        ? '经过即亮、离开缓灭的无感照明动线'
        : '贴合日常动线的灯光与基础控制'
    if (hasMotion) highlights.push('有人走过即刻柔光指引，离开后自动熄灭，不摸黑不费电。')
    if (hasCurtain) highlights.push('电动窗帘随作息自动开合，切换阅读、办公与休息更自在。')
    if (hasMainLight && hasStrip) highlights.push('基础光与氛围灯带分层配合，白天清爽、夜晚温和。')
    else if (hasSwitch || hasMainLight) highlights.push('按动线就近布控，减少多余折返操作。')
  }

  // 补充真实存在的通用亮点（最多 3 条）
  if (hasNet && highlights.length < 3) {
    highlights.push(
      hasSpeaker
        ? '独立网络节点就近覆盖，刷视频与语音指令响应稳。'
        : '独立网络节点就近覆盖，刷视频与办公连线更稳。',
    )
  }
  if (hasGateway && highlights.length < 3) {
    highlights.push('中枢网关常驻本地执行核心联动，断网仍稳跑。')
  }
  if (hasCamera && highlights.length < 3) {
    highlights.push('按需查看空间安全画面，离家外出更安心。')
  }
  if (highlights.length === 0) {
    highlights.push('围绕本空间实际布置设备设定常用控制，简单直观。')
  }

  return { theme, highlights: highlights.slice(0, 3) }
}

const ROOM_CHIP_PRIORITY = new Set([
  'smart-lock',
  'doorbell',
  'water-sensor',
  'smoke-sensor',
  'motion-sensor',
  'contact-sensor',
  'curtain-track',
  'touch-panel',
  'camera',
  'vrf-controller',
])

/** P03（>6 间自动分页）逐个房间设计解读卡（2F+ 多楼层按楼层+房间独立分组，保留楼层徽章） */
export function buildRoomStories(
  allPoints: readonly OwnerDeckPoint[],
  imageByType: Readonly<Record<string, string>>,
  floorCount: number,
  sheetFloorById?: ReadonlyMap<string, string>,
): OwnerRoomStory[] {
  const byRoom = new Map<string, { floorName: string; roomName: string; pts: OwnerDeckPoint[] }>()
  for (const p of allPoints) {
    const roomName = p.room?.trim() || '公共区域'
    const floorName = floorCount > 1 && p.sheetId ? (sheetFloorById?.get(p.sheetId) ?? '') : ''
    const key = floorName ? `${floorName}\0${roomName}` : roomName
    const existing = byRoom.get(key)
    if (existing) existing.pts.push(p)
    else byRoom.set(key, { floorName, roomName, pts: [p] })
  }

  const stories: OwnerRoomStory[] = []
  for (const [key, entry] of byRoom.entries()) {
    const areaType = resolveRoomType(entry.roomName)
    const counts = countByType(entry.pts)
    const { theme, highlights } = buildRoomCopy(areaType, counts)
    // 优先展示文案中涉及的关键体验/安全设备（门锁/水浸/烟感/感应/窗帘等），确保图文严格对应
    const sortedTypes = [...counts.entries()]
      .sort((a, b) => {
        const pa = ROOM_CHIP_PRIORITY.has(a[0]) ? 0 : 1
        const pb = ROOM_CHIP_PRIORITY.has(b[0]) ? 0 : 1
        return pa - pb || b[1] - a[1] || a[0].localeCompare(b[0])
      })
      .map(([t]) => t)
    stories.push({
      key,
      floorName: entry.floorName,
      roomName: entry.roomName,
      areaType,
      theme,
      highlights,
      devices: pickChips(counts, imageByType, sortedTypes, 8),
      totalPoints: entry.pts.length,
    })
  }

  stories.sort(
    (a, b) =>
      a.floorName.localeCompare(b.floorName, 'zh-CN', { numeric: true }) ||
      (a.roomName === '公共区域' ? 1 : 0) - (b.roomName === '公共区域' ? 1 : 0) ||
      ROOM_ROUTE_ORDER[a.areaType] - ROOM_ROUTE_ORDER[b.areaType] ||
      (a.roomName.includes('主卧') ? 0 : 1) - (b.roomName.includes('主卧') ? 0 : 1) ||
      b.totalPoints - a.totalPoints ||
      a.roomName.localeCompare(b.roomName, 'zh-CN'),
  )
  return stories
}

/** P04/P05：看不见但最值钱的 4 项「硬核安全与避坑设计」（严守本屋实有设备） */
export function buildDesignPrinciples(points: readonly OwnerDeckPoint[]): OwnerDesignPrinciple[] {
  const counts = countByType(points)
  const hasSwitch = hasAny(counts, SWITCH_TYPES)
  const hasGateway = hasAny(counts, ['gateway'])
  const hasNet = hasAny(counts, NET_TYPES)
  const hasPanel = hasAny(counts, ['touch-panel'])
  const hasSpeaker = hasAny(counts, ['speaker'])
  const hasMotion = hasAny(counts, ['motion-sensor'])
  const hasWater = hasAny(counts, ['water-sensor'])
  const hasSmoke = hasAny(counts, ['smoke-sensor'])
  const hasContact = hasAny(counts, ['contact-sensor'])
  const hasDoorbell = hasAny(counts, ['doorbell'])
  const hasLock = hasAny(counts, ['smart-lock'])
  const hasCamera = hasAny(counts, ['camera'])
  const hasLight = hasAny(counts, [...MAIN_LIGHT_TYPES, 'light-strip'])
  const hasCurtain = hasAny(counts, ['curtain-track'])

  const stabilityParts: string[] = []
  if (hasSwitch) stabilityParts.push('全屋预留零火线开关')
  if (hasGateway) stabilityParts.push('有线中枢网关本地执行')
  if (hasNet) stabilityParts.push('独立 AP 超六类网线直连')

  const usabilityParts: string[] = ['保留直觉式物理按键']
  if (hasPanel) usabilityParts.push('墙面大屏场景直点')
  if (hasSpeaker) usabilityParts.push('自然语音辅助')
  if (hasMotion) usabilityParts.push('常用动线自动感应')

  const usabilityBenefits: string[] = ['习惯按墙面就按墙面']
  if (hasMotion) usabilityBenefits.push('腾不出手就靠感应')
  if (hasSpeaker) usabilityBenefits.push('一句语音就能切换')
  if (hasPanel) usabilityBenefits.push('点大屏秒切场景')

  const safetyParts: string[] = []
  if (hasWater) safetyParts.push('厨卫水浸预警')
  if (hasSmoke) safetyParts.push('烟雾异常告警')
  if (hasContact) safetyParts.push('门窗异常开启提醒')
  if (hasLock) safetyParts.push('入户门锁状态提醒')
  if (hasDoorbell) safetyParts.push('门前访客动态通知')
  if (hasCamera) safetyParts.push('摄像头支持居家隐私遮挡/按需查看')

  const maintParts: string[] = []
  if (hasSwitch) maintParts.push('取消传统双控复杂穿线，省工费也省返工')
  if (hasLight) maintParts.push('灯具驱动藏于检修口，后期更换不用拆吊顶')
  if (hasCurtain) maintParts.push('窗帘盒电源一次预留到位，告别明线拖挂')

  return [
    {
      key: 'stability',
      indexLabel: '01',
      title: '稳态不掉线',
      pitfall: '用单火开关拼凑或塞进金属弱电箱，隔三差五闪断、离线、开灯慢半拍。',
      solution:
        stabilityParts.length > 0
          ? `本方案前置采用${stabilityParts.join(' + ')}。`
          : '本方案在规划阶段先厘清强弱电与网络基础位置，留足稳定余量。',
      benefit: hasGateway
        ? '就算宽带临时中断，本地基础开关与核心联动照样毫秒响应。'
        : '底层供电与网络通畅，入住后更稳更少操心。',
      basisLabel: hasNet ? '网络 + 供电' : hasGateway ? '本地中枢' : '供电规范',
    },
    {
      key: 'usability',
      indexLabel: '02',
      title: '老人小孩零门槛',
      pitfall: '全靠手机 App 控制，家里长辈记不住、小孩按不懂，换个保姆还要写说明书。',
      solution: `本方案坚持${usabilityParts.join(' + ')}，多重入口并行互不抢活。`,
      benefit: `${usabilityBenefits.join('，')}，全家人上手零压力。`,
      basisLabel: '全龄友好',
    },
    {
      key: 'safety-privacy',
      indexLabel: '03',
      title:
        safetyParts.length > 0
          ? hasCamera
            ? '主动安全与隐私守护'
            : '主动安全预警'
          : '清爽透明无隐藏套路',
      pitfall:
        safetyParts.length > 0
          ? hasCamera
            ? '出了漏水泡地板或出门忘锁门才追悔莫及，乱装设备又担心隐私外泄。'
            : '出了漏水泡地板或出门忘锁门才追悔莫及，普通装修很难第一时间得知。'
          : '很多报价单混写模糊套餐，后期加项不断、实际用不到的设备塞满墙。',
      solution:
        safetyParts.length > 0
          ? `围绕本屋实际配置了${safetyParts.join('、')}。`
          : '本方案只围绕本屋真实房间布置必要设备，每一处都能在报价单里核对清楚。',
      benefit:
        safetyParts.length > 0
          ? hasCamera
            ? '风险提前通知到人，同时尊重日常居家隐私边界。'
            : '风险提前通知到人，出门或熟睡时更安心。'
          : '每一分钱花在看得到、用得上的日常体验里。',
      basisLabel: safetyParts.length > 0 ? `${sumTypes(counts, SAFETY_TYPES)} 处守护` : '透明实配',
    },
    {
      key: 'maintenance',
      indexLabel: '04',
      title: '省钱好维护',
      pitfall: '传统水电双控穿线费工费料，后期想改个控制逻辑还要砸墙或满屋贴胶布。',
      solution:
        maintParts.length > 0
          ? `${maintParts.join('；')}。`
          : '把控制逻辑放到软件与标准接口里，未来升级只需轻调设定。',
      benefit: '前期少花冤枉工钱，住五年想调整作息场景，不用动一颗钉子。',
      basisLabel: '长期省心',
    },
  ]
}

const BUCKET_META: Readonly<Record<OwnerBudgetBucketKey, { label: string; color: string }>> = {
  lighting: { label: '健康光环境', color: '#0f172a' },
  control: { label: '开关与交互', color: '#334155' },
  security: { label: '安防与门锁', color: '#475569' },
  curtain: { label: '电动窗帘', color: '#64748b' },
  'network-hub': { label: '网络与中枢', color: '#94a3b8' },
  comfort: { label: '舒适与拓展', color: '#cbd5e1' },
  service: { label: '附加服务', color: '#e2e8f0' },
}

function classifyBudgetBucket(deviceType: string): OwnerBudgetBucketKey {
  const slug = categoryOfType(deviceType)?.slug ?? ''
  if (slug === 'lighting') return 'lighting'
  if (slug === 'switch' || deviceType === 'touch-panel') return 'control'
  if (
    slug === 'lock' ||
    deviceType === 'camera' ||
    deviceType === 'doorbell' ||
    deviceType === 'water-sensor' ||
    deviceType === 'smoke-sensor' ||
    deviceType === 'contact-sensor'
  ) {
    return 'security'
  }
  if (slug === 'curtain') return 'curtain'
  if (NET_TYPES.has(deviceType) || deviceType === 'gateway') return 'network-hub'
  return 'comfort'
}

/**
 * 「预算花在刀刃上」结构占比桶：
 * - 按该桶内实际计价的 `deviceType` 动态生成 `hint`（绝不泄露未配的监控/空调/音箱/中控屏）；
 * - 统一采用 `safeNonNegative` + `toCents`（+1e-9 防 IEEE754 舍差），按整数「分」严格守恒。
 */
export function buildBudgetBuckets(deck: DeckModel): OwnerBudgetBucket[] {
  const map = new Map<
    OwnerBudgetBucketKey,
    { cents: number; itemCount: number; labels: Set<string> }
  >()
  const add = (key: OwnerBudgetBucketKey, amountCents: number, label: string) => {
    if (amountCents <= 0) return
    const prev = map.get(key)
    if (prev) {
      prev.cents += amountCents
      prev.itemCount += 1
      if (label) prev.labels.add(label)
    } else {
      map.set(key, {
        cents: amountCents,
        itemCount: 1,
        labels: new Set(label ? [label] : []),
      })
    }
  }

  for (const item of deck.items as readonly (DeckItem & { pricePending?: boolean })[]) {
    if (item.pending || item.pricePending === true) continue
    const lineCents = toCents(safeNonNegative(item.price) * safeNonNegative(item.count))
    add(classifyBudgetBucket(item.deviceType), lineCents, shortDeviceLabel(item.deviceType))
  }
  for (const fee of deck.fees) {
    add('service', toCents(safeNonNegative(fee.amount)), fee.name?.trim() || '服务费')
  }

  const totalCents = [...map.values()].reduce((s, v) => s + v.cents, 0)
  const buckets: OwnerBudgetBucket[] = [...map.entries()]
    .filter(([, v]) => v.cents > 0)
    .map(([key, v]) => {
      const meta = BUCKET_META[key]
      const rawPct = totalCents > 0 ? (v.cents / totalCents) * 100 : 0
      const labelList = [...v.labels]
      const hint =
        labelList.length <= 3 ? labelList.join(' / ') : `${labelList.slice(0, 3).join(' / ')}等`
      return {
        key,
        label: meta.label,
        hint,
        color: meta.color,
        amount: v.cents / 100,
        percent: Math.round(rawPct * 10) / 10,
        itemCount: v.itemCount,
      }
    })

  buckets.sort((a, b) => b.amount - a.amount)
  return buckets
}

/** 开工最该发给工长盯紧的 4 件事（从动态水电提醒优先取必查项，最多 4 条） */
export function pickTopFourChecklist(
  reminders: readonly OwnerWiringReminder[],
): OwnerWiringReminder[] {
  const critical = reminders.filter((r) => r.critical)
  const others = reminders.filter((r) => !r.critical)
  return [...critical, ...others].slice(0, 4)
}

/** 构造「查看完整 A4 纸面报价单 →」安全同源链接（零死链）。 */
export function resolveQuoteDocumentHref(d: ProjectDocsData): string {
  const pid = String(d.project.id)
  if (pid.startsWith('demo-')) {
    const house = pid === 'demo-180' ? '180' : '110'
    const eco = d.project.platform?.includes('Aqara') ? 'aqara' : 'mijia'
    return `/demo/print/quote?house=${house}&eco=${eco}`
  }
  if (d.quote?.id) {
    return `/projects/${pid}/quotes/${String(d.quote.id)}?view=document`
  }
  return `/projects/${pid}/quotes`
}
