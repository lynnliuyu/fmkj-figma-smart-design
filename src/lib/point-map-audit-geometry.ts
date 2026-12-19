/**
 * 点位避坑体检纯 TS 几何与 3D 家具/壳体投影辅助模块（Issue #768）。
 * 严禁引入 DOM / React / Three.js。
 */
import type { SceneEl, SheetInfo, StoredScene } from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'
import { computeCenteredObbCorners, getDefaultFurnitureFootprint } from '@/lib/twin3d-furniture-fit'
import type {
  EeveeProjectTwinPayload,
  Twin3dBackdrop2d,
  Twin3dFurnitureSpec,
  Twin3dOpeningSpec,
  Twin3dShell,
  Twin3dVec2Mm,
  Twin3dWallSpec,
} from '@/lib/twin3d-types'

/** 需在其背后或侧上方预留专用插座的大型家电（插座紧邻不判重叠阻塞，见 Y3）。 */
export const APPLIANCE_SOCKET_EXEMPT_ASSETS: ReadonlySet<string> = new Set([
  'fridge_double',
  'washer_dryer',
  'oven_tall_cabinet',
  'laundry_sink_cabinet',
])

const TALL_OCCLUDING_ASSETS = new Set([
  'wardrobe',
  'wardrobe_l_corner',
  'kitchen_tall_cabinet',
  'oven_tall_cabinet',
  'glass_display_cabinet',
  'entry_cabinet',
  'bookshelf',
  'pantry_shelving',
  'fridge_double',
  'washer_dryer',
  'laundry_sink_cabinet',
  'screen_partition',
])

const CURTAIN_CONFLICT_ASSETS = new Set([
  'bed_master_king',
  'bed_double',
  'bed_guest_minimal',
  'bed_single',
  'desk_study',
  'shared_long_desk',
  'dressing_table',
  'wardrobe',
  'wardrobe_l_corner',
  'fridge_double',
  'washer_dryer',
  'tv_console',
  'bookshelf',
  'air_purifier',
  'wall_boiler',
  'ac_wall_indoor',
])

const HVAC_ASSETS = new Set(['ac_wall_indoor', 'bathroom_heater_ceiling'])

const FURNITURE_ZH_LABELS: Readonly<Record<string, string>> = {
  wardrobe: '衣柜',
  wardrobe_l_corner: '转角衣柜',
  kitchen_tall_cabinet: '厨房高柜',
  oven_tall_cabinet: '蒸烤箱高柜',
  glass_display_cabinet: '发光展示高柜',
  entry_cabinet: '玄关高柜',
  bookshelf: '书柜',
  pantry_shelving: '储物高架',
  fridge_double: '双开门冰箱',
  washer_dryer: '洗烘塔',
  laundry_sink_cabinet: '洗衣柜',
  screen_partition: '艺术屏风',
  bed_master_king: '主卧双人床',
  bed_double: '双人床',
  bed_guest_minimal: '次卧床',
  bed_single: '单人床',
  desk_study: '书桌',
  shared_long_desk: '学习长桌',
  dressing_table: '梳妆台',
  tv_console: '电视柜',
  air_purifier: '空气净化器',
  wall_boiler: '壁挂炉',
  ac_wall_indoor: '空调内机/风管机',
  bathroom_heater_ceiling: '浴霸风暖',
}

export type ResolvedFurniture = {
  id: string
  assetId: string
  label: string
  roomId: string | null
  cx: number
  cy: number
  width: number
  depth: number
  height: number
  rotDeg: number
  corners: [Twin3dVec2Mm, Twin3dVec2Mm, Twin3dVec2Mm, Twin3dVec2Mm]
}

export type WallFrame = {
  wall: Twin3dWallSpec
  len: number
  tx: number
  ty: number
  normalRight: Twin3dVec2Mm
  normalLeft: Twin3dVec2Mm
  halfT: number
  mid: Twin3dVec2Mm
}

export function dist2D(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay)
}

export function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { dist: number; t: number; projX: number; projY: number } {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0
  const projX = ax + dx * t
  const projY = ay + dy * t
  return { dist: Math.hypot(px - projX, py - projY), t, projX, projY }
}

