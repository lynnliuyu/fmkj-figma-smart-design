import {
  computePhysicalScaleCorrection,
  type PhysicalRoomMeasure,
  type ScaleSource,
} from '@/board/core/scale'
import { clampParsedFurnitureSize } from '@/lib/twin3d-furniture-fit'
import { pointInTwin3dPolygon } from '@/lib/twin3d-furnishing-fallback'
import type {
  Twin3dBackdrop2d,
  Twin3dFurnitureSpec,
  Twin3dOpeningSpec,
  Twin3dPlacementSpec,
  Twin3dRoomSpec,
  Twin3dShell,
  Twin3dVec2Mm,
  Twin3dWallSpec,
} from '@/lib/twin3d-types'

const MAX_SCALED_SPAN_MM = 78_000

function polygonAreaMm2(polygon: readonly Twin3dVec2Mm[]): number {
  if (polygon.length < 3) return 0
  let sum = 0
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i]!
    const [x2, y2] = polygon[(i + 1) % polygon.length]!
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum) / 2
}

function polygonSpan(polygon: readonly Twin3dVec2Mm[]): { widthMm: number; heightMm: number } {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of polygon) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  if (!Number.isFinite(minX)) return { widthMm: 0, heightMm: 0 }
  return { widthMm: Math.max(0, maxX - minX), heightMm: Math.max(0, maxY - minY) }
}

function scalePlacement(placement: Twin3dPlacementSpec, k: number): Twin3dPlacementSpec {
  if (placement.mode === 'world') {
    return {
      ...placement,
      position: [Math.round(placement.position[0] * k), Math.round(placement.position[1] * k)],
    }
  }
  if (placement.mode === 'wall_attach') {
    return {
      ...placement,
      ...(placement.offsetAlongWall !== undefined
        ? { offsetAlongWall: Math.round(placement.offsetAlongWall * k) }
        : {}),
    }
  }
  if (placement.mode === 'corner_attach') {
    return {
      ...placement,
      ...(placement.offsetAlongPrimary !== undefined
        ? { offsetAlongPrimary: Math.round(placement.offsetAlongPrimary * k) }
        : {}),
      ...(placement.offsetFromSecondary !== undefined
        ? { offsetFromSecondary: Math.round(placement.offsetFromSecondary * k) }
        : {}),
    }
  }
  if (placement.mode === 'relative_to') {
    return {
      ...placement,
      ...(placement.gap !== undefined ? { gap: Math.round(placement.gap * k) } : {}),
      ...(placement.lateralOffset !== undefined
        ? { lateralOffset: Math.round(placement.lateralOffset * k) }
        : {}),
    }
  }
  return placement
}

function geometrySpanMm(
  walls: readonly Twin3dWallSpec[],
  rooms: readonly Twin3dRoomSpec[],
): { spanX: number; spanY: number } {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  const include = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  for (const w of walls) {
    include(w.start[0], w.start[1])
    include(w.end[0], w.end[1])
  }
  for (const r of rooms) {
    for (const [x, y] of r.polygon) include(x, y)
  }
  if (!Number.isFinite(minX)) return { spanX: 1, spanY: 1 }
  return { spanX: Math.max(1, maxX - minX), spanY: Math.max(1, maxY - minY) }
}

/**
 * 3D 识图与历史已存 3D 壳体服务端物理常识尺度兜底自检（仅对非手动标定生效，100% 尊重 `scaleSource === 'manual'`）：
 * 当 3D 识别或历史落盘的房间/车库/门洞出现明显缩水（如 15 房双车库独栋被压成 56㎡、公卫 0.4㎡、12 房独栋 66㎡）时，
 * 按物理锚点稳健中位数等比放大墙体、门窗、房间、家具与 `backdrop2d.wallBoundsMm`，同时锁定 `wallBoundsPx`
 * 保持 2D 点位图与 3D 空间像素坐标 100% 精确重合；二次调用严格幂等（`multiplier === 1, adjusted === false`）。
 */
