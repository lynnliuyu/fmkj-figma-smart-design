/**
 * 《水电活线布管避坑模拟器》纯几何布管与装修避坑评分引擎（零后端 / 零外部依赖）。
 *
 * - 110㎡ 三室两厅二卫交互户型（860 × 680 画布，1px ≈ 12.2mm）
 * - 多车道走廊成束并行布管（强电红管 #DC2626 / 弱电蓝管 #2563EB，规范隔离间距）
 * - 实时双工艺计算：活线大弯（sweep）vs 横平竖直（orthogonal）
 * - 强弱电盒防干扰间距预警 + 4 项装修避坑挑战实时评分
 */

export type WiringSystem = 'strong' | 'weak'
export type WiringMode = 'sweep' | 'orthogonal'
export type Vec2 = readonly [number, number]

export interface RoomZone {
  id: string
  name: string
  sub: string
  x: number
  y: number
  w: number
  h: number
  core?: boolean
}

export interface WiringNode {
  id: string
  system: WiringSystem
  label: string
  room: string
  x: number
  y: number
  preset?: boolean
}

export interface WiringPanel {
  id: string
  system: WiringSystem
  label: string
  x: number
  y: number
}

export interface ComputedConduit {
  id: string
  nodeId: string
  system: WiringSystem
  label: string
  room: string
  waypoints: Vec2[]
  svgPath: string
  lengthMeters: number
  wireMeters: number
  deadBends: number
}

export interface ProximityWarning {
  strongId: string
  weakId: string
  strongLabel: string
  weakLabel: string
  distanceCm: number
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface ModeMetrics {
  mode: WiringMode
  conduits: ComputedConduit[]
  strongMeters: number
  weakMeters: number
  totalMeters: number
  wireMeters: number
  strongCount: number
  weakCount: number
  deadBends: number
  pullabilityPct: number
  estimatedCostYuan: number
  byRoom: Array<{ room: string; strongMeters: number; weakMeters: number; boxes: number }>
}

export interface ChallengeItem {
  id: string
  title: string
  detail: string
  points: number
  maxPoints: number
  passed: boolean
}

export interface ChallengeReport {
  score: number
  grade: 'S' | 'A' | 'B' | 'C'
  title: string
  subtitle: string
  checks: ChallengeItem[]
  warnings: ProximityWarning[]
}

export interface DualSimulationResult {
  active: ModeMetrics
  sweep: ModeMetrics
  orthogonal: ModeMetrics
  savedMeters: number
  savedBends: number
  savedCostYuan: number
  savedPct: number
  challenge: ChallengeReport
}

export const CANVAS_W = 860
export const CANVAS_H = 680
export const MM_PER_PX = 12.2 // 860px ≈ 10.5m, 680px ≈ 8.3m
export const SAFE_SEPARATION_CM = 30
export const SAFE_SEPARATION_PX = (SAFE_SEPARATION_CM * 10) / MM_PER_PX

export const FLOOR_BOUNDS = { x: 42, y: 40, w: 776, h: 600 }

export const ROOM_ZONES: readonly RoomZone[] = [
  { id: 'master', name: '主卧', sub: '18.5㎡', x: 42, y: 40, w: 266, h: 244, core: true },
  { id: 'master-bath', name: '主卫', sub: '5.8㎡', x: 308, y: 40, w: 132, h: 170 },
  { id: 'guest-bath', name: '客卫', sub: '4.9㎡', x: 440, y: 40, w: 126, h: 170 },
  { id: 'kitchen', name: '厨房', sub: '8.2㎡', x: 566, y: 40, w: 252, h: 210, core: true },
  { id: 'corridor', name: '过道', sub: '主干通道', x: 308, y: 210, w: 258, h: 98 },
  { id: 'dining', name: '餐厅', sub: '12.6㎡', x: 566, y: 250, w: 252, h: 170, core: true },
  { id: 'entry', name: '玄关', sub: '强弱电箱', x: 676, y: 420, w: 142, h: 220 },
  { id: 'second', name: '次卧', sub: '13.4㎡', x: 42, y: 284, w: 236, h: 196, core: true },
  { id: 'study', name: '书房', sub: '10.2㎡', x: 42, y: 480, w: 236, h: 160, core: true },
  { id: 'living', name: '客厅', sub: '26.4㎡', x: 278, y: 308, w: 398, h: 252, core: true },
  { id: 'balcony', name: '观景阳台', sub: '7.5㎡', x: 278, y: 560, w: 398, h: 80 },
]

export const WALL_RECTS: ReadonlyArray<{ x: number; y: number; w: number; h: number }> = [
  // 外墙
  { x: 36, y: 34, w: 788, h: 10 },
  { x: 36, y: 636, w: 788, h: 10 },
  { x: 36, y: 34, w: 10, h: 612 },
  { x: 814, y: 34, w: 10, h: 612 },
  // 内部承重与隔墙（留门洞）
  { x: 304, y: 44, w: 7, h: 174 },
  { x: 304, y: 258, w: 7, h: 54 },
  { x: 436, y: 44, w: 6, h: 168 },
  { x: 562, y: 44, w: 7, h: 172 },
  { x: 308, y: 206, w: 48, h: 6 },
  { x: 400, y: 206, w: 82, h: 6 },
  { x: 526, y: 206, w: 40, h: 6 },
  { x: 566, y: 246, w: 94, h: 6 },
  { x: 726, y: 246, w: 88, h: 6 },
  { x: 46, y: 280, w: 262, h: 7 },
  { x: 274, y: 287, w: 7, h: 52 },
  { x: 274, y: 392, w: 7, h: 92 },
  { x: 274, y: 534, w: 7, h: 102 },
  { x: 46, y: 476, w: 232, h: 6 },
  { x: 672, y: 420, w: 7, h: 88 },
  { x: 672, y: 560, w: 7, h: 76 },
  { x: 280, y: 556, w: 120, h: 5 },
  { x: 556, y: 556, w: 118, h: 5 },
]

export const WINDOWS: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number }> = [
  { x1: 110, y1: 39, x2: 240, y2: 39 },
  { x1: 635, y1: 39, x2: 755, y2: 39 },
  { x1: 41, y1: 335, x2: 41, y2: 430 },
  { x1: 41, y1: 520, x2: 41, y2: 605 },
  { x1: 330, y1: 641, x2: 625, y2: 641 },
]

