import { relId } from '@/lib/access'
import { resolveFinalQuote } from '@/lib/deliverables'
import { coverageOverrides } from '@/lib/device-coverage'
import { categoryOfType, deviceTypeOf, isDeviceType } from '@/lib/device-types'
import { resolvePoint, parseDefaults, type ResolvableProduct } from '@/lib/point-map-items'
import {
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type StoredScene,
} from '@/lib/point-scene'
import { projectDisplayName } from '@/lib/project-name'

export const EEVEE_TWIN3D_PROTOCOL_VERSION = '1.0' as const

export type Twin3dEmbedMode = 'standalone' | 'design' | 'share' | 'live' | 'hero'

export type Twin3dHeroStage =
  | 'plan_2d'
  | 'normalize'
  | 'points'
  | '3d_day'
  | '3d_night'
  | '3d_heating'
  | 'quote'
  | 'closing'

export type Twin3dStudioTheme = 'night' | 'mist' | 'sunny' | 'sunset'

export type Twin3dWeatherType = 'clear' | 'cloudy' | 'rain' | 'snow'

export type Twin3dCinemaCameraPreset = 'overview' | 'living_golden' | 'master_mood' | 'kitchen_bath'

export type Twin3dSceneId =
  | 'home'
  | 'warm_vibe'
  | 'soft_glow'
  | 'cinema'
  | 'bright'
  | 'night'
  | 'away'

export type Twin3dDeviceCommand =
  | { type: 'scene'; sceneId: Twin3dSceneId }
  | { type: 'lighting_design'; mode: 'main_light' | 'no_main_light' }
  | { type: 'ac_design'; mode: 'central' | 'wall_split' }
  | { type: 'light'; id: string; on?: boolean; brightness?: number; kelvin?: number }
  | { type: 'light_strip'; id: string; on?: boolean; brightness?: number; kelvin?: number }
  | { type: 'baseboard'; on?: boolean; brightness?: number }
  | { type: 'curtain'; id: string; openPercent: number }
  | { type: 'ac'; id: string; on?: boolean; mode?: 'cool' | 'heat' | 'fan'; targetTemp?: number }
  | { type: 'floor_heating'; id: string; on?: boolean; targetTemp?: number }
  | { type: 'floor_heating_all'; on: boolean; targetTemp?: number }
  | { type: 'floor_heating_xray'; visible: boolean }
  | { type: 'tv'; id: string; on: boolean }
  | { type: 'appliance'; id: string; on?: boolean; mode?: 'auto' | 'boost' | 'quiet' }
  | { type: 'security.arm'; armMode: 'disarmed' | 'home_armed' | 'away_armed' }
  | { type: 'security.lock'; id: string; locked: boolean }
  | { type: 'security.contact'; id: string; open: boolean }
  | { type: 'security.camera'; id: string; on: boolean; motionDetected?: boolean }
  | { type: 'security.presence'; id: string; occupied: boolean }
  | { type: 'security.hazard'; id: string; triggered: boolean }
  | { type: 'garage_door'; id: string; openPercent: number }
  | { type: 'ev_charger'; id: string; charging: boolean; powerKw?: number; socPct?: number }
  | { type: 'vehicle.arrive'; id: string }
  | { type: 'vehicle.depart'; id: string }
  | {
      type: 'vehicle.precondition'
      id: string
      mode: 'off' | 'cooling' | 'heating'
      targetTempC?: number
    }

export type Twin3dTelemetryOverride = {
  totalPowerW?: number
  todayEnergyKwh?: number
  hourlyEnergySeries?: number[]
  rooms?: Record<string, { tempC?: number; humidityPct?: number; pm25?: number }>
}

export type Twin3dVec2Mm = [number, number]

export type Twin3dWallSpec = {
  id: string
  start: Twin3dVec2Mm
  end: Twin3dVec2Mm
  type?: 'exterior' | 'interior' | 'partition' | 'half'
  thickness?: number
  height?: number
  cutawayPriority?: 'auto' | 'always_cut' | 'never_cut'
}

export type Twin3dOpeningSpec = {
  id: string
  wallId: string
  type:
    | 'entry_door'
    | 'interior_door'
    | 'sliding_door'
    | 'garage_door'
    | 'archway'
    | 'standard_window'
    | 'bay_window'
    | 'floor_window'
  offsetAlongWall: number
  width?: number
  height?: number
  sillHeight?: number
  swingSide?: 'left' | 'right'
  hingeAt?: 'start' | 'end'
  openAngleDeg?: number
}

