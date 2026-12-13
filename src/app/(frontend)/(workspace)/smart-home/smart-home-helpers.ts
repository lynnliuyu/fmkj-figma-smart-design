import { isHaControlDomain, type HaControlDomain, type HaEntityState } from '@/lib/desktop-ha'
import { assembleOverview, type EntityRow, type SmartHomeOverview } from '@/plugins/ha-mcp/overview'

export const CONTROL_GROUPS: ReadonlyArray<{
  domain: HaControlDomain
  label: string
  shortLabel: string
}> = [
  { domain: 'light', label: '照明', shortLabel: '照明' },
  { domain: 'climate', label: '空调新风', shortLabel: '空调新风' },
  { domain: 'cover', label: '窗帘', shortLabel: '窗帘' },
  { domain: 'switch', label: '开关插座', shortLabel: '开关插座' },
]

export type CategoryFilter = 'all' | HaControlDomain

export type ReadingKind = 'temperature' | 'humidity' | 'pm25' | 'illuminance'

export type SensorReading = {
  entity: EntityRow
  unit: string
  kind: ReadingKind
}

export type ClimateSummary = {
  avgTemperature: number | null
  avgHumidity: number | null
  temperatureCount: number
  humidityCount: number
  formatted: string
}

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

const DOMAIN_LABELS: Record<string, string> = {
  light: '照明',
  switch: '开关',
  cover: '窗帘',
  climate: '空调',
  sensor: '传感器',
  binary_sensor: '二元传感',
  lock: '门锁',
  media_player: '媒体',
  fan: '风扇',
  scene: '场景',
  automation: '自动化',
}

const OFFLINE_STATES = new Set(['unavailable', 'unknown'])

/** 实体类型域的展示白名单：从已有实体里挑出现的域。 */
export function domainOptions(entities: SmartHomeOverview['entities']): string[] {
  return [...new Set(entities.map((e) => e.domain))].sort((a, b) =>
    a.localeCompare(b, 'zh-Hans-CN'),
  )
}