export function polygonCentroid(poly: readonly Twin3dVec2Mm[]): Twin3dVec2Mm {
  if (poly.length === 0) return [0, 0]
  let area2 = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i]
    const [x1, y1] = poly[(i + 1) % poly.length]
    const cross = x0 * y1 - x1 * y0
    area2 += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  if (Math.abs(area2) < 1e-3) {
    return [
      poly.reduce((sum, p) => sum + p[0], 0) / poly.length,
      poly.reduce((sum, p) => sum + p[1], 0) / poly.length,
    ]
  }
  const f = 1 / (3 * area2)
  return [cx * f, cy * f]
}

export function pointToPolygonEdgeDist(
  px: number,
  py: number,
  poly: readonly Twin3dVec2Mm[],
): number {
  if (poly.length < 2) return Infinity
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]
    const [bx, by] = poly[(i + 1) % poly.length]
    const d = pointToSegmentDist(px, py, ax, ay, bx, by).dist
    if (d < best) best = d
  }
  return best
}

export function buildWallFrame(wall: Twin3dWallSpec): WallFrame | null {
  const dx = wall.end[0] - wall.start[0]
  const dy = wall.end[1] - wall.start[1]
  const len = Math.hypot(dx, dy)
  if (!Number.isFinite(len) || len < 1) return null
  const tx = dx / len
  const ty = dy / len
  return {
    wall,
    len,
    tx,
    ty,
    normalRight: [-ty, tx],
    normalLeft: [ty, -tx],
    halfT: (wall.thickness ?? 200) * 0.5,
    mid: [(wall.start[0] + wall.end[0]) * 0.5, (wall.start[1] + wall.end[1]) * 0.5],
  }
}

function computeWallBoundsMm(walls: readonly Twin3dWallSpec[]) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const w of walls) {
    for (const [x, y] of [w.start, w.end]) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  return Number.isFinite(minX)
    ? { minX, maxX, minY, maxY }
    : { minX: 0, maxX: 10_000, minY: 0, maxY: 8_000 }
}

export function createShellProjector(sheet: SheetInfo | null, shell: Twin3dShell) {
  const wallBoundsMm = computeWallBoundsMm(shell.walls)
  const backdrop: Twin3dBackdrop2d | undefined = shell.backdrop2d
  const sheetX = sheet?.x ?? 0
  const sheetY = sheet?.y ?? 0
  const sheetW = Math.max(1, sheet?.width ?? SHEET.width)
  const sheetH = Math.max(1, sheet?.height ?? SHEET.height)
  const spanXMm = Math.max(500, wallBoundsMm.maxX - wallBoundsMm.minX)
  const spanYMm = Math.max(500, wallBoundsMm.maxY - wallBoundsMm.minY)

  const hasBackdropBounds = Boolean(
    backdrop?.wallBoundsPx &&
    backdrop.wallBoundsPx.east > backdrop.wallBoundsPx.west &&
    backdrop.wallBoundsPx.south > backdrop.wallBoundsPx.north &&
    backdrop.sourceWidth > 0 &&
    backdrop.sourceHeight > 0,
  )
  const contentBoxNorm =
    !hasBackdropBounds &&
    sheet?.contentBox &&
    sheet.contentBox.width > 0 &&
    sheet.contentBox.height > 0 &&
    sheet.sourceWidth &&
    sheet.sourceWidth > 0 &&
    sheet.sourceHeight &&
    sheet.sourceHeight > 0
      ? {
          x: sheet.contentBox.x / sheet.sourceWidth,
          y: sheet.contentBox.y / sheet.sourceHeight,
          w: sheet.contentBox.width / sheet.sourceWidth,
          h: sheet.contentBox.height / sheet.sourceHeight,
        }
      : null

  const projectRelativeXY = (rx: number, ry: number): Twin3dVec2Mm => {
    if (hasBackdropBounds && backdrop?.wallBoundsPx) {
      const cropL = backdrop.cropPx?.left ?? 0
      const cropR = backdrop.cropPx?.right ?? backdrop.sourceWidth
      const cropT = backdrop.cropPx?.top ?? 0
      const cropB = backdrop.cropPx?.bottom ?? backdrop.sourceHeight
      const pxX = cropL + rx * (cropR - cropL)
      const pxY = cropT + ry * (cropB - cropT)
      const wb = backdrop.wallBoundsPx
      const wbMm = backdrop.wallBoundsMm ?? wallBoundsMm
      return [
        Math.round(wbMm.minX + ((pxX - wb.west) / (wb.east - wb.west)) * (wbMm.maxX - wbMm.minX)),
        Math.round(
          wbMm.minY + ((pxY - wb.north) / (wb.south - wb.north)) * (wbMm.maxY - wbMm.minY),
        ),
      ]
    }
    if (contentBoxNorm) {
      const nRx = (rx - contentBoxNorm.x) / Math.max(1e-4, contentBoxNorm.w)
      const nRy = (ry - contentBoxNorm.y) / Math.max(1e-4, contentBoxNorm.h)
      return [
        Math.round(wallBoundsMm.minX + nRx * spanXMm),
        Math.round(wallBoundsMm.minY + nRy * spanYMm),
      ]
    }
    return [
      Math.round(wallBoundsMm.minX + rx * spanXMm),
      Math.round(wallBoundsMm.minY + ry * spanYMm),
    ]
  }

  const projectSceneXY = (cx: number, cy: number): Twin3dVec2Mm =>
    projectRelativeXY((cx - sheetX) / sheetW, (cy - sheetY) / sheetH)

  const unprojectMmToScene = (xMm: number, yMm: number): [number, number] => {
    const wbMm = backdrop?.wallBoundsMm ?? wallBoundsMm
    const rxRaw = (xMm - wbMm.minX) / Math.max(1, wbMm.maxX - wbMm.minX)
    const ryRaw = (yMm - wbMm.minY) / Math.max(1, wbMm.maxY - wbMm.minY)
    const rx = contentBoxNorm ? contentBoxNorm.x + rxRaw * contentBoxNorm.w : rxRaw
    const ry = contentBoxNorm ? contentBoxNorm.y + ryRaw * contentBoxNorm.h : ryRaw
    return [Math.round(sheetX + rx * sheetW), Math.round(sheetY + ry * sheetH)]
  }

  return {
    aligned: hasBackdropBounds || contentBoxNorm !== null,
    projectRelativeXY,
    projectSceneXY,
    unprojectMmToScene,
  }
}