export function calibrateTwin3dGeometryByPhysicalAnchors<
  TBackdrop extends Twin3dBackdrop2d | undefined = Twin3dBackdrop2d,
>(input: {
  walls: Twin3dWallSpec[]
  openings: Twin3dOpeningSpec[]
  rooms: Twin3dRoomSpec[]
  furniture: Twin3dFurnitureSpec[]
  backdrop2d: TBackdrop
  scaleSource?: ScaleSource | null
}): {
  walls: Twin3dWallSpec[]
  openings: Twin3dOpeningSpec[]
  rooms: Twin3dRoomSpec[]
  furniture: Twin3dFurnitureSpec[]
  backdrop2d: TBackdrop
  multiplier: number
  adjusted: boolean
} {
  if (input.scaleSource === 'manual' || input.rooms.length === 0) {
    return { ...input, multiplier: 1, adjusted: false }
  }

  const carCountByRoom = new Map<string, number>()
  let hasDoubleGarageAsset = false
  for (const item of input.furniture) {
    if (item.assetId === 'garage_door_double') hasDoubleGarageAsset = true
    if (item.assetId !== 'car_sedan') continue
    let rid = item.roomId
    if (!rid && item.placement.mode === 'world') {
      const [px, py] = item.placement.position
      rid = input.rooms.find((r) => pointInTwin3dPolygon(px, py, r.polygon))?.id
    }
    if (rid) carCountByRoom.set(rid, (carCountByRoom.get(rid) ?? 0) + 1)
  }

  const roomMeasures: PhysicalRoomMeasure[] = input.rooms.map((room) => {
    const { widthMm, heightMm } = polygonSpan(room.polygon)
    const cars = carCountByRoom.get(room.id) ?? 0
    return {
      name: room.name,
      areaType: room.type,
      widthMm,
      heightMm,
      areaMm2: polygonAreaMm2(room.polygon),
      carCount: room.type === 'garage' && hasDoubleGarageAsset ? Math.max(2, cars) : cars,
    }
  })

  const interiorDoorWidthsMm: number[] = []
  const doubleGarageDoorWidthsMm: number[] = []
  const hasDoubleGarage = roomMeasures.some(
    (r) =>
      r.areaType === 'garage' &&
      ((r.carCount ?? 0) >= 2 ||
        /双车|两车|2车|double|two[- ]?car/i.test(r.name ?? '') ||
        (Math.min(r.widthMm, r.heightMm) / Math.max(1, Math.max(r.widthMm, r.heightMm)) >= 0.62 &&
          roomMeasures.length >= 8)),
  )

  for (const op of input.openings) {
    if (!op.width || op.width <= 0) continue
    if (op.type === 'interior_door' && op.width <= 1300) {
      interiorDoorWidthsMm.push(op.width)
    } else if (op.type === 'garage_door' && hasDoubleGarage) {
      doubleGarageDoorWidthsMm.push(op.width)
    }
  }

  const correction = computePhysicalScaleCorrection({
    rooms: roomMeasures,
    interiorDoorWidthsMm,
    doubleGarageDoorWidthsMm,
  })
  if (!correction.triggered || correction.multiplier <= 1.02) {
    return { ...input, multiplier: 1, adjusted: false }
  }

  const wb = input.backdrop2d?.wallBoundsMm
  const fallbackSpan = wb ? null : geometrySpanMm(input.walls, input.rooms)
  const curSpanX = wb ? Math.max(1, wb.maxX - wb.minX) : fallbackSpan!.spanX
  const curSpanY = wb ? Math.max(1, wb.maxY - wb.minY) : fallbackSpan!.spanY
  const maxSafeMult = Math.min(MAX_SCALED_SPAN_MM / curSpanX, MAX_SCALED_SPAN_MM / curSpanY)
  const k = Math.min(correction.multiplier, maxSafeMult)
  if (!Number.isFinite(k) || k <= 1.02) {
    return { ...input, multiplier: 1, adjusted: false }
  }

  const walls: Twin3dWallSpec[] = input.walls.map((w) => ({
    ...w,
    start: [Math.round(w.start[0] * k), Math.round(w.start[1] * k)],
    end: [Math.round(w.end[0] * k), Math.round(w.end[1] * k)],
  }))
  const wallLenById = new Map(
    walls.map((w) => [w.id, Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1])]),
  )

  const openings: Twin3dOpeningSpec[] = input.openings.map((op) => {
    const wallLen = wallLenById.get(op.wallId) ?? Number.POSITIVE_INFINITY
    const offsetAlongWall = Math.max(
      0,
      Math.min(Math.round(wallLen), Math.round(op.offsetAlongWall * k)),
    )
    const width =
      op.width !== undefined
        ? Math.max(120, Math.min(Math.round(wallLen), Math.round(op.width * k)))
        : undefined
    return {
      ...op,
      offsetAlongWall,
      ...(width !== undefined ? { width } : {}),
    }
  })

  const rooms: Twin3dRoomSpec[] = input.rooms.map((room) => ({
    ...room,
    polygon: room.polygon.map(([px, py]) => [Math.round(px * k), Math.round(py * k)]),
  }))

  const furniture: Twin3dFurnitureSpec[] = input.furniture.map((item) => {
    const scaledSize = item.size
      ? clampParsedFurnitureSize(item.assetId, {
          ...(item.size.width !== undefined ? { width: Math.round(item.size.width * k) } : {}),
          ...(item.size.depth !== undefined ? { depth: Math.round(item.size.depth * k) } : {}),
          ...(item.size.height !== undefined ? { height: item.size.height } : {}),
        })
      : undefined
    return {
      ...item,
      placement: scalePlacement(item.placement, k),
      ...(scaledSize ? { size: scaledSize } : {}),
    }
  })

  const backdrop2d = (
    input.backdrop2d && wb
      ? {
          ...input.backdrop2d,
          wallBoundsMm: {
            minX: Math.round(wb.minX * k),
            maxX: Math.round(wb.maxX * k),
            minY: Math.round(wb.minY * k),
            maxY: Math.round(wb.maxY * k),
          },
        }
      : input.backdrop2d
  ) as TBackdrop

  return {
    walls,
    openings,
    rooms,
    furniture,
    backdrop2d,
    multiplier: Math.round(k * 1000) / 1000,
    adjusted: true,
  }
}