export type Twin3dRoomSpec = {
  id: string
  name: string
  type:
    | 'living'
    | 'dining'
    | 'living_dining'
    | 'bedroom'
    | 'master_bedroom'
    | 'study'
    | 'kitchen'
    | 'bathroom'
    | 'entry'
    | 'balcony'
    | 'hallway'
    | 'garage'
    | 'terrace'
    | 'porch'
    | 'laundry'
    | 'utility'
    | 'closet'
  polygon: Twin3dVec2Mm[]
  ceilingHeight?: number
  floorElevationMm?: number
  isWetArea?: boolean
}

export type Twin3dPlacementSpec =
  | {
      mode: 'wall_attach'
      wallId: string
      side?: 'left' | 'right'
      roomId?: string
      anchor?: 'start' | 'end' | 'center' | 'opening_latch' | 'opening_hinge' | 'opening_center'
      openingId?: string
      offsetAlongWall?: number
      wallGap?: number
      elevation?: number
      extraRotationDeg?: number
    }
  | {
      mode: 'corner_attach'
      wallAId: string
      wallBId: string
      primaryWall?: 'A' | 'B'
      roomId?: string
      offsetAlongPrimary?: number
      offsetFromSecondary?: number
      elevation?: number
    }
  | {
      mode: 'relative_to'
      targetItemId: string
      relation: 'front' | 'back' | 'left' | 'right' | 'above' | 'on_top' | 'center_above'
      gap?: number
      lateralOffset?: number
      rotationOffsetDeg?: number
      elevation?: number
    }
  | {
      mode: 'world'
      position: Twin3dVec2Mm
      rotationDeg?: number
      elevation?: number
    }

export type Twin3dFurnitureSpec = {
  id: string
  assetId: string
  label?: string
  roomId?: string
  placement: Twin3dPlacementSpec
  size?: { width?: number; depth?: number; height?: number }
  params?: Record<string, number | string | boolean>
  sourceZoneId?: string
}

export type Twin3dZoneInvocation = {
  id: string
  presetId: string
  roomId: string
  primaryWallId: string
  secondaryWallId?: string
  oppositeWallId?: string
  offsetAlongWall?: number
  mirror?: boolean
  options?: Record<string, number | string | boolean>
}

export type Twin3dBackdrop2d = {
  imageUrl: string
  sourceWidth: number
  sourceHeight: number
  cropPx?: { left: number; top: number; right: number; bottom: number }
  wallBoundsPx?: { west: number; east: number; north: number; south: number }
  wallBoundsMm?: { minX: number; maxX: number; minY: number; maxY: number }
}

export type Twin3dShell = {
  backdrop2d?: Twin3dBackdrop2d
  walls: Twin3dWallSpec[]
  openings: Twin3dOpeningSpec[]
  rooms?: Twin3dRoomSpec[]
  furniture?: Twin3dFurnitureSpec[]
  zones?: Twin3dZoneInvocation[]
  lightingDesignMode?: 'main_light' | 'no_main_light'
  acDesignMode?: 'central' | 'wall_split'
  standards?: {
    architecture?: Record<string, number>
    mep?: Record<string, number>
    ergonomics?: Record<string, number>
  }
  itemColorOverrides?: Record<string, string>
  entityBindings?: Record<string, string>
}

export type EeveeSheetPayload = {
  id: string
  name: string
  imageUrl?: string | null
  width: number
  height: number
  x?: number
  y?: number
  mmPerUnit?: number | null
  sourceWidth?: number
  sourceHeight?: number
  contentBox?: { x: number; y: number; width: number; height: number }
}

export type EeveeAreaPayload = {
  id: string
  name: string
  areaType: string
  x: number
  y: number
  width: number
  height: number
  poly?: Array<[number, number]>
}

export type EeveePointPayload = {
  id: string
  code: string
  deviceType: string
  productId?: string | null
  productName?: string | null
  productModel?: string | null
  brandName?: string | null
  productImageUrl?: string | null
  categoryName?: string | null
  unitPrice?: number | null
  quoteId?: string | null
  quoteItemId?: string | null
  quoteQty?: number | null
  coverageRadiusMm?: number | null
  coverageAngleDeg?: number | null
  areaId?: string | null
  cx?: number
  cy?: number
  rx?: number | null
  ry?: number | null
  angle?: number
}

export type Twin3dQuoteContext = {
  hasQuote: boolean
  quoteId: string | null
  quoteName: string | null
  isFinalized: boolean
  lockDesignModes: boolean
  lockReason: string | null
  derivedLightingMode: 'main_light' | 'no_main_light'
  derivedAcMode: 'central' | 'wall_split'
}

