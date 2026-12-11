import { inferAreaType } from '@/lib/area-types'
import {
  isSheetBackdropStandardized,
  readSheetBackdropMeta,
  type SheetBackdropMode,
} from '@/lib/floorplan-backdrop'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import {
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type AreaInfo,
  type StoredScene,
} from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import {
  ALLOWED_ROOM_TYPES,
  resolveTwin3dFurnitureAssetId,
  resolveTwin3dOpeningType,
  resolveTwin3dWallType,
  SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS,
  TWIN3D_BED_ASSET_IDS,
  TWIN3D_GLB_ALL_IDS,
  TWIN3D_GLB_FURNISHING_IDS,
  TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS,
} from '@/lib/twin3d-assets'
import { furnishEmptyTwin3dRooms, pointInTwin3dPolygon } from '@/lib/twin3d-furnishing-fallback'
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
import { extractJson } from '@/lib/vision-json'

export class Twin3dGenerateError extends Error {
  constructor(
    message: string,
    public status = 500,
    public code?: string,
  ) {
    super(message)
    this.name = 'Twin3dGenerateError'
  }
}

export type InspectedSheetArea = {
  id: string
  name: string
  areaType: string
  rx0: number
  ry0: number
  rx1: number
  ry1: number
  polyNorm?: Array<[number, number]>
}

export type InspectedFloorplan = {
  hasSheet: boolean
  isStandardized: boolean
  sheet: {
    id: string
    name: string
    imageUrl: string
    previewImageUrl?: string
    standardizedImageUrl?: string | null
    standardizedMediaId?: string | null
    activeBackdrop?: SheetBackdropMode
    fileId: string | null
    mediaId: string | null
    width: number
    height: number
    x: number
    y: number
    mmPerUnit: number | null
    sourceWidth: number | null
    sourceHeight: number | null
    contentBox: { x: number; y: number; width: number; height: number } | null
  } | null
  areas: InspectedSheetArea[]
  pointCount: number
  areaCount: number
  areaNames: string[]
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n))

/** Maps Eevee area types or alternative vision room type labels to Twin3D `RoomType`. */
export function mapEeveeAreaTypeToTwinRoomType(
  areaType: string,
  roomName = '',
): Twin3dRoomSpec['type'] {
  const lower = areaType.trim().toLowerCase()
  const hint = `${lower} ${roomName}`.trim()
  if (/living.*dining|客餐|кухн\p{L}*[-\s–]+гостин/iu.test(hint)) return 'living_dining'
  const inferred = inferAreaType(hint)
  if (
    inferred === 'garage' ||
    inferred === 'terrace' ||
    inferred === 'porch' ||
    inferred === 'laundry' ||
    inferred === 'utility' ||
    inferred === 'closet'
  )
    return inferred
  if (lower === 'bedroom' || inferred === 'bedroom') {
    if (/主卧|套房|\bmaster\b|(?:главн|хозяйск)\p{L}*\s+спальн/iu.test(hint)) {
      return 'master_bedroom'
    }
  }
  if (ALLOWED_ROOM_TYPES.has(lower as Twin3dRoomSpec['type'])) {
    return lower as Twin3dRoomSpec['type']
  }
  if (lower === 'entrance' || lower === 'foyer') return 'entry'
  if (lower === 'corridor' || lower === 'stairs') return 'hallway'
  if (lower === 'study' || lower === 'theater' || lower === 'leisure') return 'study'
  if (lower === 'kids') return 'bedroom'
  if (inferred === 'entrance' || /entry|foyer/i.test(hint)) return 'entry'
  if (inferred === 'corridor' || /corridor|hallway|aisle/i.test(hint)) return 'hallway'
  if (ALLOWED_ROOM_TYPES.has(inferred as Twin3dRoomSpec['type'])) {
    return inferred as Twin3dRoomSpec['type']
  }
  if (/bath|toilet|\bwc\b/i.test(hint)) return 'bathroom'
  if (/kitchen|厨/i.test(hint)) return 'kitchen'
  for (const word of hint.split(/[_ -]+/)) {
    if (ALLOWED_ROOM_TYPES.has(word as Twin3dRoomSpec['type'])) {
      return word as Twin3dRoomSpec['type']
    }
  }
  if (/dining|餐/i.test(hint)) return 'dining'
  if (/study|书房|办公/i.test(hint)) return 'study'
  if (/master|主卧/i.test(hint)) return 'master_bedroom'
  if (/bed|卧/i.test(hint)) return 'bedroom'
  return 'living'
}

const WET_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>(['bathroom', 'kitchen', 'laundry'])

