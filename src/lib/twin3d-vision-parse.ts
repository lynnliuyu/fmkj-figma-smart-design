import type { ScaleSource } from '@/board/core/scale'
import { SHEET } from '@/lib/sheet-spec'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import {
  clampOpeningOffsetToWall,
  deduplicateWallOpenings,
  pruneBayWindowOuterDuplicates,
  syncBackdropBoundsAfterWallPrune,
} from '@/lib/twin3d-vision-openings'
import {
  ACTIVITY_TABLE_LABEL_RE,
  BALCONY_PLANTER_LABEL_RE,
  GLASS_DISPLAY_CABINET_LABEL_RE,
  ISLAND_DINING_LABEL_RE,
  OUTDOOR_TWIN3D_ASSET_IDS,
  SHARED_LONG_DESK_LABEL_RE,
  STUDY_DESK_LABEL_RE,
  normalizeFurnitureAssetId,
  resolveTwin3dFurnitureAssetId,
  resolveTwin3dOpeningType,
  resolveTwin3dWallType,
  type SupportedTwin3dFurnitureAssetId,
} from '@/lib/twin3d-assets'
import { enforceTwin3dDoorClearance } from '@/lib/twin3d-door-clearance'
import { clampParsedFurnitureSize, fitAndClampVisionFurniture } from '@/lib/twin3d-furniture-fit'
import { furnishEmptyTwin3dRooms, pointInTwin3dPolygon } from '@/lib/twin3d-furnishing-fallback'
import { polygonBounds as pointsBounds } from '@/lib/twin3d-geometry'
import { calibrateTwin3dGeometryByPhysicalAnchors } from '@/lib/twin3d-scale-guard'

export { normalizeFurnitureAssetId }
import {
  hasForbiddenShellCommerceData,
  normalizeTwin3dShell,
  type Twin3dBackdrop2d,
  type Twin3dFurnitureSpec,
  type Twin3dOpeningSpec,
  type Twin3dPlacementSpec,
  type Twin3dRoomSpec,
  type Twin3dShell,
  type Twin3dVec2Mm,
  type Twin3dWallSpec,
} from '@/lib/twin3d-payload'
import {
  clamp01,
  isGenericTwin3dRoomName,
  mapEeveeAreaTypeToTwinRoomType,
  matchSheetAreasToVisionRooms,
  resolveBoundTwin3dRoomName,
  Twin3dGenerateError,
  WET_ROOM_TYPES,
  type InspectedSheetArea,
} from '@/lib/twin3d-vision-core'
import { extractJson } from '@/lib/vision-json'

const finiteNum = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

const scaleDim = (val: number | null, unitScale: number): number | null =>
  val === null ? null : val * unitScale

const optInt = (val: number | null, min: number, max: number): number | undefined =>
  val !== null && val >= min && val <= max ? Math.round(val) : undefined

const optIntExclusiveMin = (val: number | null, min: number, max: number): number | undefined =>
  val !== null && val > min && val <= max ? Math.round(val) : undefined

const scaledRound = (raw: unknown, scale: number): number | undefined => {
  const n = scaleDim(finiteNum(raw), scale)
  return n === null ? undefined : Math.round(n)
}

const rawRound = (raw: unknown): number | undefined => {
  const n = finiteNum(raw)
  return n === null ? undefined : Math.round(n)
}

function omitUndef<T extends Record<string, unknown>>(obj: T): T {
  for (const k of Object.keys(obj)) {
    if (obj[k] === undefined) delete obj[k]
  }
  return obj
}

function parsePoint2Raw(raw: unknown): [number, number] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null
  const x = finiteNum(raw[0])
  const y = finiteNum(raw[1])
  return x === null || y === null ? null : [x, y]
}

function parsePoint2Mm(raw: unknown, unitScale = 1): Twin3dVec2Mm | null {
  const pt = parsePoint2Raw(raw)
  return pt ? [Math.round(pt[0] * unitScale), Math.round(pt[1] * unitScale)] : null
}

function allocUniqueId(raw: unknown, prefix: string, idx: number, used: Set<string>, maxLen = 48) {
  let id =
    typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, maxLen) : `${prefix}_${idx + 1}`
  if (used.has(id)) id = `${id}_${idx + 1}`
  used.add(id)
  return id
}

type WallMeasure = { wall: Twin3dWallSpec; length: number }

const WALL_ANCHORS = new Set([
  'start',
  'end',
  'center',
  'opening_latch',
  'opening_hinge',
  'opening_center',
])
const RELATIVE_RELATIONS = new Set([
  'front',
  'back',
  'left',
  'right',
  'above',
  'on_top',
  'center_above',
])
const ENTRY_DOOR_RE =
  /入户门|入户大门|户门|(?:^|[_ -])(?:front|main|entry|entrance)[_ -]door(?:$|[_ -])|(?:^|[_ -])door[_ -](?:front|main|entry|entrance)(?:$|[_ -])/i
const SLIDING_GLASS_DOOR_RE =
  /推拉门|移门|落地玻璃门|玻璃移门|玻璃推拉门|露台门|阳台门|庭院门|sliding|patio[_ -]?door|terrace[_ -]?door|balcony[_ -]?door|french[_ -]?doors?|correder|corrediz/iu
const GARAGE_DOOR_RE =
  /车库门|卷帘门|翻板门|车库出入口|garage[_ -]?door|sectional[_ -]?door|roll[_ -]?up|port[oó]n/iu
const LEGEND_OR_CLUTTER_ROOM_RE =
  /(?:instalaciones\s+el[eé]ctricas|electrical\s+symbols?|\blegend\b|общая\s+площадь|экспликация|图例|标题栏|说明表|面积表|符号说明|图签|比例尺|指北针|备注栏)/iu
