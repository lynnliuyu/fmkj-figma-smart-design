/**
 * Home Assistant 3D 仪表盘纯领域模型（前后端共用，严禁引入 node:crypto 或服务端模块）。
 *
 * 安全契约（issue #902）：
 * - 绝不接收、保存或导出用户 HA 长期访问令牌（Long-Lived Access Token）；
 * - 项目云端只保存 `pointId <-> ha_entity_id` 绑定关系与只读同步 Token 的 SHA-256 摘要；
 * - `/api/projects/[id]/ha-sync` 载荷严格剥离内部成本、联系方式、备注与令牌摘要。
 */
import type { HaEntityState } from '@/lib/desktop-ha'
import { deviceTypeOf } from '@/lib/device-types'
import {
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type StoredScene,
} from '@/lib/point-scene'
import type {
  EeveeProjectTwinPayload,
  Twin3dDeviceCommand,
  Twin3dTelemetryOverride,
} from '@/lib/twin3d-types'

export const HA_SYNC_ALLOWED_DOMAINS = [
  'light',
  'switch',
  'cover',
  'climate',
  'lock',
  'binary_sensor',
  'sensor',
  'fan',
  'media_player',
  'camera',
  'alarm_control_panel',
] as const

export type HaSyncDomain = (typeof HA_SYNC_ALLOWED_DOMAINS)[number]

export const HA_ENTITY_ID_RE =
  /^(light|switch|cover|climate|lock|binary_sensor|sensor|fan|media_player|camera|alarm_control_panel)\.[a-z0-9_]{1,80}$/

const MAX_BINDINGS = 500
const MAX_LABEL_LEN = 80
const MAX_KEY_SCAN_DEPTH = 12

const FORBIDDEN_HA_CREDENTIAL_KEYS = new Set([
  'token',
  'accesstoken',
  'access_token',
  'hatoken',
  'ha_token',
  'longlivedtoken',
  'long_lived_token',
  'longlivedaccesstoken',
  'long_lived_access_token',
  'llat',
  'refreshtoken',
  'refresh_token',
  'secret',
  'password',
  'passwd',
  'authorization',
  'bearer',
  'apikey',
  'api_key',
  'credential',
  'credentials',
])

export type ProjectHaBindingItem = {
  pointId: string
  entityId: string
  domain: HaSyncDomain
  room: string
  label: string
}

export type ProjectHaSyncConfig = {
  enabled: boolean
  tokenPrefix: string | null
  tokenHash: string | null
  rotatedAt: string | null
  updatedAt: string | null
  bindings: ProjectHaBindingItem[]
}

export type PresentedHaSyncConfig = {
  enabled: boolean
  hasToken: boolean
  tokenPrefix: string | null
  rotatedAt: string | null
  updatedAt: string | null
  bindings: ProjectHaBindingItem[]
}

export type HaSyncCardConfig = {
  type: 'custom:eevee-3d-card'
  title: string
  demandRender: true
}

/** Lane 1 (#902) 与 Lane 2 (#903) 对齐的 `/api/projects/[id]/ha-sync` 契约。 */
export type HaSyncSnapshotV1 = {
  version: 1
  projectId: string
  projectName: string
  updatedAt: string
  floorplan: EeveeProjectTwinPayload
  bindings: ProjectHaBindingItem[]
  cardConfig: HaSyncCardConfig
}

export type HaPointDescriptor = {
  id: string
  code: string
  deviceType: string
  label: string
  room: string
}

export type AutoPairSuggestion = {
  pointId: string
  entityId: string
  score: number
  reason: string
}

export type HaBindingsValidationResult =
  | { ok: true; bindings: ProjectHaBindingItem[] }
  | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isHaSyncDomain(value: string): value is HaSyncDomain {
  return (HA_SYNC_ALLOWED_DOMAINS as readonly string[]).includes(value)
}

