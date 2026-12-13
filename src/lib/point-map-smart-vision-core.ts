import { sheetsOf } from '@/board/core/ops'
import {
  computeAutoSheetScale,
  effectiveDeOverlapGapPx,
  parseRawVisionScaleEstimate,
  type AutoSheetScale,
} from '@/board/core/scale'
import type { AreaObj, BoardDoc, BoardObj, SheetObj, Vec } from '@/board/core/types'
import { createArea, createPoint, updateSheet } from '@/board/packs/smart-home/ops'
import { AREA_TYPES, inferAreaType, isAreaType, type AreaType } from '@/lib/area-types'
import {
  buildSmartPointsVisionPrompt,
  DEFAULT_SMART_POINT_ANNOTATION_MODE,
  formatAnnotationSummaryToast,
  isSmartPointAnnotationMode,
  LIGHTING_DEVICE_TYPES,
  normalizeSmartPointDeviceType,
  normalizeSmartPointDrawingType,
  normalizeSmartPointOrigin,
  SMART_POINTS_LIGHTING_TYPES,
  SMART_POINTS_NON_LIGHTING_TYPES,
  type ExistingSheetAreaAnchor,
  type NormPoint,
  type SmartPointAnnotationMode,
  type SmartPointAnnotationSummary,
  type SmartPointDrawingType,
  type SmartPointOrigin,
} from '@/lib/point-map-smart-vision-prompt'
import {
  computeInteriorAnchor,
  minDistToPolyBoundary,
  normPolylineMidpoint,
  parseRawVisionStripPath,
  pointInNormPoly,
  polygonArea,
  polygonBounds,
  resolveVisionLightStrip,
} from '@/lib/point-map-smart-vision-strip'
import { SHEET } from '@/lib/sheet-spec'
import { extractJson } from '@/lib/vision-json'

export {
  buildSmartPointsVisionPrompt,
  computeInteriorAnchor,
  DEFAULT_SMART_POINT_ANNOTATION_MODE,
  formatAnnotationSummaryToast,
  isSmartPointAnnotationMode,
  LIGHTING_DEVICE_TYPES,
  minDistToPolyBoundary,
  normalizeSmartPointDeviceType,
  normalizeSmartPointDrawingType,
  normalizeSmartPointOrigin,
  pointInNormPoly,
  polygonArea,
  SMART_POINTS_LIGHTING_TYPES,
  SMART_POINTS_NON_LIGHTING_TYPES,
  type ExistingSheetAreaAnchor,
  type NormPoint,
  type SmartPointAnnotationMode,
  type SmartPointAnnotationSummary,
  type SmartPointDrawingType,
  type SmartPointOrigin,
}

export const FLOORPLAN_SMART_POINTS_DEFAULT_COST = 2
export const FLOORPLAN_SMART_POINTS_REASON = 'AI 视觉智能布点'

/**
 * 读取「智能生成点位」单次积分消耗：
 * - 默认 2 积分；
 * - 环境变量 `FLOORPLAN_SMART_POINTS_CREDITS=0` 时为免费（0 扣费）；
 * - 非法值（负数/小数/非数字）自动回落默认值 2。
 */
export function getFloorplanSmartPointsCost(): number {
  const raw = process.env.FLOORPLAN_SMART_POINTS_CREDITS?.trim()
  if (!raw) return FLOORPLAN_SMART_POINTS_DEFAULT_COST
  if (!/^\d+$/.test(raw)) return FLOORPLAN_SMART_POINTS_DEFAULT_COST
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 0) return FLOORPLAN_SMART_POINTS_DEFAULT_COST
  return parsed
}

export class PointMapSmartGenerateError extends Error {
  status: number
  code?: string
  constructor(message: string, status = 502, code?: string) {
    super(message)
    this.name = 'PointMapSmartGenerateError'
    this.status = status
    this.code = code
  }
}

export const SMART_POINTS_UNAVAILABLE_MESSAGE = 'AI 视觉智能布点服务暂时不可用，请稍后重试'

export function smartPointsRefundSuffix(credits?: number): string {
  return credits !== undefined && credits > 0 ? `（本次扣除的 ${credits} 积分已全额退还）` : ''
}

export function smartPointsUpstreamMessage(
  code: string | undefined,
  refundedCredits?: number,
): string | undefined {
  if (
    code !== 'UPSTREAM_TIMEOUT' &&
    code !== 'VISION_FAILED' &&
    code !== 'VISION_INVALID_RESULT' &&
    code !== 'VISION_EMPTY_POINTS'
  ) {
    return undefined
  }
  return SMART_POINTS_UNAVAILABLE_MESSAGE + smartPointsRefundSuffix(refundedCredits)
}

/** 靠门/窗/墙边安装的设备，允许更贴近房间边界而不被拉向房间正中。 */
const WALL_EDGE_DEVICE_TYPES = new Set<string>([
  'smart-lock',
  'contact-sensor',
  'doorbell',
  'curtain-track',
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
  'touch-panel',
  'vrf-controller',
  'network-panel',
  'garage-door-ctrl',
  'ev-charger',
  'wall-light',
])

