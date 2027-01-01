/**
 * 业主方案书 100% 真数据动态派生引擎（Issue #885）：
 * - 分品类专图「本系统核心注意点」严格按当前页面实有 deviceType 派生（没配摄像头绝不提摄像头、没配烟感绝不提烟感）；
 * - 「本屋真实智能生活场景」严格由本屋已布置设备类型组合（>=2 个真实场景时才成页，绝不虚构未配置设备）。
 */
import { categoryOfType, deviceTypeOf } from '@/lib/device-types'

import type { DeckPoint } from '../deck/model'
import type { OwnerSubsystemKey } from './model'

export type OwnerSceneDeviceChip = {
  deviceType: string
  label: string
  count: number
}

export type OwnerLivingScene = {
  id: string
  key: 'welcome' | 'night' | 'cinema' | 'safety' | 'away' | 'climate' | 'hub'
  title: string
  subtitle: string
  trigger: string
  action: string
  devices: OwnerSceneDeviceChip[]
  roomsLabel: string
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
])
const WIFI_NET_TYPES = new Set(['ac-router', 'ap-node', 'ceiling-ap', 'network-panel'])
const VIDEO_TYPES = new Set(['camera', 'doorbell'])

function countByType(points: readonly DeckPoint[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const p of points) {
    counts.set(p.deviceType, (counts.get(p.deviceType) ?? 0) + 1)
  }
  return counts
}

function hasAny(counts: Map<string, number>, types: Iterable<string>): boolean {
  for (const t of types) {
    if ((counts.get(t) ?? 0) > 0) return true
  }
  return false
}

function pickDeviceChips(
  counts: Map<string, number>,
  types: readonly string[],
  max = 5,
): OwnerSceneDeviceChip[] {
  const chips: OwnerSceneDeviceChip[] = []
  for (const t of types) {
    const count = counts.get(t) ?? 0
    if (count <= 0) continue
    chips.push({
      deviceType: t,
      label: deviceTypeOf(t)?.name ?? '智能设备',
      count,
    })
    if (chips.length >= max) break
  }
  return chips
}

function summarizeRooms(points: readonly DeckPoint[], types: readonly string[]): string {
  const typeSet = new Set(types)
  const rooms = [
    ...new Set(
      points
        .filter((p) => typeSet.has(p.deviceType))
        .map((p) => p.room?.trim())
        .filter((name): name is string => Boolean(name && name !== '公共区域')),
    ),
  ]
  if (rooms.length === 0) return '全屋联动'
  if (rooms.length <= 3) return rooms.join(' · ')
  return `${rooms.slice(0, 3).join(' · ')}等 ${rooms.length} 处`
}