/** 递归检测输入对象中是否夹带任何 HA 长期令牌或密钥字段名（防御式拒绝）。 */
export function hasForbiddenHaCredentialKeys(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): boolean {
  if (depth > MAX_KEY_SCAN_DEPTH || value === null || typeof value !== 'object') return false
  if (seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenHaCredentialKeys(item, depth + 1, seen))
  }
  for (const [rawKey, nested] of Object.entries(value as Record<string, unknown>)) {
    const normalized = rawKey.trim().toLowerCase()
    if (FORBIDDEN_HA_CREDENTIAL_KEYS.has(normalized)) return true
    if (hasForbiddenHaCredentialKeys(nested, depth + 1, seen)) return true
  }
  return false
}

export function extractHaEntityDomain(entityId: string): HaSyncDomain | null {
  const match = HA_ENTITY_ID_RE.exec(entityId.trim())
  if (!match) return null
  return isHaSyncDomain(match[1]) ? match[1] : null
}

function clampText(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  if (!trimmed) return fallback
  return trimmed.slice(0, MAX_LABEL_LEN)
}

const FORBIDDEN_POINT_ID_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/** 严格校验与规范化绑定数组：限制数量、验证 entityId/domain、防止跨项目伪造 pointId。 */
export function sanitizeHaBindings(
  raw: unknown,
  allowedPointIds?: ReadonlySet<string>,
): HaBindingsValidationResult {
  if (!Array.isArray(raw)) return { ok: false, error: 'bindings 必须是数组' }
  if (raw.length > MAX_BINDINGS) {
    return { ok: false, error: `单项目最多支持 ${MAX_BINDINGS} 条实体绑定` }
  }

  const seenPoints = new Set<string>()
  const out: ProjectHaBindingItem[] = []

  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i]
    if (!isRecord(entry)) return { ok: false, error: `第 ${i + 1} 条绑定格式无效` }

    const pointId = typeof entry.pointId === 'string' ? entry.pointId.trim() : ''
    if (!pointId || pointId.length > 120 || FORBIDDEN_POINT_ID_KEYS.has(pointId)) {
      return { ok: false, error: `第 ${i + 1} 条绑定的 pointId 无效` }
    }
    if (seenPoints.has(pointId)) {
      return { ok: false, error: `点位 ${pointId} 存在重复绑定` }
    }
    if (allowedPointIds && !allowedPointIds.has(pointId)) {
      return { ok: false, error: `点位 ${pointId} 不属于当前项目` }
    }

    const entityId = typeof entry.entityId === 'string' ? entry.entityId.trim().toLowerCase() : ''
    const domain = extractHaEntityDomain(entityId)
    if (!domain) {
      return { ok: false, error: `HA 实体 ID 格式不受支持：${String(entry.entityId ?? '')}` }
    }

    if (entry.domain !== undefined && entry.domain !== null && entry.domain !== '') {
      if (typeof entry.domain !== 'string' || entry.domain.trim().toLowerCase() !== domain) {
        return { ok: false, error: `实体 ${entityId} 的 domain 与前缀不一致` }
      }
    }

    seenPoints.add(pointId)
    out.push({
      pointId,
      entityId,
      domain,
      room: clampText(entry.room, ''),
      label: clampText(entry.label, entityId),
    })
  }

  return { ok: true, bindings: out }
}

/** 剥离 tokenHash，仅返回前端可展示的脱敏配置。 */
export function presentHaSyncConfig(
  cfg: ProjectHaSyncConfig | null | undefined,
): PresentedHaSyncConfig {
  return {
    enabled: cfg?.enabled === true,
    hasToken: Boolean(cfg?.tokenHash),
    tokenPrefix: cfg?.tokenPrefix ?? null,
    rotatedAt: cfg?.rotatedAt ?? null,
    updatedAt: cfg?.updatedAt ?? null,
    bindings: cfg?.bindings ?? [],
  }
}

