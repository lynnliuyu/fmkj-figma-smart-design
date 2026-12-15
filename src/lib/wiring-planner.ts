/**
 * 水电布线图 / 活线大弯布管规划器核心引擎（纯函数，无 DOM / React 依赖）。
 *
 * 工程与视觉核心：
 * 1. 强电（红 #DC2626）/ 弱电（蓝 #2563EB）/ 给水（冷蓝 #0284C7）分系统独立建模；
 * 2. 走廊主干多车道等距平行成束（Exact Offset Polyline + 拓扑防交叉排序），强弱电之间保持规范隔离间距；
 * 3. 支持两种工艺模式实时对比：
 *    - `sweep`（活线大弯 / 点对点）：走廊斜向大半径同心圆弧过渡 + 顺滑入盒垂直折弯；
 *    - `orthogonal`（横平竖直 / 标准工艺）：严格正交 90° 走线 + 紧凑标准弯头半径；
 * 4. 实时工程量估算（PVC 管米数、预估穿线米数、强弱电底盒个数、按空间明细、双工艺省管对比）；
 * 5. 支持将 Eevee 既有项目的平面图纸与智能家居点位一键映射为红蓝初始布管模型。
 */

export type WiringSystem = 'strong' | 'weak' | 'water'
export type WiringRouteMode = 'sweep' | 'orthogonal'
export type WallSide = 'top' | 'bottom' | 'left' | 'right' | 'center'

export type Vec2 = readonly [number, number]

export type WiringPanel = {
  id: string
  system: 'strong' | 'weak'
  label: string
  x: number
  y: number
  side: WallSide
}

export type WiringNode = {
  id: string
  system: WiringSystem
  kind: string
  label: string
  room: string
  x: number
  y: number
  side: WallSide
  /** 同回路串接分组键；留空则作为独立点对点回箱专线 */
  circuitGroup?: string
}

export type TrunkWaypoint = {
  id: string
  label: string
  x: number
  y: number
}

export type SampleWallRect = {
  x: number
  y: number
  w: number
  h: number
}

export type SampleRoomLabel = {
  name: string
  x: number
  y: number
  sub?: string
}

export type SampleFurnitureItem = {
  kind: 'rect' | 'circle' | 'line' | 'wardrobe' | 'stove' | 'toilet' | 'shower'
  x: number
  y: number
  w?: number
  h?: number
  r?: number
  x2?: number
  y2?: number
  label?: string
}

export type SampleFloorplanSpec = {
  width: number
  height: number
  floorBounds: { x: number; y: number; w: number; h: number }
  walls: readonly SampleWallRect[]
  windows: readonly { x1: number; y1: number; x2: number; y2: number }[]
  doors: readonly { x: number; y: number; r: number; startDeg: number; endDeg: number }[]
  furniture: readonly SampleFurnitureItem[]
  roomLabels: readonly SampleRoomLabel[]
}

export type WiringBackdropRect = {
  x: number
  y: number
  width: number
  height: number
}

export type WiringScene = {
  title: string
  width: number
  height: number
  /** 底图在 SVG 画布坐标系内的精确渲染矩形（导入点位与手动点击严格 1:1 映射到此区间，零留白偏移） */
  imageRect: WiringBackdropRect
  /** 每画布像素对应的实际毫米数（用于米数换算，默认 11.8 mm/px ≈ 10.1m × 13.2m 三室两厅） */
  mmPerPx: number
  floorplanKind: 'sample' | 'upload' | 'project'
  backgroundUrl: string | null
  backgroundOpacity: number
  panels: WiringPanel[]
  trunk: TrunkWaypoint[]
  nodes: WiringNode[]
}

export type ComputedConduit = {
  id: string
  system: WiringSystem
  circuitKey: string
  label: string
  room: string
  pipeSpec: string
  /** 是否经由走廊主干成束布管（false 表示由强/弱电箱近端直出，如厨房专线或底部电视墙弱电） */
  usesTrunk: boolean
  laneIndex: number
  laneOffsetPx: number
  nodeIds: string[]
  waypoints: Vec2[]
  svgPath: string
  /** 画布平面走线像素长度 */
  lengthPx: number
  /** 含标准上墙/下地垂直返高后的预估线管总米数 */
  lengthMeters: number
  /** 预估穿线总米数（强电按 3 芯火零地、弱电按 1.08 冗余估算） */
  wireMeters: number
  bendCount: number
}

export type RoomWiringSummary = {
  room: string
  strongMeters: number
  weakMeters: number
  waterMeters: number
  strongBoxes: number
  weakBoxes: number
  waterPoints: number
  circuitIds: string[]
}