/** 严格按本页实有 deviceType 生成 1–3 条核心施工注意点，绝不提及本页没有的设备。 */
export function buildDynamicSubsystemTips(
  key: OwnerSubsystemKey,
  points: readonly DeckPoint[],
): string[] {
  const counts = countByType(points)
  const tips: string[] = []

  if (key === 'switch-lighting') {
    if (hasAny(counts, SWITCH_TYPES)) {
      tips.push('开关底盒统一预留零火线与净深 ≥50mm 86 深盒，取消物理双控改用无线贴装或场景联动。')
    }
    if (hasAny(counts, MAIN_LIGHT_TYPES)) {
      tips.push('吊顶开孔前以实际选型灯具的开孔尺寸为准，并核对色温与防眩光深杯规格。')
    }
    if (hasAny(counts, ['light-strip'])) {
      tips.push('线性灯带提前预留铝槽与低压变压器检修位置，避免直接封死在石膏板内。')
    }
  } else if (key === 'wifi-security') {
    if (hasAny(counts, WIFI_NET_TYPES)) {
      tips.push(
        '弱电箱建议 ≥400×300mm 并预留散热与五孔供电，每个 AP / 网口单独直放 CAT6A 超六类网线。',
      )
      if (hasAny(counts, ['ceiling-ap'])) {
        tips.push('吸顶 AP 优先落位客餐厅与卧室动线交汇处，走 PoE 单线供电以减少外露电源。')
      }
    }
    if (hasAny(counts, ['camera'])) {
      tips.push('摄像头点位提前确认安装高度、PoE/220V 供电与视野无遮挡，避开逆光直照。')
    }
    if (hasAny(counts, ['doorbell'])) {
      tips.push('入户门铃/猫眼位提前确认供电方式与门框视角，避免被门扇开启遮挡。')
    }
  } else if (key === 'sensor-lock-curtain') {
    if (hasAny(counts, ['motion-sensor'])) {
      tips.push('人体/毫米波存在传感器优先预留常供电，避开空调直吹与窗帘飘动区以防误触发。')
    }
    if (hasAny(counts, ['curtain-track'])) {
      tips.push('电动窗帘盒建议净宽单轨 ≥15cm / 双轨 ≥20cm、净深 ≥18cm，靠电机一端内侧留五孔插座。')
    }
    if (hasAny(counts, ['water-sensor'])) {
      tips.push('水浸传感器贴地放置于厨卫净水器、洗碗机或洗衣机旁，方便及时告警。')
    }
    if (hasAny(counts, ['smoke-sensor'])) {
      tips.push('烟感报警器吸顶安装距梁边与空调出风口 ≥50cm，避开灶具正上方油烟直冲。')
    }
    if (hasAny(counts, ['contact-sensor'])) {
      tips.push('门窗磁传感器安装预留 ≤1cm 平行贴合间隙，避免金属防盗门影响吸附间距。')
    }
    if (hasAny(counts, ['smart-lock'])) {
      tips.push('智能门锁下单前复核门厚、导向片尺寸与天地钩结构，避免入户安装返工。')
    }
    if (hasAny(counts, ['temp-sensor'])) {
      tips.push('温湿度传感器避开阳光直射、加湿器出雾口与空调出风口，读数更准确。')
    }
  } else {
    if (hasAny(counts, ['gateway'])) {
      tips.push('中枢网关优先放在户型中心并直插主路由/交换机 LAN 口，避免关入封闭金属弱电箱。')
    }
    if (hasAny(counts, ['touch-panel'])) {
      tips.push('智能中控屏建议中心距地 1.3–1.4m，预留零火线与净深 ≥55mm 深 86 底盒。')
    }
    if (hasAny(counts, ['vrf-controller'])) {
      tips.push('中央空调 VRF 网关需提前确认内机品牌与协议，按接口要求预留供电与通讯总线。')
    }
    if (hasAny(counts, ['socket'])) {
      tips.push('智能插座若计划控制大功率电器，须确认额定电流（10A / 16A）并独立回路供电。')
    }
    if (hasAny(counts, ['speaker'])) {
      tips.push('智能音箱建议摆放在玄关/客餐厅开放台面并留电源位，避开封闭柜体衰减拾音。')
    }
  }

  // 兜底：若存在其他未单独列名的实有设备类型，按真实品类生成温和核对提示
  if (tips.length === 0 && points.length > 0) {
    const names = [
      ...new Set(points.map((p) => deviceTypeOf(p.deviceType)?.name ?? '智能设备')),
    ].slice(0, 3)
    tips.push(`本页含 ${names.join('、')} 等实有设备，安装前请对照产品说明书复核供电与安装尺寸。`)
  }

  return tips.slice(0, 3)
}

/**
 * 100% 基于本屋实际布置设备组合真实生活场景（>=2 个场景时才成页）。
 * 严禁在 trigger/action/devices 中提及本屋未配置的任何设备！
 */
