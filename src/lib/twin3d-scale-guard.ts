import {
  AUTO_SCALE_BOUNDS,
  computePhysicalScaleCorrection,
  orientPlanDimensions,
  parsePlanDimensionsHint,
  type PhysicalRoomMeasure,
  type PlanDimensionsHint,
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
const MIN_SCALED_SPAN_MM = 2_400

/** 从已标定的 3D 壳体 `backdrop2d` 反推 2D 图纸的 `mmPerUnit`，供 2D 点位图与灯带米数共用统一比例尺。 */
export function deriveSheetMmPerUnitFromTwin3dShell(
  shell: Pick<Twin3dShell, 'backdrop2d'>,
  sheetWidth: number,
  sheetHeight: number,
): number | null {
  const bd = shell.backdrop2d
  if (!bd?.wallBoundsPx || !bd.wallBoundsMm) return null
  if (!(sheetWidth > 0) || !(sheetHeight > 0) || !(bd.sourceWidth > 0) || !(bd.sourceHeight > 0)) {
    return null
  }
  const pxW = bd.wallBoundsPx.east - bd.wallBoundsPx.west
  const pxH = bd.wallBoundsPx.south - bd.wallBoundsPx.north
  const mmW = bd.wallBoundsMm.maxX - bd.wallBoundsMm.minX
  const mmH = bd.wallBoundsMm.maxY - bd.wallBoundsMm.minY
  if (!(pxW >= 20) || !(pxH >= 20) || !(mmW >= 1500) || !(mmH >= 1500)) return null

  const unitsW = (pxW / bd.sourceWidth) * sheetWidth
  const unitsH = (pxH / bd.sourceHeight) * sheetHeight
  if (!(unitsW > 10) || !(unitsH > 10)) return null

  const mmPerUnitX = mmW / unitsW
  const mmPerUnitY = mmH / unitsH
  const ratio = mmPerUnitX / Math.max(1e-6, mmPerUnitY)
  const raw =
    ratio >= 0.65 && ratio <= 1.55
      ? Math.sqrt(mmPerUnitX * mmPerUnitY)
      : unitsH >= unitsW
        ? mmPerUnitY
        : mmPerUnitX
  if (!Number.isFinite(raw) || raw <= 0) return null
  const clamped = Math.max(
    AUTO_SCALE_BOUNDS.minMmPerUnit,
    Math.min(AUTO_SCALE_BOUNDS.maxMmPerUnit, raw),
  )
  return Math.round(clamped * 100) / 100
}

/** 提取固定人体尺度家具的超规收缩比（仅当家具尺寸异常接近/超过人类标准上限时给出 `< 1` 比例佐证）。 */
function collectOversizedFurnitureRatios(furniture: readonly Twin3dFurnitureSpec[]): number[] {
  const ratios: number[] = []
  for (const item of furniture) {
    const w = item.size?.width ?? 0
    const d = item.size?.depth ?? 0
    if (item.assetId === 'bed_double' || item.assetId === 'bed_guest_minimal') {
      if (w >= 2250 && d >= 2250) ratios.push(Math.min(1850 / w, 2100 / d))
    } else if (item.assetId === 'bed_master_king') {
      if (w >= 2300 && d >= 2400) ratios.push(Math.min(2000 / w, 2150 / d))
    } else if (item.assetId === 'sofa_3seat') {
      if (w >= 3000 && d >= 1100) ratios.push(Math.min(2200 / w, 900 / d))
    } else if (item.assetId === 'toilet_standard') {
      if (w >= 480 && d >= 740) ratios.push(Math.min(400 / w, 660 / d))
    } else if (item.assetId === 'washer_dryer') {
      if (w >= 720 && d >= 720) ratios.push(Math.min(600 / w, 600 / d))
    }
  }
  return ratios
}

type ExplicitScaleResolution =
  | { matched: true; multiplier: number }
  | { matched: false; multiplier: null }

function resolveMultiplierFromSheetScaleOrHint(opts: {
  curSpanX: number
  curSpanY: number
  backdrop2d?: Twin3dBackdrop2d
  sheetMmPerUnit?: number | null
  sheetWidth?: number | null
  sheetHeight?: number | null
  scaleSource?: ScaleSource | null
  planDimensionsHint?: PlanDimensionsHint | null
  /** 仅在 parse 阶段由调用方显式启用对手动 mmPerUnit 的强制对齐；读时永远尊重已存手动壳体 */
  enforceManualMmPerUnit?: boolean
}): ExplicitScaleResolution {
  const { curSpanX, curSpanY, backdrop2d } = opts
  if (!(curSpanX > 100) || !(curSpanY > 100)) return { matched: false, multiplier: null }

  // 1. 优先使用图纸已标定 mmPerUnit（手动标定在解析阶段强制对齐，已对齐返回 matched:true, multiplier:1 不跌落启发式）
  if (
    opts.enforceManualMmPerUnit &&
    opts.scaleSource === 'manual' &&
    opts.sheetMmPerUnit &&
    opts.sheetMmPerUnit > 0 &&
    opts.sheetWidth &&
    opts.sheetWidth > 0 &&
    opts.sheetHeight &&
    opts.sheetHeight > 0 &&
    backdrop2d?.wallBoundsPx &&
    backdrop2d.sourceWidth > 0 &&
    backdrop2d.sourceHeight > 0
  ) {
    const pxW = backdrop2d.wallBoundsPx.east - backdrop2d.wallBoundsPx.west
    const pxH = backdrop2d.wallBoundsPx.south - backdrop2d.wallBoundsPx.north
    if (pxW >= 20 && pxH >= 20) {
      const expectedW = (pxW / backdrop2d.sourceWidth) * opts.sheetWidth * opts.sheetMmPerUnit
      const expectedH = (pxH / backdrop2d.sourceHeight) * opts.sheetHeight * opts.sheetMmPerUnit
      const kx = expectedW / curSpanX
      const ky = expectedH / curSpanY
      const ratio = kx / Math.max(1e-6, ky)
      const k = ratio >= 0.72 && ratio <= 1.38 ? Math.sqrt(kx * ky) : null
      if (k && Number.isFinite(k)) {
        return {
          matched: true,
          multiplier: k < 0.92 || k > 1.08 ? Math.max(0.35, Math.min(3.0, k)) : 1,
        }
      }
    }
  }

  // 2. 显式平面总长宽线索（如项目名「两室两厅 7.2×11m」）：宽高比一致即视为已命中；
  // 偏差在 ±4% 内返回 matched:true, multiplier:1，彻底阻断二次调用跌落启发式引起震荡
  if (opts.scaleSource !== 'manual' && opts.planDimensionsHint) {
    const shellAspect = curSpanX / Math.max(1, curSpanY)
    const oriented = orientPlanDimensions(opts.planDimensionsHint, shellAspect)
    const hintAspect = oriented.widthMm / Math.max(1, oriented.heightMm)
    const aspectRatioDiff = Math.max(shellAspect / hintAspect, hintAspect / shellAspect)
    if (aspectRatioDiff <= 1.35) {
      const k = Math.sqrt((oriented.widthMm / curSpanX) * (oriented.heightMm / curSpanY))
      if (Number.isFinite(k)) {
        return {
          matched: true,
          multiplier: k < 0.96 || k > 1.04 ? Math.max(0.4, Math.min(2.5, k)) : 1,
        }
      }
    }
  }

  return { matched: false, multiplier: null }
}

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
 * 3D 识图与历史已存 3D 壳体服务端双向物理常识尺度兜底自检（仅对非手动标定生效，100% 尊重 `scaleSource === 'manual'`）：
 * - 防缩水（`multiplier > 1.02`）：15 房双车库独栋被压成 56㎡、公卫 0.4㎡、12 房独栋 66㎡ 等自动等比放大回真实人类尺度；
 * - 防膨胀（`multiplier < 0.97`）：两室两厅 79㎡ 被算成 230㎡（室内门 1.3–1.4m、入户门 1.7m、儿童房 28㎡）自动等比回缩，
 *   优先对齐显式总长宽线索（如 `7.2×11m`），无显式线索时按门洞与房间物理锚点回缩且绝不误伤 180㎡+ 合法别墅；
 * - 同步缩放墙体、门窗、房间、家具与 `backdrop2d.wallBoundsMm`，同时锁定 `wallBoundsPx` 保持 2D↔3D 100% 像素重合；
 * - 二次调用严格幂等（`multiplier === 1, adjusted === false`）。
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
  sheetMmPerUnit?: number | null
  sheetWidth?: number | null
  sheetHeight?: number | null
  planDimensionsHint?: PlanDimensionsHint | null
  projectName?: string | null
  enforceManualMmPerUnit?: boolean
}): {
  walls: Twin3dWallSpec[]
  openings: Twin3dOpeningSpec[]
  rooms: Twin3dRoomSpec[]
  furniture: Twin3dFurnitureSpec[]
  backdrop2d: TBackdrop
  multiplier: number
  adjusted: boolean
} {
  if (input.rooms.length === 0) {
    return { ...input, multiplier: 1, adjusted: false }
  }
  if (input.scaleSource === 'manual' && !input.enforceManualMmPerUnit) {
    return { ...input, multiplier: 1, adjusted: false }
  }

  const wb = input.backdrop2d?.wallBoundsMm
  const fallbackSpan = wb ? null : geometrySpanMm(input.walls, input.rooms)
  const curSpanX = wb ? Math.max(1, wb.maxX - wb.minX) : fallbackSpan!.spanX
  const curSpanY = wb ? Math.max(1, wb.maxY - wb.minY) : fallbackSpan!.spanY

  const resolvedHint =
    input.planDimensionsHint ??
    (input.projectName ? parsePlanDimensionsHint(input.projectName) : null)

  const explicit = resolveMultiplierFromSheetScaleOrHint({
    curSpanX,
    curSpanY,
    backdrop2d: input.backdrop2d,
    sheetMmPerUnit: input.sheetMmPerUnit,
    sheetWidth: input.sheetWidth,
    sheetHeight: input.sheetHeight,
    scaleSource: input.scaleSource,
    planDimensionsHint: resolvedHint,
    enforceManualMmPerUnit: input.enforceManualMmPerUnit,
  })

  let rawMultiplier: number | null = null
  if (explicit.matched) {
    if (explicit.multiplier === 1) {
      return { ...input, multiplier: 1, adjusted: false }
    }
    rawMultiplier = explicit.multiplier
  } else if (input.scaleSource !== 'manual') {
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
    const entryDoorWidthsMm: number[] = []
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
      if (op.type === 'interior_door' && op.width <= 2200) {
        interiorDoorWidthsMm.push(op.width)
      } else if (op.type === 'entry_door' && op.width <= 2600) {
        entryDoorWidthsMm.push(op.width)
      } else if (op.type === 'garage_door' && hasDoubleGarage) {
        doubleGarageDoorWidthsMm.push(op.width)
      }
    }

    const correction = computePhysicalScaleCorrection({
      rooms: roomMeasures,
      interiorDoorWidthsMm,
      entryDoorWidthsMm,
      doubleGarageDoorWidthsMm,
      oversizedFurnitureRatios: collectOversizedFurnitureRatios(input.furniture),
    })
    if (correction.triggered && (correction.multiplier > 1.02 || correction.multiplier < 0.97)) {
      rawMultiplier = correction.multiplier
    }
  }

  if (rawMultiplier === null || !Number.isFinite(rawMultiplier)) {
    return { ...input, multiplier: 1, adjusted: false }
  }

  const maxSafeMult = Math.min(MAX_SCALED_SPAN_MM / curSpanX, MAX_SCALED_SPAN_MM / curSpanY)
  const minSafeMult = Math.max(MIN_SCALED_SPAN_MM / curSpanX, MIN_SCALED_SPAN_MM / curSpanY)
  const k = Math.max(minSafeMult, Math.min(rawMultiplier, maxSafeMult))
  if (!Number.isFinite(k) || (k >= 0.97 && k <= 1.02)) {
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
  opts?: {
    scaleSource?: ScaleSource | null
    projectName?: string | null
    planDimensionsHint?: PlanDimensionsHint | null
  },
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
    projectName: opts?.projectName ?? null,
    planDimensionsHint: opts?.planDimensionsHint ?? null,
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
