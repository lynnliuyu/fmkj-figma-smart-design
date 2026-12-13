import type { Twin3dOutboundDeviceToggled, Twin3dOutboundPointSelected } from '@/lib/twin3d-payload'

export type TriggerLogTone = 'blueprint' | 'scene' | 'device' | 'environment'

export interface TriggerLogEntry {
  id: number
  timestamp: string
  category: string
  title: string
  detail?: string
  tone: TriggerLogTone
}

export interface TriggerLogDraft {
  category: string
  title: string
  detail?: string
  tone: TriggerLogTone
}

export const MAX_VISIBLE_TRIGGER_LOGS = 4

/** 与 twin-3d `applyHeroProgress` 及 #553 电影级升维节点严格对齐的实时阶段日志 */
export const GROWTH_STAGE_LOGS: ReadonlyArray<{
  threshold: number
  category: string
  title: string
  detail: string
  tone: TriggerLogTone
}> = [
  {
    threshold: 0.02,
    category: '光学扫描',
    title: '光学扫描建构 · 建筑轴线与轮廓识别',
    detail: '读取 4K 平面线稿与空间尺度',
    tone: 'blueprint',
  },
  {
    threshold: 0.18,
    category: '空间升维',
    title: '承重与隔墙升维 · 建筑体块拔起',
    detail: '按真实净高立体拉伸墙体与分区',
    tone: 'blueprint',
  },
  {
    threshold: 0.42,
    category: '采光落位',
    title: '门窗与幕墙落位 · 自然光路贯通',
    detail: '入户门、落地窗与电动窗帘轨道就位',
    tone: 'blueprint',
  },
  {
    threshold: 0.62,
    category: '软装机电',
    title: '全屋家具与智能机电就位',
    detail: '定制柜体、中控屏、传感与全屋照明落位',
    tone: 'device',
  },
  {
    threshold: 0.96,
    category: '灯光点亮',
    title: '全屋暖光依次点亮 · 切入场景连播',
    detail: '进入全屋智能情景自动演示',
    tone: 'scene',
  },
]

const FRIENDLY_ROOM_LABELS: Readonly<Record<string, string>> = {
  living_room: '客厅',
  dining_room: '餐厅',
  master_bedroom: '主卧套房',
  multifunction_room: '多功能房',
  bedroom_2: '次卧',
  kitchen: '厨房',
  entrance_art: '玄关',
  master_bath: '主卫',
  public_bath: '公卫',
  homemaking_cloak: '家政间',
  villa_living_dining: '客餐厅',
  villa_master: '主卧',
  villa_study: '书房',
  villa_kitchen: '厨房',
  villa_garage: '车库',
  villa_terrace: '庭院露台',
  villa_pool: '泳池露台',
  villa_bath: '卫浴',
  villa_entry: '玄关',
}

function isReadableHumanText(value: string | null | undefined): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed) return false
  // 过滤纯内部标识符（如 test-point、villa_living_dining、SW-01）避免泄漏到用户界面
  if (/^[a-z0-9_-]+$/i.test(trimmed)) return false
  return true
}

export function resolveFriendlyRoomName(
  roomName?: string | null,
  roomId?: string | null,
): string | null {
  if (isReadableHumanText(roomName)) return roomName.trim()
  if (roomId && FRIENDLY_ROOM_LABELS[roomId]) return FRIENDLY_ROOM_LABELS[roomId]
  return null
}

export function formatTriggerTimestamp(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function formatPointSelectedLog(msg: Twin3dOutboundPointSelected): TriggerLogDraft | null {
  if (!msg.pointId) return null
  const room = resolveFriendlyRoomName(msg.roomName, msg.roomId)
  const device = isReadableHumanText(msg.deviceLabel)
    ? msg.deviceLabel.trim()
    : isReadableHumanText(msg.productName)
      ? msg.productName.trim()
      : isReadableHumanText(msg.categoryName)
        ? msg.categoryName.trim()
        : '智能设备'
  return {
    category: '设备查看',
    title: room ? `${room} · ${device}` : device,
    detail: '已选中 3D 单体特写视图',
    tone: 'device',
  }
}

export function formatDeviceToggledLog(msg: Twin3dOutboundDeviceToggled): TriggerLogDraft {
  const label = isReadableHumanText(msg.label) ? msg.label.trim() : '智能设备'
  const action = isReadableHumanText(msg.actionText) ? msg.actionText.trim() : '状态已更新'
  const title = action.includes(label) ? action : `${label} · ${action}`
  return {
    category: '设备联动',
    title,
    detail: msg.active ? '实时指令已执行' : '已切换为待机状态',
    tone: 'device',
  }
}

export function appendTriggerLog(
  current: readonly TriggerLogEntry[],
  draft: TriggerLogDraft,
  nextId: number,
  date?: Date,
  maxItems: number = MAX_VISIBLE_TRIGGER_LOGS,
): TriggerLogEntry[] {
  const latest = current[current.length - 1]
  if (latest && latest.title === draft.title && latest.detail === draft.detail) {
    return [...current]
  }
  const entry: TriggerLogEntry = {
    id: nextId,
    timestamp: formatTriggerTimestamp(date),
    category: draft.category,
    title: draft.title,
    ...(draft.detail ? { detail: draft.detail } : {}),
    tone: draft.tone,
  }
  const next = [...current, entry]
  return next.length > maxItems ? next.slice(next.length - maxItems) : next
}