const LIVING_OR_BEDROOM_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>([
  'living',
  'dining',
  'living_dining',
  'master_bedroom',
  'bedroom',
])
const TERRACE_OR_BALCONY_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>(['terrace', 'balcony'])
const ACTIVITY_ROOM_NAME_RE =
  /(?:多功能|活动室|家庭室|家庭厅|家庭活动|亲子|手工|画室|桌游|休闲室|娱乐|茶室|multi[_\s-]*purpose|activity|family[_\s-]*room|hobby|studio|play[_\s-]*room)/iu
const STUDY_ROOM_NAME_RE = /(?:书房|办公|工作间|工作室|study|office|workroom)/iu
const CLOSET_ROOM_NAME_RE = /(?:衣帽间|储衣间|更衣室|closet|wardrobe|vestidor|гардероб)/iu
const COFFEE_TABLE_EXPLICIT_LABEL_RE = /(?:茶几|coffee[_\s-]*table)/iu
const LONG_ACTIVITY_TABLE_MIN_MM = 1600

function refineVisionFurnitureAssetByRoomAndSize(opts: {
  assetId: SupportedTwin3dFurnitureAssetId
  label?: string
  room: Twin3dRoomSpec | null
  rawSize?: { width?: number; depth?: number; height?: number }
}): SupportedTwin3dFurnitureAssetId {
  const { assetId, label, room, rawSize } = opts
  const rawLengthMm = Math.max(rawSize?.width ?? 0, rawSize?.depth ?? 0)

  // 1) 餐岛一体 / 餐厅带岛台房间内的餐桌或岛台准确路由至 island_dining_combo
  if (
    (assetId === 'dining_table' || assetId === 'kitchen_island') &&
    room &&
    ISLAND_DINING_LABEL_RE.test(room.name) &&
    (rawLengthMm === 0 || rawLengthMm >= LONG_ACTIVITY_TABLE_MIN_MM)
  ) {
    return 'island_dining_combo'
  }

  // 2) 衣帽间中岛误识为厨房中岛时自动纠正为 closet_island
  if (
    assetId === 'kitchen_island' &&
    room &&
    (room.type === 'closet' || CLOSET_ROOM_NAME_RE.test(room.name))
  ) {
    return 'closet_island'
  }

  // 2.5) Issue #685: 阳台连续花池 / 客厅沙发背共享学习长桌 / 发光玻璃展示高柜结合房间与尺度纠偏
  if (
    (assetId === 'raised_garden_bed' ||
      assetId === 'indoor_planter' ||
      assetId === 'potted_plant') &&
    room?.type === 'balcony' &&
    ((label && BALCONY_PLANTER_LABEL_RE.test(label)) || rawLengthMm >= 1600)
  ) {
    return 'balcony_planter_strip'
  }
  if (
    (assetId === 'desk_study' || assetId === 'activity_table' || assetId === 'coffee_table_rect') &&
    label &&
    SHARED_LONG_DESK_LABEL_RE.test(label)
  ) {
    return 'shared_long_desk'
  }
  if (
    (assetId === 'bookshelf' || assetId === 'sideboard' || assetId === 'wardrobe') &&
    label &&
    GLASS_DISPLAY_CABINET_LABEL_RE.test(label)
  ) {
    return 'glass_display_cabinet'
  }

  // 3) 多功能房 / 家庭活动室 / 书房 / 大尺寸长桌（length >= 1.6m）杜绝错配成矮茶几 coffee_table_rect
  if (assetId === 'coffee_table_rect') {
    const isMultiPurposeRoom = Boolean(room && ACTIVITY_ROOM_NAME_RE.test(room.name))
    const isStudyRoom = Boolean(
      room && (room.type === 'study' || STUDY_ROOM_NAME_RE.test(room.name)),
    )
    const isLivingRoom = Boolean(room && (room.type === 'living' || room.type === 'living_dining'))
    const explicitCoffeeLabel = Boolean(label && COFFEE_TABLE_EXPLICIT_LABEL_RE.test(label))

    if (isMultiPurposeRoom) {
      return label && STUDY_DESK_LABEL_RE.test(label) ? 'desk_study' : 'activity_table'
    }
    if (isStudyRoom) {
      if (
        rawLengthMm >= LONG_ACTIVITY_TABLE_MIN_MM ||
        (label && ACTIVITY_TABLE_LABEL_RE.test(label))
      ) {
        return 'activity_table'
      }
      return 'desk_study'
    }
    if (rawLengthMm >= LONG_ACTIVITY_TABLE_MIN_MM && !isLivingRoom) {
      return label && STUDY_DESK_LABEL_RE.test(label) ? 'desk_study' : 'activity_table'
    }
    if (rawLengthMm >= 1900 && isLivingRoom && !explicitCoffeeLabel && label && /桌/u.test(label)) {
      return 'activity_table'
    }
  }

  return assetId
}
const OUTDOOR_CLUTTER_EXEMPT_ASSETS = OUTDOOR_TWIN3D_ASSET_IDS