export type EeveeProjectTwinPayload = {
  projectId: string
  projectName: string
  community?: string
  platform?: string
  sheet?: EeveeSheetPayload | null
  areas?: EeveeAreaPayload[]
  points?: EeveePointPayload[]
  quoteContext?: Twin3dQuoteContext | null
  shell: Twin3dShell
}

export type Twin3dOutboundPointSelected = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'twin:point_selected'
  pointId: string | null
  pointCode?: string
  deviceType?: string
  deviceLabel?: string | null
  categoryName?: string | null
  productId?: string | null
  productName?: string | null
  productModel?: string | null
  brandName?: string | null
  productImageUrl?: string | null
  unitPrice?: number | null
  quoteId?: string | null
  quoteItemId?: string | null
  quoteQty?: number | null
  itemId?: string | null
  roomId?: string | null
  roomName?: string | null
}

export type Twin3dOutboundOpenQuoteItem = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'twin:open_quote_item'
  pointId: string
  quoteId?: string | null
  quoteItemId?: string | null
  productId?: string | null
}

export type Twin3dOutboundSnapshotReady = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'twin:snapshot_ready'
  requestId: string
  ok: boolean
  dataUrl?: string
  width?: number
  height?: number
  error?: string
}

export type Twin3dOutboundDeviceToggled = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'twin:device_toggled'
  category:
    | 'lock_door_window'
    | 'curtain'
    | 'ac'
    | 'washer'
    | 'hood'
    | 'purifier'
    | 'switch_panel'
    | 'fridge'
    | 'tv'
    | 'bathroom'
    | 'network'
    | 'garage_door'
    | 'ev_charger'
    | 'vehicle'
  entityId: string
  label: string
  actionText: string
  active: boolean
}

export type Twin3dOutboundLoadingProgress = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'twin:loading_progress'
  percent: number
  stage: string
  loadedCount: number
  totalCount: number
  loadedBytes: number
  totalBytes: number
  done: boolean
}

export type Twin3dOutboundMessage =
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'twin:ready'
      planId: string
      entityCount: number
    }
  | Twin3dOutboundDeviceToggled
  | Twin3dOutboundLoadingProgress
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'twin:view_mode_changed'
      viewMode: '2d' | '3d'
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'twin:hero_wheel'
      deltaY: number
    }
  | Twin3dOutboundPointSelected
  | Twin3dOutboundOpenQuoteItem
  | Twin3dOutboundSnapshotReady
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: string
      [key: string]: unknown
    }

export type Twin3dInboundMessage =
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:init_from_project'
      project: EeveeProjectTwinPayload
      embedMode?: Twin3dEmbedMode
      initialViewMode?: '2d' | '3d'
      autoPlayMorph?: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:highlight_points'
      pointIds: string[]
      focus?: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_view_mode'
      viewMode: '2d' | '3d'
      animate?: boolean
      durationSec?: number
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_wifi_coverage'
      visible: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:request_snapshot'
      requestId: string
      maxWidth?: number
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:camera_focus'
      roomId?: string
      preset?: 'iso' | 'perspective' | 'top'
      cinemaPreset?: Twin3dCinemaCameraPreset
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_viewport_active'
      active: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_theme'
      theme: Twin3dStudioTheme
      solarHour?: number
      weather?: Twin3dWeatherType
      translucentMode?: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:state_patch'
      commands: Twin3dDeviceCommand[]
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:telemetry_override'
      totalPowerW?: number
      todayEnergyKwh?: number
      hourlyEnergySeries?: number[]
      rooms?: Record<string, { tempC?: number; humidityPct?: number; pm25?: number }>
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_mep_highlight'
      enabled: boolean
      showEdges?: boolean
      showAnnotations?: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_floor_heating_xray'
      visible: boolean
      turnOnAllZones?: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_scene'
      sceneId: Twin3dSceneId
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_hero_progress'
      progress: number
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_hero_stage'
      stage: Twin3dHeroStage
      animateMorph?: boolean
      durationSec?: number
    }

const FORBIDDEN_TOP_KEYS = new Set([
  'points',
  'pointMap',
  'quotes',
  'quote',
  'productId',
  'sku',
  'price',
  'unitPrice',
  'cost',
  'costPrice',
  'smartDevices',
  'products',
  'mep',
  'circuit',
])

const FORBIDDEN_FURNITURE_KEYS = new Set([
  'productId',
  'sku',
  'price',
  'unitPrice',
  'cost',
  'costPrice',
  'deviceType',
  'mep',
  'circuit',
])