export type WiringEstimate = {
  strongPipeMeters: number
  weakPipeMeters: number
  waterPipeMeters: number
  strongWireMeters: number
  weakWireMeters: number
  strongBoxCount: number
  weakBoxCount: number
  waterPointCount: number
  circuitCount: number
  byRoom: RoomWiringSummary[]
  /** 相对另一种工艺模式的节省米数（正值表示当前模式更省管） */
  savedMetersVsOther: number
  savedPercentVsOther: number
}

export type ComputedWiringLayout = {
  mode: WiringRouteMode
  conduits: ComputedConduit[]
  estimate: WiringEstimate
}

export type WiringProjectImportSheet = {
  projectId: string
  projectName: string
  sheetId: string
  sheetName: string
  url: string
  width: number
  height: number
  mmPerUnit: number | null
  areas: {
    id: string
    name: string
    areaType: string
    rx0: number
    ry0: number
    rx1: number
    ry1: number
  }[]
  points: {
    id: string
    deviceType: string
    code: string
    rx: number
    ry: number
    roomName: string
    areaId: string | null
  }[]
}

export const WIRING_SYSTEM_META: Record<
  WiringSystem,
  { label: string; shortLabel: string; color: string; pipeSpec: string; wireMultiplier: number }
> = {
  strong: {
    label: '强电红管',
    shortLabel: '强电',
    color: '#DC2626',
    pipeSpec: 'PVC-20 红管',
    wireMultiplier: 3,
  },
  weak: {
    label: '弱电蓝管',
    shortLabel: '弱电',
    color: '#2563EB',
    pipeSpec: 'PVC-20 蓝管',
    wireMultiplier: 1.08,
  },
  water: {
    label: '给水冷热管',
    shortLabel: '给水',
    color: '#0284C7',
    pipeSpec: 'PPR-25 管',
    wireMultiplier: 0,
  },
}

export const WIRING_ROUTE_MODES: readonly {
  value: WiringRouteMode
  label: string
  badge: string
  description: string
}[] = [
  {
    value: 'sweep',
    label: '活线大弯',
    badge: '推荐',
    description: '点对点斜向大半径圆弧走管，省管好抽线',
  },
  {
    value: 'orthogonal',
    label: '横平竖直',
    badge: '标准',
    description: '严格 90° 正交沿墙布管，清晰易定位',
  },
]

const LANE_SPACING_PX = 6.2
const STRONG_WEAK_CLEARANCE_PX = 16
const SWEEP_BASE_RADIUS_PX = 34
const ORTHO_BASE_RADIUS_PX = 10
const BOX_STUB_PX = 16
/** 每个底盒从地面返墙到开关/插座高度的平均垂直加量（米） */
const VERTICAL_DROP_METERS_PER_BOX = 0.85
/** 强弱电箱端垂直下地返高（米） */
const PANEL_DROP_METERS = 1.35

export { createDefaultWiringScene, SAMPLE_FLOORPLAN_SPEC } from './wiring-sample-scene'
export {
  buildSceneFromEeveeProject,
  buildSceneFromUploadedImage,
  classifyEeveeDeviceToWiringSystem,
  computeBackdropCanvasSize,
  computeImageFitRect,
  mapNormalizedPointToBackdrop,
} from './wiring-scene-import'

const WALL_SIDE_CYCLE: readonly WallSide[] = ['top', 'right', 'bottom', 'left']

/** 顺时针旋转贴墙底盒朝向（贴上墙 → 贴右墙 → 贴下墙 → 贴左墙；居中点位切为贴上墙） */
export function rotateWallSide(side: WallSide): WallSide {
  const idx = WALL_SIDE_CYCLE.indexOf(side)
  return idx >= 0 ? WALL_SIDE_CYCLE[(idx + 1) % WALL_SIDE_CYCLE.length]! : 'top'
}

/** 根据墙面朝向，给出管线垂直离开贴墙半圆底盒的室内单位法向量 */
export function wallInwardNormal(side: WallSide): Vec2 {
  switch (side) {
    case 'top':
      return [0, 1]
    case 'bottom':
      return [0, -1]
    case 'left':
      return [1, 0]
    case 'right':
      return [-1, 0]
    default:
      return [0, -1]
  }
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** 清理过近重复顶点与共线冗余点，保证圆弧过渡计算数值稳定 */
export function simplifyPolyline(raw: readonly Vec2[], minSeg = 3): Vec2[] {
  const dedup: Vec2[] = []
  for (const p of raw) {
    if (!dedup.length || dist(dedup[dedup.length - 1]!, p) >= minSeg) {
      dedup.push([p[0], p[1]])
    }
  }
  if (dedup.length <= 2) return dedup
  const out: Vec2[] = [dedup[0]!]
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1]!
    const b = dedup[i]!
    const c = dedup[i + 1]!
    const v1x = b[0] - a[0]
    const v1y = b[1] - a[1]
    const v2x = c[0] - b[0]
    const v2y = c[1] - b[1]
    const l1 = Math.hypot(v1x, v1y)
    const l2 = Math.hypot(v2x, v2y)
    if (l1 < minSeg || l2 < minSeg) continue
    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2)
    // 接近共线（< 2°）直接合并，避免碎小折点
    if (dot > 0.9994) continue
    out.push(b)
  }
  out.push(dedup[dedup.length - 1]!)
  return out
}