/** Inspects `Projects.pointMap` for an uploaded floorplan sheet, normalized areas, and points. */
export function inspectProjectFloorplan(pointMap: unknown): InspectedFloorplan {
  const rawScene = pointMap as Partial<StoredScene> | null | undefined
  if (!rawScene || typeof rawScene !== 'object') {
    return {
      hasSheet: false,
      isStandardized: false,
      sheet: null,
      areas: [],
      pointCount: 0,
      areaCount: 0,
      areaNames: [],
    }
  }

  const scene = normalizeScene(rawScene)
  const sheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, sheets)
  const points = scenePoints(scene.elements, sheets, areas)

  const candidate = sheets.find((s) => s.url) ?? sheets[0] ?? null
  if (
    !candidate ||
    candidate.missing ||
    !candidate.url ||
    candidate.url === BLANK_SHEET_URL ||
    candidate.fileId === BLANK_SHEET_FILE_ID
  ) {
    return {
      hasSheet: false,
      isStandardized: false,
      sheet: null,
      areas: [],
      pointCount: points.length,
      areaCount: areas.length,
      areaNames: Array.from(new Set(areas.map((a) => a.name).filter(Boolean))),
    }
  }

  const sheetW = candidate.width > 0 ? candidate.width : SHEET.width
  const sheetH = candidate.height > 0 ? candidate.height : SHEET.height
  const rawEl = scene.elements.find((e) => e.id === candidate.elementId)
  const rawMediaId = rawEl?.customData?.mediaId
  const mediaId = typeof rawMediaId === 'string' && rawMediaId.trim() ? rawMediaId.trim() : null
  const rawStandardizedFileId = rawEl?.customData?.standardizedFileId
  const standardizedFileId =
    typeof rawStandardizedFileId === 'string' && rawStandardizedFileId.trim()
      ? rawStandardizedFileId.trim()
      : null
  const standardizedFileUrl =
    standardizedFileId &&
    typeof scene.files?.[standardizedFileId]?.dataURL === 'string' &&
    scene.files[standardizedFileId]!.dataURL.trim()
      ? scene.files[standardizedFileId]!.dataURL.trim()
      : null
  const backdrop = readSheetBackdropMeta(rawEl?.customData, {
    url: candidate.url,
    mediaId,
  })
  const standardizedImageUrl = backdrop.standardizedImageUrl ?? standardizedFileUrl
  const standardized = isSheetBackdropStandardized({ standardizedImageUrl }, standardizedFileId)
  const activeImageUrl =
    backdrop.activeBackdrop === 'standardized' && standardizedImageUrl
      ? standardizedImageUrl
      : backdrop.activeBackdrop === 'original' && backdrop.originalImageUrl
        ? backdrop.originalImageUrl
        : candidate.url
  const activeMediaId =
    backdrop.activeBackdrop === 'standardized' && standardizedImageUrl
      ? (backdrop.standardizedMediaId ?? mediaId)
      : backdrop.activeBackdrop === 'original' && backdrop.originalImageUrl
        ? (backdrop.originalMediaId ?? mediaId)
        : mediaId
  // 3D 空间识别与重建强制采用规范化底图：即使 2D 画布切回查看原图，也不回落到带噪原图
  const resolvedImageUrl = standardizedImageUrl ?? activeImageUrl
  const resolvedMediaId = standardizedImageUrl
    ? (backdrop.standardizedMediaId ?? mediaId)
    : activeMediaId
  const rawMmPerUnit = rawEl?.customData?.mmPerUnit
  const mmPerUnit =
    typeof rawMmPerUnit === 'number' && Number.isFinite(rawMmPerUnit) && rawMmPerUnit > 0
      ? rawMmPerUnit
      : null

  const sheetAreas: AreaInfo[] = areas.filter((a) => !a.sheetId || a.sheetId === candidate.id)
  const sheetPoints = points.filter((p) => !p.sheetId || p.sheetId === candidate.id)

  const normAreas: InspectedSheetArea[] = sheetAreas.map((a) => {
    const rx0 = clamp01((a.x - candidate.x) / sheetW)
    const ry0 = clamp01((a.y - candidate.y) / sheetH)
    const rx1 = clamp01((a.x + Math.max(1, a.width) - candidate.x) / sheetW)
    const ry1 = clamp01((a.y + Math.max(1, a.height) - candidate.y) / sheetH)
    const polyNorm =
      a.poly && a.poly.length >= 3
        ? a.poly.map(
            ([px, py]) =>
              [
                Number(clamp01((px - candidate.x) / sheetW).toFixed(4)),
                Number(clamp01((py - candidate.y) / sheetH).toFixed(4)),
              ] as [number, number],
          )
        : undefined
    return {
      id: a.id,
      name: a.name,
      areaType: a.areaType,
      rx0: Number(rx0.toFixed(4)),
      ry0: Number(ry0.toFixed(4)),
      rx1: Number(rx1.toFixed(4)),
      ry1: Number(ry1.toFixed(4)),
      ...(polyNorm ? { polyNorm } : {}),
    }
  })

  return {
    hasSheet: true,
    isStandardized: standardized,
    sheet: {
      id: candidate.id,
      name: candidate.name || '一层平面图',
      imageUrl: resolvedImageUrl,
      previewImageUrl: activeImageUrl,
      standardizedImageUrl,
      standardizedMediaId: backdrop.standardizedMediaId,
      activeBackdrop: backdrop.activeBackdrop,
      fileId: candidate.fileId,
      mediaId: resolvedMediaId,
      width: sheetW,
      height: sheetH,
      x: candidate.x,
      y: candidate.y,
      mmPerUnit,
      sourceWidth: candidate.sourceWidth ?? null,
      sourceHeight: candidate.sourceHeight ?? null,
      contentBox: candidate.contentBox ?? null,
    },
    areas: normAreas,
    pointCount: sheetPoints.length,
    areaCount: sheetAreas.length,
    areaNames: Array.from(new Set(sheetAreas.map((a) => a.name).filter(Boolean))),
  }
}