function isVec2(v: unknown): v is Twin3dVec2Mm {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === 'number' &&
    Number.isFinite(v[0]) &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[1])
  )
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

/** 禁止把 SKU、单价、成本或点位集合塞进 Projects.twin3d 纯空间白模壳 */
export function hasForbiddenShellCommerceData(raw: unknown): boolean {
  if (!isPlainRecord(raw)) return false
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_TOP_KEYS.has(key)) return true
  }
  if (Array.isArray(raw.furniture)) {
    for (const item of raw.furniture) {
      if (!isPlainRecord(item)) return true
      for (const k of Object.keys(item)) {
        if (FORBIDDEN_FURNITURE_KEYS.has(k)) return true
      }
    }
  }
  return false
}

export function isValidTwin3dShell(raw: unknown): raw is Twin3dShell {
  if (!isPlainRecord(raw)) return false
  if (hasForbiddenShellCommerceData(raw)) return false
  if (!Array.isArray(raw.walls) || raw.walls.length === 0) return false
  if (!Array.isArray(raw.openings)) return false

  for (const w of raw.walls) {
    if (!isPlainRecord(w)) return false
    if (typeof w.id !== 'string' || !w.id.trim()) return false
    if (!isVec2(w.start) || !isVec2(w.end)) return false
  }
  for (const o of raw.openings) {
    if (!isPlainRecord(o)) return false
    if (typeof o.id !== 'string' || !o.id.trim()) return false
    if (typeof o.wallId !== 'string' || !o.wallId.trim()) return false
    if (typeof o.type !== 'string' || !o.type.trim()) return false
    if (typeof o.offsetAlongWall !== 'number' || !Number.isFinite(o.offsetAlongWall)) return false
  }
  if (raw.rooms !== undefined) {
    if (!Array.isArray(raw.rooms)) return false
    for (const r of raw.rooms) {
      if (!isPlainRecord(r)) return false
      if (typeof r.id !== 'string' || !r.id.trim()) return false
      if (typeof r.name !== 'string' || !r.name.trim()) return false
      if (typeof r.type !== 'string' || !r.type.trim()) return false
      if (!Array.isArray(r.polygon) || r.polygon.length < 3 || !r.polygon.every(isVec2)) {
        return false
      }
    }
  }
  if (raw.furniture !== undefined) {
    if (!Array.isArray(raw.furniture)) return false
    for (const item of raw.furniture) {
      if (!isPlainRecord(item)) return false
      if (typeof item.id !== 'string' || !item.id.trim()) return false
      if (typeof item.assetId !== 'string' || !item.assetId.trim()) return false
      if (!isPlainRecord(item.placement) || typeof item.placement.mode !== 'string') return false
    }
  }
  return true
}

/**
 * 清洗并规范化存入 / 读出的纯空间 3D 壳：
 * - 白名单抽取建筑与白模软装字段；
 * - 分享模式下额外剥离 entityBindings（HA 内部实体绑定）。
 */