export function buildDynamicLivingScenes(points: readonly DeckPoint[]): OwnerLivingScene[] {
  if (points.length === 0) return []
  const counts = countByType(points)
  const scenes: OwnerLivingScene[] = []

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
  const hasCamera = hasAny(counts, VIDEO_TYPES)
  const hasPanel = hasAny(counts, ['touch-panel'])
  const hasVrf = hasAny(counts, ['vrf-controller'])
  const hasTemp = hasAny(counts, ['temp-sensor'])
  const hasGateway = hasAny(counts, ['gateway'])

  // 1) 归家迎宾（须具备真实入户触发设备 + 真实响应设备）
  if ((hasLock || hasDoorbell || hasContact) && (hasAnyLight || hasCurtain)) {
    const triggerParts: string[] = []
    if (hasLock) triggerParts.push('门锁解锁')
    else if (hasContact) triggerParts.push('门窗磁感应开门')
    else if (hasDoorbell) triggerParts.push('门铃/猫眼识别来客')

    const actionParts: string[] = []
    if (hasMainLight || hasStrip) actionParts.push('迎宾灯光柔和亮起')
    else if (hasSwitch) actionParts.push('联动智能开关点亮入户照明')
    if (hasCurtain) actionParts.push('电动窗帘按日落时段展开')

    const usedTypes = [
      'smart-lock',
      'contact-sensor',
      'doorbell',
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
      'downlight',
      'spotlight',
      'light-strip',
      'curtain-track',
    ]
    scenes.push({
      id: 'scene-welcome',
      key: 'welcome',
      title: '归家迎宾',
      subtitle: '开门即享柔和归家动线',
      trigger: triggerParts.join(' / '),
      action: actionParts.join('，'),
      devices: pickDeviceChips(counts, usedTypes, 4),
      roomsLabel: summarizeRooms(points, usedTypes),
    })
  }

  // 2) 起夜柔光（须实有存在/人体传感器 + 真实照明/开关）
  if (hasMotion && hasAnyLight) {
    const actionParts: string[] = []
    if (hasStrip) actionParts.push('仅开启低亮度灯带微光')
    else if (hasMainLight) actionParts.push('柔和开启指定低位照明')
    else actionParts.push('按夜间时段触发对应开关回路')
    actionParts.push('无人离场后自动缓灭')

    const usedTypes = [
      'motion-sensor',
      'light-strip',
      'downlight',
      'spotlight',
      'wall-light',
      'ceiling-light',
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
    ]
    scenes.push({
      id: 'scene-night',
      key: 'night',
      title: '起夜柔光',
      subtitle: '夜间走动无感护眼照明',
      trigger: '夜间人体/存在传感检测到起身',
      action: actionParts.join('，'),
      devices: pickDeviceChips(counts, usedTypes, 4),
      roomsLabel: summarizeRooms(points, ['motion-sensor']),
    })
  }

  // 3) 观影休闲（须实有电动窗帘 + 灯光，或中控屏 + 灯带/射灯）
  if (
    (hasCurtain && (hasMainLight || hasStrip || hasSwitch)) ||
    (hasPanel && hasStrip && hasMainLight)
  ) {
    const trigger = hasPanel ? '中控屏一键切换「观影」' : '一键触发「观影」模式'
    const actionParts: string[] = []
    if (hasMainLight) actionParts.push('主照明渐暗关闭')
    else if (hasSwitch) actionParts.push('关闭主灯开关回路')
    if (hasStrip) actionParts.push('保留低位氛围灯带')
    if (hasCurtain) actionParts.push('电动窗帘合拢遮光')

    const usedTypes = [
      'touch-panel',
      'curtain-track',
      'spotlight',
      'downlight',
      'light-strip',
      'ceiling-light',
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
    ]
    scenes.push({
      id: 'scene-cinema',
      key: 'cinema',
      title: '观影休闲',
      subtitle: '沉浸式居家氛围一键到位',
      trigger,
      action: actionParts.join('，'),
      devices: pickDeviceChips(counts, usedTypes, 4),
      roomsLabel: summarizeRooms(points, ['curtain-track', 'spotlight', 'light-strip']),
    })
  }

  // 4) 厨卫与全屋安防（仅列出本屋真实存在的安防传感/视频设备！）
  if (hasWater || hasSmoke || hasCamera || hasContact || hasDoorbell) {
    const triggers: string[] = []
    const usedTypes: string[] = []
    if (hasWater) {
      triggers.push('水浸渗漏')
      usedTypes.push('water-sensor')
    }
    if (hasSmoke) {
      triggers.push('烟雾异常')
      usedTypes.push('smoke-sensor')
    }
    if (hasContact) {
      triggers.push('门窗异常开启')
      usedTypes.push('contact-sensor')
    }
    if (hasCamera) {
      triggers.push('异常画面移动')
      usedTypes.push('camera', 'doorbell')
    }
    const actionParts = ['即时推送手机提醒']
    if (hasCamera) actionParts.push('留存事件视频片段')
    if (hasWater || hasSmoke) actionParts.push('定位具体空间便于及时处置')

    scenes.push({
      id: 'scene-safety',
      key: 'safety',
      title: hasWater || hasSmoke ? '厨卫与全屋安防' : '居家安防提醒',
      subtitle: '异常状态早发现、早通知',
      trigger: triggers.join(' / '),
      action: actionParts.join('，'),
      devices: pickDeviceChips(counts, usedTypes, 4),
      roomsLabel: summarizeRooms(points, usedTypes),
    })
  }

  // 5) 离家一键全关
  if (hasAnyLight && (hasLock || hasContact || hasCurtain || hasPanel || hasCamera)) {
    const trigger = hasLock
      ? '门锁外侧反锁或一键离家'
      : hasPanel
        ? '中控屏一键点击「离家」'
        : '手机端或玄关触发「离家」'
    const actionParts = ['关闭全屋照明回路']
    if (hasCurtain) actionParts.push('合拢电动窗帘')
    if (hasCamera || hasContact) actionParts.push('开启安防布防提醒')

    const usedTypes = [
      'smart-lock',
      'touch-panel',
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
      'curtain-track',
      'camera',
      'contact-sensor',
    ]
    scenes.push({
      id: 'scene-away',
      key: 'away',
      title: '离家一键全关',
      subtitle: '告别逐个房间关灯检查',
      trigger,
      action: actionParts.join('，'),
      devices: pickDeviceChips(counts, usedTypes, 4),
      roomsLabel: '全屋联动',
    })
  }

  // 6) 舒享恒温 / 本地断网中枢（优先恒温，其次本地中枢）
  if (hasVrf && (hasTemp || hasLock || hasPanel || hasGateway)) {
    const trigger = hasTemp
      ? '温湿度传感超过舒适区间'
      : hasLock
        ? '归家解锁前夕或手动预设'
        : '中控屏一键调节'
    const usedTypes = ['vrf-controller', 'temp-sensor', 'touch-panel', 'gateway', 'smart-lock']
    scenes.push({
      id: 'scene-climate',
      key: 'climate',
      title: '舒享恒温控制',
      subtitle: '按真实体感联动空调冷暖',
      trigger,
      action: '通过 VRF 网关自动调整内机模式与目标温度',
      devices: pickDeviceChips(counts, usedTypes, 4),
      roomsLabel: summarizeRooms(points, ['vrf-controller', 'temp-sensor']),
    })
  } else if (hasGateway && (hasSwitch || hasMotion || hasCurtain)) {
    const usedTypes = [
      'gateway',
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
      'motion-sensor',
      'curtain-track',
    ]
    scenes.push({
      id: 'scene-hub',
      key: 'hub',
      title: '本地中枢稳定执行',
      subtitle: '断网亦不中断基础联动',
      trigger: '本地传感触发或按键场景执行',
      action: '由有线中枢网关在局域网内即时下发控制指令',
      devices: pickDeviceChips(counts, usedTypes, 4),
      roomsLabel: '全屋中枢',
    })
  }

  // 严格门禁：真实联动场景不足 2 个时，不成页！
  if (scenes.length < 2) return []
  return scenes.slice(0, 6)
}

/** 从点位集合提取可用于预算或场景徽标的设备类别颜色。 */
export function categoryColorOf(deviceType: string): string {
  return categoryOfType(deviceType)?.color ?? '#64748b'
}
