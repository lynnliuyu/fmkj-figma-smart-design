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
import {
  SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS,
  SUPPORTED_TWIN3D_FURNITURE_ASSET_SET,
  ALLOWED_OPENING_TYPES,
  ALLOWED_ROOM_TYPES,
  ALLOWED_WALL_TYPES,
} from '@/lib/twin3d-assets'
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
  sheet: {
    id: string
    name: string
    imageUrl: string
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

/** Maps Eevee 17 area types to Twin3D `RoomType` (aligned with `pointMapCompiler.ts`). */
export function mapEeveeAreaTypeToTwinRoomType(
  areaType: string,
  roomName = '',
): Twin3dRoomSpec['type'] {
  const lower = areaType.toLowerCase()
  if (lower === 'entrance') return 'entry'
  if (lower === 'living') return 'living'
  if (lower === 'dining') return 'dining'
  if (lower === 'kitchen') return 'kitchen'
  if (lower === 'bathroom') return 'bathroom'
  if (lower === 'balcony' || lower === 'utility') return 'balcony'
  if (lower === 'corridor' || lower === 'stairs' || lower === 'closet') return 'hallway'
  if (lower === 'study' || lower === 'theater' || lower === 'leisure') return 'study'
  if (lower === 'bedroom') {
    return /主卧|套房|master/i.test(roomName) ? 'master_bedroom' : 'bedroom'
  }
  if (lower === 'kids') return 'bedroom'
  return 'living'
}

const WET_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>(['bathroom', 'kitchen', 'balcony'])

/** Inspects `Projects.pointMap` for an uploaded floorplan sheet, normalized areas, and points. */
export function inspectProjectFloorplan(pointMap: unknown): InspectedFloorplan {
  const rawScene = pointMap as Partial<StoredScene> | null | undefined
  if (!rawScene || typeof rawScene !== 'object') {
    return { hasSheet: false, sheet: null, areas: [], pointCount: 0, areaCount: 0, areaNames: [] }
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
    sheet: {
      id: candidate.id,
      name: candidate.name || '一层平面图',
      imageUrl: candidate.url,
      fileId: candidate.fileId,
      mediaId,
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

/** Builds the deterministic geometric extraction prompt for the vision model. */
export function buildTwin3dVisionPrompt(opts: {
  sheet: NonNullable<InspectedFloorplan['sheet']>
  areas: InspectedSheetArea[]
  sourceWidth: number
  sourceHeight: number
}): string {
  const lines = [
    `请解析这张住宅户型图（图纸名：${opts.sheet.name}，图片尺寸：${opts.sourceWidth}×${opts.sourceHeight} px），输出可直接用于 3D 白模重建的纯空间几何 JSON。`,
  ]
  if (opts.sheet.mmPerUnit && opts.sheet.mmPerUnit > 0) {
    lines.push(
      `比例提示：图纸标定约 ${opts.sheet.mmPerUnit} mm/单位，整张图覆盖宽度约 ${Math.round(opts.sheet.width * opts.sheet.mmPerUnit)} mm × 深度约 ${Math.round(opts.sheet.height * opts.sheet.mmPerUnit)} mm，请按真实住宅尺度标注毫米（mm）。`,
    )
  } else {
    lines.push(
      '尺度参考：常规室内房门宽 800-900 mm、入户门 950-1050 mm、卧室净深 3000-4200 mm、外墙厚 240 mm、内墙厚 120 mm。若图上有尺寸标注请优先按标注计算毫米。',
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
    '坐标系与几何规范：',
    '1. outerBoundsNorm: { "west": 0~1, "east": 0~1, "north": 0~1, "south": 0~1 } 表示整套户型外墙最外轴线在图片中的 0~1 相对边界；所有毫米坐标以该外框西北角 (west, north) 为 [0, 0]，X 向东增大，Y 向南增大。',
    '2. walls: 至少包含闭合外墙（推荐顺时针串联）与主要内隔墙；字段 { id, start: [xMm, yMm], end: [xMm, yMm], type: "exterior"|"interior"|"partition"|"half" }。',
    '3. openings: 门窗必须落在已定义的 wallId 上，offsetAlongWall 为洞口中心距该墙 start 点的毫米距离；type 只能取 entry_door|interior_door|sliding_door|archway|standard_window|bay_window|floor_window。',
    `4. rooms: { id, name, type, polygon: [[xMm,yMm], ...] }，type 只能取 ${Array.from(ALLOWED_ROOM_TYPES).join('|')}。`,
    `5. furniture: 仅放体现空间尺度的纯白模家具，贴墙或放室内不穿墙，assetId 只能取：${SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS.join(', ')}。`,
    '6. 严禁输出智能开关、灯具点位、传感器、SKU、productId、price、unitPrice 或 points 字段。',
    '只返回 JSON 对象：{"outerBoundsNorm":{"west":0.06,"east":0.94,"north":0.1,"south":0.9},"lightingDesignMode":"main_light|no_main_light","acDesignMode":"central|wall_split","walls":[...],"openings":[...],"rooms":[...],"furniture":[...]}。',
  )
  return lines.join('\n')
}

function finiteNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function parsePoint2Mm(raw: unknown): Twin3dVec2Mm | null {
  if (!Array.isArray(raw) || raw.length !== 2) return null
  const x = finiteNum(raw[0])
  const y = finiteNum(raw[1])
  if (x === null || y === null) return null
  return [Math.round(x), Math.round(y)]
}

function pointInPolygon(x: number, y: number, poly: readonly Twin3dVec2Mm[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi
    if (intersect) inside = !inside
  }
  return inside
}

type WallMeasure = {
  wall: Twin3dWallSpec
  length: number
}

function sanitizePlacement(
  raw: unknown,
  shiftX: number,
  shiftY: number,
  wallIds: Set<string>,
  openingIds: Set<string>,
  roomIds: Set<string>,
): Twin3dPlacementSpec | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (r.mode === 'wall_attach') {
    const wallId = typeof r.wallId === 'string' ? r.wallId.trim() : ''
    if (!wallId || !wallIds.has(wallId)) return null
    const roomId =
      typeof r.roomId === 'string' && roomIds.has(r.roomId.trim()) ? r.roomId.trim() : undefined
    const openingId =
      typeof r.openingId === 'string' && openingIds.has(r.openingId.trim())
        ? r.openingId.trim()
        : undefined
    const anchor =
      r.anchor === 'start' ||
      r.anchor === 'end' ||
      r.anchor === 'center' ||
      r.anchor === 'opening_latch' ||
      r.anchor === 'opening_hinge' ||
      r.anchor === 'opening_center'
        ? r.anchor
        : undefined
    return {
      mode: 'wall_attach',
      wallId,
      ...(r.side === 'left' || r.side === 'right' ? { side: r.side } : {}),
      ...(roomId ? { roomId } : {}),
      ...(anchor ? { anchor } : {}),
      ...(openingId && anchor?.startsWith('opening_') ? { openingId } : {}),
      ...(finiteNum(r.offsetAlongWall) !== null
        ? { offsetAlongWall: Math.round(r.offsetAlongWall as number) }
        : {}),
      ...(finiteNum(r.wallGap) !== null ? { wallGap: Math.round(r.wallGap as number) } : {}),
      ...(finiteNum(r.elevation) !== null ? { elevation: Math.round(r.elevation as number) } : {}),
      ...(finiteNum(r.extraRotationDeg) !== null
        ? { extraRotationDeg: Math.round(r.extraRotationDeg as number) }
        : {}),
    }
  }
  if (r.mode === 'corner_attach') {
    const wallAId = typeof r.wallAId === 'string' ? r.wallAId.trim() : ''
    const wallBId = typeof r.wallBId === 'string' ? r.wallBId.trim() : ''
    if (!wallAId || !wallBId || !wallIds.has(wallAId) || !wallIds.has(wallBId)) return null
    const roomId =
      typeof r.roomId === 'string' && roomIds.has(r.roomId.trim()) ? r.roomId.trim() : undefined
    return {
      mode: 'corner_attach',
      wallAId,
      wallBId,
      ...(r.primaryWall === 'A' || r.primaryWall === 'B' ? { primaryWall: r.primaryWall } : {}),
      ...(roomId ? { roomId } : {}),
      ...(finiteNum(r.offsetAlongPrimary) !== null
        ? { offsetAlongPrimary: Math.round(r.offsetAlongPrimary as number) }
        : {}),
      ...(finiteNum(r.offsetFromSecondary) !== null
        ? { offsetFromSecondary: Math.round(r.offsetFromSecondary as number) }
        : {}),
      ...(finiteNum(r.elevation) !== null ? { elevation: Math.round(r.elevation as number) } : {}),
    }
  }
  if (r.mode === 'relative_to') {
    const targetItemId = typeof r.targetItemId === 'string' ? r.targetItemId.trim() : ''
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
    return {
      mode: 'relative_to',
      targetItemId,
      relation,
      ...(finiteNum(r.gap) !== null ? { gap: Math.round(r.gap as number) } : {}),
      ...(finiteNum(r.lateralOffset) !== null
        ? { lateralOffset: Math.round(r.lateralOffset as number) }
        : {}),
      ...(finiteNum(r.rotationOffsetDeg) !== null
        ? { rotationOffsetDeg: Math.round(r.rotationOffsetDeg as number) }
        : {}),
      ...(finiteNum(r.elevation) !== null ? { elevation: Math.round(r.elevation as number) } : {}),
    }
  }
  if (r.mode === 'world') {
    const pos = parsePoint2Mm(r.position)
    if (!pos) return null
    return {
      mode: 'world',
      position: [pos[0] + shiftX, pos[1] + shiftY],
      ...(finiteNum(r.rotationDeg) !== null
        ? { rotationDeg: Math.round(r.rotationDeg as number) }
        : {}),
      ...(finiteNum(r.elevation) !== null ? { elevation: Math.round(r.elevation as number) } : {}),
    }
  }
  return null
}

function resolveOuterBoundsNorm(
  raw: unknown,
  areas: InspectedSheetArea[],
): { west: number; east: number; north: number; south: number } {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const b = raw as Record<string, unknown>
    const west = finiteNum(b.west)
    const east = finiteNum(b.east)
    const north = finiteNum(b.north)
    const south = finiteNum(b.south)
    if (
      west !== null &&
      east !== null &&
      north !== null &&
      south !== null &&
      west >= 0 &&
      east <= 1 &&
      north >= 0 &&
      south <= 1 &&
      east - west >= 0.15 &&
      south - north >= 0.15
    ) {
      return { west, east, north, south }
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
  const raw = extractJson<Record<string, unknown>>(rawText)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Twin3dGenerateError('视觉模型返回结果格式无效，未能提取 3D 户型结构', 502)
  }
  if (hasForbiddenShellCommerceData(raw)) {
    throw new Twin3dGenerateError('视觉识别输出越界包含商品或点位字段，已中止保存', 502)
  }

  const rawWalls = Array.isArray(raw.walls) ? raw.walls : []
  const parsedWalls: Twin3dWallSpec[] = []
  const usedWallIds = new Set<string>()
  for (let i = 0; i < rawWalls.length; i++) {
    const item = rawWalls[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const w = item as Record<string, unknown>
    const start = parsePoint2Mm(w.start)
    const end = parsePoint2Mm(w.end)
    if (!start || !end) continue
    if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 100) continue
    let id = typeof w.id === 'string' && w.id.trim() ? w.id.trim().slice(0, 48) : `W_${i + 1}`
    if (usedWallIds.has(id)) id = `${id}_${i + 1}`
    usedWallIds.add(id)
    const rawType = typeof w.type === 'string' ? w.type.trim() : ''
    const type = ALLOWED_WALL_TYPES.has(rawType as NonNullable<Twin3dWallSpec['type']>)
      ? (rawType as NonNullable<Twin3dWallSpec['type']>)
      : 'interior'
    const thickness = finiteNum(w.thickness)
    const height = finiteNum(w.height)
    parsedWalls.push({
      id,
      start,
      end,
      type,
      ...(thickness !== null && thickness >= 40 && thickness <= 600
        ? { thickness: Math.round(thickness) }
        : {}),
      ...(height !== null && height >= 400 && height <= 6000 ? { height: Math.round(height) } : {}),
    })
  }
  if (parsedWalls.length < 3) {
    throw new Twin3dGenerateError(
      '视觉模型未能识别出有效的建筑外墙轮廓，请重试或换更清晰的户型图',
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
    throw new Twin3dGenerateError('识别到的户型尺寸超出合理住宅范围，请确认图纸比例后重试', 502)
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

  const normBounds = resolveOuterBoundsNorm(raw.outerBoundsNorm, ctx.areas)
  const wallBoundsPx = {
    west: Math.round(normBounds.west * ctx.sourceWidth),
    east: Math.round(normBounds.east * ctx.sourceWidth),
    north: Math.round(normBounds.north * ctx.sourceHeight),
    south: Math.round(normBounds.south * ctx.sourceHeight),
  }
  const wallBoundsMm = { minX: 0, maxX: Math.round(spanX), minY: 0, maxY: Math.round(spanY) }

  const backdrop2d: Twin3dBackdrop2d = {
    imageUrl: ctx.imageUrl,
    sourceWidth: ctx.sourceWidth,
    sourceHeight: ctx.sourceHeight,
    wallBoundsPx,
    wallBoundsMm,
  }

  const projectNormToMm = (rx: number, ry: number): Twin3dVec2Mm => [
    Math.round(((rx - normBounds.west) / (normBounds.east - normBounds.west)) * spanX),
    Math.round(((ry - normBounds.north) / (normBounds.south - normBounds.north)) * spanY),
  ]

  const rawOpenings = Array.isArray(raw.openings) ? raw.openings : []
  const openings: Twin3dOpeningSpec[] = []
  const usedOpeningIds = new Set<string>()
  for (let i = 0; i < rawOpenings.length; i++) {
    const item = rawOpenings[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const o = item as Record<string, unknown>
    const wallId = typeof o.wallId === 'string' ? o.wallId.trim() : ''
    const wm = wallMeasureMap.get(wallId)
    if (!wm) continue
    const rawType = typeof o.type === 'string' ? o.type.trim() : ''
    if (!ALLOWED_OPENING_TYPES.has(rawType as Twin3dOpeningSpec['type'])) continue
    const rawOffset = finiteNum(o.offsetAlongWall)
    if (rawOffset === null) continue
    let id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 48) : `OP_${i + 1}`
    if (usedOpeningIds.has(id)) id = `${id}_${i + 1}`
    usedOpeningIds.add(id)
    const offsetAlongWall = Math.max(0, Math.min(Math.round(wm.length), Math.round(rawOffset)))
    const width = finiteNum(o.width)
    const height = finiteNum(o.height)
    const sillHeight = finiteNum(o.sillHeight)
    const openAngleDeg = finiteNum(o.openAngleDeg)
    openings.push({
      id,
      wallId,
      type: rawType as Twin3dOpeningSpec['type'],
      offsetAlongWall,
      ...(width !== null && width > 100 && width <= wm.length ? { width: Math.round(width) } : {}),
      ...(height !== null && height > 100 && height <= 4000 ? { height: Math.round(height) } : {}),
      ...(sillHeight !== null && sillHeight >= 0 && sillHeight <= 2500
        ? { sillHeight: Math.round(sillHeight) }
        : {}),
      ...(o.swingSide === 'left' || o.swingSide === 'right' ? { swingSide: o.swingSide } : {}),
      ...(o.hingeAt === 'start' || o.hingeAt === 'end' ? { hingeAt: o.hingeAt } : {}),
      ...(openAngleDeg !== null && openAngleDeg >= 0 && openAngleDeg <= 160
        ? { openAngleDeg: Math.round(openAngleDeg) }
        : {}),
    })
  }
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
    const type: Twin3dRoomSpec['type'] = ALLOWED_ROOM_TYPES.has(rawType as Twin3dRoomSpec['type'])
      ? (rawType as Twin3dRoomSpec['type'])
      : mapEeveeAreaTypeToTwinRoomType(rawType || 'living', name)
    const rawPoly = Array.isArray(rm.polygon) ? rm.polygon : []
    const poly = rawPoly
      .map(parsePoint2Mm)
      .filter((pt): pt is Twin3dVec2Mm => pt !== null)
      .map(([px, py]) => [px + shiftX, py + shiftY] as Twin3dVec2Mm)
    if (!name || poly.length < 3) continue
    const ceilingHeight = finiteNum(rm.ceilingHeight)
    const floorElevationMm = finiteNum(rm.floorElevationMm)
    visionRooms.push({
      id: rawId,
      name,
      type,
      polygon: poly,
      ...(typeof rm.isWetArea === 'boolean'
        ? { isWetArea: rm.isWetArea }
        : WET_ROOM_TYPES.has(type)
          ? { isWetArea: true }
          : {}),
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
            pointInPolygon(expectedCenter[0], expectedCenter[1], vr.polygon)),
      )
    }

    const mappedType = mapEeveeAreaTypeToTwinRoomType(area.areaType, area.name)
    if (idx >= 0) {
      matchedVisionIndices.add(idx)
      const matched = visionRooms[idx]
      const containsExpected = pointInPolygon(expectedCenter[0], expectedCenter[1], matched.polygon)
      usedRoomIds.add(area.id)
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
    rooms.push({ ...vr, id })
  }

  if (rooms.length === 0) {
    throw new Twin3dGenerateError(
      '视觉模型未识别到有效房间多边形，请确保图纸包含完整房间布局后重试',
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
    const assetId = typeof f.assetId === 'string' ? f.assetId.trim() : ''
    if (!SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(assetId)) continue
    const placement = sanitizePlacement(f.placement, shiftX, shiftY, wallIds, openingIds, roomIds)
    if (!placement) continue
    let id = typeof f.id === 'string' && f.id.trim() ? f.id.trim().slice(0, 48) : `F_${i + 1}`
    if (acceptedItemIds.has(id)) id = `${id}_${i + 1}`
    acceptedItemIds.add(id)
    const rawSize =
      f.size && typeof f.size === 'object' && !Array.isArray(f.size)
        ? (f.size as Record<string, unknown>)
        : null
    const sizeW = rawSize ? finiteNum(rawSize.width) : null
    const sizeD = rawSize ? finiteNum(rawSize.depth) : null
    const sizeH = rawSize ? finiteNum(rawSize.height) : null
    const roomId =
      typeof f.roomId === 'string' && roomIds.has(f.roomId.trim()) ? f.roomId.trim() : undefined
    stagedFurniture.push({
      item: {
        id,
        assetId,
        ...(typeof f.label === 'string' && f.label.trim()
          ? { label: f.label.trim().slice(0, 48) }
          : {}),
        ...(roomId ? { roomId } : {}),
        placement,
        ...(sizeW || sizeD || sizeH
          ? {
              size: {
                ...(sizeW !== null && sizeW > 20 && sizeW <= 10_000
                  ? { width: Math.round(sizeW) }
                  : {}),
                ...(sizeD !== null && sizeD > 20 && sizeD <= 10_000
                  ? { depth: Math.round(sizeD) }
                  : {}),
                ...(sizeH !== null && sizeH > 10 && sizeH <= 5_000
                  ? { height: Math.round(sizeH) }
                  : {}),
              },
            }
          : {}),
      },
      dependsOn: placement.mode === 'relative_to' ? placement.targetItemId : undefined,
    })
  }
  const furniture: Twin3dFurnitureSpec[] = stagedFurniture
    .filter(
      ({ item, dependsOn }) =>
        !dependsOn || (dependsOn !== item.id && acceptedItemIds.has(dependsOn)),
    )
    .map(({ item }) => item)

  const lightingDesignMode =
    raw.lightingDesignMode === 'main_light' || raw.lightingDesignMode === 'no_main_light'
      ? raw.lightingDesignMode
      : undefined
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
    ...(lightingDesignMode ? { lightingDesignMode } : {}),
    ...(acDesignMode ? { acDesignMode } : {}),
  }

  if (hasForbiddenShellCommerceData(candidate)) {
    throw new Twin3dGenerateError('生成的 3D 壳存在非法业务字段，已中止保存', 502)
  }
  const normalized = normalizeTwin3dShell(candidate, { redactForShare: false })
  if (!normalized) {
    throw new Twin3dGenerateError('生成的 3D 空间壳未能通过几何校验，已自动退还积分', 502)
  }
  return normalized
}