export function domainLabel(domain: string): string {
  return DOMAIN_LABELS[domain] ?? domain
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

/** HA 灯光 brightness（0–255）转直观百分比（0–100）。缺失时返回 null。 */
export function brightnessPercent(attributes: Record<string, unknown>): number | null {
  const raw = numberAttr(attributes, 'brightness')
  if (raw === null) return null
  const clamped = Math.max(0, Math.min(255, raw))
  return Math.round((clamped / 255) * 100)
}

/** 百分比（1–100）转 HA brightness 字节值（1–255）。 */
export function percentToBrightnessByte(percent: number): number {
  const clamped = Math.max(5, Math.min(100, Math.round(percent)))
  return Math.max(1, Math.min(255, Math.round((clamped / 100) * 255)))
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
  if (entity.domain === 'light' && entity.state === 'on') {
    const pct = brightnessPercent(attributes)
    return pct !== null ? `开 · 亮度 ${pct}%` : '开'
  }
  if (entity.domain === 'cover') {
    const position = numberAttr(attributes, 'current_position')
    return position !== null ? `${stateLabel(entity)} · 位置 ${position}%` : stateLabel(entity)
  }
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
 * 环境读数分类：认 temperature / humidity / pm25 / illuminance。
 * 有 device_class 时按白名单判定（battery 等一律排除）；
 * device_class 缺失时仅用温度/湿度单位兜底，并显式排除电池实体。
 */
export function readingMeta(
  entityId: string,
  attributes: Record<string, unknown>,
): { unit: string; kind: ReadingKind } | null {
  const deviceClass = stringAttr(attributes, 'device_class')
  const unit = stringAttr(attributes, 'unit_of_measurement')

  if (deviceClass) {
    if (deviceClass === 'temperature') return { unit: unit ?? '°C', kind: 'temperature' }
    if (deviceClass === 'humidity') return { unit: unit ?? '%', kind: 'humidity' }
    if (deviceClass === 'pm25') return { unit: unit ?? 'µg/m³', kind: 'pm25' }
    if (deviceClass === 'illuminance') return { unit: unit ?? 'lx', kind: 'illuminance' }
    return null
  }

  if (unit === '°C' || unit === '℃') return { unit, kind: 'temperature' }
  if (unit === '%') {
    if (entityId.toLowerCase().includes('battery')) return null
    return { unit, kind: 'humidity' }
  }
  return null
}

/** 兼容既有导出签名：返回读数单位或 null。 */
export function readingUnit(entityId: string, attributes: Record<string, unknown>): string | null {
  return readingMeta(entityId, attributes)?.unit ?? null
}

/** 从真实温湿度传感器计算实时均值；无有效数值时展示 `—`。 */
export function computeClimateSummary(readings: readonly SensorReading[]): ClimateSummary {
  let tempSum = 0
  let tempCount = 0
  let humSum = 0
  let humCount = 0

  for (const reading of readings) {
    if (isOfflineState(reading.entity.state)) continue
    const val = Number(reading.entity.state)
    if (!Number.isFinite(val)) continue
    if (reading.kind === 'temperature') {
      tempSum += val
      tempCount += 1
    } else if (reading.kind === 'humidity') {
      humSum += val
      humCount += 1
    }
  }

  const avgTemperature = tempCount > 0 ? roundTemperature(tempSum / tempCount) : null
  const avgHumidity = humCount > 0 ? Math.round(humSum / humCount) : null

  const parts: string[] = []
  if (avgTemperature !== null) parts.push(`${avgTemperature.toFixed(1)}°C`)
  if (avgHumidity !== null) parts.push(`${avgHumidity}%`)

  return {
    avgTemperature,
    avgHumidity,
    temperatureCount: tempCount,
    humidityCount: humCount,
    formatted: parts.length > 0 ? parts.join(' · ') : '—',
  }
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
  onlineCount: number
  onlineRate: number | null
  grouped: ReadonlyMap<HaControlDomain, EntityRow[]>
  domainOnCounts: ReadonlyMap<HaControlDomain, number>
  readings: SensorReading[]
  climateSummary: ClimateSummary
  offlineEntities: EntityRow[]
}

/**
 * 单次遍历 states 完成实体索引、可控分组、环境读数、气候均值、在线率、离线列表与开启计数，
 * 避免在父子组件里重复多次 filter 全量实体数组。
 */
export function buildLiveEntityIndex(states: HaEntityState[]): LiveEntityIndex {
  const entities = liveOverview(states).entities
  const attributesById = new Map<string, Record<string, unknown>>()
  for (const state of states) attributesById.set(state.entityId, state.attributes)

  const grouped = new Map<HaControlDomain, EntityRow[]>()
  const domainOnCounts = new Map<HaControlDomain, number>()
  for (const group of CONTROL_GROUPS) {
    grouped.set(group.domain, [])
    domainOnCounts.set(group.domain, 0)
  }

  const readings: SensorReading[] = []
  const offlineEntities: EntityRow[] = []
  let controlCount = 0
  let onCount = 0

  for (const entity of entities) {
    if (isOfflineState(entity.state)) offlineEntities.push(entity)
    if (isHaControlDomain(entity.domain)) {
      controlCount += 1
      if (isOnEntity(entity)) {
        onCount += 1
        domainOnCounts.set(entity.domain, (domainOnCounts.get(entity.domain) ?? 0) + 1)
      }
      grouped.get(entity.domain)?.push(entity)
    } else if (entity.domain === 'sensor') {
      const meta = readingMeta(entity.entityId, attributesById.get(entity.entityId) ?? {})
      if (meta) readings.push({ entity, unit: meta.unit, kind: meta.kind })
    }
  }

  const totalCount = entities.length
  const onlineCount = Math.max(0, totalCount - offlineEntities.length)
  const onlineRate = totalCount > 0 ? Math.round((onlineCount / totalCount) * 100) : null
  const climateSummary = computeClimateSummary(readings)

  return {
    entities,
    attributesById,
    controlCount,
    onCount,
    onlineCount,
    onlineRate,
    grouped,
    domainOnCounts,
    readings,
    climateSummary,
    offlineEntities,
  }
}