const COMPACT_SCHEMA_EXAMPLE = JSON.stringify({
  outerBoundsNorm: { west: 0.24, east: 0.78, north: 0.11, south: 0.86 },
  lightingDesignMode: 'no_main_light',
  acDesignMode: 'central',
  walls: [
    { id: 'W_1', start: [0, 0], end: [10500, 0], type: 'exterior', thickness: 240, height: 2800 },
  ],
  openings: [
    { id: 'OP_1', wallId: 'W_1', type: 'standard_window', offsetAlongWall: 2400, width: 1800 },
    { id: 'OP_2', wallId: 'W_1', type: 'entry_door', offsetAlongWall: 5100, width: 1000 },
  ],
  rooms: [
    {
      id: 'R_1',
      name: '客厅',
      type: 'living',
      polygon: [
        [240, 240],
        [6200, 240],
        [6200, 4500],
        [240, 4500],
      ],
    },
  ],
  furniture: [
    {
      id: 'F_1',
      assetId: 'sofa_3seat',
      label: '沙发',
      roomId: 'R_1',
      placement: { mode: 'world', position: [2600, 2200], rotationDeg: 0 },
    },
  ],
})

/** Builds the deterministic geometric extraction prompt for the vision model. */
export function buildTwin3dVisionPrompt(opts: {
  sheet: NonNullable<InspectedFloorplan['sheet']>
  areas: InspectedSheetArea[]
  sourceWidth: number
  sourceHeight: number
}): string {
  const lines = [
    `请解析这张住宅户型图（图纸名：${opts.sheet.name}，图片尺寸：${opts.sourceWidth}×${opts.sourceHeight} px），输出可直接用于 3D 白模重建的紧凑纯空间几何 JSON。`,
  ]
  if (opts.sheet.mmPerUnit && opts.sheet.mmPerUnit > 0) {
    lines.push(
      `比例提示：图纸标定约 ${opts.sheet.mmPerUnit} mm/单位，整张图覆盖宽度约 ${Math.round(opts.sheet.width * opts.sheet.mmPerUnit)} mm × 深度约 ${Math.round(opts.sheet.height * opts.sheet.mmPerUnit)} mm。`,
    )
  } else {
    lines.push(
      '尺度参考：常规房门宽 800-900 mm、入户门宽 950-1050 mm、层高约 2800 mm。墙厚优先按图实测。',
    )
  }

  if (opts.areas.length > 0) {
    const areaSummary = opts.areas.slice(0, 24).map((a) => ({
      id: a.id,
      name: a.name,
      areaType: a.areaType,
      normBox: [a.rx0, a.ry0, a.rx1, a.ry1],
    }))
    lines.push(
      `2D 点位图已标注房间区域（[rx0, ry0, rx1, ry1] 为整图左上角起算的 0~1 比例框），请在 rooms 中严格复用对应 id 与房间名并与墙体完全对齐：${JSON.stringify(areaSummary)}`,
    )
  }

  lines.push(
    '硬性单位与字段规范（严格遵守，保持极简输出以缩短耗时）：',
    '1. 统一使用整数毫米（mm）与 camelCase 字段：例如 [0, 0] 到 [10500, 0]、wall thickness=240、height=2800，严禁使用米（m）或小数坐标。',
    '2. outerBoundsNorm（{west, east, north, south} 0~1 比例）必须贴合原图建筑与庭院的真实像素外框（如 west=0.31, east=0.69）；排除右下角房号面积图例表（如 Общая площадь）、尺寸链和图注，不纳入 outerBoundsNorm 或 rooms。坐标以外框西北角为 [0, 0]，X 向东，Y 向南。',
    '3. 外墙与承重分隔墙完整闭合（exterior/interior/partition），按图上比例尺实测外墙厚度（通常 200–600mm）。庭院围墙、露台栏板与矮隔断用 type="half"（height=900~1200）。',
    '4. openings 必须用 wallId（指向 walls[].id）与 offsetAlongWall（洞口中心距墙 start 的 mm 距离），勿写 start/end 或 wall_id；type 只能取 entry_door|interior_door|sliding_door|garage_door|archway|standard_window|bay_window|floor_window。',
    '住宅主入口必须用 entry_door 标注，便于引擎绑定入户门锁；室内房门、阳台门和院门按各自类型，勿猜测图上没有的门洞。',
    `5. rooms[].type 只能取 ${Array.from(ALLOWED_ROOM_TYPES).join('|')}；furniture[].assetId 只能取 ${SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS.join(', ')}，且必须使用 placement 对象（不要扁平写 position）。`,
    '房号与多语言图例配对，房名译为中文：Гараж→garage，Веранда→terrace，Крыльцо→porch，Котельная→utility，Постирочная→laundry，Гардероб→closet，Кухня-гостиная→living_dining。仅 bathroom、kitchen、laundry 是湿区。',
    `6. 按图放家具并严格区分 4 款床型（${TWIN3D_BED_ASSET_IDS.join(' / ')}）：master_bedroom 主卧用 bed_master_king，第 1 间常规 bedroom 次卧用 bed_double，第 2 间及后续 bedroom（次卧 2 / 客房）用 bed_guest_minimal，面积 < 10㎡ 或偏窄小卧室/书房兼卧用 bed_single，绝不把多间卧室铺成同一张床。可确认的双车位车库输出实测宽度的 garage_door 和 2 台并排、纵轴垂直门洞的 car_sedan；露台用 outdoor_dining_table、outdoor_armchair；洗衣房用 washer_dryer，设备间用 wall_boiler。厨房中岛用 kitchen_island 配 bar_stool，卫浴按图放 bathtub、double_vanity、mirror_cabinet，玄关用 entry_cabinet 与 shoe_bench；楼梯用 staircase_straight / staircase_u_shape，庭院可用 courtyard_tree、pergola_slatted。`,
    `7. 默认 lightingDesignMode="no_main_light"。全平台已收集 ${TWIN3D_GLB_ALL_IDS.length} 件精致 GLB 资产，图中家具必须优先选用这 ${TWIN3D_GLB_FURNISHING_IDS.length} 件独立收集精模 ID：${TWIN3D_GLB_FURNISHING_IDS.join(', ')}；仅在无固定精模匹配时才回退临时自建/随墙拉伸构件（${TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS.join(', ')}）。开关、照明点位、传感器、充电桩与窗帘电轨等机电设备由点位图单源提供，勿写入 furniture。`,
    '8. 严禁输出 metadata、structural_columns、ceiling_features、smart_devices_observed、points、products、sku、unitPrice 或任何解释文本。',
    `唯一允许的返回 JSON 结构示例（请保持同样精简的 camelCase 格式）：${COMPACT_SCHEMA_EXAMPLE}`,
  )
  return lines.join('\n')
}

function finiteNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function parsePoint2Raw(raw: unknown): [number, number] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null
  const x = finiteNum(raw[0])
  const y = finiteNum(raw[1])
  if (x === null || y === null) return null
  return [x, y]
}

function parsePoint2Mm(raw: unknown, unitScale = 1): Twin3dVec2Mm | null {
  const pt = parsePoint2Raw(raw)
  if (!pt) return null
  return [Math.round(pt[0] * unitScale), Math.round(pt[1] * unitScale)]
}

function scaleDim(val: number | null, unitScale: number): number | null {
  return val === null ? null : val * unitScale
}

type WallMeasure = {
  wall: Twin3dWallSpec
  length: number
}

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

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const item of rawWalls) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const w = item as Record<string, unknown>
    for (const rawPt of [w.start, w.end]) {
      const pt = parsePoint2Raw(rawPt)
      if (!pt) continue
      minX = Math.min(minX, pt[0])
      maxX = Math.max(maxX, pt[0])
      minY = Math.min(minY, pt[1])
      maxY = Math.max(maxY, pt[1])
    }
  }
  const maxSpan = Number.isFinite(minX) ? Math.max(maxX - minX, maxY - minY) : 0

  if ((metaUnit === 'm' || metaUnit === 'meter' || metaUnit === 'meters') && maxSpan < 200) {
    return 1000
  }
  if (
    (metaUnit === 'cm' || metaUnit === 'centimeter' || metaUnit === 'centimeters') &&
    maxSpan < 15_000
  ) {
    return 10
  }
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
    const pos = parsePoint2Mm(rawEntry.position, unitScale)
    if (!pos) return null
    const rotationDeg = finiteNum(rawEntry.rotationDeg ?? rawEntry.rotation_deg)
    const elevation = scaleDim(finiteNum(rawEntry.elevation), unitScale)
    return {
      mode: 'world',
      position: [pos[0] + shiftX, pos[1] + shiftY],
      ...(rotationDeg !== null ? { rotationDeg: Math.round(rotationDeg) } : {}),
      ...(elevation !== null ? { elevation: Math.round(elevation) } : {}),
    }
  }

  const r = raw as Record<string, unknown>
  if (r.mode === 'wall_attach') {
    const wallId = String(r.wallId ?? r.wall_id ?? '').trim()
    if (!wallId || !wallIds.has(wallId)) return null
    const roomId = resolveRoomRef(r.roomId ?? r.room_id, roomIdRemap, roomIds)
    const rawOpeningId = String(r.openingId ?? r.opening_id ?? '').trim()
    const openingId = rawOpeningId && openingIds.has(rawOpeningId) ? rawOpeningId : undefined
    const anchor =
      r.anchor === 'start' ||
      r.anchor === 'end' ||
      r.anchor === 'center' ||
      r.anchor === 'opening_latch' ||
      r.anchor === 'opening_hinge' ||
      r.anchor === 'opening_center'
        ? r.anchor
        : undefined
    const offsetAlongWall = scaleDim(finiteNum(r.offsetAlongWall ?? r.offset_along_wall), unitScale)
    const wallGap = scaleDim(finiteNum(r.wallGap ?? r.wall_gap), unitScale)
    const elevation = scaleDim(finiteNum(r.elevation), unitScale)
    const extraRotationDeg = finiteNum(r.extraRotationDeg ?? r.extra_rotation_deg)
    return {
      mode: 'wall_attach',
      wallId,
      ...(r.side === 'left' || r.side === 'right' ? { side: r.side } : {}),
      ...(roomId ? { roomId } : {}),
      ...(anchor ? { anchor } : {}),
      ...(openingId && anchor?.startsWith('opening_') ? { openingId } : {}),
      ...(offsetAlongWall !== null ? { offsetAlongWall: Math.round(offsetAlongWall) } : {}),
      ...(wallGap !== null ? { wallGap: Math.round(wallGap) } : {}),
      ...(elevation !== null ? { elevation: Math.round(elevation) } : {}),
      ...(extraRotationDeg !== null ? { extraRotationDeg: Math.round(extraRotationDeg) } : {}),
    }
  }
  if (r.mode === 'corner_attach') {
    const wallAId = String(r.wallAId ?? r.wall_a_id ?? '').trim()
    const wallBId = String(r.wallBId ?? r.wall_b_id ?? '').trim()
    if (!wallAId || !wallBId || !wallIds.has(wallAId) || !wallIds.has(wallBId)) return null
    const roomId = resolveRoomRef(r.roomId ?? r.room_id, roomIdRemap, roomIds)
    const primaryWall = r.primaryWall ?? r.primary_wall
    const offsetAlongPrimary = scaleDim(
      finiteNum(r.offsetAlongPrimary ?? r.offset_along_primary),
      unitScale,
    )
    const offsetFromSecondary = scaleDim(
      finiteNum(r.offsetFromSecondary ?? r.offset_from_secondary),
      unitScale,
    )
    const elevation = scaleDim(finiteNum(r.elevation), unitScale)
    return {
      mode: 'corner_attach',
      wallAId,
      wallBId,
      ...(primaryWall === 'A' || primaryWall === 'B' ? { primaryWall } : {}),
      ...(roomId ? { roomId } : {}),
      ...(offsetAlongPrimary !== null
        ? { offsetAlongPrimary: Math.round(offsetAlongPrimary) }
        : {}),
      ...(offsetFromSecondary !== null
        ? { offsetFromSecondary: Math.round(offsetFromSecondary) }
        : {}),
      ...(elevation !== null ? { elevation: Math.round(elevation) } : {}),
    }
  }
  if (r.mode === 'relative_to') {
    const targetItemId = String(r.targetItemId ?? r.target_item_id ?? '').trim()
    const relation =
      r.relation === 'front' ||
      r.relation === 'back' ||
      r.relation === 'left' ||
      r.relation === 'right' ||
      r.relation === 'above' ||
      r.relation === 'on_top' ||
      r.relation === 'center_above'
        ? r.relation
        : null
    if (!targetItemId || !relation) return null
    const gap = scaleDim(finiteNum(r.gap), unitScale)
    const lateralOffset = scaleDim(finiteNum(r.lateralOffset ?? r.lateral_offset), unitScale)
    const rotationOffsetDeg = finiteNum(r.rotationOffsetDeg ?? r.rotation_offset_deg)
    const elevation = scaleDim(finiteNum(r.elevation), unitScale)
    return {
      mode: 'relative_to',
      targetItemId,
      relation,
      ...(gap !== null ? { gap: Math.round(gap) } : {}),
      ...(lateralOffset !== null ? { lateralOffset: Math.round(lateralOffset) } : {}),
      ...(rotationOffsetDeg !== null ? { rotationOffsetDeg: Math.round(rotationOffsetDeg) } : {}),
      ...(elevation !== null ? { elevation: Math.round(elevation) } : {}),
    }
  }
  if (r.mode === 'world') {
    const pos = parsePoint2Mm(r.position, unitScale)
    if (!pos) return null
    const rotationDeg = finiteNum(r.rotationDeg ?? r.rotation_deg)
    const elevation = scaleDim(finiteNum(r.elevation), unitScale)
    return {
      mode: 'world',
      position: [pos[0] + shiftX, pos[1] + shiftY],
      ...(rotationDeg !== null ? { rotationDeg: Math.round(rotationDeg) } : {}),
      ...(elevation !== null ? { elevation: Math.round(elevation) } : {}),
    }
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
  const out = {
    ...(w !== null && w > 20 && w <= 10_000 ? { width: Math.round(w) } : {}),
    ...(d !== null && d > 20 && d <= 10_000 ? { depth: Math.round(d) } : {}),
    ...(h !== null && h > 10 && h <= 5_000 ? { height: Math.round(h) } : {}),
  }
  return Object.keys(out).length > 0 ? out : undefined
}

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
      if (east - west >= 0.06 && south - north >= 0.06) {
        return { west, east, north, south }
      }
    }
  }
  if (areas.length > 0) {
    let minX = 1
    let maxX = 0
    let minY = 1
    let maxY = 0
    for (const a of areas) {
      minX = Math.min(minX, a.rx0)
      maxX = Math.max(maxX, a.rx1)
      minY = Math.min(minY, a.ry0)
      maxY = Math.max(maxY, a.ry1)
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
    if (!start || !end) continue
    if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 100) continue
    let id = typeof w.id === 'string' && w.id.trim() ? w.id.trim().slice(0, 48) : `W_${i + 1}`
    if (usedIds.has(id)) id = `${id}_${i + 1}`
    usedIds.add(id)
    const thickness = scaleDim(finiteNum(w.thickness), unitScale)
    const height = scaleDim(finiteNum(w.height), unitScale)
    parsed.push({
      id,
      start,
      end,
      type: resolveTwin3dWallType(w.type),
      ...(thickness !== null && thickness >= 40 && thickness <= 600
        ? { thickness: Math.round(thickness) }
        : {}),
      ...(height !== null && height >= 150 && height <= 6000 ? { height: Math.round(height) } : {}),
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
  const offsetAlongWall = Math.max(0, Math.min(Math.round(wm.length), Math.round((t0 + t1) / 2)))
  const width = Math.round(
    Math.max(Math.abs(t1 - t0), Math.hypot(opEnd[0] - opStart[0], opEnd[1] - opStart[1])),
  )
  return { offsetAlongWall, width }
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
    const entryLabel = [o.id, o.name, o.label].some(
      (value) =>
        typeof value === 'string' &&
        /入户门|入户大门|户门|(?:^|[_ -])(?:front|main|entry|entrance)[_ -]door(?:$|[_ -])|(?:^|[_ -])door[_ -](?:front|main|entry|entrance)(?:$|[_ -])/i.test(
          value,
        ),
    )
    const type = openingType === 'interior_door' && entryLabel ? 'entry_door' : openingType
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

    let id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 48) : `OP_${i + 1}`
    if (usedIds.has(id)) id = `${id}_${i + 1}`
    usedIds.add(id)
    const offsetAlongWall = Math.max(0, Math.min(Math.round(wm.length), Math.round(rawOffset)))
    const clampedWidth =
      rawWidth !== null && rawWidth > 100
        ? rawWidth <= wm.length
          ? Math.round(rawWidth)
          : rawWidth <= wm.length + 120 && wm.length > 200
            ? Math.max(120, Math.round(wm.length) - 40)
            : null
        : null
    const height = scaleDim(finiteNum(o.height), unitScale)
    const sillHeight = scaleDim(finiteNum(o.sillHeight ?? o.sill_height), unitScale)
    const swingSide = o.swingSide ?? o.swing_side
    const hingeAt = o.hingeAt ?? o.hinge_at
    const openAngleDeg = finiteNum(o.openAngleDeg ?? o.open_angle_deg)
    openings.push({
      id,
      wallId,
      type,
      offsetAlongWall,
      ...(clampedWidth !== null ? { width: clampedWidth } : {}),
      ...(height !== null && height > 100 && height <= 4000 ? { height: Math.round(height) } : {}),
      ...(sillHeight !== null && sillHeight >= 0 && sillHeight <= 2500
        ? { sillHeight: Math.round(sillHeight) }
        : {}),
      ...(swingSide === 'left' || swingSide === 'right' ? { swingSide } : {}),
      ...(hingeAt === 'start' || hingeAt === 'end' ? { hingeAt } : {}),
      ...(openAngleDeg !== null && openAngleDeg >= 0 && openAngleDeg <= 160
        ? { openAngleDeg: Math.round(openAngleDeg) }
        : {}),
    })
  }
  return openings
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

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const w of parsedWalls) {
    for (const [x, y] of [w.start, w.end]) {
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
    }
  }
  const spanX = maxX - minX
  const spanY = maxY - minY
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
  const wallIds = new Set(wallMeasureMap.keys())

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

  const rawOpenings = Array.isArray(raw.openings) ? raw.openings : []
  const openings = parseOpeningSpecs(rawOpenings, unitScale, shiftX, shiftY, wallMeasureMap)
  const openingIds = new Set(openings.map((o) => o.id))

  const rawRooms = Array.isArray(raw.rooms) ? raw.rooms : []
  const visionRooms: Twin3dRoomSpec[] = []
  for (let i = 0; i < rawRooms.length; i++) {
    const item = rawRooms[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rm = item as Record<string, unknown>
    const name = typeof rm.name === 'string' && rm.name.trim() ? rm.name.trim().slice(0, 40) : ''
    const rawId =
      typeof rm.id === 'string' && rm.id.trim() ? rm.id.trim().slice(0, 64) : `room_${i + 1}`
    const rawType = typeof rm.type === 'string' ? rm.type.trim() : ''
    const type = mapEeveeAreaTypeToTwinRoomType(rawType, name)
    const rawPoly = Array.isArray(rm.polygon) ? rm.polygon : []
    const poly = rawPoly
      .map((pt) => parsePoint2Mm(pt, unitScale))
      .filter((pt): pt is Twin3dVec2Mm => pt !== null)
      .map(([px, py]) => [px + shiftX, py + shiftY] as Twin3dVec2Mm)
    if (!name || poly.length < 3) continue
    const ceilingHeight = scaleDim(finiteNum(rm.ceilingHeight ?? rm.ceiling_height), unitScale)
    const floorElevationMm = finiteNum(rm.floorElevationMm)
    const isWetArea = rm.isWetArea ?? rm.is_wet_area
    visionRooms.push({
      id: rawId,
      name,
      type,
      polygon: poly,
      ...(WET_ROOM_TYPES.has(type)
        ? { isWetArea: isWetArea !== false }
        : isWetArea === undefined
          ? {}
          : { isWetArea: false }),
      ...(ceilingHeight !== null && ceilingHeight >= 1800 && ceilingHeight <= 6000
        ? { ceilingHeight: Math.round(ceilingHeight) }
        : {}),
      ...(floorElevationMm !== null && floorElevationMm >= 0 && floorElevationMm <= 1200
        ? { floorElevationMm: Math.round(floorElevationMm) }
        : {}),
    })
  }

  const rooms: Twin3dRoomSpec[] = []
  const matchedVisionIndices = new Set<number>()
  const usedRoomIds = new Set<string>()
  const roomIdRemap = new Map<string, string>()

  for (const area of ctx.areas) {
    const expectedCenter = projectNormToMm((area.rx0 + area.rx1) / 2, (area.ry0 + area.ry1) / 2)
    const canonicalPoly: Twin3dVec2Mm[] =
      area.polyNorm && area.polyNorm.length >= 3
        ? area.polyNorm.map(([rx, ry]) => projectNormToMm(rx, ry))
        : [
            projectNormToMm(area.rx0, area.ry0),
            projectNormToMm(area.rx1, area.ry0),
            projectNormToMm(area.rx1, area.ry1),
            projectNormToMm(area.rx0, area.ry1),
          ]

    let idx = visionRooms.findIndex((vr, vi) => !matchedVisionIndices.has(vi) && vr.id === area.id)
    if (idx < 0) {
      idx = visionRooms.findIndex(
        (vr, vi) =>
          !matchedVisionIndices.has(vi) &&
          (vr.name === area.name ||
            pointInTwin3dPolygon(expectedCenter[0], expectedCenter[1], vr.polygon)),
      )
    }

    const mappedType = mapEeveeAreaTypeToTwinRoomType(area.areaType, area.name)
    if (idx >= 0) {
      matchedVisionIndices.add(idx)
      const matched = visionRooms[idx]
      const containsExpected = pointInTwin3dPolygon(
        expectedCenter[0],
        expectedCenter[1],
        matched.polygon,
      )
      usedRoomIds.add(area.id)
      roomIdRemap.set(matched.id, area.id)
      rooms.push({
        ...matched,
        id: area.id,
        name: area.name || matched.name,
        type: matched.type || mappedType,
        polygon: containsExpected ? matched.polygon : canonicalPoly,
      })
    } else {
      usedRoomIds.add(area.id)
      rooms.push({
        id: area.id,
        name: area.name,
        type: mappedType,
        polygon: canonicalPoly,
        ...(WET_ROOM_TYPES.has(mappedType) ? { isWetArea: true } : {}),
      })
    }
  }

  for (let i = 0; i < visionRooms.length; i++) {
    if (matchedVisionIndices.has(i)) continue
    const vr = visionRooms[i]
    let id = vr.id
    if (usedRoomIds.has(id)) id = `${id}_${i + 1}`
    usedRoomIds.add(id)
    roomIdRemap.set(vr.id, id)
    rooms.push({ ...vr, id })
  }

  if (rooms.length === 0) {
    throw new Twin3dGenerateError(
      `这张图纸暂未能识别出完整空间结构，${refundText()}，可换一张更清晰的户型图重试`,
      502,
    )
  }
  const roomIds = new Set(rooms.map((r) => r.id))

  const rawFurniture = Array.isArray(raw.furniture) ? raw.furniture : []
  const stagedFurniture: Array<{ item: Twin3dFurnitureSpec; dependsOn?: string }> = []
  const acceptedItemIds = new Set<string>()
  for (let i = 0; i < rawFurniture.length; i++) {
    const entry = rawFurniture[i]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const f = entry as Record<string, unknown>
    const assetId = resolveTwin3dFurnitureAssetId({
      assetId: f.assetId,
      asset_id: f.asset_id,
      category: f.category,
      label: f.label,
      name: f.name,
    })
    if (!assetId) continue
    const placement = sanitizePlacement(
      f,
      unitScale,
      shiftX,
      shiftY,
      wallIds,
      openingIds,
      roomIds,
      roomIdRemap,
    )
    if (!placement) continue
    let id = typeof f.id === 'string' && f.id.trim() ? f.id.trim().slice(0, 48) : `F_${i + 1}`
    if (acceptedItemIds.has(id)) id = `${id}_${i + 1}`
    acceptedItemIds.add(id)
    const rawLabel = f.label ?? f.name
    const label =
      typeof rawLabel === 'string' && rawLabel.trim() ? rawLabel.trim().slice(0, 48) : undefined
    const roomId = resolveRoomRef(f.roomId ?? f.room_id, roomIdRemap, roomIds)
    const size = parseFurnitureSize(f.size, unitScale)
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

  const furniture = furnishEmptyTwin3dRooms(rooms, walls, openings, visionFurniture)
  const lightingDesignMode =
    raw.lightingDesignMode === 'main_light' ? 'main_light' : 'no_main_light'
  const acDesignMode =
    raw.acDesignMode === 'central' || raw.acDesignMode === 'wall_split'
      ? raw.acDesignMode
      : undefined

  const candidate: Twin3dShell = {
    backdrop2d,
    walls,
    openings,
    rooms,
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