function detectUnitScale(raw: Record<string, unknown>, rawWalls: unknown[]): number {
  const meta =
    raw.metadata && typeof raw.metadata === 'object' && !Array.isArray(raw.metadata)
      ? (raw.metadata as Record<string, unknown>)
      : null
  const metaUnit =
    typeof meta?.unit === 'string'
      ? meta.unit.trim().toLowerCase()
      : typeof raw.unit === 'string'
        ? raw.unit.trim().toLowerCase()
        : ''

  const pts: [number, number][] = []
  for (const item of rawWalls) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const w = item as Record<string, unknown>
    for (const rawPt of [w.start, w.end]) {
      const pt = parsePoint2Raw(rawPt)
      if (pt) pts.push(pt)
    }
  }
  const b = pointsBounds(pts)
  const maxSpan = Number.isFinite(b.minX) ? Math.max(b.spanX, b.spanY) : 0

  if ((metaUnit === 'm' || metaUnit === 'meter' || metaUnit === 'meters') && maxSpan < 200)
    return 1000
  if (
    (metaUnit === 'cm' || metaUnit === 'centimeter' || metaUnit === 'centimeters') &&
    maxSpan < 15_000
  )
    return 10
  if (metaUnit !== 'mm') {
    if (maxSpan >= 1.5 && maxSpan < 120) return 1000
    if (!metaUnit && maxSpan >= 300 && maxSpan < 1200) return 10
  }
  return 1
}

function resolveRoomRef(
  rawRoomId: unknown,
  roomIdRemap: Map<string, string>,
  roomIds: Set<string>,
) {
  if (typeof rawRoomId !== 'string' || !rawRoomId.trim()) return undefined
  const mapped = roomIdRemap.get(rawRoomId.trim()) ?? rawRoomId.trim()
  return roomIds.has(mapped) ? mapped : undefined
}

function parseWorldPlacement(
  src: Record<string, unknown>,
  unitScale: number,
  shiftX: number,
  shiftY: number,
): Twin3dPlacementSpec | null {
  const pos = parsePoint2Mm(src.position, unitScale)
  if (!pos) return null
  return omitUndef({
    mode: 'world' as const,
    position: [pos[0] + shiftX, pos[1] + shiftY] as Twin3dVec2Mm,
    rotationDeg: rawRound(src.rotationDeg ?? src.rotation_deg),
    elevation: scaledRound(src.elevation, unitScale),
  })
}

function sanitizePlacement(
  rawEntry: Record<string, unknown>,
  unitScale: number,
  shiftX: number,
  shiftY: number,
  wallIds: Set<string>,
  openingIds: Set<string>,
  roomIds: Set<string>,
  roomIdRemap: Map<string, string>,
): Twin3dPlacementSpec | null {
  const raw = rawEntry.placement
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return parseWorldPlacement(rawEntry, unitScale, shiftX, shiftY)
  }

  const r = raw as Record<string, unknown>
  if (r.mode === 'world') return parseWorldPlacement(r, unitScale, shiftX, shiftY)

  if (r.mode === 'wall_attach') {
    const wallId = String(r.wallId ?? r.wall_id ?? '').trim()
    if (!wallId || !wallIds.has(wallId)) return null
    const rawOpeningId = String(r.openingId ?? r.opening_id ?? '').trim()
    const anchor =
      typeof r.anchor === 'string' && WALL_ANCHORS.has(r.anchor)
        ? (r.anchor as Extract<Twin3dPlacementSpec, { mode: 'wall_attach' }>['anchor'])
        : undefined
    return omitUndef({
      mode: 'wall_attach' as const,
      wallId,
      side: (r.side === 'left' || r.side === 'right' ? r.side : undefined) as
        | 'left'
        | 'right'
        | undefined,
      roomId: resolveRoomRef(r.roomId ?? r.room_id, roomIdRemap, roomIds),
      anchor,
      openingId:
        rawOpeningId && openingIds.has(rawOpeningId) && anchor?.startsWith('opening_')
          ? rawOpeningId
          : undefined,
      offsetAlongWall: scaledRound(r.offsetAlongWall ?? r.offset_along_wall, unitScale),
      wallGap: scaledRound(r.wallGap ?? r.wall_gap, unitScale),
      elevation: scaledRound(r.elevation, unitScale),
      extraRotationDeg: rawRound(r.extraRotationDeg ?? r.extra_rotation_deg),
    })
  }
  if (r.mode === 'corner_attach') {
    const wallAId = String(r.wallAId ?? r.wall_a_id ?? '').trim()
    const wallBId = String(r.wallBId ?? r.wall_b_id ?? '').trim()
    if (!wallAId || !wallBId || !wallIds.has(wallAId) || !wallIds.has(wallBId)) return null
    const primaryWall = r.primaryWall ?? r.primary_wall
    return omitUndef({
      mode: 'corner_attach' as const,
      wallAId,
      wallBId,
      primaryWall: (primaryWall === 'A' || primaryWall === 'B' ? primaryWall : undefined) as
        | 'A'
        | 'B'
        | undefined,
      roomId: resolveRoomRef(r.roomId ?? r.room_id, roomIdRemap, roomIds),
      offsetAlongPrimary: scaledRound(r.offsetAlongPrimary ?? r.offset_along_primary, unitScale),
      offsetFromSecondary: scaledRound(r.offsetFromSecondary ?? r.offset_from_secondary, unitScale),
      elevation: scaledRound(r.elevation, unitScale),
    })
  }
  if (r.mode === 'relative_to') {
    const targetItemId = String(r.targetItemId ?? r.target_item_id ?? '').trim()
    const relation =
      typeof r.relation === 'string' && RELATIVE_RELATIONS.has(r.relation)
        ? (r.relation as Extract<Twin3dPlacementSpec, { mode: 'relative_to' }>['relation'])
        : null
    if (!targetItemId || !relation) return null
    return omitUndef({
      mode: 'relative_to' as const,
      targetItemId,
      relation,
      gap: scaledRound(r.gap, unitScale),
      lateralOffset: scaledRound(r.lateralOffset ?? r.lateral_offset, unitScale),
      rotationOffsetDeg: rawRound(r.rotationOffsetDeg ?? r.rotation_offset_deg),
      elevation: scaledRound(r.elevation, unitScale),
    })
  }
  return null
}