/**
 * 读取/下发已存 `Twin3dShell` 时的幂等物理尺度兜底纠偏：
 * - `scaleSource === 'manual'` 或无房间数据时严格保持原样；
 * - 历史缩水项目按物理锚点等比纠偏，保留 `backdrop2d.wallBoundsPx` 与所有壳体元数据不变，二次调用严格幂等。
 */
export function calibrateTwin3dShellOnRead(
  shell: Twin3dShell,
  opts?: { scaleSource?: ScaleSource | null },
): { shell: Twin3dShell; multiplier: number; adjusted: boolean } {
  if (opts?.scaleSource === 'manual' || !shell.rooms?.length) {
    return { shell, multiplier: 1, adjusted: false }
  }
  const calibrated = calibrateTwin3dGeometryByPhysicalAnchors({
    walls: shell.walls,
    openings: shell.openings,
    rooms: shell.rooms,
    furniture: shell.furniture ?? [],
    backdrop2d: shell.backdrop2d,
    scaleSource: opts?.scaleSource ?? null,
  })
  if (!calibrated.adjusted) {
    return { shell, multiplier: 1, adjusted: false }
  }
  return {
    shell: {
      ...shell,
      walls: calibrated.walls,
      openings: calibrated.openings,
      rooms: calibrated.rooms,
      ...(shell.furniture !== undefined ? { furniture: calibrated.furniture } : {}),
      ...(calibrated.backdrop2d ? { backdrop2d: calibrated.backdrop2d } : {}),
    },
    multiplier: calibrated.multiplier,
    adjusted: true,
  }
}