function defaultFurnitureHeightMm(assetId: string): number {
  if (
    assetId === 'wardrobe' ||
    assetId === 'wardrobe_l_corner' ||
    assetId === 'kitchen_tall_cabinet' ||
    assetId === 'oven_tall_cabinet' ||
    assetId === 'glass_display_cabinet' ||
    assetId === 'screen_partition'
  )
    return 2350
  if (assetId === 'entry_cabinet' || assetId === 'bookshelf' || assetId === 'pantry_shelving')
    return 2100
  if (assetId === 'fridge_double' || assetId === 'washer_dryer') return 1850
  if (assetId === 'ac_wall_indoor') return 320
  return 850
}

function furnitureLabelOf(spec: Twin3dFurnitureSpec): string {
  const explicit = spec.label?.trim()
  return explicit || FURNITURE_ZH_LABELS[spec.assetId] || spec.assetId
}

export function isTallOccludingFurniture(f: ResolvedFurniture): boolean {
  if (TALL_OCCLUDING_ASSETS.has(f.assetId)) return true
  if (f.height >= 1600) return true
  return /衣柜|高柜|通顶柜|洗烘|冰箱|书柜|酒柜|储物柜|屏风/i.test(f.label)
}

export function isCurtainConflictFurniture(f: ResolvedFurniture): boolean {
  if (CURTAIN_CONFLICT_ASSETS.has(f.assetId)) return true
  return /床|书桌|长桌|衣柜|高柜|冰箱|洗烘|电视柜|梳妆台|书柜/i.test(f.label)
}

export function isHvacFurniture(f: ResolvedFurniture): boolean {
  if (HVAC_ASSETS.has(f.assetId)) return true
  return /风管|中央空调|空调内机|出风口|包梁|hvac|fcu|duct/i.test(`${f.assetId} ${f.label}`)
}