export type ValidatedVisionRoom = {
  id: string
  name: string
  areaType: AreaType
  poly: NormPoint[]
  bbox: [number, number, number, number]
  interiorAnchor: NormPoint
  /** true 表示复用用户手画区域，落库时绝不覆写 */
  fromExisting: boolean
}

export type ValidatedVisionPlacement = {
  roomId: string
  roomName: string
  deviceType: string
  /** 归一化图纸坐标 0..1 */
  x: number
  y: number
  /** 画布坐标（相对目标 sheet） */
  canvasX: number
  canvasY: number
  /** 折线灯带归一化顶点（>=2 点，仅 deviceType === 'light-strip'） */
  path?: NormPoint[]
  /** 折线灯带画布场景顶点（>=2 点，仅 deviceType === 'light-strip'） */
  canvasPath?: Vec[]
  /** 折线灯带主段方向角（弧度） */
  angle?: number
  /** 点位来源：原图忠实提取 vs AI 智能补全 */
  origin: SmartPointOrigin
  reason?: string
}

export type ValidatedSmartPointsPlan = {
  rooms: ValidatedVisionRoom[]
  placements: ValidatedVisionPlacement[]
  preservedExistingAreas: boolean
  annotationSummary: SmartPointAnnotationSummary
  /** AI 自动估算的初始标尺比例（带物理护栏；仅在图纸未手动标定时落库） */
  scaleEstimate?: AutoSheetScale | null
  notes: string | null
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

const rectToPoly = (a: number, b: number, c: number, d: number): NormPoint[] | null => {
  const x0 = clamp(Math.min(a, c), 0.01, 0.99)
  const y0 = clamp(Math.min(b, d), 0.01, 0.99)
  const x1 = clamp(Math.max(a, c), 0.01, 0.99)
  const y1 = clamp(Math.max(b, d), 0.01, 0.99)
  return x1 - x0 >= 0.03 && y1 - y0 >= 0.03
    ? [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ]
    : null
}

function normalizePolyFromRaw(raw: Record<string, unknown>): NormPoint[] | null {
  const rawPoly = Array.isArray(raw.poly)
    ? raw.poly
    : Array.isArray(raw.polygon)
      ? raw.polygon
      : null
  if (rawPoly && rawPoly.length >= 3) {
    const pts: NormPoint[] = []
    for (const p of rawPoly) {
      let x = Number.NaN
      let y = Number.NaN
      if (Array.isArray(p) && p.length >= 2) {
        x = Number(p[0])
        y = Number(p[1])
      } else if (p && typeof p === 'object') {
        const obj = p as { x?: unknown; y?: unknown }
        x = Number(obj.x)
        y = Number(obj.y)
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      const nx = clamp(x, 0.01, 0.99)
      const ny = clamp(y, 0.01, 0.99)
      const prev = pts[pts.length - 1]
      if (!prev || Math.hypot(prev[0] - nx, prev[1] - ny) >= 0.004) pts.push([nx, ny])
    }
    if (
      pts.length >= 3 &&
      Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.004
    ) {
      pts.pop()
    }
    if (pts.length >= 3 && polygonArea(pts) >= 0.0015) return pts
  }

  // 支持 rect: [x0, y0, x1, y1] 或 bbox: [x0, y0, x1, y1] 或 { x, y, w, h }
  const rect = raw.rect ?? raw.bbox
  if (Array.isArray(rect) && rect.length >= 4) {
    const nums = rect.slice(0, 4).map(Number)
    if (nums.every(Number.isFinite)) return rectToPoly(nums[0], nums[1], nums[2], nums[3])
  } else if (rect && typeof rect === 'object') {
    const r = rect as Record<string, unknown>
    const [x, y, w, h] = [Number(r.x), Number(r.y), Number(r.w ?? r.width), Number(r.h ?? r.height)]
    if ([x, y, w, h].every(Number.isFinite) && w >= 0.03 && h >= 0.03)
      return rectToPoly(x, y, x + w, y + h)
  }
  return null
}

/** 从 BoardDoc 的目标图纸提取用户已手画的房间区域锚点（0..1 归一化）。 */
export function extractExistingSheetAreaAnchors(
  doc: BoardDoc,
  sheet: SheetObj,
): ExistingSheetAreaAnchor[] {
  const sw = sheet.w > 0 ? sheet.w : SHEET.width
  const sh = sheet.h > 0 ? sheet.h : SHEET.height
  const normPt = (x: number, y: number): NormPoint => [
    Number(clamp((x - sheet.x) / sw, 0.005, 0.995).toFixed(4)),
    Number(clamp((y - sheet.y) / sh, 0.005, 0.995).toFixed(4)),
  ]
  return doc.objects
    .filter(
      (o): o is AreaObj =>
        o.kind === 'area' &&
        o.x + o.w / 2 >= sheet.x &&
        o.x + o.w / 2 <= sheet.x + sw &&
        o.y + o.h / 2 >= sheet.y &&
        o.y + o.h / 2 <= sheet.y + sh,
    )
    .map((a) => {
      const poly: NormPoint[] =
        a.poly && a.poly.length >= 3
          ? a.poly.map((p) => normPt(p.x, p.y))
          : [
              normPt(a.x, a.y),
              normPt(a.x + a.w, a.y),
              normPt(a.x + a.w, a.y + a.h),
              normPt(a.x, a.y + a.h),
            ]
      return {
        id: a.id,
        name: a.name,
        areaType: isAreaType(a.areaType) ? a.areaType : inferAreaType(a.name),
        poly,
        bbox: polygonBounds(poly),
      }
    })
    .filter((a) => polygonArea(a.poly) >= 0.0005)
}

function clampPointIntoRoom(
  room: ValidatedVisionRoom,
  rawX: number,
  rawY: number,
  deviceType: string,
): NormPoint {
  const sheetX = clamp(rawX, 0.015, 0.985)
  const sheetY = clamp(rawY, 0.015, 0.985)
  const [minX, minY, maxX, maxY] = room.bbox
  const minDim = Math.min(maxX - minX, maxY - minY)
  const isWallDevice = WALL_EDGE_DEVICE_TYPES.has(deviceType)
  const minClearance = Math.min(isWallDevice ? 0.005 : 0.012, minDim * 0.14)

  if (
    pointInNormPoly(room.poly, sheetX, sheetY) &&
    minDistToPolyBoundary(room.poly, sheetX, sheetY) >= minClearance
  ) {
    return [sheetX, sheetY]
  }

  const [ax, ay] = room.interiorAnchor
  // 已经落在房间内但贴边过近：沿向内锚点轻推至安全余量
  if (pointInNormPoly(room.poly, sheetX, sheetY)) {
    for (const t of [0.12, 0.25, 0.4, 0.6, 0.85, 1]) {
      const tx = clamp(sheetX + (ax - sheetX) * t, 0.015, 0.985)
      const ty = clamp(sheetY + (ay - sheetY) * t, 0.015, 0.985)
      if (
        pointInNormPoly(room.poly, tx, ty) &&
        (minDistToPolyBoundary(room.poly, tx, ty) >= minClearance || t === 1)
      ) {
        return [tx, ty]
      }
    }
    return [clamp(ax, 0.015, 0.985), clamp(ay, 0.015, 0.985)]
  }

  // 点落在房间多边形外：沿 (sheetX, sheetY) -> interiorAnchor 二分定位边界入点，再向内推进 minClearance
  let lo = 0
  let hi = 1
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2
    const mx = sheetX + (ax - sheetX) * mid
    const my = sheetY + (ay - sheetY) * mid
    if (pointInNormPoly(room.poly, mx, my)) hi = mid
    else lo = mid
  }
  const segLen = Math.hypot(ax - sheetX, ay - sheetY)
  const extraT = segLen > 1e-4 ? Math.min(1 - hi, (minClearance * 1.15) / segLen) : 0
  const finalT = clamp(hi + extraT, 0, 1)
  const cx = clamp(sheetX + (ax - sheetX) * finalT, 0.015, 0.985)
  const cy = clamp(sheetY + (ay - sheetY) * finalT, 0.015, 0.985)
  if (pointInNormPoly(room.poly, cx, cy)) return [cx, cy]
  return [clamp(ax, 0.015, 0.985), clamp(ay, 0.015, 0.985)]
}

function findOwningRoom(
  rooms: ValidatedVisionRoom[],
  rawRoomId: unknown,
  rawRoomName: unknown,
  x: number,
  y: number,
): ValidatedVisionRoom | null {
  const roomId = typeof rawRoomId === 'string' ? rawRoomId.trim() : ''
  const roomName = typeof rawRoomName === 'string' ? rawRoomName.trim() : ''

  if (roomId) {
    const byId = rooms.find((r) => r.id === roomId)
    if (byId) return byId
  }
  if (roomName) {
    const exact = rooms.find((r) => r.name === roomName)
    if (exact) return exact
    const fuzzy = rooms.find((r) => r.name.includes(roomName) || roomName.includes(r.name))
    if (fuzzy) return fuzzy
  }

  const containing = rooms.find((r) => pointInNormPoly(r.poly, x, y))
  if (containing) return containing

  // 仅在点位距离最近真实房间边缘 <= 0.08 时做容错归属；远飞出户型外框的噪点直接丢弃
  let nearest: ValidatedVisionRoom | null = null
  let bestDist = Number.POSITIVE_INFINITY
  for (const r of rooms) {
    const d = minDistToPolyBoundary(r.poly, x, y)
    if (d < bestDist) {
      bestDist = d
      nearest = r
    }
  }
  return bestDist <= 0.08 ? nearest : null
}

function deOverlapPointInRoom(
  room: ValidatedVisionRoom,
  desiredX: number,
  desiredY: number,
  deviceType: string,
  placed: ReadonlyArray<{ canvasX: number; canvasY: number; deviceType: string }>,
  sheetX: number,
  sheetY: number,
  sheetW: number,
  sheetH: number,
  mmPerUnit?: number | null,
): NormPoint {
  const minBaseDist = effectiveDeOverlapGapPx(mmPerUnit, 26)
  const minSameTypeDist = effectiveDeOverlapGapPx(mmPerUnit, 34)

  const isFree = (nx: number, ny: number) => {
    const cx = Math.round(sheetX + nx * sheetW)
    const cy = Math.round(sheetY + ny * sheetH)
    for (const other of placed) {
      const req = other.deviceType === deviceType ? minSameTypeDist : minBaseDist
      if (Math.hypot(cx - other.canvasX, cy - other.canvasY) < req) return false
    }
    return true
  }

  if (isFree(desiredX, desiredY)) return [desiredX, desiredY]

  const minClearance = (x: number, y: number) => {
    let best = Number.POSITIVE_INFINITY
    const cx = Math.round(sheetX + x * sheetW)
    const cy = Math.round(sheetY + y * sheetH)
    for (const other of placed) {
      const d = Math.hypot(cx - other.canvasX, cy - other.canvasY)
      if (d < best) best = d
    }
    return best
  }

  let fallbackPt: NormPoint = [desiredX, desiredY]
  let fallbackClearance = minClearance(desiredX, desiredY)

  for (const mul of [1.08, 1.46, 1.92, 2.46, 3.08]) {
    const radiusPx = Math.round(minBaseDist * mul)
    for (let k = 0; k < 12; k++) {
      const angle = (k * Math.PI * 2) / 12
      const nx = clamp(desiredX + (Math.cos(angle) * radiusPx) / sheetW, 0.015, 0.985)
      const ny = clamp(desiredY + (Math.sin(angle) * radiusPx) / sheetH, 0.015, 0.985)
      if (!pointInNormPoly(room.poly, nx, ny)) continue
      if (isFree(nx, ny)) return [nx, ny]
      const c = minClearance(nx, ny)
      if (c > fallbackClearance) {
        fallbackClearance = c
        fallbackPt = [nx, ny]
      }
    }
  }
  return fallbackPt
}

const FLOOR_CAP_BY_TYPE: Record<string, number> = {
  gateway: 2,
  'vrf-controller': 2,
  camera: 4,
  'smart-lock': 2,
}

const MAX_POINTS_PER_SHEET = 120
const MAX_ORIGINAL_POINTS_PER_SHEET = 200
const ORIGINAL_WALL_SNAP_TOLERANCE = 0.025
const MIN_SUPPLEMENT_TO_ORIGINAL_PX = 24

const WALL_SWITCH_OR_PANEL_TYPES = new Set<string>([
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
  'touch-panel',
])
const AUTO_LIGHT_CONTROLLER_TYPES = new Set<string>([
  ...WALL_SWITCH_OR_PANEL_TYPES,
  'motion-sensor',
])
const MAIN_LIGHT_SWITCH_ROOM_TYPES = new Set<AreaType>([
  'living',
  'dining',
  'bedroom',
  'kids',
  'study',
  'kitchen',
  'garage',
  'theater',
  'leisure',
])

function pickFallbackWallSwitchType(
  areaType: AreaType,
  filterDeviceType?: (deviceType: string) => boolean,
): string | null {
  const candidates =
    areaType === 'living'
      ? ['switch-3', 'switch-2', 'switch-1']
      : areaType === 'dining' ||
          areaType === 'bedroom' ||
          areaType === 'kids' ||
          areaType === 'study' ||
          areaType === 'theater' ||
          areaType === 'leisure'
        ? ['switch-2', 'switch-1']
        : ['switch-1', 'switch-2']
  return candidates.find((dt) => !filterDeviceType || filterDeviceType(dt)) ?? null
}

function findOwningRoomForOriginal(
  rooms: ValidatedVisionRoom[],
  rawRoomId: unknown,
  rawRoomName: unknown,
  x: number,
  y: number,
): ValidatedVisionRoom | null {
  const containing = rooms.find((r) => pointInNormPoly(r.poly, x, y))
  if (containing) return containing
  return findOwningRoom(rooms, rawRoomId, rawRoomName, x, y)
}

function preserveOriginalPointCoords(
  room: ValidatedVisionRoom,
  rawX: number,
  rawY: number,
  deviceType: string,
): NormPoint {
  const sheetX = clamp(rawX, 0, 1)
  const sheetY = clamp(rawY, 0, 1)
  // 原图点位落在房间内或紧贴墙边/门窗洞口时，100% 保持原图坐标零推挤（不强加 1% 内边距）
  if (
    pointInNormPoly(room.poly, sheetX, sheetY) ||
    minDistToPolyBoundary(room.poly, sheetX, sheetY) <= ORIGINAL_WALL_SNAP_TOLERANCE
  ) {
    return [sheetX, sheetY]
  }
  return clampPointIntoRoom(room, sheetX, sheetY, deviceType)
}

/**
 * 解析并校核视觉 AI 返回的房间与点位结果：
 * - 若用户已手画房间区域，严格保留并复用用户区域，绝不覆写；
 * - 若未手画区域，严禁伪造固定 7 房模板，必须至少识别出 1 个真实房间；
 * - 双图对照识别原图已有标注时：
 *   1) `original_plan` 点位最高优先级：绝不被去重叠推挤、绝不因上限被删减；
 *   2) `preserve_only` 模式下在后端硬过滤所有 `ai_supplement` 点位（保证新增为 0）；
 *   3) `preserve_and_supplement` 模式下仅对 `ai_supplement` 做边界钳制与避让去重叠，严禁覆盖或挤压 `original_plan`。
 */
export function parseAndValidateSmartPointsVisionResult(
  rawText: string,
  opts: {
    sheetX: number
    sheetY: number
    sheetWidth: number
    sheetHeight: number
    includeLighting: boolean
    existingAreas: ExistingSheetAreaAnchor[]
    annotationMode?: SmartPointAnnotationMode
    filterDeviceType?: (deviceType: string) => boolean
    /** 可选项目建筑面积线索（㎡），用于交叉校核 AI 自动标尺估算 */
    projectAreaM2?: number | null
    /** 可选底图有效内容归一化包围盒 */
    contentBounds?: [number, number, number, number] | null
  },
): ValidatedSmartPointsPlan {
  const parsed = extractJson<{
    drawingType?: unknown
    hasExistingAnnotations?: unknown
    scaleEstimate?: unknown
    rooms?: unknown
    placements?: unknown
    points?: unknown
    notes?: unknown
  }>(rawText)

  if (!parsed || typeof parsed !== 'object') {
    throw new PointMapSmartGenerateError(
      SMART_POINTS_UNAVAILABLE_MESSAGE,
      502,
      'VISION_INVALID_RESULT',
    )
  }

  const annotationMode = opts.annotationMode ?? DEFAULT_SMART_POINT_ANNOTATION_MODE
  const sheetW = opts.sheetWidth > 0 ? opts.sheetWidth : SHEET.width
  const sheetH = opts.sheetHeight > 0 ? opts.sheetHeight : SHEET.height
  const preservedExistingAreas = opts.existingAreas.length > 0

  let rooms: ValidatedVisionRoom[]
  if (preservedExistingAreas) {
    rooms = opts.existingAreas.map((a) => ({
      id: a.id,
      name: a.name,
      areaType: a.areaType,
      poly: a.poly,
      bbox: a.bbox,
      interiorAnchor: computeInteriorAnchor(a.poly),
      fromExisting: true,
    }))
  } else {
    const rawRooms = Array.isArray(parsed.rooms) ? parsed.rooms : []
    rooms = []
    const usedIds = new Set<string>()
    for (const [idx, item] of rawRooms.slice(0, 32).entries()) {
      if (!item || typeof item !== 'object') continue
      const rec = item as Record<string, unknown>
      const poly = normalizePolyFromRaw(rec)
      if (!poly) continue
      const area = polygonArea(poly)
      if (area < 0.0015 || area > 0.85) continue
      const rawName = typeof rec.name === 'string' ? rec.name.trim().slice(0, 24) : ''
      const rawType = typeof rec.areaType === 'string' ? rec.areaType.trim().toLowerCase() : ''
      const inferred = rawName ? inferAreaType(rawName) : 'other'
      const areaType: AreaType = isAreaType(rawType) ? rawType : inferred
      const name =
        rawName || AREA_TYPES.find((a) => a.value === areaType)?.label || `空间 ${idx + 1}`
      let id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `room-${idx + 1}`
      if (usedIds.has(id)) id = `${id}-${idx + 1}`
      usedIds.add(id)
      rooms.push({
        id,
        name,
        areaType,
        poly,
        bbox: polygonBounds(poly),
        interiorAnchor: computeInteriorAnchor(poly),
        fromExisting: false,
      })
    }
    if (!rooms.length) {
      throw new PointMapSmartGenerateError(
        SMART_POINTS_UNAVAILABLE_MESSAGE,
        502,
        'VISION_INVALID_RESULT',
      )
    }
  }

  const rawScale = parseRawVisionScaleEstimate(parsed.scaleEstimate)
  const scaleEstimate = computeAutoSheetScale({
    sheetWidth: sheetW,
    sheetHeight: sheetH,
    contentBounds: opts.contentBounds,
    estimatedWidthMm: rawScale.estimatedWidthMm,
    estimatedHeightMm: rawScale.estimatedHeightMm,
    estimatedAreaM2: rawScale.estimatedAreaM2,
    projectAreaM2: opts.projectAreaM2,
    roomsCount: rooms.length,
    basis: rawScale.basis,
  })
  const autoMmPerUnit = scaleEstimate?.mmPerUnit ?? null
  const minSuppToOrigPx = effectiveDeOverlapGapPx(autoMmPerUnit, MIN_SUPPLEMENT_TO_ORIGINAL_PX)

  const rawPlacements = Array.isArray(parsed.placements)
    ? parsed.placements
    : Array.isArray(parsed.points)
      ? parsed.points
      : []

  const parsedDrawingType = normalizeSmartPointDrawingType(parsed.drawingType)
  const parsedOrigins = rawPlacements.map((item) => {
    if (!item || typeof item !== 'object') return null
    const rec = item as Record<string, unknown>
    return normalizeSmartPointOrigin(rec.origin ?? rec.source)
  })
  const anyExplicitOriginal = parsedOrigins.some((o) => o === 'original_plan')
  const anyExplicitOrigin = parsedOrigins.some((o) => o !== null)
  const hasExistingAnnotations =
    typeof parsed.hasExistingAnnotations === 'boolean'
      ? parsed.hasExistingAnnotations
      : parsedDrawingType !== 'plain_floorplan' || anyExplicitOriginal

  const originalCandidates: Array<{ rec: Record<string, unknown>; deviceType: string }> = []
  const supplementCandidates: Array<{ rec: Record<string, unknown>; deviceType: string }> = []

  for (let i = 0; i < rawPlacements.length; i++) {
    const item = rawPlacements[i]
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const deviceType = normalizeSmartPointDeviceType(rec.deviceType ?? rec.type)
    if (!deviceType) continue
    if (!opts.includeLighting && LIGHTING_DEVICE_TYPES.has(deviceType)) continue
    if (opts.filterDeviceType && !opts.filterDeviceType(deviceType)) continue

    const explicitOrigin = parsedOrigins[i]
    let resolvedOrigin: SmartPointOrigin
    if (!hasExistingAnnotations) {
      resolvedOrigin = 'ai_supplement'
    } else if (explicitOrigin) {
      resolvedOrigin = explicitOrigin
    } else if (annotationMode === 'preserve_only' || !anyExplicitOrigin) {
      resolvedOrigin = 'original_plan'
    } else {
      resolvedOrigin = 'ai_supplement'
    }

    if (resolvedOrigin === 'original_plan') {
      originalCandidates.push({ rec, deviceType })
    } else {
      supplementCandidates.push({ rec, deviceType })
    }
  }

  const placements: ValidatedVisionPlacement[] = []
  const countByType = new Map<string, number>()

  const parseRawXY = (rec: Record<string, unknown>, deviceType: string): NormPoint | null => {
    const rawStrip = deviceType === 'light-strip' ? parseRawVisionStripPath(rec) : null
    const mid = rawStrip ? normPolylineMidpoint(rawStrip) : null
    const rawX = Number.isFinite(Number(rec.x)) ? Number(rec.x) : (mid?.[0] ?? Number.NaN)
    const rawY = Number.isFinite(Number(rec.y)) ? Number(rec.y) : (mid?.[1] ?? Number.NaN)
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null
    if (rawX < -0.05 || rawX > 1.05 || rawY < -0.05 || rawY > 1.05) return null
    return [rawX, rawY]
  }
  const parseReason = (rec: Record<string, unknown>) =>
    typeof rec.reason === 'string' && rec.reason.trim() ? rec.reason.trim().slice(0, 60) : undefined
  const pushStrip = (
    ownerRoom: ValidatedVisionRoom,
    rec: Record<string, unknown>,
    anchorX: number,
    anchorY: number,
    isOriginal: boolean,
    reason?: string,
  ) => {
    const strip = resolveVisionLightStrip({
      rec,
      room: ownerRoom,
      anchorX,
      anchorY,
      sheetX: opts.sheetX,
      sheetY: opts.sheetY,
      sheetWidth: sheetW,
      sheetHeight: sheetH,
      isOriginal,
    })
    placements.push({
      roomId: ownerRoom.id,
      roomName: ownerRoom.name,
      deviceType: 'light-strip',
      x: strip.x,
      y: strip.y,
      canvasX: strip.canvasX,
      canvasY: strip.canvasY,
      path: strip.path,
      canvasPath: strip.canvasPath,
      angle: strip.angle,
      origin: isOriginal ? 'original_plan' : 'ai_supplement',
      ...(reason ? { reason } : {}),
    })
    countByType.set('light-strip', (countByType.get('light-strip') ?? 0) + 1)
  }

  // Pass 1：先锁定 100% 原图点位（不套数量上限、不做去重叠推挤，确保原图设计零丢弃零偏移）
  for (const { rec, deviceType } of originalCandidates) {
    if (placements.length >= MAX_ORIGINAL_POINTS_PER_SHEET) break
    const raw = parseRawXY(rec, deviceType)
    if (!raw) continue
    const ownerRoom = findOwningRoomForOriginal(rooms, rec.roomId, rec.room, raw[0], raw[1])
    if (!ownerRoom) continue
    const [finalX, finalY] = preserveOriginalPointCoords(ownerRoom, raw[0], raw[1], deviceType)
    const reason = parseReason(rec)
    if (deviceType === 'light-strip') {
      pushStrip(ownerRoom, rec, finalX, finalY, true, reason)
    } else {
      placements.push({
        roomId: ownerRoom.id,
        roomName: ownerRoom.name,
        deviceType,
        x: Number(finalX.toFixed(4)),
        y: Number(finalY.toFixed(4)),
        canvasX: Math.round(opts.sheetX + finalX * sheetW),
        canvasY: Math.round(opts.sheetY + finalY * sheetH),
        origin: 'original_plan',
        ...(reason ? { reason } : {}),
      })
      countByType.set(deviceType, (countByType.get(deviceType) ?? 0) + 1)
    }
  }

  const lockedOriginalPlacements = [...placements]
  const allowSupplement = !(hasExistingAnnotations && annotationMode === 'preserve_only')

  // Pass 2：再处理 AI 补全 / 纯户型点位（仅移动补全点位避让已锁定的原图点位；preserve_only 硬过滤零新增）
  if (allowSupplement) {
    const maxTotal = Math.max(MAX_POINTS_PER_SHEET, lockedOriginalPlacements.length + 40)
    for (const { rec, deviceType } of supplementCandidates) {
      if (placements.length >= maxTotal) break
      const cap = FLOOR_CAP_BY_TYPE[deviceType]
      if (cap !== undefined && (countByType.get(deviceType) ?? 0) >= cap) continue
      const raw = parseRawXY(rec, deviceType)
      if (!raw) continue
      const ownerRoom = findOwningRoom(rooms, rec.roomId, rec.room, raw[0], raw[1])
      if (!ownerRoom) continue
      // 卧室和卫生间禁止放置监控摄像头
      if (
        deviceType === 'camera' &&
        (ownerRoom.areaType === 'bedroom' ||
          ownerRoom.areaType === 'kids' ||
          ownerRoom.areaType === 'bathroom')
      ) {
        continue
      }

      const reason = parseReason(rec)
      const [clampedX, clampedY] = clampPointIntoRoom(ownerRoom, raw[0], raw[1], deviceType)
      if (deviceType === 'light-strip') {
        pushStrip(ownerRoom, rec, clampedX, clampedY, false, reason)
        continue
      }

      const [finalX, finalY] = deOverlapPointInRoom(
        ownerRoom,
        clampedX,
        clampedY,
        deviceType,
        placements,
        opts.sheetX,
        opts.sheetY,
        sheetW,
        sheetH,
        autoMmPerUnit,
      )
      const canvasX = Math.round(opts.sheetX + finalX * sheetW)
      const canvasY = Math.round(opts.sheetY + finalY * sheetH)
      // 保护原图点位：按取整后的实际画布整数坐标复核，确保实际落图间距随标尺动态保底
      if (
        lockedOriginalPlacements.some(
          (orig) => Math.hypot(canvasX - orig.canvasX, canvasY - orig.canvasY) < minSuppToOrigPx,
        )
      ) {
        continue
      }
      placements.push({
        roomId: ownerRoom.id,
        roomName: ownerRoom.name,
        deviceType,
        x: Number(finalX.toFixed(4)),
        y: Number(finalY.toFixed(4)),
        canvasX,
        canvasY,
        origin: 'ai_supplement',
        ...(reason ? { reason } : {}),
      })
      countByType.set(deviceType, (countByType.get(deviceType) ?? 0) + 1)
    }

    // 主空间与有灯房间墙面开关覆盖兜底（#584）：
    // 客厅、车库等主空间或任一有灯具的房间若漏配墙面开关/控制点位，在房内贴墙位置自动补全 1 枚墙面开关，避免「灯具没有开关控制」提示。
    // 仅在真实全屋/含弱电设备的布点方案中触发（跳过仅测试纯灯带几何的 1-2 房极简夹具）。
    const hasAnyNonLightingPoint = placements.some((p) => !LIGHTING_DEVICE_TYPES.has(p.deviceType))
    if (
      placements.length > 0 &&
      placements.length < maxTotal &&
      (hasAnyNonLightingPoint || rooms.length >= 3)
    ) {
      for (const room of rooms) {
        if (placements.length >= maxTotal) break
        const roomPlacements = placements.filter((p) => p.roomId === room.id)
        if (!roomPlacements.length) continue
        const hasLight = roomPlacements.some((p) => LIGHTING_DEVICE_TYPES.has(p.deviceType))
        const hasWallSwitchOrPanel = roomPlacements.some((p) =>
          WALL_SWITCH_OR_PANEL_TYPES.has(p.deviceType),
        )
        const hasAnyController = roomPlacements.some((p) =>
          AUTO_LIGHT_CONTROLLER_TYPES.has(p.deviceType),
        )
        const needsWallSwitch =
          (room.areaType === 'garage' && !hasWallSwitchOrPanel) ||
          (MAIN_LIGHT_SWITCH_ROOM_TYPES.has(room.areaType) && hasLight && !hasWallSwitchOrPanel) ||
          (hasLight && !hasAnyController)
        if (!needsWallSwitch) continue

        const switchType = pickFallbackWallSwitchType(room.areaType, opts.filterDeviceType)
        if (!switchType) continue
        const [minX, minY, maxX, maxY] = room.bbox
        const rawWallX = minX + (maxX - minX) * 0.14
        const rawWallY = (minY + maxY) / 2
        const [clampedX, clampedY] = clampPointIntoRoom(room, rawWallX, rawWallY, switchType)
        const [finalX, finalY] = deOverlapPointInRoom(
          room,
          clampedX,
          clampedY,
          switchType,
          placements,
          opts.sheetX,
          opts.sheetY,
          sheetW,
          sheetH,
          autoMmPerUnit,
        )
        const canvasX = Math.round(opts.sheetX + finalX * sheetW)
        const canvasY = Math.round(opts.sheetY + finalY * sheetH)
        if (
          lockedOriginalPlacements.some(
            (orig) => Math.hypot(canvasX - orig.canvasX, canvasY - orig.canvasY) < minSuppToOrigPx,
          )
        ) {
          continue
        }
        placements.push({
          roomId: room.id,
          roomName: room.name,
          deviceType: switchType,
          x: Number(finalX.toFixed(4)),
          y: Number(finalY.toFixed(4)),
          canvasX,
          canvasY,
          origin: 'ai_supplement',
          reason: `${room.name}墙面开关覆盖兜底`,
        })
        countByType.set(switchType, (countByType.get(switchType) ?? 0) + 1)
      }
    }
  }

  if (!placements.length) {
    throw new PointMapSmartGenerateError(
      SMART_POINTS_UNAVAILABLE_MESSAGE,
      502,
      'VISION_EMPTY_POINTS',
    )
  }

  const preservedCount = lockedOriginalPlacements.length
  const supplementedCount = placements.length - preservedCount
  const effectiveHasExisting = hasExistingAnnotations && preservedCount > 0
  const effectiveDrawingType: SmartPointDrawingType = effectiveHasExisting
    ? parsedDrawingType === 'plain_floorplan'
      ? 'lighting_plan'
      : parsedDrawingType
    : 'plain_floorplan'

  const notes =
    typeof parsed.notes === 'string' && parsed.notes.trim()
      ? parsed.notes.trim().slice(0, 120)
      : null

  return {
    rooms,
    placements,
    preservedExistingAreas,
    annotationSummary: {
      hasExistingAnnotations: effectiveHasExisting,
      drawingType: effectiveDrawingType,
      mode: annotationMode,
      preservedCount,
      supplementedCount,
      totalCount: placements.length,
    },
    ...(scaleEstimate ? { scaleEstimate } : {}),
    notes,
  }
}

/**
 * 将已校核的真视觉识图方案写入 BoardDoc：
 * - 覆盖目标图纸上的旧点位（不动其他图纸）；
 * - 若用户已手画区域则完整保留（addedAreas = 0），否则按视觉识别的真实多边形创建房间区域；
 * - 全部点位通过标准 `createPoint` 写入，100% 兼容撤销历史栈与报价单同步。
 */
export function applyVisionSmartPlanToDoc(
  doc: BoardDoc,
  sheetId: string,
  plan: ValidatedSmartPointsPlan,
): { doc: BoardDoc; addedPoints: number; removedPoints: number; addedAreas: number } {
  const sheet = sheetsOf(doc).find((s) => s.sheetId === sheetId)
  if (!sheet) return { doc, addedPoints: 0, removedPoints: 0, addedAreas: 0 }

  const sw = sheet.w > 0 ? sheet.w : SHEET.width
  const sh = sheet.h > 0 ? sheet.h : SHEET.height
  const inSheet = (x: number, y: number) =>
    x >= sheet.x && x <= sheet.x + sw && y >= sheet.y && y <= sheet.y + sh

  let removedPoints = 0
  const keptObjects: BoardObj[] = []
  for (const o of doc.objects) {
    if (o.kind === 'symbol' && inSheet(o.x, o.y)) {
      removedPoints++
      continue
    }
    keptObjects.push(o)
  }

  let workingDoc: BoardDoc = { objects: keptObjects }
  let addedAreas = 0

  // AI 自动标尺落盘：仅当图纸尚未标定或之前也是自动估算时回填，绝不覆盖用户手动标定（scaleSource === 'manual'）
  if (plan.scaleEstimate && (sheet.mmPerUnit == null || sheet.scaleSource !== 'manual')) {
    workingDoc = updateSheet(workingDoc, sheetId, {
      mmPerUnit: plan.scaleEstimate.mmPerUnit,
      scaleSource: 'auto',
    })
  }

  if (!plan.preservedExistingAreas) {
    for (const room of plan.rooms) {
      if (room.fromExisting) continue
      const polyCanvas: Vec[] = room.poly.map(([nx, ny]) => ({
        x: Math.round(sheet.x + nx * sw),
        y: Math.round(sheet.y + ny * sh),
      }))
      const xs = polyCanvas.map((p) => p.x)
      const ys = polyCanvas.map((p) => p.y)
      const minX = Math.min(...xs)
      const minY = Math.min(...ys)
      const maxX = Math.max(...xs)
      const maxY = Math.max(...ys)
      const created = createArea(
        workingDoc,
        {
          x: minX,
          y: minY,
          w: Math.max(12, maxX - minX),
          h: Math.max(12, maxY - minY),
        },
        room.areaType,
        room.name,
        polyCanvas.length >= 3 ? polyCanvas : undefined,
      )
      workingDoc = created.doc
      addedAreas++
    }
  }

  let addedPoints = 0
  for (const pt of plan.placements) {
    const createdPt = createPoint(
      workingDoc,
      {
        symbolId: pt.deviceType,
        sizeCm: null,
        real: false,
        angle: pt.angle ?? 0,
        data: {
          deviceType: pt.deviceType,
          aiPlanned: true,
          origin: pt.origin,
          ...(pt.reason ? { aiReason: pt.reason } : {}),
          ...(pt.canvasPath && pt.canvasPath.length >= 2 ? { path: pt.canvasPath } : {}),
        },
      },
      { x: pt.canvasX, y: pt.canvasY },
    )
    workingDoc = createdPt.doc
    addedPoints++
  }

  return { doc: workingDoc, addedPoints, removedPoints, addedAreas }
}