/** 从项目 pointMap 提取可供自动配对与绑定抽屉展示的真实点位清单。 */
export function extractProjectPoints(pointMap: unknown): HaPointDescriptor[] {
  const scene = normalizeScene(pointMap as Partial<StoredScene> | null | undefined)
  const sheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, sheets)
  const areaNameById = new Map(areas.map((a) => [a.id, a.name.trim()]))
  const points = scenePoints(scene.elements, sheets, areas)

  return points.map((p) => {
    const dt = deviceTypeOf(p.deviceType)
    const room = (p.areaId ? areaNameById.get(p.areaId) : '') || ''
    const typeName = dt?.name ?? p.deviceType
    const label = room ? `${room}${typeName}` : p.code ? `${typeName} (${p.code})` : typeName
    return {
      id: p.id,
      code: p.code || '',
      deviceType: p.deviceType,
      label: label.slice(0, MAX_LABEL_LEN),
      room: room.slice(0, MAX_LABEL_LEN),
    }
  })
}

const ROOM_SYNONYMS: ReadonlyArray<readonly string[]> = [
  ['主卧', '主卧室', 'master', 'master_bedroom'],
  ['次卧', '北次卧', '南次卧', '客卧', '儿童房', 'bedroom', 'guest_bedroom'],
  ['客厅', '起居室', '大横厅', 'living', 'living_room'],
  ['餐厅', '饭厅', 'dining', 'dining_room'],
  ['玄关', '入户', '门厅', 'entry', 'foyer', 'hall'],
  ['厨房', '中厨', '西厨', 'kitchen'],
  ['主卫', '主卫生间', 'master_bath'],
  ['客卫', '次卫', '公卫', '卫生间', '浴室', 'bath', 'bathroom', 'toilet'],
  ['书房', '办公', 'study', 'office'],
  ['阳台', '生活阳台', '观景阳台', 'balcony'],
  ['走廊', '过道', 'corridor', 'hallway'],
  ['车库', 'garage'],
  ['洗衣房', '家政间', 'laundry', 'utility'],
  ['衣帽间', '储藏间', 'closet', 'storage'],
]

const DEVICE_TYPE_HA_DOMAINS: Record<string, readonly HaSyncDomain[]> = {
  downlight: ['light'],
  spotlight: ['light'],
  'ceiling-light': ['light'],
  'pendant-light': ['light'],
  'wall-light': ['light'],
  'panel-light': ['light'],
  'light-strip': ['light'],
  'track-light': ['light'],
  'other-light': ['light'],
  'switch-1': ['switch', 'light'],
  'switch-2': ['switch', 'light'],
  'switch-3': ['switch', 'light'],
  'switch-4': ['switch', 'light'],
  socket: ['switch'],
  'socket-double': ['switch'],
  'socket-usb': ['switch'],
  'curtain-track': ['cover'],
  'garage-door-ctrl': ['cover'],
  'vrf-controller': ['climate'],
  'smart-lock': ['lock'],
  doorbell: ['binary_sensor', 'camera'],
  camera: ['camera'],
  'motion-sensor': ['binary_sensor'],
  'smoke-sensor': ['binary_sensor'],
  'water-sensor': ['binary_sensor'],
  'contact-sensor': ['binary_sensor'],
  'temp-sensor': ['sensor'],
  speaker: ['media_player'],
  'ev-charger': ['switch', 'sensor'],
}

