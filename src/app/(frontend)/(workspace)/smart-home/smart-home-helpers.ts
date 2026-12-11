import { isHaControlDomain, type HaControlDomain, type HaEntityState } from '@/lib/desktop-ha'
import { assembleOverview, type EntityRow, type SmartHomeOverview } from '@/plugins/ha-mcp/overview'

export const CONTROL_GROUPS: ReadonlyArray<{ domain: HaControlDomain; label: string }> = [
  { domain: 'light', label: '灯' },
  { domain: 'switch', label: '开关' },
  { domain: 'cover', label: '窗帘' },
  { domain: 'climate', label: '空调' },
]

const HVAC_MODE_LABELS: Record<string, string> = {
  off: '关闭',
  heat: '制热',
  cool: '制冷',
  auto: '自动',
  heat_cool: '自动',
  dry: '除湿',
  fan_only: '送风',
}

const COVER_STATE_LABELS: Record<string, string> = {
  open: '已打开',
  opened: '已打开',
  closed: '已关闭',
  opening: '正在打开',
  closing: '正在关闭',
}

const OFFLINE_STATES = new Set(['unavailable', 'unknown'])

/** 实体类型域的展示白名单：从已有实体里挑出现的域。 */
export function domainOptions(entities: SmartHomeOverview['entities']): string[] {
  return [...new Set(entities.map((e) => e.domain))].sort((a, b) =>
    a.localeCompare(b, 'zh-Hans-CN'),
  )
}

export function stringAttr(attributes: Record<string, unknown>, key: string): string | null {
  const value = attributes[key]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function numberAttr(attributes: Record<string, unknown>, key: string): number | null {
  const value = attributes[key]
  // Number(null) === 0、Number('') === 0 —— 缺失值不能变成 0。
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

export function stringListAttr(attributes: Record<string, unknown>, key: string): string[] {
  const value = attributes[key]
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim())
}

/** 把桥返回的 states 映射成既有 `SmartHomeOverview` 的展示结构（统计口径复用 overview.ts）。 */
export function liveOverview(states: HaEntityState[]): SmartHomeOverview {
  const assembled = assembleOverview({
    configured: true,
    entities: states.map((state) => ({
      entityId: state.entityId,
      name: stringAttr(state.attributes, 'friendly_name') ?? '',
      area: stringAttr(state.attributes, 'area_name') ?? stringAttr(state.attributes, 'area'),
      state: state.state,
    })),
  })
  if (assembled.configured) return assembled
  return {
    configured: true,
    totalEntities: 0,
    activeEntities: 0,
    areas: [],
    entities: [],
    health: null,
  }
}

export function roundTemperature(value: number): number {
  return Math.round(value * 10) / 10
}

export function hvacModeLabel(mode: string): string {
  return HVAC_MODE_LABELS[mode] ?? mode
}

export function isOfflineState(value: string): boolean {
  return OFFLINE_STATES.has(value)
}

/** 实时视图里的状态中文。未知状态原样显示，避免把 HA 的枚举藏起来。 */
export function stateLabel(entity: EntityRow): string {
  if (entity.state === 'unavailable') return '不可用'
  if (entity.state === 'unknown') return '未知'
  if (entity.domain === 'light' || entity.domain === 'switch') {
    return entity.state === 'on' ? '开' : entity.state === 'off' ? '关' : entity.state
  }
  if (entity.domain === 'cover') return COVER_STATE_LABELS[entity.state] ?? entity.state
  if (entity.domain === 'climate') return hvacModeLabel(entity.state)
  return entity.state
}

/** 空调卡显示当前温度与设定温度；HA 的 `temperature` 是设定值，不是实测值。 */
export function deviceStatus(entity: EntityRow, attributes: Record<string, unknown>): string {
  if (entity.domain !== 'climate') return stateLabel(entity)
  const currentTemperature = numberAttr(attributes, 'current_temperature')
  const targetTemperature = numberAttr(attributes, 'temperature')
  const parts: string[] = []
  if (currentTemperature !== null) parts.push(`当前温度 ${currentTemperature}°C`)
  if (targetTemperature !== null) parts.push(`设定温度 ${targetTemperature}°C`)
  parts.push(stateLabel(entity))
  return parts.join(' · ')
}

export function isOnEntity(entity: EntityRow): boolean {
  if (entity.state === 'on' || entity.state === 'open' || entity.state === 'opening') return true
  if (entity.domain === 'climate') {
    return !isOfflineState(entity.state) && entity.state !== 'off' && entity.state !== ''
  }
  return false
}

/**
 * 环境读数：sensor 里的温度 / 湿度。
 * 有 device_class 时只认 temperature / humidity（battery 等一律排除）；
 * device_class 缺失才用单位兜底，并显式排除电池实体。
 */
export function readingUnit(entityId: string, attributes: Record<string, unknown>): string | null {
  const deviceClass = stringAttr(attributes, 'device_class')
  const unit = stringAttr(attributes, 'unit_of_measurement')

  if (deviceClass) {
    if (deviceClass === 'temperature') return unit ?? '°C'
    if (deviceClass === 'humidity') return unit ?? '%'
    return null
  }

  if (unit === '°C' || unit === '℃') return unit
  if (unit === '%') {
    if (entityId.toLowerCase().includes('battery')) return null
    return unit
  }
  return null
}

export function formatClock(timestamp: number): string {
  const date = new Date(timestamp)
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

export function compareEntities(a: EntityRow, b: EntityRow, pinned: ReadonlySet<string>): number {
  const aPinned = pinned.has(a.entityId)
  const bPinned = pinned.has(b.entityId)
  if (aPinned !== bPinned) return aPinned ? -1 : 1

  const aOffline = isOfflineState(a.state)
  const bOffline = isOfflineState(b.state)
  if (aOffline !== bOffline) return aOffline ? 1 : -1

  return a.name.localeCompare(b.name, 'zh-Hans-CN')
}

export type LiveEntityIndex = {
  entities: EntityRow[]
  attributesById: ReadonlyMap<string, Record<string, unknown>>
  controlCount: number
  onCount: number
  grouped: ReadonlyMap<HaControlDomain, EntityRow[]>
  readings: { entity: EntityRow; unit: string }[]
  offlineEntities: EntityRow[]
}

/**
 * 单次遍历 states 完成实体索引、可控分组、环境读数、离线列表与开启计数，
 * 避免在父子组件里重复多次 filter 全量实体数组。
 */
export function buildLiveEntityIndex(states: HaEntityState[]): LiveEntityIndex {
  const entities = liveOverview(states).entities
  const attributesById = new Map<string, Record<string, unknown>>()
  for (const state of states) attributesById.set(state.entityId, state.attributes)

  const grouped = new Map<HaControlDomain, EntityRow[]>()
  for (const group of CONTROL_GROUPS) grouped.set(group.domain, [])

  const readings: { entity: EntityRow; unit: string }[] = []
  const offlineEntities: EntityRow[] = []
  let controlCount = 0
  let onCount = 0

  for (const entity of entities) {
    if (isOfflineState(entity.state)) offlineEntities.push(entity)
    if (isHaControlDomain(entity.domain)) {
      controlCount += 1
      if (isOnEntity(entity)) onCount += 1
      grouped.get(entity.domain)?.push(entity)
    } else if (entity.domain === 'sensor') {
      const unit = readingUnit(entity.entityId, attributesById.get(entity.entityId) ?? {})
      if (unit) readings.push({ entity, unit })
    }
  }

  return { entities, attributesById, controlCount, onCount, grouped, readings, offlineEntities }
}