/**
 * 计算折线的精确平行偏移折线（miter join + 斜接限幅），
 * 让走廊主干上 N 条红/蓝管线在直线段与斜向转弯段均严格保持等距平行、绝不重叠糊成一团。
 */
export function offsetPolyline(pts: readonly Vec2[], offset: number): Vec2[] {
  if (pts.length < 2 || Math.abs(offset) < 0.01) return pts.map((p) => [p[0], p[1]])

  const segNormals: Vec2[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1]![0] - pts[i]![0]
    const dy = pts[i + 1]![1] - pts[i]![1]
    const len = Math.hypot(dx, dy) || 1
    // 左手单位法向量
    segNormals.push([-dy / len, dx / len])
  }

  const result: Vec2[] = []
  // 起点
  result.push([pts[0]![0] + segNormals[0]![0] * offset, pts[0]![1] + segNormals[0]![1] * offset])

  // 中间拐点精确斜接交点
  for (let i = 1; i < pts.length - 1; i++) {
    const n1 = segNormals[i - 1]!
    const n2 = segNormals[i]!
    const p = pts[i]!
    const bx = n1[0] + n2[0]
    const by = n1[1] + n2[1]
    const bLen = Math.hypot(bx, by)
    if (bLen < 0.15) {
      result.push([p[0] + n2[0] * offset, p[1] + n2[1] * offset])
    } else {
      const ux = bx / bLen
      const uy = by / bLen
      const cosHalf = ux * n1[0] + uy * n1[1]
      const miter = Math.min(2.6, Math.max(0.5, 1 / Math.max(0.35, cosHalf)))
      result.push([p[0] + ux * offset * miter, p[1] + uy * offset * miter])
    }
  }

  // 终点
  const last = pts[pts.length - 1]!
  const ln = segNormals[segNormals.length - 1]!
  result.push([last[0] + ln[0] * offset, last[1] + ln[1] * offset])
  return result
}

/**
 * 将折线转换为带同心圆弧过渡的 SVG path（同时返回精确几何弧长与弯头数量）：
 * - 在每个折角处计算内/外圆弧半径（按 `offset` 自动做同心半径增减，令多条平行管线转弯同心贴合！）；
 * - 使用精确圆弧命令 `A r r 0 0 sweep x y`，呈现参考图级丝滑大弯效果。
 */
export function buildFilletedSvgPath(
  rawPts: readonly Vec2[],
  baseRadius: number,
  signedOffset = 0,
): { svgPath: string; lengthPx: number; bendCount: number } {
  const pts = simplifyPolyline(rawPts)
  if (pts.length === 0) return { svgPath: '', lengthPx: 0, bendCount: 0 }
  if (pts.length === 1) {
    return {
      svgPath: `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`,
      lengthPx: 0,
      bendCount: 0,
    }
  }
  if (pts.length === 2) {
    const [a, b] = pts
    return {
      svgPath: `M ${a![0].toFixed(1)} ${a![1].toFixed(1)} L ${b![0].toFixed(1)} ${b![1].toFixed(1)}`,
      lengthPx: dist(a!, b!),
      bendCount: 0,
    }
  }

  const fmt = (n: number) => n.toFixed(1)
  const cmds: string[] = [`M ${fmt(pts[0]![0])} ${fmt(pts[0]![1])}`]
  let cur: Vec2 = pts[0]!
  let totalLen = 0
  let bendCount = 0

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!

    const d1 = dist(prev, curr)
    const d2 = dist(curr, next)
    if (d1 < 1 || d2 < 1) continue

    const u1x = (prev[0] - curr[0]) / d1
    const u1y = (prev[1] - curr[1]) / d1
    const u2x = (next[0] - curr[0]) / d2
    const u2y = (next[1] - curr[1]) / d2

    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y))
    const interiorAngle = Math.acos(dot)
    // 接近直线不画圆弧
    if (interiorAngle > Math.PI - 0.04 || interiorAngle < 0.12) {
      cmds.push(`L ${fmt(curr[0])} ${fmt(curr[1])}`)
      totalLen += dist(cur, curr)
      cur = curr
      continue
    }

    // 根据转向方向（SVG Y 轴向下：cross < 0 左转时正偏置在外圈，cross > 0 右转时负偏置在外圈）做严格同心圆弧半径补偿
    const cross =
      (curr[0] - prev[0]) * (next[1] - curr[1]) - (curr[1] - prev[1]) * (next[0] - curr[0])
    const turnSign = cross >= 0 ? 1 : -1
    const concentricR = Math.max(5, baseRadius - turnSign * signedOffset)

    const tanHalf = Math.tan(interiorAngle / 2)
    const maxTangent = Math.min(d1 * 0.46, d2 * 0.46)
    const maxR = maxTangent * tanHalf
    const r = Math.min(concentricR, maxR)

    if (r < 2.5) {
      cmds.push(`L ${fmt(curr[0])} ${fmt(curr[1])}`)
      totalLen += dist(cur, curr)
      cur = curr
      continue
    }

    const tangentLen = r / tanHalf
    const t1: Vec2 = [curr[0] + u1x * tangentLen, curr[1] + u1y * tangentLen]
    const t2: Vec2 = [curr[0] + u2x * tangentLen, curr[1] + u2y * tangentLen]
    const sweepFlag = cross > 0 ? 1 : 0
    const arcAngle = Math.PI - interiorAngle

    cmds.push(`L ${fmt(t1[0])} ${fmt(t1[1])}`)
    cmds.push(`A ${fmt(r)} ${fmt(r)} 0 0 ${sweepFlag} ${fmt(t2[0])} ${fmt(t2[1])}`)
    totalLen += dist(cur, t1) + r * arcAngle
    cur = t2
    bendCount++
  }

  const end = pts[pts.length - 1]!
  cmds.push(`L ${fmt(end[0])} ${fmt(end[1])}`)
  totalLen += dist(cur, end)
  return { svgPath: cmds.join(' '), lengthPx: totalLen, bendCount }
}