const KEYWORD_GROUPS: ReadonlyArray<{
  deviceTypes: readonly string[]
  tokens: readonly string[]
  reason: string
}> = [
  {
    deviceTypes: ['light-strip'],
    tokens: ['灯带', '灯条', 'strip', '线性', '氛围'],
    reason: '灯带',
  },
  {
    deviceTypes: ['spotlight', 'track-light'],
    tokens: ['射灯', '轨道', 'spot', 'track'],
    reason: '射灯',
  },
  { deviceTypes: ['downlight'], tokens: ['筒灯', 'downlight'], reason: '筒灯' },
  {
    deviceTypes: ['ceiling-light', 'panel-light'],
    tokens: ['主灯', '吸顶', '面板灯', 'main', 'ceiling'],
    reason: '主灯',
  },
  { deviceTypes: ['pendant-light'], tokens: ['吊灯', 'pendant'], reason: '吊灯' },
  { deviceTypes: ['wall-light'], tokens: ['壁灯', 'wall'], reason: '壁灯' },
  {
    deviceTypes: ['curtain-track'],
    tokens: ['窗帘', '纱帘', '布帘', 'curtain', 'blind'],
    reason: '窗帘',
  },
  { deviceTypes: ['garage-door-ctrl'], tokens: ['车库门', '卷帘', 'garage'], reason: '车库门' },
  {
    deviceTypes: ['vrf-controller'],
    tokens: ['空调', '地暖', '新风', 'climate', 'ac', 'hvac'],
    reason: '空调',
  },
  { deviceTypes: ['smart-lock'], tokens: ['门锁', '指纹锁', '智能锁', 'lock'], reason: '门锁' },
  { deviceTypes: ['doorbell'], tokens: ['门铃', '猫眼', 'doorbell'], reason: '门铃' },
  { deviceTypes: ['camera'], tokens: ['摄像', '监控', 'camera', 'cam'], reason: '监控' },
  {
    deviceTypes: ['motion-sensor'],
    tokens: ['人体', '存在', '人在', '移动', 'motion', 'presence', 'occupancy'],
    reason: '人体传感',
  },
  { deviceTypes: ['smoke-sensor'], tokens: ['烟雾', '烟感', 'smoke'], reason: '烟雾' },
  {
    deviceTypes: ['water-sensor'],
    tokens: ['水浸', '漏水', 'water', 'leak', 'moisture'],
    reason: '水浸',
  },
  {
    deviceTypes: ['contact-sensor'],
    tokens: ['门磁', '窗磁', '门窗', 'contact', 'door', 'window'],
    reason: '门磁',
  },
  {
    deviceTypes: ['temp-sensor'],
    tokens: ['温湿度', '温度', '湿度', 'temp', 'humidity'],
    reason: '温湿度',
  },
  { deviceTypes: ['speaker'], tokens: ['音箱', '音响', 'speaker'], reason: '音箱' },
  {
    deviceTypes: ['switch-1', 'switch-2', 'switch-3', 'switch-4'],
    tokens: ['开关', '按键', 'switch', 'button'],
    reason: '开关',
  },
  {
    deviceTypes: ['socket', 'socket-double', 'socket-usb'],
    tokens: ['插座', 'socket', 'plug', 'outlet'],
    reason: '插座',
  },
]

function roomGroupsFor(text: string): number[] {
  const lower = text.toLowerCase()
  const matched: number[] = []
  ROOM_SYNONYMS.forEach((group, idx) => {
    if (group.some((alias) => lower.includes(alias.toLowerCase()))) matched.push(idx)
  })
  return matched
}

function candidateEntityText(entity: HaEntityState): string {
  const friendly =
    typeof entity.attributes.friendly_name === 'string' ? entity.attributes.friendly_name : ''
  const area =
    typeof entity.attributes.area_name === 'string'
      ? entity.attributes.area_name
      : typeof entity.attributes.area === 'string'
        ? entity.attributes.area
        : ''
  return `${entity.entityId} ${friendly} ${area}`.toLowerCase()
}

export function allowedHaDomainsForDeviceType(deviceType: string): readonly HaSyncDomain[] {
  return DEVICE_TYPE_HA_DOMAINS[deviceType] ?? []
}

/**
 * 智能自动配对算法（贪心 1:1 无冲突匹配）：
 * 按「域名白名单一致 + 房间名同义词 + 品类关键词 + HA device_class」打分，
 * 阈值 >= 40 才给出推荐，避免跨房间或无关实体错误配对。
 */