export const PANELS: readonly WiringPanel[] = [
  { id: 'panel-strong', system: 'strong', label: '强电箱', x: 786, y: 458 },
  { id: 'panel-weak', system: 'weak', label: '弱电箱', x: 786, y: 518 },
]

/** 走廊主干中心点（从玄关口沿过道水平延展至客厅与卧室口） */
const TRUNK_ENTRY_X = 638
const TRUNK_CORRIDOR_Y = 266

export function detectRoom(x: number, y: number): string {
  for (const r of ROOM_ZONES) {
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      return r.name
    }
  }
  return '室内空间'
}

export function createInitialNodes(): WiringNode[] {
  const seeds: Array<{ system: WiringSystem; label: string; x: number; y: number }> = [
    // 强电（红盒）
    { system: 'strong', label: '客厅主灯双控', x: 598, y: 344 },
    { system: 'strong', label: '电视背景墙插座', x: 416, y: 534 },
    { system: 'strong', label: '沙发侧边插座', x: 446, y: 344 },
    { system: 'strong', label: '餐厅岛台插座', x: 682, y: 334 },
    { system: 'strong', label: '厨房4平方专线', x: 722, y: 124 },
    { system: 'strong', label: '冰箱独立回路', x: 618, y: 194 },
    { system: 'strong', label: '主卧床头双控', x: 146, y: 112 },
    { system: 'strong', label: '主卧空调专线', x: 96, y: 224 },
    { system: 'strong', label: '主卫智能马桶', x: 368, y: 128 },
    { system: 'strong', label: '客卫风暖浴霸', x: 500, y: 128 },
    { system: 'strong', label: '次卧床头插座', x: 146, y: 358 },
    { system: 'strong', label: '书房电脑五孔', x: 110, y: 556 },
    { system: 'strong', label: '阳台洗烘套装', x: 352, y: 608 },
    // 弱电（蓝盒）
    { system: 'weak', label: '客厅电视千兆口', x: 526, y: 534 },
    { system: 'weak', label: '过道吸顶 WiFi AP', x: 432, y: 266 },
    { system: 'weak', label: '主卧面板 AP', x: 214, y: 186 },
    { system: 'weak', label: '次卧网口', x: 208, y: 398 },
    { system: 'weak', label: '书房双千兆网口', x: 206, y: 556 },
  ]
  return seeds.map((s, idx) => ({
    id: `node-${idx + 1}`,
    system: s.system,
    label: s.label,
    room: detectRoom(s.x, s.y),
    x: s.x,
    y: s.y,
    preset: true,
  }))
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1])
}