/** 正交连接两点（横平竖直工艺）：根据优先方向拆成 90° L 折线 */
function orthoBridge(a: Vec2, b: Vec2, preferHorizontalFirst: boolean): Vec2[] {
  if (Math.abs(a[0] - b[0]) < 2 || Math.abs(a[1] - b[1]) < 2) return [b]
  const mid: Vec2 = preferHorizontalFirst ? [b[0], a[1]] : [a[0], b[1]]
  return [mid, b]
}

type CircuitSpec = {
  key: string
  system: WiringSystem
  room: string
  label: string
  nodes: WiringNode[]
  /** 沿主干走到哪个拐点后分叉（-1 表示直接由箱体近端出线，如厨房/客厅底边） */
  trunkStopIndex: number
  /** 分叉排序键（决定车道由右到左的拓扑顺序，最小化交叉） */
  sortKey: number
}

function classifyBranchTrunkIndex(
  firstNode: WiringNode,
  panel: WiringPanel,
  trunk: readonly TrunkWaypoint[],
): number {
  if (trunk.length === 0) return -1
  // 厨房、玄关或就在箱体下/左近端的点位，直接近端出管更符合施工现实
  if (firstNode.y > panel.y - 105 && firstNode.x < panel.x - 10) {
    return -1
  }
  // 找到沿主干距离目标节点最近且未越过目标高度的汇流点
  let bestIdx = 0
  let bestScore = Number.POSITIVE_INFINITY
  for (let i = 0; i < trunk.length; i++) {
    const wp = trunk[i]!
    const d = Math.hypot(firstNode.x - wp.x, firstNode.y - wp.y)
    // 轻微偏好不超出目标 Y 轴太多的拐点，避免回折
    const overshoot = wp.y < firstNode.y - 90 ? 110 : 0
    const score = d + overshoot
    if (score < bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  return bestIdx
}

function buildCircuitSpecs(scene: WiringScene): CircuitSpec[] {
  const panelBySys = new Map<'strong' | 'weak', WiringPanel>()
  for (const p of scene.panels) panelBySys.set(p.system, p)
  const fallbackPanel: WiringPanel = scene.panels[0] ?? {
    id: 'panel-fallback',
    system: 'strong',
    label: '强电箱',
    x: scene.width - 68,
    y: scene.height - 96,
    side: 'right',
  }

  // 按 (system, circuitGroup ?? id) 分组，支持同室墙面底盒串接与独立专线共存
  const grouped = new Map<string, WiringNode[]>()
  for (const node of scene.nodes) {
    const key = node.circuitGroup
      ? `${node.system}:${node.circuitGroup}`
      : `${node.system}:${node.id}`
    const list = grouped.get(key)
    if (list) list.push(node)
    else grouped.set(key, [node])
  }

  const circuits: CircuitSpec[] = []
  for (const [key, rawNodes] of grouped.entries()) {
    const system = rawNodes[0]!.system
    const panel =
      system === 'weak'
        ? (panelBySys.get('weak') ?? fallbackPanel)
        : (panelBySys.get('strong') ?? fallbackPanel)

    // 同一回路内多底盒按距主干/箱体由近到远排序串接
    const trunkAnchor: Vec2 = scene.trunk[0]
      ? [scene.trunk[0].x, scene.trunk[0].y]
      : [panel.x, panel.y]
    const nodes = rawNodes
      .slice()
      .sort(
        (a, b) =>
          Math.hypot(a.x - trunkAnchor[0], a.y - trunkAnchor[1]) -
          Math.hypot(b.x - trunkAnchor[0], b.y - trunkAnchor[1]),
      )

    const primary = nodes[0]!
    const stopIdx = system === 'water' ? -1 : classifyBranchTrunkIndex(primary, panel, scene.trunk)

    // 拓扑防交叉排序（SVG Y 轴向下：主干向上走时负 offset 在左车道、正 offset 在右车道）：
    // - 左侧分支（客厅/儿童房/主卧左墙）：放最左车道（最小 sortKey），且越靠下（y 越大）越靠外侧先剥离；
    // - 正北尽头（主卫等）：居中车道；
    // - 右侧分支（餐厅/次卫/次卧）：放最右车道（最大 sortKey），且越靠下（y 越大）越靠外侧先剥离！
    const trunkRefX = stopIdx >= 0 ? scene.trunk[stopIdx]!.x : panel.x
    const dxFromTrunk = primary.x - trunkRefX
    const sortKey =
      dxFromTrunk < -25 ? -2000 - primary.y : dxFromTrunk > 25 ? 2000 + primary.y : dxFromTrunk

    const room = primary.room || '公共区域'
    const label =
      nodes.length === 1
        ? primary.label
        : `${room} · ${WIRING_SYSTEM_META[system].shortLabel}回路（${nodes.length}盒）`

    circuits.push({
      key,
      system,
      room,
      label,
      nodes,
      trunkStopIndex: stopIdx,
      sortKey,
    })
  }

  return circuits
}

/** 计算一条回路在给定模式与平行车道偏移下的完整折线点 */
function routeCircuitWaypoints(
  circuit: CircuitSpec,
  panel: WiringPanel,
  trunk: readonly TrunkWaypoint[],
  mode: WiringRouteMode,
  laneOffsetPx: number,
  directLaneIndex: number,
): Vec2[] {
  const [pnx, pny] = wallInwardNormal(panel.side)
  const panelStart: Vec2 = [panel.x, panel.y]
  const pts: Vec2[] = []

  // 给水系统：以厨房主立管为起点串联各用水点（不从强电箱出线）
  if (circuit.system === 'water') {
    const primary = circuit.nodes[0]!
    const [nx, ny] = wallInwardNormal(primary.side)
    pts.push([primary.x + nx * BOX_STUB_PX, primary.y + ny * BOX_STUB_PX], [primary.x, primary.y])
    return pts
  }

  // 1. 从强/弱电箱交错出线口水平/垂直引出，保证每条管出箱口呈同心扇形展开
  const portSpread = Math.max(-22, Math.min(22, laneOffsetPx * 0.45))
  const exitOrigin: Vec2 =
    panel.side === 'left' || panel.side === 'right'
      ? [panelStart[0], panelStart[1] + portSpread]
      : [panelStart[0] + portSpread, panelStart[1]]

  const stemClearance = 36 + Math.abs(laneOffsetPx) * 0.7
  const stemEntry: Vec2 = [exitOrigin[0] + pnx * stemClearance, exitOrigin[1] + pny * stemClearance]
  pts.push(exitOrigin)

  // 2. 近端直接走管（例如厨房专线、底部客厅电视墙弱电直连）
  if (circuit.trunkStopIndex < 0 || trunk.length === 0) {
    const first = circuit.nodes[0]!
    const isBottomBand = first.y >= panel.y - 140
    const laneYShift = (directLaneIndex - 1) * LANE_SPACING_PX

    if (isBottomBand && first.y > panel.y - 45) {
      // 厨房底端水平出箱直入厨房
      const corridorY = Math.min(panel.y - 26, first.y - 26) + laneYShift
      const kitchenTurn: Vec2 = [panel.x + pnx * (58 + directLaneIndex * 6), exitOrigin[1]]
      pts.push(kitchenTurn, [kitchenTurn[0], corridorY])
    } else {
      // 客厅底部弱电/电视墙：先向上抬一小段平行束，再水平直奔电视墙下方
      const busY = panel.y - 116 - directLaneIndex * LANE_SPACING_PX
      const busX = stemEntry[0] - directLaneIndex * LANE_SPACING_PX
      pts.push([busX, exitOrigin[1]], [busX, busY])
      const [fnx, fny] = wallInwardNormal(first.side)
      const targetApproach: Vec2 = [
        first.x + fnx * (BOX_STUB_PX + 10),
        first.y + fny * (BOX_STUB_PX + 10),
      ]
      pts.push([targetApproach[0], busY])
    }
  } else {
    // 3. 走廊主干平行成束走线：用 exact offsetPolyline 生成严格等距多车道主干！
    const rawSpine: Vec2[] = [[trunk[0]!.x, Math.max(trunk[0]!.y + 60, panel.y - 44)]]
    for (let i = 0; i <= circuit.trunkStopIndex; i++) {
      const wp = trunk[i]!
      if (mode === 'orthogonal' && rawSpine.length > 0) {
        const prev = rawSpine[rawSpine.length - 1]!
        if (Math.abs(prev[0] - wp.x) > 4 && Math.abs(prev[1] - wp.y) > 4) {
          // 横平竖直模式下主干本身严格走正交 L 形，先竖后横保持走廊干净
          rawSpine.push([prev[0], wp.y])
        }
      }
      rawSpine.push([wp.x, wp.y])
    }

    const shiftedSpine = offsetPolyline(rawSpine, laneOffsetPx)
    const spineStart = shiftedSpine[0]!
    // 箱体出线口平滑衔接主干起点（同心 L 弯）
    pts.push([spineStart[0], exitOrigin[1]], ...shiftedSpine)
  }

  // 4. 从主干末梢依次连入回路中每个贴墙半圆底盒 / 顶面居中点位（贴墙盒带垂直进盒段，顶面点直达中心）
  for (let i = 0; i < circuit.nodes.length; i++) {
    const node = circuit.nodes[i]!
    const isCenter = node.side === 'center'
    const [nx, ny] = wallInwardNormal(node.side)
    const stubDepth = isCenter ? 0 : i === 0 ? BOX_STUB_PX + 8 : BOX_STUB_PX + 14
    const approach: Vec2 = isCenter
      ? [node.x, node.y]
      : [node.x + nx * stubDepth, node.y + ny * stubDepth]
    const last = pts[pts.length - 1]!

    if (i === 0) {
      if (mode === 'orthogonal') {
        // 横平竖直：严格 90° 先竖后横（或先横后竖）直达底盒进线口
        const horizontalFirst = node.side === 'top' || node.side === 'bottom'
        pts.push(...orthoBridge(last, approach, horizontalFirst))
      } else if (isCenter) {
        pts.push(approach)
      } else {
        // 活线大弯：平滑斜向大弯切入房间，若垂直差明显则保留一段走廊纵线再顺势拐进房门
        const dx = approach[0] - last[0]
        const dy = approach[1] - last[1]
        if (
          Math.abs(dx) > 120 &&
          Math.abs(dy) > 90 &&
          (node.side === 'left' || node.side === 'right')
        ) {
          const elbowY = last[1] + dy * 0.25
          pts.push([last[0], elbowY], approach)
        } else if (
          Math.abs(dx) > 60 &&
          Math.abs(dy) > 160 &&
          (node.side === 'top' || node.side === 'bottom')
        ) {
          const midX = approach[0]
          const midY = last[1] + dy * 0.68
          pts.push([midX, midY], approach)
        } else {
          pts.push(approach)
        }
      }
      if (!isCenter) pts.push([node.x, node.y])
    } else {
      // 同回路下一底盒串接：贴墙底盒垂直退回室内一小段，顶面居中点位直接顺滑串接
      const prevNode = circuit.nodes[i - 1]!
      const prevCenter = prevNode.side === 'center'
      const [pnx2, pny2] = wallInwardNormal(prevNode.side)
      const backDepth = prevNode.side === node.side ? 42 : 34
      const retreat: Vec2 = prevCenter
        ? [prevNode.x, prevNode.y]
        : [prevNode.x + pnx2 * backDepth, prevNode.y + pny2 * backDepth]
      const nextApproach: Vec2 = isCenter
        ? [node.x, node.y]
        : [node.x + nx * backDepth, node.y + ny * backDepth]
      if (!prevCenter) pts.push(retreat)
      if (mode === 'orthogonal') {
        pts.push(
          ...orthoBridge(
            retreat,
            nextApproach,
            prevNode.side === 'top' || prevNode.side === 'bottom',
          ),
        )
      } else {
        pts.push(nextApproach)
      }
      if (!isCenter) pts.push([node.x, node.y])
    }
  }

  return simplifyPolyline(pts, 2.5)
}

/** 计算给水冷热管网络（从厨房主立管向卫浴与阳台分水） */
function routeWaterConduits(scene: WiringScene, mode: WiringRouteMode): ComputedConduit[] {
  const waterNodes = scene.nodes.filter((n) => n.system === 'water')
  if (waterNodes.length <= 1) return []
  // 选取厨房用水点或最靠下方的给水点作为总立管入口
  const riser =
    waterNodes.find((n) => n.room.includes('厨房')) ??
    waterNodes.slice().sort((a, b) => b.y - a.y)[0]!
  const targets = waterNodes.filter((n) => n.id !== riser.id)
  const baseRadius = mode === 'sweep' ? 24 : 8

  return targets.map((target, idx) => {
    const start: Vec2 = [riser.x, riser.y]
    const end: Vec2 = [target.x, target.y]
    const rawPts: Vec2[] = [start]
    if (mode === 'orthogonal') {
      rawPts.push(...orthoBridge(start, end, false))
    } else {
      const midX = scene.trunk[2]?.x ?? (start[0] + end[0]) / 2
      rawPts.push([start[0], start[1] - 32], [midX + 26 + idx * 5, target.y + 24], end)
    }
    const { svgPath, lengthPx, bendCount } = buildFilletedSvgPath(rawPts, baseRadius, idx * 4)
    const lengthMeters = Math.round(((lengthPx * scene.mmPerPx) / 1000 + 1.4) * 10) / 10
    return {
      id: `conduit-water-${target.id}`,
      system: 'water',
      circuitKey: `water:${target.id}`,
      label: `${target.room} · ${target.label}`,
      room: target.room || '卫浴/厨房',
      pipeSpec: WIRING_SYSTEM_META.water.pipeSpec,
      usesTrunk: false,
      laneIndex: idx,
      laneOffsetPx: idx * 5,
      nodeIds: [riser.id, target.id],
      waypoints: rawPts,
      svgPath,
      lengthPx,
      lengthMeters,
      wireMeters: 0,
      bendCount,
    }
  })
}

function computeSingleModeLayout(
  scene: WiringScene,
  mode: WiringRouteMode,
): { conduits: ComputedConduit[]; totals: { strong: number; weak: number; water: number } } {
  const panelBySys = new Map<'strong' | 'weak', WiringPanel>()
  for (const p of scene.panels) panelBySys.set(p.system, p)
  const strongPanel: WiringPanel = panelBySys.get('strong') ?? {
    id: 'panel-strong',
    system: 'strong',
    label: '强电箱',
    x: scene.width - 68,
    y: scene.height - 96,
    side: 'right',
  }
  const weakPanel: WiringPanel = panelBySys.get('weak') ?? {
    id: 'panel-weak',
    system: 'weak',
    label: '弱电箱',
    x: strongPanel.x,
    y: Math.max(80, strongPanel.y - 52),
    side: strongPanel.side,
  }

  const allCircuits = buildCircuitSpecs(scene).filter((c) => c.system !== 'water')
  const strongTrunk = allCircuits
    .filter((c) => c.system === 'strong' && c.trunkStopIndex >= 0)
    .sort((a, b) => a.sortKey - b.sortKey)
  const strongDirect = allCircuits
    .filter((c) => c.system === 'strong' && c.trunkStopIndex < 0)
    .sort((a, b) => a.nodes[0]!.x - b.nodes[0]!.x)
  const weakTrunk = allCircuits
    .filter((c) => c.system === 'weak' && c.trunkStopIndex >= 0)
    .sort((a, b) => a.sortKey - b.sortKey)
  const weakDirect = allCircuits
    .filter((c) => c.system === 'weak' && c.trunkStopIndex < 0)
    .sort((a, b) => a.nodes[0]!.x - b.nodes[0]!.x)

  const baseRadius = mode === 'sweep' ? SWEEP_BASE_RADIUS_PX : ORTHO_BASE_RADIUS_PX
  const conduits: ComputedConduit[] = []

  // 强电主干管束：沿主干右侧向左侧等距排布（lane 0 为最右，lane N-1 为最左）
  const strongStartOffset = -((strongTrunk.length - 1) * LANE_SPACING_PX) * 0.35
  const strongLeftMostOffset =
    strongTrunk.length > 0 ? strongStartOffset + (strongTrunk.length - 1) * LANE_SPACING_PX : 0

  const emitConduit = (
    c: CircuitSpec,
    panel: WiringPanel,
    laneIdx: number,
    laneOffset: number,
    directIdx: number,
  ) => {
    const waypoints = routeCircuitWaypoints(c, panel, scene.trunk, mode, laneOffset, directIdx)
    const { svgPath, lengthPx, bendCount } = buildFilletedSvgPath(waypoints, baseRadius, laneOffset)
    const flatMeters = (lengthPx * scene.mmPerPx) / 1000
    const verticalMeters = PANEL_DROP_METERS + c.nodes.length * VERTICAL_DROP_METERS_PER_BOX
    const lengthMeters = Math.round((flatMeters + verticalMeters) * 10) / 10
    const meta = WIRING_SYSTEM_META[c.system]
    const wireMeters = Math.round(lengthMeters * meta.wireMultiplier * 10) / 10
    conduits.push({
      id: `conduit-${c.key}`,
      system: c.system,
      circuitKey: c.key,
      label: c.label,
      room: c.room,
      pipeSpec: meta.pipeSpec,
      usesTrunk: c.trunkStopIndex >= 0 && scene.trunk.length > 0,
      laneIndex: laneIdx,
      laneOffsetPx: laneOffset,
      nodeIds: c.nodes.map((n) => n.id),
      waypoints,
      svgPath,
      lengthPx,
      lengthMeters,
      wireMeters,
      bendCount,
    })
  }

  strongTrunk.forEach((c, i) => {
    const offset = strongStartOffset + i * LANE_SPACING_PX
    emitConduit(c, strongPanel, i, offset, 0)
  })
  strongDirect.forEach((c, i) => {
    emitConduit(c, strongPanel, strongTrunk.length + i, i * LANE_SPACING_PX, i)
  })

  // 弱电主干管束：与强电最外侧车道保持 STRONG_WEAK_CLEARANCE_PX 独立安全间距！
  const weakBaseOffset = strongLeftMostOffset + STRONG_WEAK_CLEARANCE_PX
  weakTrunk.forEach((c, i) => {
    const offset = weakBaseOffset + i * LANE_SPACING_PX
    emitConduit(c, weakPanel, i, offset, 0)
  })
  weakDirect.forEach((c, i) => {
    emitConduit(c, weakPanel, weakTrunk.length + i, i * LANE_SPACING_PX, i)
  })

  // 可选给水管
  conduits.push(...routeWaterConduits(scene, mode))

  const sumBy = (sys: WiringSystem) =>
    Math.round(
      conduits.filter((c) => c.system === sys).reduce((s, c) => s + c.lengthMeters, 0) * 10,
    ) / 10

  return {
    conduits,
    totals: {
      strong: sumBy('strong'),
      weak: sumBy('weak'),
      water: sumBy('water'),
    },
  }
}

/** 计算指定布管模式下的全部平行管束路径与工程量估算（含双模式省管对比） */
export function computeWiringLayout(
  scene: WiringScene,
  mode: WiringRouteMode,
): ComputedWiringLayout {
  const current = computeSingleModeLayout(scene, mode)
  const otherMode: WiringRouteMode = mode === 'sweep' ? 'orthogonal' : 'sweep'
  const other = computeSingleModeLayout(scene, otherMode)

  const curElec = current.totals.strong + current.totals.weak
  const otherElec = other.totals.strong + other.totals.weak
  const savedMetersVsOther = Math.round((otherElec - curElec) * 10) / 10
  const savedPercentVsOther =
    otherElec > 0.1 ? Math.round(((otherElec - curElec) / otherElec) * 1000) / 10 : 0

  const byRoomMap = new Map<string, RoomWiringSummary>()
  const ensureRoom = (name: string): RoomWiringSummary => {
    const key = name.trim() || '公共区域'
    let row = byRoomMap.get(key)
    if (!row) {
      row = {
        room: key,
        strongMeters: 0,
        weakMeters: 0,
        waterMeters: 0,
        strongBoxes: 0,
        weakBoxes: 0,
        waterPoints: 0,
        circuitIds: [],
      }
      byRoomMap.set(key, row)
    }
    return row
  }

  for (const node of scene.nodes) {
    const row = ensureRoom(node.room)
    if (node.system === 'strong') row.strongBoxes++
    else if (node.system === 'weak') row.weakBoxes++
    else row.waterPoints++
  }

  for (const c of current.conduits) {
    const row = ensureRoom(c.room)
    if (c.system === 'strong')
      row.strongMeters = Math.round((row.strongMeters + c.lengthMeters) * 10) / 10
    else if (c.system === 'weak')
      row.weakMeters = Math.round((row.weakMeters + c.lengthMeters) * 10) / 10
    else row.waterMeters = Math.round((row.waterMeters + c.lengthMeters) * 10) / 10
    if (!row.circuitIds.includes(c.id)) row.circuitIds.push(c.id)
  }

  const byRoom = [...byRoomMap.values()].sort(
    (a, b) =>
      b.strongMeters + b.weakMeters - (a.strongMeters + a.weakMeters) ||
      a.room.localeCompare(b.room, 'zh-CN'),
  )

  const sumWire = (sys: 'strong' | 'weak') =>
    Math.round(
      current.conduits.filter((c) => c.system === sys).reduce((s, c) => s + c.wireMeters, 0) * 10,
    ) / 10

  return {
    mode,
    conduits: current.conduits,
    estimate: {
      strongPipeMeters: current.totals.strong,
      weakPipeMeters: current.totals.weak,
      waterPipeMeters: current.totals.water,
      strongWireMeters: sumWire('strong'),
      weakWireMeters: sumWire('weak'),
      strongBoxCount: scene.nodes.filter((n) => n.system === 'strong').length,
      weakBoxCount: scene.nodes.filter((n) => n.system === 'weak').length,
      waterPointCount: scene.nodes.filter((n) => n.system === 'water').length,
      circuitCount: current.conduits.length,
      byRoom,
      savedMetersVsOther,
      savedPercentVsOther,
    },
  }
}