export function autoPairHaEntities(
  points: readonly HaPointDescriptor[],
  states: readonly HaEntityState[],
  existingBindings: readonly ProjectHaBindingItem[] = [],
): AutoPairSuggestion[] {
  const alreadyBoundPoints = new Set(existingBindings.map((b) => b.pointId))
  const alreadyBoundEntities = new Set(existingBindings.map((b) => b.entityId.toLowerCase()))

  const candidates: AutoPairSuggestion[] = []
  const validEntities = states
    .map((state) => {
      const entityId = state.entityId.trim().toLowerCase()
      const domain = extractHaEntityDomain(entityId)
      if (!domain) return null
      return {
        state,
        entityId,
        domain,
        areaText: String(state.attributes.area_name ?? state.attributes.area ?? '').toLowerCase(),
        haystack: candidateEntityText(state),
        deviceClass:
          typeof state.attributes.device_class === 'string'
            ? state.attributes.device_class.toLowerCase()
            : '',
      }
    })
    .filter(
      (item): item is NonNullable<typeof item> =>
        item !== null && !alreadyBoundEntities.has(item.entityId),
    )

  for (const point of points) {
    if (alreadyBoundPoints.has(point.id)) continue
    const allowedDomains = allowedHaDomainsForDeviceType(point.deviceType)
    if (allowedDomains.length === 0) continue

    const pointRoomGroups = roomGroupsFor(point.room || point.label)
    const cleanRoom = point.room.trim().toLowerCase()

    for (const entity of validEntities) {
      if (!allowedDomains.includes(entity.domain)) continue

      let score = allowedDomains[0] === entity.domain ? 15 : 8
      const reasons: string[] = [entity.domain]

      // 房间匹配（最高权重）
      let roomMatched = false
      if (cleanRoom && (entity.areaText === cleanRoom || entity.haystack.includes(cleanRoom))) {
        score += 42
        roomMatched = true
        reasons.push(`房间:${point.room}`)
      } else if (pointRoomGroups.length > 0) {
        const entityGroups = roomGroupsFor(entity.haystack)
        if (pointRoomGroups.some((g) => entityGroups.includes(g))) {
          score += 36
          roomMatched = true
          reasons.push(`房间同义:${point.room || point.label}`)
        }
      }

      // 品类关键词与 device_class 精确匹配
      for (const kw of KEYWORD_GROUPS) {
        if (!kw.deviceTypes.includes(point.deviceType)) continue
        if (kw.tokens.some((t) => entity.haystack.includes(t.toLowerCase()))) {
          score += 25
          reasons.push(kw.reason)
          break
        }
      }

      if (
        (point.deviceType === 'temp-sensor' &&
          (entity.deviceClass === 'temperature' || entity.deviceClass === 'humidity')) ||
        (point.deviceType === 'motion-sensor' &&
          ['motion', 'occupancy', 'presence'].includes(entity.deviceClass)) ||
        (point.deviceType === 'smoke-sensor' && entity.deviceClass === 'smoke') ||
        (point.deviceType === 'water-sensor' &&
          ['moisture', 'water', 'leak'].includes(entity.deviceClass)) ||
        (point.deviceType === 'contact-sensor' &&
          ['door', 'window', 'opening', 'contact'].includes(entity.deviceClass)) ||
        (point.deviceType === 'garage-door-ctrl' && entity.deviceClass === 'garage')
      ) {
        score += 18
        reasons.push(`类型:${entity.deviceClass}`)
      }

      // 要求至少命中房间，或同时命中严格品类词与单一域，否则不硬配
      if (score >= 45 || (roomMatched && score >= 40)) {
        candidates.push({
          pointId: point.id,
          entityId: entity.entityId,
          score,
          reason: reasons.join(' · '),
        })
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.entityId.localeCompare(b.entityId))

  const usedPoints = new Set<string>()
  const usedEntities = new Set<string>()
  const result: AutoPairSuggestion[] = []
  for (const cand of candidates) {
    if (usedPoints.has(cand.pointId) || usedEntities.has(cand.entityId)) continue
    usedPoints.add(cand.pointId)
    usedEntities.add(cand.entityId)
    result.push(cand)
  }
  return result
}

const CLIMATE_MODE_MAP: Record<string, { on: boolean; mode?: 'cool' | 'heat' | 'fan' }> = {
  off: { on: false },
  cool: { on: true, mode: 'cool' },
  heat: { on: true, mode: 'heat' },
  fan_only: { on: true, mode: 'fan' },
  heat_cool: { on: true, mode: 'cool' },
  auto: { on: true, mode: 'cool' },
  dry: { on: true, mode: 'cool' },
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** 将 HA 实体状态按已保存绑定翻译为 3D 孪生 `eevee:state_patch` + `eevee:telemetry_override`（只读状态映射，绝不发控制指令）。 */
export function haStatesToTwinPatch(
  states: readonly HaEntityState[],
  bindings: readonly ProjectHaBindingItem[],
  deviceTypeByPointId?: ReadonlyMap<string, string>,
): { commands: Twin3dDeviceCommand[]; telemetry: Twin3dTelemetryOverride } {
  const byEntityId = new Map<string, ProjectHaBindingItem[]>()
  for (const b of bindings) {
    const key = b.entityId.toLowerCase()
    const list = byEntityId.get(key) ?? []
    list.push(b)
    byEntityId.set(key, list)
  }

  const commands: Twin3dDeviceCommand[] = []
  const rooms: NonNullable<Twin3dTelemetryOverride['rooms']> = {}

  for (const state of states) {
    const matched = byEntityId.get(state.entityId.toLowerCase())
    if (!matched?.length) continue
    const rawState = state.state.trim().toLowerCase()
    const attrs = state.attributes

    for (const binding of matched) {
      if (binding.domain === 'light') {
        if (rawState !== 'on' && rawState !== 'off') continue
        const brightnessByte =
          typeof attrs.brightness === 'number' && Number.isFinite(attrs.brightness)
            ? attrs.brightness
            : undefined
        const brightness =
          brightnessByte !== undefined
            ? clamp(Math.round((brightnessByte / 255) * 100), 0, 100)
            : undefined
        const kelvin =
          typeof attrs.color_temp_kelvin === 'number' &&
          Number.isFinite(attrs.color_temp_kelvin) &&
          attrs.color_temp_kelvin > 0
            ? clamp(Math.round(attrs.color_temp_kelvin), 2000, 7000)
            : typeof attrs.color_temp === 'number' &&
                Number.isFinite(attrs.color_temp) &&
                attrs.color_temp > 0
              ? clamp(Math.round(1_000_000 / attrs.color_temp), 2000, 7000)
              : undefined
        const deviceType = deviceTypeByPointId?.get(binding.pointId)
        commands.push({
          type: deviceType === 'light-strip' ? 'light_strip' : 'light',
          id: binding.pointId,
          on: rawState === 'on',
          ...(brightness !== undefined ? { brightness } : {}),
          ...(kelvin !== undefined ? { kelvin } : {}),
        })
      } else if (binding.domain === 'cover') {
        if (rawState === 'unavailable' || rawState === 'unknown') continue
        const pos =
          typeof attrs.current_position === 'number' && Number.isFinite(attrs.current_position)
            ? clamp(Math.round(attrs.current_position), 0, 100)
            : rawState === 'open' || rawState === 'opening'
              ? 100
              : rawState === 'closed' || rawState === 'closing'
                ? 0
                : undefined
        if (pos === undefined) continue
        const isGarage =
          String(attrs.device_class ?? '').toLowerCase() === 'garage' ||
          deviceTypeByPointId?.get(binding.pointId) === 'garage-door-ctrl'
        commands.push({
          type: isGarage ? 'garage_door' : 'curtain',
          id: binding.pointId,
          openPercent: pos,
        })
      } else if (binding.domain === 'climate') {
        const mapped = CLIMATE_MODE_MAP[rawState]
        if (!mapped) continue
        const targetTemp =
          typeof attrs.temperature === 'number' && Number.isFinite(attrs.temperature)
            ? clamp(attrs.temperature, 16, 30)
            : undefined
        commands.push({
          type: 'ac',
          id: binding.pointId,
          on: mapped.on,
          ...(mapped.mode ? { mode: mapped.mode } : {}),
          ...(targetTemp !== undefined ? { targetTemp } : {}),
        })
        const roomKey = binding.room || binding.pointId
        if (
          typeof attrs.current_temperature === 'number' &&
          Number.isFinite(attrs.current_temperature)
        ) {
          rooms[roomKey] = { ...(rooms[roomKey] ?? {}), tempC: attrs.current_temperature }
        }
        if (typeof attrs.current_humidity === 'number' && Number.isFinite(attrs.current_humidity)) {
          rooms[roomKey] = {
            ...(rooms[roomKey] ?? {}),
            humidityPct: clamp(attrs.current_humidity, 0, 100),
          }
        }
      } else if (binding.domain === 'lock') {
        if (rawState === 'locked' || rawState === 'unlocked') {
          commands.push({
            type: 'security.lock',
            id: binding.pointId,
            locked: rawState === 'locked',
          })
        }
      } else if (binding.domain === 'binary_sensor') {
        if (rawState !== 'on' && rawState !== 'off') continue
        const active = rawState === 'on'
        const cls = String(attrs.device_class ?? '').toLowerCase()
        const deviceType = deviceTypeByPointId?.get(binding.pointId)
        if (
          ['door', 'window', 'opening', 'garage_door'].includes(cls) ||
          deviceType === 'contact-sensor'
        ) {
          commands.push({ type: 'security.contact', id: binding.pointId, open: active })
        } else if (
          ['occupancy', 'motion', 'presence', 'moving'].includes(cls) ||
          deviceType === 'motion-sensor'
        ) {
          commands.push({ type: 'security.presence', id: binding.pointId, occupied: active })
        } else if (
          ['smoke', 'moisture', 'gas', 'carbon_monoxide', 'safety', 'heat'].includes(cls) ||
          deviceType === 'smoke-sensor' ||
          deviceType === 'water-sensor'
        ) {
          commands.push({ type: 'security.hazard', id: binding.pointId, triggered: active })
        }
      } else if (binding.domain === 'camera') {
        commands.push({
          type: 'security.camera',
          id: binding.pointId,
          on: rawState !== 'unavailable' && rawState !== 'off',
        })
      } else if (binding.domain === 'sensor') {
        const numeric = rawState ? Number(rawState) : Number.NaN
        if (!Number.isFinite(numeric)) continue
        const cls = String(attrs.device_class ?? '').toLowerCase()
        const roomKey = binding.room || binding.pointId
        if (cls === 'temperature') {
          rooms[roomKey] = { ...(rooms[roomKey] ?? {}), tempC: numeric }
        } else if (cls === 'humidity') {
          rooms[roomKey] = { ...(rooms[roomKey] ?? {}), humidityPct: clamp(numeric, 0, 100) }
        } else if (cls === 'pm25') {
          rooms[roomKey] = { ...(rooms[roomKey] ?? {}), pm25: Math.max(0, numeric) }
        }
      }
    }
  }

  return {
    commands,
    telemetry: Object.keys(rooms).length > 0 ? { rooms } : {},
  }
}

/** 构造与 Lane 2 (`#903`) 严格对齐的 `/api/projects/[id]/ha-sync` 快照载荷。 */
export function buildHaSyncSnapshot(opts: {
  projectId: string
  projectName: string
  updatedAt: string
  floorplan: EeveeProjectTwinPayload
  bindings: readonly ProjectHaBindingItem[]
}): HaSyncSnapshotV1 {
  return {
    version: 1,
    projectId: opts.projectId,
    projectName: opts.projectName,
    updatedAt: opts.updatedAt,
    floorplan: opts.floorplan,
    bindings: opts.bindings.map((b) => ({
      pointId: b.pointId,
      entityId: b.entityId,
      domain: b.domain,
      room: b.room,
      label: b.label,
    })),
    cardConfig: {
      type: 'custom:eevee-3d-card',
      title: 'Eevee 3D 全屋',
      demandRender: true,
    },
  }
}

/** HA Lovelace 自定义仪表盘 `url_path` 规范化（HA 强制要求含连字符 `-`）。 */
export function sanitizeLovelaceUrlPath(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!cleaned) return 'eevee-3d'
  return cleaned.includes('-') ? cleaned.slice(0, 48) : `eevee-${cleaned}`.slice(0, 48)
}

export type LovelaceDashboardOptions = {
  title?: string
  urlPath?: string
  icon?: string
  projectId: string
  syncUrl?: string | null
  demandRender?: boolean
}

export function buildLovelaceDashboardConfig(opts: LovelaceDashboardOptions) {
  const title = (opts.title?.trim() || 'Eevee 3D 全屋').slice(0, 60)
  const path = sanitizeLovelaceUrlPath(opts.urlPath ?? 'eevee-3d')
  const card: Record<string, unknown> = {
    type: 'custom:eevee-3d-card',
    title,
    demandRender: opts.demandRender !== false,
    project_id: opts.projectId,
  }
  if (opts.syncUrl?.trim()) {
    card.sync_url = opts.syncUrl.trim()
  }
  return {
    title,
    views: [
      {
        title,
        path,
        icon: opts.icon?.trim() || 'mdi:floor-plan',
        panel: true,
        cards: [card],
      },
    ],
  }
}

const yamlStr = (value: string) => JSON.stringify(value)

/** 生成可直接粘贴或放入 HA `configuration.yaml` / Dashboard 编辑器的 YAML（严格转义防注入）。 */
export function buildLovelaceDashboardYaml(opts: LovelaceDashboardOptions): string {
  const title = (opts.title?.trim() || 'Eevee 3D 全屋').slice(0, 60)
  const path = sanitizeLovelaceUrlPath(opts.urlPath ?? 'eevee-3d')
  const icon = opts.icon?.trim() || 'mdi:floor-plan'
  const lines = [
    `title: ${yamlStr(title)}`,
    'views:',
    `  - title: ${yamlStr(title)}`,
    `    path: ${yamlStr(path)}`,
    `    icon: ${yamlStr(icon)}`,
    '    panel: true',
    '    cards:',
    '      - type: "custom:eevee-3d-card"',
    `        title: ${yamlStr(title)}`,
    `        demandRender: ${opts.demandRender !== false ? 'true' : 'false'}`,
    `        project_id: ${yamlStr(opts.projectId)}`,
  ]
  if (opts.syncUrl?.trim()) {
    lines.push(`        sync_url: ${yamlStr(opts.syncUrl.trim())}`)
  }
  return `${lines.join('\n')}\n`
}

/** 生成不含任何令牌、成本或隐私字段的离线绑定 JSON。 */
export function buildBindingsExportJson(opts: {
  projectId: string
  projectName: string
  bindings: readonly ProjectHaBindingItem[]
}): string {
  return `${JSON.stringify(
    {
      version: 1,
      projectId: opts.projectId,
      projectName: opts.projectName,
      exportedAt: new Date().toISOString(),
      bindings: opts.bindings.map((b) => ({
        pointId: b.pointId,
        entityId: b.entityId,
        domain: b.domain,
        room: b.room,
        label: b.label,
      })),
    },
    null,
    2,
  )}\n`
}