export function resolveShellFurniture(shell: Twin3dShell): ResolvedFurniture[] {
  const specs = shell.furniture ?? []
  if (specs.length === 0) return []
  const wallMap = new Map<string, WallFrame>()
  for (const w of shell.walls) {
    const f = buildWallFrame(w)
    if (f) wallMap.set(w.id, f)
  }
  const openingMap = new Map<string, Twin3dOpeningSpec>(shell.openings.map((o) => [o.id, o]))
  const roomCentroids = new Map<string, Twin3dVec2Mm>()
  for (const r of shell.rooms ?? []) {
    if (r.polygon.length >= 3) roomCentroids.set(r.id, polygonCentroid(r.polygon))
  }

  const resolvedMap = new Map<string, ResolvedFurniture>()
  const pending: Twin3dFurnitureSpec[] = []

  const finalize = (
    spec: Twin3dFurnitureSpec,
    cx: number,
    cy: number,
    width: number,
    depth: number,
    height: number,
    rotDeg: number,
  ): ResolvedFurniture => {
    const box: ResolvedFurniture = {
      id: spec.id,
      assetId: spec.assetId,
      label: furnitureLabelOf(spec),
      roomId: spec.roomId ?? null,
      cx,
      cy,
      width,
      depth,
      height,
      rotDeg,
      corners: computeCenteredObbCorners(cx, cy, width, depth, rotDeg),
    }
    resolvedMap.set(spec.id, box)
    return box
  }

  const resolveNonRelative = (spec: Twin3dFurnitureSpec): ResolvedFurniture | null => {
    const fp = getDefaultFurnitureFootprint(spec.assetId)
    const width = spec.size?.width ?? fp.width
    const depth = spec.size?.depth ?? fp.depth
    const height = spec.size?.height ?? defaultFurnitureHeightMm(spec.assetId)
    const p = spec.placement
    if (p.mode === 'world') {
      return finalize(spec, p.position[0], p.position[1], width, depth, height, p.rotationDeg ?? 0)
    }
    if (p.mode === 'wall_attach') {
      const wf = wallMap.get(p.wallId)
      if (!wf) return null
      let side: 'left' | 'right' = p.side ?? 'right'
      if (!p.side) {
        const c = p.roomId ? roomCentroids.get(p.roomId) : undefined
        if (c) {
          const dot =
            (c[0] - wf.mid[0]) * wf.normalRight[0] + (c[1] - wf.mid[1]) * wf.normalRight[1]
          side = dot >= 0 ? 'right' : 'left'
        }
      }
      const normal = side === 'right' ? wf.normalRight : wf.normalLeft
      let along = p.offsetAlongWall ?? wf.len * 0.5
      if (p.anchor === 'start') along = p.offsetAlongWall ?? width * 0.5
      else if (p.anchor === 'end') along = wf.len - (p.offsetAlongWall ?? width * 0.5)
      else if (p.anchor === 'center') along = wf.len * 0.5 + (p.offsetAlongWall ?? 0)
      else if (p.openingId) {
        const op = openingMap.get(p.openingId)
        if (op) along = op.offsetAlongWall + (p.offsetAlongWall ?? 0)
      }
      const distFromCenterline = wf.halfT + (p.wallGap ?? 22) + depth * 0.5
      const cx = wf.wall.start[0] + wf.tx * along + normal[0] * distFromCenterline
      const cy = wf.wall.start[1] + wf.ty * along + normal[1] * distFromCenterline
      const rotDeg = (Math.atan2(normal[0], normal[1]) * 180) / Math.PI + (p.extraRotationDeg ?? 0)
      return finalize(spec, cx, cy, width, depth, height, rotDeg)
    }
    if (p.mode === 'corner_attach') {
      const wa = wallMap.get(p.wallAId)
      const wb = wallMap.get(p.wallBId)
      if (!wa || !wb) return null
      const primary = p.primaryWall === 'B' ? wb : wa
      const secondary = p.primaryWall === 'B' ? wa : wb
      const det = primary.tx * secondary.ty - primary.ty * secondary.tx
      if (Math.abs(det) < 1e-5) return null
      const dx = secondary.wall.start[0] - primary.wall.start[0]
      const dy = secondary.wall.start[1] - primary.wall.start[1]
      const t = (dx * secondary.ty - dy * secondary.tx) / det
      const ix = primary.wall.start[0] + primary.tx * t
      const iy = primary.wall.start[1] + primary.ty * t
      const c = p.roomId ? roomCentroids.get(p.roomId) : undefined
      const pDir = c && (c[0] - ix) * primary.tx + (c[1] - iy) * primary.ty < 0 ? -1 : 1
      const pNorm =
        c && (c[0] - ix) * primary.normalRight[0] + (c[1] - iy) * primary.normalRight[1] >= 0
          ? primary.normalRight
          : primary.normalLeft
      const along = (p.offsetAlongPrimary ?? 0) + width * 0.5
      const inward = primary.halfT + (p.offsetFromSecondary ?? 22) + depth * 0.5
      const cx = ix + primary.tx * pDir * along + pNorm[0] * inward
      const cy = iy + primary.ty * pDir * along + pNorm[1] * inward
      const rotDeg = (Math.atan2(pNorm[0], pNorm[1]) * 180) / Math.PI
      return finalize(spec, cx, cy, width, depth, height, rotDeg)
    }
    return null
  }

  for (const spec of specs) {
    if (spec.placement.mode === 'relative_to') pending.push(spec)
    else resolveNonRelative(spec)
  }

  // 多遍拓扑解析 relative_to（G12：避免目标家具位于数组后方或链式依赖时被静默丢弃）
  let remaining = pending
  let progressed = true
  while (remaining.length > 0 && progressed) {
    progressed = false
    const nextPending: Twin3dFurnitureSpec[] = []
    for (const spec of remaining) {
      if (spec.placement.mode !== 'relative_to') continue
      const target = resolvedMap.get(spec.placement.targetItemId)
      if (!target) {
        nextPending.push(spec)
        continue
      }
      const fp = getDefaultFurnitureFootprint(spec.assetId)
      const width = spec.size?.width ?? fp.width
      const depth = spec.size?.depth ?? fp.depth
      const height = spec.size?.height ?? defaultFurnitureHeightMm(spec.assetId)
      const rad = (target.rotDeg * Math.PI) / 180
      const rightX = Math.cos(rad)
      const rightY = -Math.sin(rad)
      const fwdX = Math.sin(rad)
      const fwdY = Math.cos(rad)
      const gap = spec.placement.gap ?? 40
      const lat = spec.placement.lateralOffset ?? 0
      let cx = target.cx
      let cy = target.cy
      if (spec.placement.relation === 'front') {
        const d = target.depth * 0.5 + depth * 0.5 + gap
        cx += fwdX * d + rightX * lat
        cy += fwdY * d + rightY * lat
      } else if (spec.placement.relation === 'back') {
        const d = target.depth * 0.5 + depth * 0.5 + gap
        cx -= fwdX * d - rightX * lat
        cy -= fwdY * d - rightY * lat
      } else if (spec.placement.relation === 'left') {
        const d = target.width * 0.5 + width * 0.5 + gap
        cx -= rightX * d - fwdX * lat
        cy -= rightY * d - fwdY * lat
      } else if (spec.placement.relation === 'right') {
        const d = target.width * 0.5 + width * 0.5 + gap
        cx += rightX * d + fwdX * lat
        cy += rightY * d + fwdY * lat
      }
      finalize(
        spec,
        cx,
        cy,
        width,
        depth,
        height,
        target.rotDeg + (spec.placement.rotationOffsetDeg ?? 0),
      )
      progressed = true
    }
    remaining = nextPending
  }

  return [...resolvedMap.values()]
}