export function normalizeTwin3dShell(
  raw: unknown,
  opts?: { redactForShare?: boolean },
): Twin3dShell | null {
  if (!isValidTwin3dShell(raw)) return null
  const r = raw as Twin3dShell
  const shell: Twin3dShell = {
    walls: r.walls.map((w) => ({
      id: w.id,
      start: [w.start[0], w.start[1]],
      end: [w.end[0], w.end[1]],
      ...(w.type ? { type: w.type } : {}),
      ...(typeof w.thickness === 'number' && w.thickness > 0 ? { thickness: w.thickness } : {}),
      ...(typeof w.height === 'number' && w.height > 0 ? { height: w.height } : {}),
      ...(w.cutawayPriority ? { cutawayPriority: w.cutawayPriority } : {}),
    })),
    openings: r.openings.map((o) => ({
      id: o.id,
      wallId: o.wallId,
      type: o.type,
      offsetAlongWall: o.offsetAlongWall,
      ...(typeof o.width === 'number' && o.width > 0 ? { width: o.width } : {}),
      ...(typeof o.height === 'number' && o.height > 0 ? { height: o.height } : {}),
      ...(typeof o.sillHeight === 'number' && o.sillHeight >= 0
        ? { sillHeight: o.sillHeight }
        : {}),
      ...(o.swingSide ? { swingSide: o.swingSide } : {}),
      ...(o.hingeAt ? { hingeAt: o.hingeAt } : {}),
      ...(typeof o.openAngleDeg === 'number' ? { openAngleDeg: o.openAngleDeg } : {}),
    })),
  }

  if (r.backdrop2d && isPlainRecord(r.backdrop2d) && typeof r.backdrop2d.imageUrl === 'string') {
    shell.backdrop2d = { ...r.backdrop2d }
  }
  if (Array.isArray(r.rooms) && r.rooms.length > 0) {
    shell.rooms = r.rooms.map((rm) => ({
      id: rm.id,
      name: rm.name,
      type: rm.type,
      polygon: rm.polygon.map(([px, py]) => [px, py]),
      ...(typeof rm.ceilingHeight === 'number' && rm.ceilingHeight > 0
        ? { ceilingHeight: rm.ceilingHeight }
        : {}),
      ...(typeof rm.floorElevationMm === 'number' && rm.floorElevationMm >= 0
        ? { floorElevationMm: rm.floorElevationMm }
        : {}),
      ...(typeof rm.isWetArea === 'boolean' ? { isWetArea: rm.isWetArea } : {}),
    }))
  }
  if (Array.isArray(r.furniture) && r.furniture.length > 0) {
    shell.furniture = r.furniture.map((item) => ({
      id: item.id,
      assetId: item.assetId,
      ...(typeof item.label === 'string' && item.label ? { label: item.label } : {}),
      ...(typeof item.roomId === 'string' && item.roomId ? { roomId: item.roomId } : {}),
      placement: { ...item.placement },
      ...(item.size && isPlainRecord(item.size) ? { size: { ...item.size } } : {}),
      ...(item.params && isPlainRecord(item.params) ? { params: { ...item.params } } : {}),
      ...(typeof item.sourceZoneId === 'string' && item.sourceZoneId
        ? { sourceZoneId: item.sourceZoneId }
        : {}),
    }))
  }
  if (Array.isArray(r.zones) && r.zones.length > 0) {
    shell.zones = r.zones.map((z) => ({ ...z }))
  }
  if (r.lightingDesignMode === 'main_light' || r.lightingDesignMode === 'no_main_light') {
    shell.lightingDesignMode = r.lightingDesignMode
  }
  if (r.acDesignMode === 'central' || r.acDesignMode === 'wall_split') {
    shell.acDesignMode = r.acDesignMode
  }
  if (r.standards && isPlainRecord(r.standards)) {
    shell.standards = { ...r.standards }
  }
  if (r.itemColorOverrides && isPlainRecord(r.itemColorOverrides)) {
    const cleanColors: Record<string, string> = {}
    for (const [k, v] of Object.entries(r.itemColorOverrides)) {
      if (typeof v === 'string' && v.trim()) cleanColors[k] = v.trim()
    }
    if (Object.keys(cleanColors).length > 0) shell.itemColorOverrides = cleanColors
  }
  if (!opts?.redactForShare && r.entityBindings && isPlainRecord(r.entityBindings)) {
    const cleanBindings: Record<string, string> = {}
    for (const [k, v] of Object.entries(r.entityBindings)) {
      if (typeof v === 'string' && v.trim()) cleanBindings[k] = v.trim()
    }
    if (Object.keys(cleanBindings).length > 0) shell.entityBindings = cleanBindings
  }
  return shell
}

export function resolveTwin3dEmbedBase(configuredUrl?: string | null): string {
  const trimmed = configuredUrl?.trim()
  return trimmed ? trimmed : '/twin-3d/index.html'
}

export function buildTwin3dIframeSrc(opts: {
  mode: 'design' | 'share' | 'hero'
  hostOrigin: string
  title?: string
  plan?: string
  view?: '2d' | '3d'
  theme?: Twin3dStudioTheme
  interactive?: boolean
  intro?: boolean
  configuredUrl?: string | null
}): string {
  const base = resolveTwin3dEmbedBase(opts.configuredUrl)
  const params = new URLSearchParams()
  params.set('embed', opts.mode)
  if (opts.plan?.trim()) {
    params.set('plan', opts.plan.trim())
  }
  if (opts.view) {
    params.set('view', opts.view)
  }
  if (opts.theme) {
    params.set('theme', opts.theme)
  }
  if (opts.intro === false) {
    params.set('intro', '0')
  }
  if (opts.hostOrigin) {
    params.set('origin', opts.hostOrigin)
  }
  if (opts.mode === 'share') {
    if (!opts.interactive) {
      params.set('share', '1')
      params.set('perm', 'view')
    }
    if (opts.title?.trim()) {
      params.set('title', opts.title.trim())
    }
  }
  const sep = base.includes('?') ? '&' : '?'
  return `${base}${sep}${params.toString()}`
}

export function resolveTwin3dExpectedOrigin(iframeSrc: string, hostOrigin: string): string {
  return new URL(iframeSrc, hostOrigin).origin
}

