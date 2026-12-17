export const EEVEE_TWIN3D_PROTOCOL_VERSION = '1.0' as const

export type Twin3dEmbedMode = 'standalone' | 'design' | 'share' | 'live' | 'hero'

export type Twin3dHudMode = 'default' | 'frameless'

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
    | 'pool'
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

/**
 * 多楼层 3D 壳体容器（Issue #529 · D4）：
 * 复用 `Projects.twin3d` 现有 JSON 列，按 `sheetId` 分别存储各楼层壳体，
 * 100% 兼容历史单层 `Twin3dShell` JSON（零删表、零 PG 迁移）。
 */
export type Twin3dMultiFloorStore = {
  version: 2
  defaultSheetId: string | null
  sheets: Record<string, Twin3dShell>
}

export type Twin3dStoredValue = Twin3dShell | Twin3dMultiFloorStore

/** 3D 工作台楼层切换器元数据（按 2D 点位图真实图纸顺序排列） */
export type Twin3dFloorSummary = {
  sheetId: string
  name: string
  floorTag: string
  hasShell: boolean
  isDefault: boolean
  isStandardized: boolean
  imageUrl: string | null
  areaCount: number
  pointCount: number
  areaNames: string[]
}

/** 业主分享页公开楼层切换器元数据（仅含已生成 3D 楼层的最小公开字段） */
export type ShareTwin3dFloorSummary = {
  sheetId: string
  name: string
  floorTag: string
  areaCount: number
  pointCount: number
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
  /** 折线灯带各折点相对底图 0~1 归一化坐标（仅 light-strip 含折线路径时下发，与 rx/ry 同坐标系） */
  stripPath?: Array<[number, number]>
  /** 标定图纸时折线灯带的真实总长度（mm）；未标定时为 null */
  stripLengthMm?: number | null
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

export type Twin3dFirstPersonTourAction =
  | 'start'
  | 'pause'
  | 'resume'
  | 'stop'
  | 'restart'
  | 'jump'
  | 'seek'

export type Twin3dOutboundFirstPersonTourState = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'twin:first_person_tour_state'
  active: boolean
  status: 'idle' | 'playing' | 'paused' | 'completed'
  actIndex: number
  actTitle: string
  actSubtitle: string
  elapsedSec: number
  durationSec: number
}

export type Twin3dReelStageId = 'orbit' | 'focus' | 'pullback'
export type Twin3dReelExtension = 'mp4' | 'webm'
export type Twin3dReelErrorCode = 'unsupported' | 'cancelled' | 'busy' | 'not_ready' | 'failed'

export type Twin3dOutboundReelProgress = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'eevee:reel_progress'
  requestId: string
  elapsedSec: number
  durationSec: number
  progress: number
  stage: Twin3dReelStageId
  sceneCue?: string
}

export type Twin3dOutboundReelReady = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'eevee:reel_ready'
  requestId: string
  mimeType: string
  extension: Twin3dReelExtension
  durationSec: number
  width: number
  height: number
  sizeBytes: number
  buffer: ArrayBuffer
}

export type Twin3dOutboundReelError = {
  protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
  kind: 'eevee:reel_error'
  requestId: string
  code: Twin3dReelErrorCode
  error: string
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
  | Twin3dOutboundFirstPersonTourState
  | Twin3dOutboundReelProgress
  | Twin3dOutboundReelReady
  | Twin3dOutboundReelError
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'twin:view_mode_changed'
      viewMode: '2d' | '3d'
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:smart_panel_state'
      open: boolean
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
      kind: 'eevee:set_smart_panel_open'
      open: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:toggle_smart_panel'
      collapsed?: boolean
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:set_hero_stage'
      stage: Twin3dHeroStage
      animateMorph?: boolean
      durationSec?: number
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:first_person_tour'
      action: Twin3dFirstPersonTourAction
      actIndex?: number
      timeSec?: number
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:record_reel'
      requestId: string
      durationSec?: number
      fps?: number
    }
  | {
      protocol: typeof EEVEE_TWIN3D_PROTOCOL_VERSION
      kind: 'eevee:cancel_reel'
      requestId?: string
    }