/** 点到旋转 OBB 的精确距离（mm）；位于 OBB 内部时返回 0。 */
export function pointToObbDistMm(px: number, py: number, box: ResolvedFurniture): number {
  const rad = (box.rotDeg * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const dx = px - box.cx
  const dy = py - box.cy
  const lx = dx * c - dy * s
  const lz = dx * s + dy * c
  const qx = Math.abs(lx) - box.width * 0.5
  const qz = Math.abs(lz) - box.depth * 0.5
  if (qx <= 0 && qz <= 0) return 0
  return Math.hypot(Math.max(0, qx), Math.max(0, qz))
}

/** 射线 (origin + t * dir, 0 < t <= maxDist) 与旋转 OBB 的最近交点距离；不相交返回 null。 */
export function rayObbHitDistMm(
  ox: number,
  oy: number,
  dirX: number,
  dirY: number,
  maxDist: number,
  box: ResolvedFurniture,
): number | null {
  const rad = (box.rotDeg * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const dx = ox - box.cx
  const dy = oy - box.cy
  const lx = dx * c - dy * s
  const lz = dx * s + dy * c
  const dlx = dirX * c - dirY * s
  const dlz = dirX * s + dirY * c
  const hw = box.width * 0.5
  const hd = box.depth * 0.5

  let tMin = 0
  let tMax = maxDist
  for (const [p, d, half] of [
    [lx, dlx, hw],
    [lz, dlz, hd],
  ] as const) {
    if (Math.abs(d) < 1e-7) {
      if (p < -half || p > half) return null
    } else {
      let t1 = (-half - p) / d
      let t2 = (half - p) / d
      if (t1 > t2) [t1, t2] = [t2, t1]
      tMin = Math.max(tMin, t1)
      tMax = Math.min(tMax, t2)
      if (tMin > tMax) return null
    }
  }
  return tMin >= 0 && tMin <= maxDist ? tMin : null
}

/** 从 3D 工作台载荷合成为同源 StoredScene，保证 3D 抽屉与 2D 编辑器共用 100% 同一套清洗与规则管线。 */
export function synthesizeSceneFromTwinPayload(payload: EeveeProjectTwinPayload): StoredScene {
  const sheet = payload.sheet
  const sheetId = sheet?.id ?? 'sheet-1'
  const sheetX = sheet?.x ?? 0
  const sheetY = sheet?.y ?? 0
  const sheetW = sheet?.width && sheet.width > 0 ? sheet.width : SHEET.width
  const sheetH = sheet?.height && sheet.height > 0 ? sheet.height : SHEET.height

  const elements: SceneEl[] = []
  const files: StoredScene['files'] = {}
  const sheetFileId = `audit-sheet-${sheetId}`
  files[sheetFileId] = {
    id: sheetFileId,
    dataURL: sheet?.imageUrl ?? '/demo-plans/gy-1f-light.png',
    mimeType: 'image/png',
  }
  elements.push({
    id: `el-sheet-${sheetId}`,
    type: 'image',
    x: sheetX,
    y: sheetY,
    width: sheetW,
    height: sheetH,
    fileId: sheetFileId,
    customData: {
      kind: 'sheet',
      sheetId,
      name: sheet?.name ?? '当前楼层',
      ...(sheet?.mmPerUnit ? { mmPerUnit: sheet.mmPerUnit } : {}),
      ...(sheet?.sourceWidth ? { sourceWidth: sheet.sourceWidth } : {}),
      ...(sheet?.sourceHeight ? { sourceHeight: sheet.sourceHeight } : {}),
      ...(sheet?.contentBox ? { contentBox: sheet.contentBox } : {}),
    },
  })

  for (const area of payload.areas ?? []) {
    elements.push({
      id: area.id,
      type: 'rectangle',
      x: area.x,
      y: area.y,
      width: area.width,
      height: area.height,
      customData: {
        kind: 'area',
        name: area.name,
        areaType: area.areaType,
        ...(area.poly && area.poly.length >= 3
          ? { polygon: area.poly.map(([px, py]) => [px - area.x, py - area.y]) }
          : {}),
      },
    })
  }

  for (const pt of payload.points ?? []) {
    const hasExplicitCoords =
      (typeof pt.cx === 'number' &&
        Number.isFinite(pt.cx) &&
        typeof pt.cy === 'number' &&
        Number.isFinite(pt.cy)) ||
      (typeof pt.rx === 'number' &&
        Number.isFinite(pt.rx) &&
        typeof pt.ry === 'number' &&
        Number.isFinite(pt.ry))
    const cx =
      typeof pt.cx === 'number' && Number.isFinite(pt.cx)
        ? pt.cx
        : typeof pt.rx === 'number' && Number.isFinite(pt.rx)
          ? sheetX + pt.rx * sheetW
          : sheetX + sheetW * 0.5
    const cy =
      typeof pt.cy === 'number' && Number.isFinite(pt.cy)
        ? pt.cy
        : typeof pt.ry === 'number' && Number.isFinite(pt.ry)
          ? sheetY + pt.ry * sheetH
          : sheetY + sheetH * 0.5
    elements.push({
      id: pt.id,
      type: 'image',
      x: cx - 12,
      y: cy - 12,
      width: 24,
      height: 24,
      angle: pt.angle ?? 0,
      customData: {
        deviceType: pt.deviceType,
        pointCode: pt.code,
        ...(pt.productId ? { productId: pt.productId } : {}),
        ...(pt.areaId ? { _payloadAreaId: pt.areaId } : {}),
        ...(!hasExplicitCoords ? { _syntheticNoCoords: true } : {}),
      },
    })
  }

  return { elements, files }
}