/** 严格校验证件：仅接受 origin 精确匹配（且非 'null'）并与 iframe contentWindow 一致的消息 */
export function isTrustedTwinMessageEvent(
  event: { origin: string; source?: unknown },
  expectedOrigin: string,
  iframeWindow?: unknown,
): boolean {
  if (!expectedOrigin || expectedOrigin === 'null') return false
  if (!event.origin || event.origin === 'null') return false
  if (event.origin !== expectedOrigin) return false
  if (iframeWindow != null && event.source !== iframeWindow) return false
  return true
}

export type Twin3dProjectSource = {
  id: string | number
  name: string
  community?: string | null
  platform?: string | null
  pointMap?: unknown
  defaultProducts?: unknown
  finalQuote?: unknown
  twin3d?: unknown
}

export type Twin3dCatalogProduct = ResolvableProduct & {
  sku?: string | null
  brand?: { name?: string | null } | null
}

export type Twin3dQuoteItemSource = {
  id?: string | null
  product?: unknown
  deviceType?: string | null
  image?: unknown
  name?: string | null
  shortName?: string | null
  sku?: string | null
  price?: number | null
  quantity?: number | null
}

export type Twin3dQuoteSource = {
  id: string | number
  title?: string | null
  status?: string | null
  updatedAt?: string | null
  items?: Twin3dQuoteItemSource[] | null
}

function safePublicImageUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed
  }
  return null
}

function resolvePublicMediaUrl(
  m: { url?: string | null; filename?: string | null } | null | undefined,
): string | null {
  if (!m || typeof m !== 'object') return null
  if (typeof m.url === 'string' && m.url) return safePublicImageUrl(m.url)
  if (typeof m.filename === 'string' && m.filename) {
    return `/api/media/file/${encodeURIComponent(m.filename)}`
  }
  return null
}

function catalogProductImageUrl(prod: Twin3dCatalogProduct | undefined): string | null {
  if (!prod?.image || typeof prod.image !== 'object') return null
  return resolvePublicMediaUrl(prod.image as { url?: string | null; filename?: string | null })
}

/**
 * 黄金单源映射：
 * 将 Eevee `Projects.pointMap` + `Products` + `Quotes` + `Projects.twin3d` 实时组装为 `EeveeProjectTwinPayload`。
 * - 所有智能设备点位与报价单规格/零售单价均来自 `pointMap`、`Products` 与有效报价单；
 * - 分享视图严格脱敏：屏蔽 `cost`/`costPrice`/`customerPhone`/`notes`/`needSummary`/`shareConfig`/`entityBindings`。
 */