function parseFurnitureSize(rawSizeInput: unknown, unitScale: number) {
  let w: number | null = null
  let d: number | null = null
  let h: number | null = null
  if (Array.isArray(rawSizeInput) && rawSizeInput.length >= 2) {
    w = scaleDim(finiteNum(rawSizeInput[0]), unitScale)
    d = scaleDim(finiteNum(rawSizeInput[1]), unitScale)
    h = scaleDim(finiteNum(rawSizeInput[2]), unitScale)
  } else if (rawSizeInput && typeof rawSizeInput === 'object') {
    const s = rawSizeInput as Record<string, unknown>
    w = scaleDim(finiteNum(s.width), unitScale)
    d = scaleDim(finiteNum(s.depth), unitScale)
    h = scaleDim(finiteNum(s.height), unitScale)
  }
  const width = optIntExclusiveMin(w, 20, 10_000)
  const depth = optIntExclusiveMin(d, 20, 10_000)
  const height = optIntExclusiveMin(h, 10, 5_000)
  const out = {
    ...(width !== undefined ? { width } : {}),
    ...(depth !== undefined ? { depth } : {}),
    ...(height !== undefined ? { height } : {}),
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * 解析建筑真实外轮廓在 2D 图纸中的归一化包络（0~1）。
 * 正常情况下 100% 以视觉模型贴合建筑真实外轮廓输出的 `outerBoundsNorm` 为准；
 * 仅当视觉模型未输出合法 `outerBoundsNorm` 时，才降级参考 2D `areas` 外接框或默认图纸留白。
 */
function resolveOuterBoundsNorm(
  raw: unknown,
  areas: InspectedSheetArea[],
): { west: number; east: number; north: number; south: number } {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const b = raw as Record<string, unknown>
    const westRaw = finiteNum(b.west)
    const eastRaw = finiteNum(b.east)
    const northRaw = finiteNum(b.north)
    const southRaw = finiteNum(b.south)
    if (
      westRaw !== null &&
      eastRaw !== null &&
      northRaw !== null &&
      southRaw !== null &&
      westRaw >= -0.05 &&
      eastRaw <= 1.05 &&
      northRaw >= -0.05 &&
      southRaw <= 1.05
    ) {
      const west = clamp01(westRaw)
      const east = clamp01(eastRaw)
      const north = clamp01(northRaw)
      const south = clamp01(southRaw)
      if (east - west >= 0.06 && south - north >= 0.06) return { west, east, north, south }
    }
  }
  // 降级兜底：视觉模型缺失或输出越界 outerBoundsNorm 时，才参考 2D areas 外接框
  if (areas.length > 0) {
    let minX = 1,
      maxX = 0,
      minY = 1,
      maxY = 0
    for (const a of areas) {
      if (a.rx0 < minX) minX = a.rx0
      if (a.rx1 > maxX) maxX = a.rx1
      if (a.ry0 < minY) minY = a.ry0
      if (a.ry1 > maxY) maxY = a.ry1
    }
    if (maxX - minX >= 0.15 && maxY - minY >= 0.15) {
      return { west: minX, east: maxX, north: minY, south: maxY }
    }
  }
  return {
    west: SHEET.padding,
    east: 1 - SHEET.padding,
    north: SHEET.padding,
    south: 1 - SHEET.padding,
  }
}

function parseWallSpecs(rawWalls: unknown[], unitScale: number): Twin3dWallSpec[] {
  const parsed: Twin3dWallSpec[] = []
  const usedIds = new Set<string>()
  for (let i = 0; i < rawWalls.length; i++) {
    const item = rawWalls[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const w = item as Record<string, unknown>
    const start = parsePoint2Mm(w.start, unitScale)
    const end = parsePoint2Mm(w.end, unitScale)
    if (!start || !end || Math.hypot(end[0] - start[0], end[1] - start[1]) < 100) continue
    const id = allocUniqueId(w.id, 'W', i, usedIds)
    const thickness = optInt(scaleDim(finiteNum(w.thickness), unitScale), 40, 600)
    const height = optInt(scaleDim(finiteNum(w.height), unitScale), 150, 6000)
    parsed.push({
      id,
      start,
      end,
      type: resolveTwin3dWallType(w.type),
      ...(thickness !== undefined ? { thickness } : {}),
      ...(height !== undefined ? { height } : {}),
    })
  }
  return parsed
}

function projectOpeningAlongWall(
  wm: WallMeasure,
  opStart: Twin3dVec2Mm,
  opEnd: Twin3dVec2Mm,
): { offsetAlongWall: number; width: number } | null {
  if (wm.length <= 0) return null
  const tx = (wm.wall.end[0] - wm.wall.start[0]) / wm.length
  const ty = (wm.wall.end[1] - wm.wall.start[1]) / wm.length
  const t0 = (opStart[0] - wm.wall.start[0]) * tx + (opStart[1] - wm.wall.start[1]) * ty
  const t1 = (opEnd[0] - wm.wall.start[0]) * tx + (opEnd[1] - wm.wall.start[1]) * ty
  return {
    offsetAlongWall: Math.max(0, Math.min(Math.round(wm.length), Math.round((t0 + t1) / 2))),
    width: Math.round(
      Math.max(Math.abs(t1 - t0), Math.hypot(opEnd[0] - opStart[0], opEnd[1] - opStart[1])),
    ),
  }
}

function parseOpeningSpecs(
  rawOpenings: unknown[],
  unitScale: number,
  shiftX: number,
  shiftY: number,
  wallMeasureMap: Map<string, WallMeasure>,
): Twin3dOpeningSpec[] {
  const openings: Twin3dOpeningSpec[] = []
  const usedIds = new Set<string>()
  for (let i = 0; i < rawOpenings.length; i++) {
    const item = rawOpenings[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const o = item as Record<string, unknown>
    const wallId = String(o.wallId ?? o.wall_id ?? '').trim()
    const wm = wallMeasureMap.get(wallId)
    if (!wm) continue
    const openingType = resolveTwin3dOpeningType(o.type)
    const rawHints = [o.id, o.name, o.label, o.doorStyle, o.door_style, o.style].filter(
      (value): value is string => typeof value === 'string' && value.trim().length > 0,
    )
    const entryLabel = [o.id, o.name, o.label].some(
      (value) => typeof value === 'string' && ENTRY_DOOR_RE.test(value),
    )
    const slidingLabel = rawHints.some((value) => SLIDING_GLASS_DOOR_RE.test(value))
    const garageLabel = rawHints.some((value) => GARAGE_DOOR_RE.test(value))
    let type = openingType === 'interior_door' && entryLabel ? 'entry_door' : openingType
    if (
      garageLabel &&
      (type === 'interior_door' || type === 'entry_door' || type === 'archway' || type === null)
    ) {
      type = 'garage_door'
    } else if (
      slidingLabel &&
      (type === 'interior_door' ||
        type === 'entry_door' ||
        type === 'floor_window' ||
        type === null)
    ) {
      type = 'sliding_door'
    }
    if (!type) continue

    let rawOffset = scaleDim(finiteNum(o.offsetAlongWall ?? o.offset_along_wall), unitScale)
    let rawWidth = scaleDim(finiteNum(o.width), unitScale)
    if (rawOffset === null) {
      const opStart = parsePoint2Mm(o.start, unitScale)
      const opEnd = parsePoint2Mm(o.end, unitScale)
      if (!opStart || !opEnd) continue
      const projected = projectOpeningAlongWall(
        wm,
        [opStart[0] + shiftX, opStart[1] + shiftY],
        [opEnd[0] + shiftX, opEnd[1] + shiftY],
      )
      if (!projected) continue
      rawOffset = projected.offsetAlongWall
      if (rawWidth === null) rawWidth = projected.width
    }

    const id = allocUniqueId(o.id, 'OP', i, usedIds)
    const clampedWidth =
      rawWidth !== null && rawWidth > 100
        ? rawWidth <= wm.length
          ? Math.round(rawWidth)
          : rawWidth <= wm.length + 120 && wm.length > 200
            ? Math.max(120, Math.round(wm.length) - 40)
            : null
        : null
    const offsetAlongWall = clampOpeningOffsetToWall(rawOffset, wm.length, type, clampedWidth)
    const height = optIntExclusiveMin(scaleDim(finiteNum(o.height), unitScale), 100, 4000)
    const sillHeight = optInt(
      scaleDim(finiteNum(o.sillHeight ?? o.sill_height), unitScale),
      0,
      2500,
    )
    const swingSide = o.swingSide ?? o.swing_side
    const hingeAt = o.hingeAt ?? o.hinge_at
    const openAngleDeg = optInt(finiteNum(o.openAngleDeg ?? o.open_angle_deg), 0, 160)
    openings.push({
      id,
      wallId,
      type,
      offsetAlongWall,
      ...(clampedWidth !== null ? { width: clampedWidth } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(sillHeight !== undefined ? { sillHeight } : {}),
      ...(swingSide === 'left' || swingSide === 'right' ? { swingSide } : {}),
      ...(hingeAt === 'start' || hingeAt === 'end' ? { hingeAt } : {}),
      ...(openAngleDeg !== undefined ? { openAngleDeg } : {}),
    })
  }
  return deduplicateWallOpenings(
    openings,
    new Map([...wallMeasureMap].map(([id, m]) => [id, m.length])),
  )
}

/**
 * Parses vision JSON output into a verified, calibrated `Twin3dShell` aligned with
 * the project's 2D sheet (`backdrop2d`) and room areas (`sceneAreas`).
 */
export function parseAndAlignTwin3dVisionResult(
  rawText: string,
  ctx: {
    imageUrl: string
    sourceWidth: number
    sourceHeight: number
    areas: InspectedSheetArea[]
    scaleSource?: ScaleSource | null
    sheetMmPerUnit?: number | null
    sheetWidth?: number | null
    sheetHeight?: number | null
    projectName?: string | null
  },
): Twin3dShell {
  const refundText = () => `本次扣除的 ${getTwin3dGenerateCost()} 积分已全额退还`
  const raw = extractJson<Record<string, unknown>>(rawText)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Twin3dGenerateError(
      `视觉模型返回结果格式无效，${refundText()}，可换一张更清晰的户型图重试`,
      502,
    )
  }
  if (hasForbiddenShellCommerceData(raw)) {
    throw new Twin3dGenerateError(
      `视觉识别输出越界包含商品或点位字段，${refundText()}，已中止保存`,
      502,
    )
  }

  const rawWalls = Array.isArray(raw.walls) ? raw.walls : []
  const unitScale = detectUnitScale(raw, rawWalls)
  const parsedWalls = parseWallSpecs(rawWalls, unitScale)
  if (parsedWalls.length < 3) {
    throw new Twin3dGenerateError(
      `这张图纸暂未能识别出完整空间结构，${refundText()}，可换一张更清晰的户型图重试`,
      502,
    )
  }

  const bounds = pointsBounds(parsedWalls.flatMap((w) => [w.start, w.end]))
  const { minX, minY, spanX, spanY } = bounds
  if (
    !Number.isFinite(spanX) ||
    !Number.isFinite(spanY) ||
    spanX < 1500 ||
    spanY < 1500 ||
    spanX > 80_000 ||
    spanY > 80_000
  ) {
    throw new Twin3dGenerateError(
      `识别到的户型尺寸超出合理住宅范围，${refundText()}，请确认图纸比例后重试`,
      502,
    )
  }

  const shiftX = -minX
  const shiftY = -minY
  const walls: Twin3dWallSpec[] = parsedWalls.map((w) => ({
    ...w,
    start: [w.start[0] + shiftX, w.start[1] + shiftY],
    end: [w.end[0] + shiftX, w.end[1] + shiftY],
  }))
  const wallMeasureMap = new Map<string, WallMeasure>(
    walls.map((wall) => [
      wall.id,
      { wall, length: Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) },
    ]),
  )

  const normBounds = resolveOuterBoundsNorm(raw.outerBoundsNorm ?? raw.outer_bounds_norm, ctx.areas)
  const backdrop2d: Twin3dBackdrop2d = {
    imageUrl: ctx.imageUrl,
    sourceWidth: ctx.sourceWidth,
    sourceHeight: ctx.sourceHeight,
    wallBoundsPx: {
      west: Math.round(normBounds.west * ctx.sourceWidth),
      east: Math.round(normBounds.east * ctx.sourceWidth),
      north: Math.round(normBounds.north * ctx.sourceHeight),
      south: Math.round(normBounds.south * ctx.sourceHeight),
    },
    wallBoundsMm: { minX: 0, maxX: Math.round(spanX), minY: 0, maxY: Math.round(spanY) },
  }

  const projectNormToMm = (rx: number, ry: number): Twin3dVec2Mm => [
    Math.round(((rx - normBounds.west) / (normBounds.east - normBounds.west)) * spanX),
    Math.round(((ry - normBounds.north) / (normBounds.south - normBounds.north)) * spanY),
  ]

  const openings = parseOpeningSpecs(
    Array.isArray(raw.openings) ? raw.openings : [],
    unitScale,
    shiftX,
    shiftY,
    wallMeasureMap,
  )

  const rawRooms = Array.isArray(raw.rooms) ? raw.rooms : []
  const visionRooms: Array<Twin3dRoomSpec & { hasExplicitType: boolean }> = []
  for (let i = 0; i < rawRooms.length; i++) {
    const item = rawRooms[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rm = item as Record<string, unknown>
    const name = typeof rm.name === 'string' && rm.name.trim() ? rm.name.trim().slice(0, 40) : ''
    const rawId =
      typeof rm.id === 'string' && rm.id.trim() ? rm.id.trim().slice(0, 64) : `room_${i + 1}`
    const rawType = typeof rm.type === 'string' ? rm.type.trim() : ''
    const type = mapEeveeAreaTypeToTwinRoomType(rawType, name)
    const poly = (Array.isArray(rm.polygon) ? rm.polygon : [])
      .map((pt) => parsePoint2Mm(pt, unitScale))
      .filter((pt): pt is Twin3dVec2Mm => pt !== null)
      .map(([px, py]) => [px + shiftX, py + shiftY] as Twin3dVec2Mm)
    if (poly.length < 3) continue
    if (name && LEGEND_OR_CLUTTER_ROOM_RE.test(name)) continue
    const ceilingHeight = optInt(
      scaleDim(finiteNum(rm.ceilingHeight ?? rm.ceiling_height), unitScale),
      1800,
      6000,
    )
    const floorElevationMm = optInt(finiteNum(rm.floorElevationMm), 0, 1200)
    const isWetArea = rm.isWetArea ?? rm.is_wet_area
    visionRooms.push({
      id: rawId,
      name,
      type,
      hasExplicitType: Boolean(rawType),
      polygon: poly,
      ...(WET_ROOM_TYPES.has(type)
        ? { isWetArea: isWetArea !== false }
        : isWetArea === undefined
          ? {}
          : { isWetArea: false }),
      ...(ceilingHeight !== undefined ? { ceilingHeight } : {}),
      ...(floorElevationMm !== undefined ? { floorElevationMm } : {}),
    })
  }

  const rooms: Twin3dRoomSpec[] = []
  const usedRoomIds = new Set<string>()
  const roomIdRemap = new Map<string, string>()

  const buildAreaPolygonMm = (area: InspectedSheetArea): Twin3dVec2Mm[] =>
    area.polyNorm && area.polyNorm.length >= 3
      ? area.polyNorm.map(([rx, ry]) => projectNormToMm(rx, ry))
      : [
          projectNormToMm(area.rx0, area.ry0),
          projectNormToMm(area.rx1, area.ry0),
          projectNormToMm(area.rx1, area.ry1),
          projectNormToMm(area.rx0, area.ry1),
        ]

  if (visionRooms.length > 0) {
    // 2D 区域框仅作纯后置无损设备分区绑定参考：
    // - 绝不用 2D 矩形框覆写视觉模型识别出的真实房间 polygon；
    // - 完整保留全部真实 3D 房间（含 2D 未画框的楼梯间/电梯井/储藏间/杂物设备间）；
    // - 未命中任何真实 3D 房间的 2D 框绝不生成幽灵矩形地板。
    const boundAreaByVisionIdx = matchSheetAreasToVisionRooms({
      areas: ctx.areas,
      visionRooms,
      projectNormToMm,
    })
    for (const area of boundAreaByVisionIdx.values()) usedRoomIds.add(area.id)

    for (let vi = 0; vi < visionRooms.length; vi++) {
      const { hasExplicitType, ...vr } = visionRooms[vi]
      const boundArea = boundAreaByVisionIdx.get(vi)
      if (boundArea) {
        const resolvedName = resolveBoundTwin3dRoomName(vr.name, boundArea.name)
        const resolvedType =
          hasExplicitType || !isGenericTwin3dRoomName(vr.name)
            ? vr.type
            : mapEeveeAreaTypeToTwinRoomType(boundArea.areaType, resolvedName)
        if (!roomIdRemap.has(vr.id)) roomIdRemap.set(vr.id, boundArea.id)
        rooms.push({
          ...vr,
          id: boundArea.id,
          name: resolvedName,
          type: resolvedType,
          ...(WET_ROOM_TYPES.has(resolvedType) && vr.isWetArea === undefined
            ? { isWetArea: true }
            : {}),
          polygon: vr.polygon,
        })
      } else {
        const id = allocUniqueId(vr.id, 'room', vi, usedRoomIds, 64)
        if (!roomIdRemap.has(vr.id)) roomIdRemap.set(vr.id, id)
        rooms.push({ ...vr, id, name: vr.name || '未命名空间' })
      }
    }
  } else if (ctx.areas.length > 0) {
    // 极端退化兜底：仅当视觉模型未返回任何合法房间时，才退回使用 2D areas 构造基础房间
    for (let i = 0; i < ctx.areas.length; i++) {
      const area = ctx.areas[i]
      const mappedType = mapEeveeAreaTypeToTwinRoomType(area.areaType, area.name)
      const id = allocUniqueId(area.id, 'area', i, usedRoomIds, 64)
      rooms.push({
        id,
        name: area.name || '未命名空间',
        type: mappedType,
        polygon: buildAreaPolygonMm(area),
        ...(WET_ROOM_TYPES.has(mappedType) ? { isWetArea: true } : {}),
      })
    }
  }

  if (rooms.length === 0) {
    throw new Twin3dGenerateError(
      `这张图纸暂未能识别出完整空间结构，${refundText()}，可换一张更清晰的户型图重试`,
      502,
    )
  }
  const roomIds = new Set(rooms.map((r) => r.id))

  // 后处理加固：结合房间拓扑自动纠正被错标为实心平开门的露台/阳台/庭院大跨度落地玻璃移门，以及车库外墙宽门洞
  const findRoomAt = (x: number, y: number): Twin3dRoomSpec | null =>
    rooms.find((r) => pointInTwin3dPolygon(x, y, r.polygon)) ?? null
  const entryDoorCount = openings.filter((op) => op.type === 'entry_door').length
  for (let i = 0; i < openings.length; i++) {
    const op = openings[i]
    const wm = wallMeasureMap.get(op.wallId)
    if (!wm || wm.length <= 0) continue
    const tx = (wm.wall.end[0] - wm.wall.start[0]) / wm.length
    const ty = (wm.wall.end[1] - wm.wall.start[1]) / wm.length
    const ox = wm.wall.start[0] + tx * op.offsetAlongWall
    const oy = wm.wall.start[1] + ty * op.offsetAlongWall
    const nx = -ty
    const ny = tx
    const probeDist = Math.max(320, Math.round((wm.wall.thickness ?? 240) / 2 + 240))
    const roomA = findRoomAt(ox + nx * probeDist, oy + ny * probeDist)
    const roomB = findRoomAt(ox - nx * probeDist, oy - ny * probeDist)
    const width = op.width ?? 0

    // 1) 车库外墙宽门洞（>=2200mm）自动识别为 garage_door
    if (
      (op.type === 'interior_door' || op.type === 'entry_door' || op.type === 'archway') &&
      width >= 2200 &&
      ((roomA?.type === 'garage' && !roomB) || (roomB?.type === 'garage' && !roomA))
    ) {
      openings[i] = { ...op, type: 'garage_door' }
      continue
    }

    // 2) 客厅/餐厅/主卧/卧室朝向露台/阳台/庭院的大跨度落地玻璃移门强制映射为 sliding_door（严禁实心平开门）
    const isLivingOrBedA = roomA ? LIVING_OR_BEDROOM_ROOM_TYPES.has(roomA.type) : false
    const isLivingOrBedB = roomB ? LIVING_OR_BEDROOM_ROOM_TYPES.has(roomB.type) : false
    const isTerraceOrBalconyA = roomA ? TERRACE_OR_BALCONY_ROOM_TYPES.has(roomA.type) : false
    const isTerraceOrBalconyB = roomB ? TERRACE_OR_BALCONY_ROOM_TYPES.has(roomB.type) : false
    const connectsIndoorAndTerrace =
      (isLivingOrBedA && isTerraceOrBalconyB) || (isLivingOrBedB && isTerraceOrBalconyA)
    const connectsIndoorToOutside =
      wm.wall.type === 'exterior' && ((isLivingOrBedA && !roomB) || (isLivingOrBedB && !roomA))

    if (
      op.type === 'interior_door' &&
      ((connectsIndoorAndTerrace && (width >= 1200 || wm.wall.type === 'exterior')) ||
        (connectsIndoorToOutside && width >= 1500))
    ) {
      openings[i] = { ...op, type: 'sliding_door' }
    } else if (
      op.type === 'entry_door' &&
      connectsIndoorAndTerrace &&
      width >= 1600 &&
      entryDoorCount > 1
    ) {
      openings[i] = { ...op, type: 'sliding_door' }
    }
  }

  const bayClean = pruneBayWindowOuterDuplicates({ walls, openings, rooms })
  const cleanWalls = bayClean.walls
  const cleanOpenings = bayClean.openings
  const cleanWallIds = new Set(cleanWalls.map((w) => w.id))
  const cleanOpeningIds = new Set(cleanOpenings.map((o) => o.id))
  const cleanBackdrop2d =
    bayClean.prunedWallIds.length > 0
      ? syncBackdropBoundsAfterWallPrune(backdrop2d, cleanWalls)
      : backdrop2d

  const roomBounds = pointsBounds(rooms.flatMap((r) => r.polygon))

  const roomsById = new Map(rooms.map((r) => [r.id, r]))
  const rawFurniture = Array.isArray(raw.furniture) ? raw.furniture : []
  const stagedFurniture: Array<{ item: Twin3dFurnitureSpec; dependsOn?: string }> = []
  const acceptedItemIds = new Set<string>()
  for (let i = 0; i < rawFurniture.length; i++) {
    const entry = rawFurniture[i]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const f = entry as Record<string, unknown>
    const initialAssetId = resolveTwin3dFurnitureAssetId({
      assetId: f.assetId,
      asset_id: f.asset_id,
      category: f.category,
      label: f.label,
      name: f.name,
    })
    if (!initialAssetId) continue
    const placement = sanitizePlacement(
      f,
      unitScale,
      shiftX,
      shiftY,
      cleanWallIds,
      cleanOpeningIds,
      roomIds,
      roomIdRemap,
    )
    if (!placement) continue
    const id = allocUniqueId(f.id, 'F', i, acceptedItemIds)
    const rawLabel = f.label ?? f.name
    const label =
      typeof rawLabel === 'string' && rawLabel.trim() ? rawLabel.trim().slice(0, 48) : undefined
    const roomId = resolveRoomRef(f.roomId ?? f.room_id, roomIdRemap, roomIds)
    const targetRoom =
      (roomId ? roomsById.get(roomId) : undefined) ??
      (placement.mode === 'world' ? findRoomAt(placement.position[0], placement.position[1]) : null)
    const rawParsedSize = parseFurnitureSize(f.size, unitScale)
    const assetId = refineVisionFurnitureAssetByRoomAndSize({
      assetId: initialAssetId,
      label,
      room: targetRoom,
      rawSize: rawParsedSize,
    })
    // 外缘杂块过滤：无合法所属房间且远离建筑房间包络的浮空杂块（如图例区误识别块）直接丢弃
    if (placement.mode === 'world' && !roomId) {
      const [px, py] = placement.position
      const insideAnyRoom = rooms.some((r) => pointInTwin3dPolygon(px, py, r.polygon))
      if (!insideAnyRoom) {
        const margin =
          assetId === 'swimming_pool'
            ? 8500
            : OUTDOOR_CLUTTER_EXEMPT_ASSETS.has(assetId)
              ? 4500
              : 1200
        if (
          px < roomBounds.minX - margin ||
          px > roomBounds.maxX + margin ||
          py < roomBounds.minY - margin ||
          py > roomBounds.maxY + margin
        ) {
          continue
        }
      }
    }
    const size = clampParsedFurnitureSize(assetId, rawParsedSize)
    stagedFurniture.push({
      item: {
        id,
        assetId,
        ...(label ? { label } : {}),
        ...(roomId ? { roomId } : {}),
        placement,
        ...(size ? { size } : {}),
      },
      dependsOn: placement.mode === 'relative_to' ? placement.targetItemId : undefined,
    })
  }
  const visionFurniture = stagedFurniture
    .filter(
      ({ item, dependsOn }) =>
        !dependsOn || (dependsOn !== item.id && acceptedItemIds.has(dependsOn)),
    )
    .map(({ item }) => item)

  // 双向物理常识尺度与显式标尺兜底自检：防缩水放大 + 防虚胖回缩，同时锁定 wallBoundsPx 保持 2D↔3D 精确重合
  const calibrated = calibrateTwin3dGeometryByPhysicalAnchors({
    walls: cleanWalls,
    openings: cleanOpenings,
    rooms,
    furniture: visionFurniture,
    backdrop2d: cleanBackdrop2d,
    scaleSource: ctx.scaleSource ?? null,
    sheetMmPerUnit: ctx.sheetMmPerUnit ?? null,
    sheetWidth: ctx.sheetWidth ?? null,
    sheetHeight: ctx.sheetHeight ?? null,
    projectName: ctx.projectName ?? null,
    enforceManualMmPerUnit: true,
  })
  const finalWalls = calibrated.walls
  const finalOpenings = calibrated.openings
  const finalRooms = calibrated.rooms
  const finalBackdrop2d = calibrated.backdrop2d

  const fittedVisionFurniture = enforceTwin3dDoorClearance(
    finalRooms,
    finalWalls,
    finalOpenings,
    fitAndClampVisionFurniture(finalRooms, finalWalls, finalOpenings, calibrated.furniture),
  )
  const furniture = furnishEmptyTwin3dRooms(
    finalRooms,
    finalWalls,
    finalOpenings,
    fittedVisionFurniture,
  )
  const lightingDesignMode =
    raw.lightingDesignMode === 'main_light' ? 'main_light' : 'no_main_light'
  const acDesignMode =
    raw.acDesignMode === 'central' || raw.acDesignMode === 'wall_split'
      ? raw.acDesignMode
      : undefined

  const candidate: Twin3dShell = {
    backdrop2d: finalBackdrop2d,
    walls: finalWalls,
    openings: finalOpenings,
    rooms: finalRooms,
    ...(furniture.length > 0 ? { furniture } : {}),
    lightingDesignMode,
    ...(acDesignMode ? { acDesignMode } : {}),
  }

  if (hasForbiddenShellCommerceData(candidate)) {
    throw new Twin3dGenerateError(`生成的 3D 壳存在非法业务字段，${refundText()}，已中止保存`, 502)
  }
  const normalized = normalizeTwin3dShell(candidate, { redactForShare: false })
  if (!normalized) {
    throw new Twin3dGenerateError(
      `生成的 3D 空间壳未能通过几何校验，${refundText()}，可换一张更清晰的户型图重试`,
      502,
    )
  }
  return normalized
}