/** 将折线转成圆角 SVG path（活线大弯采用大半径圆弧，横平竖直采用紧致 90° 弯头） */
function buildRoundedSvgPath(pts: Vec2[], cornerRadius: number): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`

  // 去除极短重复点
  const clean: Vec2[] = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    if (dist(clean[clean.length - 1], pts[i]) > 1.5) clean.push(pts[i])
  }
  if (clean.length === 1) return `M ${clean[0][0].toFixed(1)} ${clean[0][1].toFixed(1)}`
  if (clean.length === 2) {
    return `M ${clean[0][0].toFixed(1)} ${clean[0][1].toFixed(1)} L ${clean[1][0].toFixed(1)} ${clean[1][1].toFixed(1)}`
  }

  let d = `M ${clean[0][0].toFixed(1)} ${clean[0][1].toFixed(1)}`
  for (let i = 1; i < clean.length - 1; i++) {
    const prev = clean[i - 1]
    const curr = clean[i]
    const next = clean[i + 1]
    const d1 = dist(prev, curr)
    const d2 = dist(curr, next)
    const r = Math.min(cornerRadius, d1 * 0.44, d2 * 0.44)
    if (r < 2) {
      d += ` L ${curr[0].toFixed(1)} ${curr[1].toFixed(1)}`
      continue
    }
    const p1x = curr[0] + ((prev[0] - curr[0]) / d1) * r
    const p1y = curr[1] + ((prev[1] - curr[1]) / d1) * r
    const p2x = curr[0] + ((next[0] - curr[0]) / d2) * r
    const p2y = curr[1] + ((next[1] - curr[1]) / d2) * r
    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${curr[0].toFixed(1)} ${curr[1].toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`
  }
  const last = clean[clean.length - 1]
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`
  return d
}

function polylineLengthPx(pts: Vec2[]): number {
  let sum = 0
  for (let i = 1; i < pts.length; i++) sum += dist(pts[i - 1], pts[i])
  return sum
}

/** 计算显著急拐弯（偏转角 >= 55°）数量；活线大弯经大半径圆弧化后死弯计为 0 */
function countSharpBends(pts: Vec2[], mode: WiringMode): number {
  if (mode === 'sweep') {
    // 活线大弯：走廊采用大圆弧，仅在极少数强制折返（> 115°）计 1 处折弯
    let sharp = 0
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      const c = pts[i + 1]
      const v1x = b[0] - a[0]
      const v1y = b[1] - a[1]
      const v2x = c[0] - b[0]
      const v2y = c[1] - b[1]
      const m1 = Math.hypot(v1x, v1y)
      const m2 = Math.hypot(v2x, v2y)
      if (m1 < 6 || m2 < 6) continue
      const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)))
      const turnDeg = (Math.acos(cos) * 180) / Math.PI
      if (turnDeg > 115) sharp++
    }
    return sharp
  }
  // 横平竖直：每个 90° 拐角均为死弯，再加上下墙常规 2 处 90° 弯头
  let bends = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const c = pts[i + 1]
    const v1x = b[0] - a[0]
    const v1y = b[1] - a[1]
    const v2x = c[0] - b[0]
    const v2y = c[1] - b[1]
    const m1 = Math.hypot(v1x, v1y)
    const m2 = Math.hypot(v2x, v2y)
    if (m1 < 5 || m2 < 5) continue
    const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)))
    const turnDeg = (Math.acos(cos) * 180) / Math.PI
    if (turnDeg >= 55) bends++
  }
  return bends + 1
}

function buildConduitWaypoints(
  panel: WiringPanel,
  node: WiringNode,
  laneIndex: number,
  mode: WiringMode,
): Vec2[] {
  const start: Vec2 = [panel.x, panel.y]
  const end: Vec2 = [node.x, node.y]
  const isStrong = node.system === 'strong'

  // 强电车道偏上 / 偏内，弱电车道保持 16px 隔离带
  const laneStep = 5.5
  const baseShift = isStrong ? -12 : 12
  const laneOffset = baseShift + (isStrong ? -laneIndex * laneStep : laneIndex * laneStep)

  if (mode === 'sweep') {
    // 活线大弯：近端直接顺滑单弧直达，远端沿走廊大半径斜切分叉，零 90° 死弯
    const dx = end[0] - start[0]
    const dy = end[1] - start[1]
    const directDist = Math.hypot(dx, dy)
    if (directDist < 230) {
      // 近玄关/餐厅/客厅近端：1 处大半径自然过渡点
      const midX = start[0] + dx * 0.45
      const midY = start[1] + dy * 0.35 + laneOffset * 0.35
      return [start, [midX, midY], end]
    }
    const trunkX = TRUNK_ENTRY_X + (isStrong ? -10 : 12) + laneOffset * 0.22
    const trunkY = TRUNK_CORRIDOR_Y + Math.max(-34, Math.min(34, laneOffset * 0.72))
    if (end[1] > 320 && end[0] > 270) {
      // 客厅与阳台区：从玄关直接顺滑大斜线直奔目标（最体现点对点省管优势）
      const pivotX = Math.max(end[0] + 45, Math.min(start[0] - 58, (start[0] + end[0]) * 0.56))
      const pivotY = start[1] + (end[1] - start[1]) * 0.42 + laneOffset * 0.3
      return [start, [pivotX, pivotY], end]
    }
    // 卧室 / 卫生间 / 书房 / 厨房：经走廊主干斜出大弯
    const branchX = Math.max(255, Math.min(trunkX - 36, end[0] + 74))
    return [start, [trunkX, start[1] + (trunkY - start[1]) * 0.55], [branchX, trunkY], end]
  }

  // 横平竖直（传统工艺）：必须贴墙/沿通道严格正交 90° 走线，弯头多、管路长
  const hallX =
    TRUNK_ENTRY_X + (isStrong ? -12 : 14) + Math.max(-24, Math.min(24, laneOffset * 0.45))
  const hallY = TRUNK_CORRIDOR_Y + Math.max(-38, Math.min(38, laneOffset * 0.78))
  const lowerBusY = 442 + (isStrong ? -10 : 12) + Math.max(-20, Math.min(20, laneOffset * 0.4))

  if (end[1] >= 310 && end[0] >= 275) {
    // 客厅 / 阳台 / 玄关：先水平到玄关竖通道，再折到下横槽，再垂直入盒
    return [start, [hallX, start[1]], [hallX, lowerBusY], [end[0], lowerBusY], end]
  }
  // 卧室 / 厨卫 / 书房：经玄关竖槽 → 过道主横槽 → 垂直入房 → 贴墙折入底盒
  const roomDropX = end[0] < 280 ? 290 + (isStrong ? -6 : 8) + laneIndex * 2.2 : end[0]
  if (end[0] < 280) {
    return [start, [hallX, start[1]], [hallX, hallY], [roomDropX, hallY], [roomDropX, end[1]], end]
  }
  return [start, [hallX, start[1]], [hallX, hallY], [end[0], hallY], end]
}

function computeModeMetrics(nodes: readonly WiringNode[], mode: WiringMode): ModeMetrics {
  const strongPanel = PANELS[0]
  const weakPanel = PANELS[1]

  // 按房间排序分配车道，减少视觉交叉
  const strongNodes = nodes
    .filter((n) => n.system === 'strong')
    .sort((a, b) => a.y - b.y || a.x - b.x)
  const weakNodes = nodes.filter((n) => n.system === 'weak').sort((a, b) => a.y - b.y || a.x - b.x)

  const conduits: ComputedConduit[] = []
  const roomMap = new Map<string, { strongMeters: number; weakMeters: number; boxes: number }>()

  const processList = (list: WiringNode[], panel: WiringPanel) => {
    list.forEach((node, idx) => {
      const waypoints = buildConduitWaypoints(panel, node, idx % 6, mode)
      const svgPath = buildRoundedSvgPath(waypoints, mode === 'sweep' ? 54 : 11)
      const planMeters = (polylineLengthPx(waypoints) * MM_PER_PX) / 1000
      // 含标准上下墙返高：活线大弯返高约 2.1m，横平竖直绕墙返高约 2.7m
      const verticalAllowance = mode === 'sweep' ? 2.1 : 2.7
      const lengthMeters = round1(planMeters + verticalAllowance)
      const wireMeters = round1(
        node.system === 'strong' ? lengthMeters * 3.05 : lengthMeters * 1.08,
      )
      const deadBends = countSharpBends(waypoints, mode)

      conduits.push({
        id: `c-${mode}-${node.id}`,
        nodeId: node.id,
        system: node.system,
        label: node.label,
        room: node.room,
        waypoints,
        svgPath,
        lengthMeters,
        wireMeters,
        deadBends,
      })

      const cur = roomMap.get(node.room) ?? { strongMeters: 0, weakMeters: 0, boxes: 0 }
      cur.boxes += 1
      if (node.system === 'strong') cur.strongMeters = round1(cur.strongMeters + lengthMeters)
      else cur.weakMeters = round1(cur.weakMeters + lengthMeters)
      roomMap.set(node.room, cur)
    })
  }

  processList(strongNodes, strongPanel)
  processList(weakNodes, weakPanel)

  const strongMeters = round1(
    conduits.filter((c) => c.system === 'strong').reduce((s, c) => s + c.lengthMeters, 0),
  )
  const weakMeters = round1(
    conduits.filter((c) => c.system === 'weak').reduce((s, c) => s + c.lengthMeters, 0),
  )
  const totalMeters = round1(strongMeters + weakMeters)
  const wireMeters = round1(conduits.reduce((s, c) => s + c.wireMeters, 0))
  const deadBends = conduits.reduce((s, c) => s + c.deadBends, 0)
  const avgDeadBends = conduits.length > 0 ? deadBends / conduits.length : 0
  const pullabilityPct =
    mode === 'sweep'
      ? Math.max(88, Math.min(99, Math.round(98 - avgDeadBends * 6)))
      : Math.max(32, Math.min(64, Math.round(62 - avgDeadBends * 7)))

  // 参考单价估算：强电管线工料 ¥52/m，弱电 ¥44/m，底盒 ¥35/个，90° 急弯损耗工时 ¥14/弯
  const estimatedCostYuan = Math.round(
    strongMeters * 52 + weakMeters * 44 + nodes.length * 35 + deadBends * 14,
  )

  const byRoom = [...roomMap.entries()]
    .map(([room, data]) => ({ room, ...data }))
    .sort((a, b) => b.strongMeters + b.weakMeters - (a.strongMeters + a.weakMeters))

  return {
    mode,
    conduits,
    strongMeters,
    weakMeters,
    totalMeters,
    wireMeters,
    strongCount: strongNodes.length,
    weakCount: weakNodes.length,
    deadBends,
    pullabilityPct,
    estimatedCostYuan,
    byRoom,
  }
}

export function detectProximityWarnings(nodes: readonly WiringNode[]): ProximityWarning[] {
  const strong = nodes.filter((n) => n.system === 'strong')
  const weak = nodes.filter((n) => n.system === 'weak')
  const warnings: ProximityWarning[] = []
  for (const s of strong) {
    for (const w of weak) {
      const dPx = Math.hypot(s.x - w.x, s.y - w.y)
      if (dPx < SAFE_SEPARATION_PX) {
        warnings.push({
          strongId: s.id,
          weakId: w.id,
          strongLabel: s.label,
          weakLabel: w.label,
          distanceCm: Math.max(1, Math.round((dPx * MM_PER_PX) / 10)),
          x1: s.x,
          y1: s.y,
          x2: w.x,
          y2: w.y,
        })
      }
    }
  }
  return warnings
}

export function evaluateWiringSimulation(
  nodes: readonly WiringNode[],
  activeMode: WiringMode,
): DualSimulationResult {
  const sweep = computeModeMetrics(nodes, 'sweep')
  const orthogonal = computeModeMetrics(nodes, 'orthogonal')
  const active = activeMode === 'sweep' ? sweep : orthogonal

  const savedMeters = round1(Math.max(0, orthogonal.totalMeters - sweep.totalMeters))
  const savedBends = Math.max(0, orthogonal.deadBends - sweep.deadBends)
  const savedCostYuan = Math.max(0, orthogonal.estimatedCostYuan - sweep.estimatedCostYuan)
  const savedPct =
    orthogonal.totalMeters > 0 ? Math.round((savedMeters / orthogonal.totalMeters) * 100) : 0

  const warnings = detectProximityWarnings(nodes)
  const coreRoomNames = ROOM_ZONES.filter((r) => r.core).map((r) => r.name)
  const coveredCoreRooms = coreRoomNames.filter((name) => nodes.some((n) => n.room === name))

  const checks: ChallengeItem[] = [
    {
      id: 'craft',
      title: '选用活线大弯避坑工艺',
      detail:
        activeMode === 'sweep'
          ? `已启用活线大弯，较横平竖直立省 ${savedMeters} m（约 ¥${savedCostYuan}）`
          : `当前为横平竖直，多绕管 ${savedMeters} m，切换活线大弯即可拿满 30 分`,
      points: activeMode === 'sweep' ? 30 : 10,
      maxPoints: 30,
      passed: activeMode === 'sweep',
    },
    {
      id: 'isolation',
      title: '强弱电底盒安全间距 ≥ 30cm',
      detail:
        warnings.length === 0
          ? '所有强弱电盒均满足防干扰间距规范'
          : `检测到 ${warnings.length} 处强弱电盒过近（<30cm），拖动分开防信号干扰`,
      points: warnings.length === 0 ? 25 : Math.max(5, 25 - warnings.length * 10),
      maxPoints: 25,
      passed: warnings.length === 0,
    },
    {
      id: 'coverage',
      title: '核心六大空间全覆盖',
      detail: `已覆盖 ${coveredCoreRooms.length}/${coreRoomNames.length} 个核心空间（客/餐/厨/主卧/次卧/书房）`,
      points: Math.round((coveredCoreRooms.length / coreRoomNames.length) * 25),
      maxPoints: 25,
      passed: coveredCoreRooms.length === coreRoomNames.length,
    },
    {
      id: 'bends',
      title: '死弯数控制（活线可抽拉）',
      detail:
        active.deadBends <= 12
          ? `当前仅 ${active.deadBends} 处死弯，活线抽拉顺畅（可抽拉率 ${active.pullabilityPct}%）`
          : `当前高达 ${active.deadBends} 处 90° 死弯，日后换线极易卡死`,
      points:
        active.deadBends <= 12 ? 20 : Math.max(4, 20 - Math.round((active.deadBends - 12) / 3)),
      maxPoints: 20,
      passed: active.deadBends <= 12,
    },
  ]

  const score = Math.min(
    100,
    checks.reduce((s, c) => s + c.points, 0),
  )
  const grade: ChallengeReport['grade'] =
    score >= 90 ? 'S' : score >= 75 ? 'A' : score >= 60 ? 'B' : 'C'
  const titleMap: Record<ChallengeReport['grade'], { title: string; subtitle: string }> = {
    S: {
      title: 'S 级 · 活线大弯宗师',
      subtitle: '强弱分明、零死弯、省管省预算，施工队看了直呼行家！',
    },
    A: {
      title: 'A 级 · 精打细算避坑王',
      subtitle: '布管思路清晰，再微调细节即可封神 S 级。',
    },
    B: {
      title: 'B 级 · 稳健装修达人',
      subtitle: '已掌握基础水电布局，切到活线大弯还能再省一笔。',
    },
    C: {
      title: 'C 级 · 防踩坑见习生',
      subtitle: '横平竖直弯头多、绕管长，快切「活线大弯」试试省管对比！',
    },
  }

  return {
    active,
    sweep,
    orthogonal,
    savedMeters,
    savedBends,
    savedCostYuan,
    savedPct,
    challenge: {
      score,
      grade,
      title: titleMap[grade].title,
      subtitle: titleMap[grade].subtitle,
      checks,
      warnings,
    },
  }
}

/** 纯前端离屏 Canvas 绘制成绩分享卡 PNG（100% 离线，零外部域名/二维码/水印） */
export function renderScoreCardPng(result: DualSimulationResult): string {
  const w = 900
  const h = 1140
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  // 背景
  const bg = ctx.createLinearGradient(0, 0, w, h)
  bg.addColorStop(0, '#0f172a')
  bg.addColorStop(1, '#1e293b')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  // 装饰极细网格
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)'
  ctx.lineWidth = 1
  for (let x = 40; x < w; x += 40) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, h)
    ctx.stroke()
  }
  for (let y = 40; y < h; y += 40) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
    ctx.stroke()
  }

  // 主卡片
  const pad = 52
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, 28)
  ctx.fill()

  // 顶部标签
  ctx.fillStyle = '#eff6ff'
  ctx.beginPath()
  ctx.roundRect(96, 98, 250, 42, 21)
  ctx.fill()
  ctx.fillStyle = '#1d4ed8'
  ctx.font = '600 20px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText('水电活线布管避坑挑战', 120, 126)

  // 评级大徽章
  const gradeColors: Record<string, string> = {
    S: '#dc2626',
    A: '#2563eb',
    B: '#059669',
    C: '#d97706',
  }
  const gc = gradeColors[result.challenge.grade] ?? '#2563eb'
  ctx.fillStyle = gc
  ctx.beginPath()
  ctx.roundRect(650, 92, 152, 152, 32)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = '800 84px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(result.challenge.grade, 726, 192)
  ctx.font = '600 20px "PingFang SC", sans-serif'
  ctx.fillText(`${result.challenge.score} 分`, 726, 228)
  ctx.textAlign = 'left'

  // 称号与副标
  ctx.fillStyle = '#0f172a'
  ctx.font = '700 42px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(result.challenge.title, 96, 204)
  ctx.fillStyle = '#64748b'
  ctx.font = '400 22px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(result.challenge.subtitle, 96, 252)

  // 对比数据三宫格
  const cards = [
    {
      label: '活线大弯省管',
      val: `${result.savedMeters} m`,
      sub: `较横平竖直少绕 ${result.savedPct}%`,
      accent: '#dc2626',
    },
    {
      label: '参考立省预算',
      val: `¥${result.savedCostYuan.toLocaleString('zh-CN')}`,
      sub: `少拐 ${result.savedBends} 个 90° 死弯`,
      accent: '#2563eb',
    },
    {
      label: '活线可抽拉度',
      val: `${result.active.pullabilityPct}%`,
      sub: `${result.active.strongCount} 强电盒 + ${result.active.weakCount} 弱电盒`,
      accent: '#059669',
    },
  ]
  cards.forEach((card, i) => {
    const cx = 96 + i * 242
    const cy = 304
    ctx.fillStyle = '#f8fafc'
    ctx.strokeStyle = '#e2e8f0'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(cx, cy, 224, 156, 18)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = '#64748b'
    ctx.font = '500 20px "PingFang SC", sans-serif'
    ctx.fillText(card.label, cx + 20, cy + 40)
    ctx.fillStyle = card.accent
    ctx.font = '700 38px system-ui, sans-serif'
    ctx.fillText(card.val, cx + 20, cy + 96)
    ctx.fillStyle = '#64748b'
    ctx.font = '400 17px "PingFang SC", sans-serif'
    ctx.fillText(card.sub, cx + 20, cy + 132)
  })

  // 双工艺明细条
  ctx.fillStyle = '#0f172a'
  ctx.font = '600 24px "PingFang SC", sans-serif'
  ctx.fillText('双工艺实测对比（110㎡ 三室两厅）', 96, 518)

  const rows = [
    {
      name: '活线大弯（推荐）',
      detail: `总管 ${result.sweep.totalMeters} m · 死弯 ${result.sweep.deadBends} 处 · 参考 ¥${result.sweep.estimatedCostYuan.toLocaleString('zh-CN')}`,
      badge: '省管可抽拉',
      bg: '#fef2f2',
      fg: '#dc2626',
    },
    {
      name: '横平竖直（传统）',
      detail: `总管 ${result.orthogonal.totalMeters} m · 死弯 ${result.orthogonal.deadBends} 处 · 参考 ¥${result.orthogonal.estimatedCostYuan.toLocaleString('zh-CN')}`,
      badge: '弯头多难换线',
      bg: '#f1f5f9',
      fg: '#475569',
    },
  ]
  rows.forEach((r, idx) => {
    const ry = 540 + idx * 82
    ctx.fillStyle = r.bg
    ctx.beginPath()
    ctx.roundRect(96, ry, 708, 66, 14)
    ctx.fill()
    ctx.fillStyle = r.fg
    ctx.font = '700 22px "PingFang SC", sans-serif'
    ctx.fillText(r.name, 118, ry + 41)
    ctx.fillStyle = '#334155'
    ctx.font = '500 19px "PingFang SC", sans-serif'
    ctx.fillText(r.detail, 318, ry + 41)
  })

  // 4 项避坑检验清单
  ctx.fillStyle = '#0f172a'
  ctx.font = '600 24px "PingFang SC", sans-serif'
  ctx.fillText('四项避坑指标检验', 96, 756)

  result.challenge.checks.forEach((c, idx) => {
    const y = 782 + idx * 62
    ctx.fillStyle = c.passed ? '#ecfdf5' : '#fffbeb'
    ctx.beginPath()
    ctx.roundRect(96, y, 708, 50, 12)
    ctx.fill()
    ctx.fillStyle = c.passed ? '#059669' : '#d97706'
    ctx.font = '700 20px system-ui, sans-serif'
    ctx.fillText(c.passed ? '✓' : '!', 116, y + 32)
    ctx.fillStyle = '#0f172a'
    ctx.font = '600 20px "PingFang SC", sans-serif'
    ctx.fillText(c.title, 148, y + 32)
    ctx.fillStyle = '#64748b'
    ctx.font = '600 19px system-ui, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(`${c.points}/${c.maxPoints}`, 784, y + 32)
    ctx.textAlign = 'left'
  })

  // 底部免责说明（严格零站外引流）
  ctx.fillStyle = '#94a3b8'
  ctx.font = '400 18px "PingFang SC", sans-serif'
  ctx.fillText('离线水电布管互动模拟器 · 预算为教学参考估算，施工请以现场实测为准', 96, 1054)

  return canvas.toDataURL('image/png')
}