export function buildEeveeProjectTwinPayload(opts: {
  project: Twin3dProjectSource
  products: readonly Twin3dCatalogProduct[]
  quotes?: readonly Twin3dQuoteSource[]
  contractQuoteId?: string | null
  redactForShare?: boolean
}): EeveeProjectTwinPayload | null {
  const redact = opts.redactForShare === true
  const baseShell = normalizeTwin3dShell(opts.project.twin3d, { redactForShare: redact })
  if (!baseShell) return null

  const rawScene = opts.project.pointMap as Partial<StoredScene> | null | undefined
  const scene = normalizeScene(rawScene)
  const sheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, sheets)
  const points = scenePoints(scene.elements, sheets, areas)
  const elById = new Map(scene.elements.map((e) => [e.id, e]))

  const primarySheet = sheets.find((s) => s.url) ?? sheets[0] ?? null
  let sheetPayload: EeveeSheetPayload | null = null
  if (primarySheet) {
    const rawSheetEl = scene.elements.find((e) => e.id === primarySheet.elementId)
    const rawMmPerUnit = rawSheetEl?.customData?.mmPerUnit
    const mmPerUnit =
      typeof rawMmPerUnit === 'number' && Number.isFinite(rawMmPerUnit) && rawMmPerUnit > 0
        ? rawMmPerUnit
        : null
    const safeUrl =
      typeof primarySheet.url === 'string' &&
      (primarySheet.url.startsWith('/') ||
        primarySheet.url.startsWith('https://') ||
        primarySheet.url.startsWith('http://'))
        ? primarySheet.url
        : null

    sheetPayload = {
      id: primarySheet.id,
      name: primarySheet.name || '一层平面图',
      imageUrl: safeUrl,
      width: primarySheet.width > 0 ? primarySheet.width : 1200,
      height: primarySheet.height > 0 ? primarySheet.height : 800,
      x: primarySheet.x,
      y: primarySheet.y,
      mmPerUnit,
      ...(primarySheet.sourceWidth ? { sourceWidth: primarySheet.sourceWidth } : {}),
      ...(primarySheet.sourceHeight ? { sourceHeight: primarySheet.sourceHeight } : {}),
      ...(primarySheet.contentBox ? { contentBox: primarySheet.contentBox } : {}),
    }
  }

  const sheetAreas = primarySheet
    ? areas.filter((a) => !a.sheetId || a.sheetId === primarySheet.id)
    : areas
  const sheetPoints = primarySheet
    ? points.filter((p) => !p.sheetId || p.sheetId === primarySheet.id)
    : points

  const areasPayload: EeveeAreaPayload[] = sheetAreas.map((a) => ({
    id: a.id,
    name: a.name,
    areaType: a.areaType,
    x: a.x,
    y: a.y,
    width: a.width > 0 ? a.width : 1,
    height: a.height > 0 ? a.height : 1,
    ...(a.poly && a.poly.length >= 3 ? { poly: a.poly } : {}),
  }))

  const byId = new Map<string, Twin3dCatalogProduct>(opts.products.map((p) => [String(p.id), p]))
  const defaults = parseDefaults(opts.project.defaultProducts)

  const quoteList = opts.quotes ?? []
  const finalQuoteId = relId(opts.project.finalQuote)
  const finalResolved = resolveFinalQuote([...quoteList], {
    contractQuoteId: opts.contractQuoteId ?? null,
    finalQuoteId,
  })
  const activeQuote = finalResolved.quote ?? null
  const activeQuoteId = activeQuote ? String(activeQuote.id) : null
  const isFinalized = Boolean(
    activeQuote &&
    (finalResolved.source === 'contract' ||
      finalResolved.source === 'chosen' ||
      finalResolved.source === 'accepted' ||
      activeQuote.status === 'accepted'),
  )

  const quoteItems = activeQuote?.items ?? []
  const quoteItemByProductId = new Map<string, Twin3dQuoteItemSource>()
  const quoteItemByDeviceType = new Map<string, Twin3dQuoteItemSource>()
  const quoteQtyByProductId = new Map<string, number>()
  const quoteQtyByDeviceType = new Map<string, number>()

  for (const qi of quoteItems) {
    const qty = typeof qi.quantity === 'number' && Number.isFinite(qi.quantity) ? qi.quantity : 0
    const pid = relId(qi.product)
    if (pid) {
      if (!quoteItemByProductId.has(pid)) quoteItemByProductId.set(pid, qi)
      quoteQtyByProductId.set(pid, (quoteQtyByProductId.get(pid) ?? 0) + qty)
    }
    const dt =
      typeof qi.deviceType === 'string' && isDeviceType(qi.deviceType) ? qi.deviceType : null
    if (dt) {
      if (!quoteItemByDeviceType.has(dt)) quoteItemByDeviceType.set(dt, qi)
      quoteQtyByDeviceType.set(dt, (quoteQtyByDeviceType.get(dt) ?? 0) + qty)
    }
  }

  const pointsPayload: EeveePointPayload[] = sheetPoints.map((pt) => {
    const resolved = resolvePoint(
      {
        deviceType: isDeviceType(pt.deviceType) ? pt.deviceType : undefined,
        productId: pt.productId ?? undefined,
        pointCode: pt.code,
      },
      byId,
      defaults,
    )
    const matchedQuoteItem =
      (resolved.productId ? quoteItemByProductId.get(resolved.productId) : undefined) ??
      quoteItemByDeviceType.get(resolved.deviceType)
    const quoteProdId = relId(matchedQuoteItem?.product)
    // 命中报价行时以报价行实际关联的商品为主（避免项目未存 defaultProducts 时，
    // resolvePoint 的字典序兜底商品把 Aqara/易来 等品牌名错误挂到鹿客/领普/苏米商品上）。
    const effectiveProductId = matchedQuoteItem ? quoteProdId : (resolved.productId ?? null)
    const prod = effectiveProductId ? byId.get(effectiveProductId) : undefined

    const quoteImageUrl =
      matchedQuoteItem?.image && typeof matchedQuoteItem.image === 'object'
        ? resolvePublicMediaUrl(
            matchedQuoteItem.image as { url?: string | null; filename?: string | null },
          )
        : null
    const productImageUrl = quoteImageUrl ?? catalogProductImageUrl(prod)

    const retailPrice =
      typeof matchedQuoteItem?.price === 'number' && Number.isFinite(matchedQuoteItem.price)
        ? matchedQuoteItem.price
        : prod && typeof prod.price === 'number' && Number.isFinite(prod.price)
          ? prod.price
          : null

    const totalQty = effectiveProductId
      ? (quoteQtyByProductId.get(effectiveProductId) ??
        quoteQtyByDeviceType.get(resolved.deviceType) ??
        null)
      : (quoteQtyByDeviceType.get(resolved.deviceType) ?? null)

    const rawEl = elById.get(pt.id)
    const cov =
      rawEl?.customData && typeof rawEl.customData === 'object'
        ? coverageOverrides(rawEl.customData as Record<string, unknown>)
        : { coverageRadiusM: undefined, coverageAngleDeg: undefined }

    const categoryName =
      categoryOfType(resolved.deviceType)?.name ?? deviceTypeOf(resolved.deviceType)?.name ?? null

    return {
      id: pt.id,
      code: pt.code,
      deviceType: resolved.deviceType,
      productId: effectiveProductId,
      productName: matchedQuoteItem?.name?.trim() || prod?.name || null,
      productModel: matchedQuoteItem?.sku?.trim() || prod?.sku?.trim() || null,
      brandName: prod?.brand?.name ?? null,
      productImageUrl,
      categoryName,
      unitPrice: retailPrice,
      quoteId: activeQuoteId,
      quoteItemId: matchedQuoteItem?.id ? String(matchedQuoteItem.id) : null,
      quoteQty: totalQty,
      ...(typeof cov.coverageRadiusM === 'number'
        ? { coverageRadiusMm: Math.round(cov.coverageRadiusM * 1000) }
        : {}),
      ...(typeof cov.coverageAngleDeg === 'number'
        ? { coverageAngleDeg: cov.coverageAngleDeg }
        : {}),
      areaId: pt.areaId ?? null,
      cx: pt.cx,
      cy: pt.cy,
      rx: pt.rx,
      ry: pt.ry,
      ...(typeof pt.angle === 'number' && Number.isFinite(pt.angle) ? { angle: pt.angle } : {}),
    }
  })

  const hasNoMainLights =
    pointsPayload.some(
      (p) =>
        p.deviceType === 'downlight' ||
        p.deviceType === 'spotlight' ||
        p.deviceType === 'track-light',
    ) ||
    quoteItems.some(
      (qi) =>
        qi.deviceType === 'downlight' ||
        qi.deviceType === 'spotlight' ||
        qi.deviceType === 'track-light',
    )
  const hasMainCeilingLights =
    pointsPayload.some((p) => p.deviceType === 'ceiling-light' || p.deviceType === 'panel-light') ||
    quoteItems.some((qi) => qi.deviceType === 'ceiling-light' || qi.deviceType === 'panel-light')
  const hasVrf =
    pointsPayload.some((p) => p.deviceType === 'vrf-controller') ||
    quoteItems.some(
      (qi) =>
        qi.deviceType === 'vrf-controller' ||
        /vrf|中央空调|多联机|风管机/i.test(String(qi.name ?? '')),
    )

  const derivedLightingMode: 'main_light' | 'no_main_light' =
    hasNoMainLights && !hasMainCeilingLights
      ? 'no_main_light'
      : hasMainCeilingLights
        ? 'main_light'
        : (baseShell.lightingDesignMode ?? 'main_light')
  const derivedAcMode: 'central' | 'wall_split' = hasVrf
    ? 'central'
    : (baseShell.acDesignMode ?? 'central')

  const lockDesignModes = Boolean(isFinalized || redact)
  const lockReason = isFinalized
    ? '已按定稿报价锁定，如需调整请先修改点位图与报价单'
    : redact
      ? '当前方案为只读分享模式'
      : null

  const shell: Twin3dShell = isFinalized
    ? {
        ...baseShell,
        lightingDesignMode: derivedLightingMode,
        acDesignMode: derivedAcMode,
      }
    : baseShell

  const quoteContext: Twin3dQuoteContext = {
    hasQuote: Boolean(activeQuote),
    quoteId: activeQuoteId,
    quoteName: activeQuote?.title?.trim() || null,
    isFinalized,
    lockDesignModes,
    lockReason,
    derivedLightingMode,
    derivedAcMode,
  }

  const community = opts.project.community?.trim()
  const platform = opts.project.platform?.trim()

  return {
    projectId: String(opts.project.id),
    projectName: projectDisplayName(opts.project.name) || '智能家居项目',
    ...(community ? { community } : {}),
    ...(platform ? { platform } : {}),
    sheet: sheetPayload,
    areas: areasPayload,
    points: pointsPayload,
    quoteContext,
    shell,
  }
}
