import { sheetsOf } from '@/board/core/ops'
import type { AreaObj, BoardDoc, BoardObj, SheetObj, Vec } from '@/board/core/types'
import { createArea, createPoint } from '@/board/packs/smart-home/ops'
import { AREA_TYPES, inferAreaType, isAreaType, type AreaType } from '@/lib/area-types'
import { deviceTypeOf, isDeviceType } from '@/lib/device-types'
import { SHEET } from '@/lib/sheet-spec'
import { extractJson } from '@/lib/vision-json'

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

export const LIGHTING_DEVICE_TYPES = new Set<string>([
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'light-strip',
  'track-light',
  'wall-light',
  'panel-light',
  'other-light',
])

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

export const SMART_POINTS_NON_LIGHTING_TYPES = [
  'smart-lock',
  'contact-sensor',
  'doorbell',
  'curtain-track',
  'gateway',
  'touch-panel',
  'vrf-controller',
  'ceiling-ap',
  'ap-node',
  'network-panel',
  'ac-router',
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
  'motion-sensor',
  'smoke-sensor',
  'water-sensor',
  'temp-sensor',
  'camera',
  'speaker',
  'garage-door-ctrl',
  'ev-charger',
] as const

export const SMART_POINTS_LIGHTING_TYPES = [
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'light-strip',
  'track-light',
  'wall-light',
  'panel-light',
] as const

const ALLOWED_SMART_POINT_TYPES = new Set<string>([
  ...SMART_POINTS_NON_LIGHTING_TYPES,
  ...SMART_POINTS_LIGHTING_TYPES,
])

const DEVICE_TYPE_ALIASES: Record<string, string> = {
  smart_lock: 'smart-lock',
  door_lock: 'smart-lock',
  lock: 'smart-lock',
  contact_sensor: 'contact-sensor',
  door_sensor: 'contact-sensor',
  door_contact: 'contact-sensor',
  window_sensor: 'contact-sensor',
  curtain: 'curtain-track',
  curtain_track: 'curtain-track',
  curtain_motor: 'curtain-track',
  electric_curtain: 'curtain-track',
  ceiling_ap: 'ceiling-ap',
  ap_node: 'ap-node',
  wifi_ap: 'ap-node',
  ap: 'ap-node',
  mesh_ap: 'ap-node',
  network_panel: 'network-panel',
  lan_panel: 'network-panel',
  ac_router: 'ac-router',
  router: 'ac-router',
  touch_panel: 'touch-panel',
  control_panel: 'touch-panel',
  central_panel: 'touch-panel',
  smart_panel: 'touch-panel',
  vrf_controller: 'vrf-controller',
  vrf: 'vrf-controller',
  hvac_controller: 'vrf-controller',
  ac_controller: 'vrf-controller',
  hub: 'gateway',
  smart_gateway: 'gateway',
  motion_sensor: 'motion-sensor',
  presence_sensor: 'motion-sensor',
  human_sensor: 'motion-sensor',
  radar_sensor: 'motion-sensor',
  smoke_sensor: 'smoke-sensor',
  smoke_detector: 'smoke-sensor',
  water_sensor: 'water-sensor',
  water_leak_sensor: 'water-sensor',
  leak_sensor: 'water-sensor',
  temp_sensor: 'temp-sensor',
  temperature_sensor: 'temp-sensor',
  switch_1: 'switch-1',
  switch1: 'switch-1',
  single_switch: 'switch-1',
  switch_2: 'switch-2',
  switch2: 'switch-2',
  double_switch: 'switch-2',
  switch_3: 'switch-3',
  switch3: 'switch-3',
  triple_switch: 'switch-3',
  switch_4: 'switch-4',
  switch4: 'switch-4',
  quad_switch: 'switch-4',
  ceiling_light: 'ceiling-light',
  pendant_light: 'pendant-light',
  light_strip: 'light-strip',
  led_strip: 'light-strip',
  track_light: 'track-light',
  wall_light: 'wall-light',
  panel_light: 'panel-light',
  garage_door_ctrl: 'garage-door-ctrl',
  garage_door: 'garage-door-ctrl',
  ev_charger: 'ev-charger',
  wallbox: 'ev-charger',
}

export function normalizeSmartPointDeviceType(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return null
  const direct = ALLOWED_SMART_POINT_TYPES.has(trimmed) ? trimmed : null
  if (direct) return direct
  const normalizedKey = trimmed.replace(/[\s-]+/g, '_')
  const aliased = DEVICE_TYPE_ALIASES[normalizedKey] ?? DEVICE_TYPE_ALIASES[trimmed]
  if (aliased && ALLOWED_SMART_POINT_TYPES.has(aliased)) return aliased
  const hyphenated = trimmed.replace(/[\s_]+/g, '-')
  if (ALLOWED_SMART_POINT_TYPES.has(hyphenated) && isDeviceType(hyphenated)) return hyphenated
  return null
}

export type NormPoint = [number, number]

export type ExistingSheetAreaAnchor = {
  id: string
  name: string
  areaType: AreaType
  poly: NormPoint[]
  bbox: [number, number, number, number]
}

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
  reason?: string
}

export type ValidatedSmartPointsPlan = {
  rooms: ValidatedVisionRoom[]
  placements: ValidatedVisionPlacement[]
  preservedExistingAreas: boolean
  notes: string | null
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

export function pointInNormPoly(poly: ReadonlyArray<NormPoint>, x: number, y: number): boolean {
  if (poly.length < 3) return false
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

function distPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-12) return Math.hypot(px - ax, py - ay)
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1)
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

export function minDistToPolyBoundary(
  poly: ReadonlyArray<NormPoint>,
  x: number,
  y: number,
): number {
  if (poly.length < 2) return 0
  let best = Number.POSITIVE_INFINITY
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]
    const [bx, by] = poly[i]
    const d = distPointToSegment(x, y, ax, ay, bx, by)
    if (d < best) best = d
  }
  return best
}

function polygonBounds(poly: ReadonlyArray<NormPoint>): [number, number, number, number] {
  let minX = 1
  let minY = 1
  let maxX = 0
  let maxY = 0
  for (const [x, y] of poly) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  return [minX, minY, maxX, maxY]
}

export function polygonArea(poly: ReadonlyArray<NormPoint>): number {
  if (poly.length < 3) return 0
  let sum = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    sum += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]
  }
  return Math.abs(sum) / 2
}

/** 计算多边形内部最稳健的锚点（兼容 L 形/凹多边形，保证严格落在多边形内部）。 */
export function computeInteriorAnchor(poly: ReadonlyArray<NormPoint>): NormPoint {
  const [minX, minY, maxX, maxY] = polygonBounds(poly)
  const w = Math.max(1e-4, maxX - minX)
  const h = Math.max(1e-4, maxY - minY)

  // 先试顶点平均质心
  let cx = 0
  let cy = 0
  for (const [x, y] of poly) {
    cx += x
    cy += y
  }
  cx /= poly.length
  cy /= poly.length

  let best: NormPoint = [cx, cy]
  let bestClearance = pointInNormPoly(poly, cx, cy) ? minDistToPolyBoundary(poly, cx, cy) : -1

  // 再在包围盒内做 9x9 细网格搜索最大内切距离点，解决凹多边形质心落在外部的问题
  const steps = 9
  for (let ix = 1; ix < steps; ix++) {
    const tx = minX + (w * ix) / steps
    for (let iy = 1; iy < steps; iy++) {
      const ty = minY + (h * iy) / steps
      if (!pointInNormPoly(poly, tx, ty)) continue
      const clearance = minDistToPolyBoundary(poly, tx, ty)
      if (clearance > bestClearance) {
        bestClearance = clearance
        best = [tx, ty]
      }
    }
  }
  return best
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
      if (!prev || Math.hypot(prev[0] - nx, prev[1] - ny) >= 0.004) {
        pts.push([nx, ny])
      }
    }
    if (pts.length >= 3) {
      const first = pts[0]
      const last = pts[pts.length - 1]
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.004) pts.pop()
    }
    if (pts.length >= 3 && polygonArea(pts) >= 0.0015) return pts
  }

  // 支持 rect: [x0, y0, x1, y1] 或 bbox: [x0, y0, x1, y1] 或 { x, y, w, h }
  const rect = raw.rect ?? raw.bbox
  if (Array.isArray(rect) && rect.length >= 4) {
    const a = Number(rect[0])
    const b = Number(rect[1])
    const c = Number(rect[2])
    const d = Number(rect[3])
    if ([a, b, c, d].every(Number.isFinite)) {
      const x0 = clamp(Math.min(a, c), 0.01, 0.99)
      const y0 = clamp(Math.min(b, d), 0.01, 0.99)
      const x1 = clamp(Math.max(a, c), 0.01, 0.99)
      const y1 = clamp(Math.max(b, d), 0.01, 0.99)
      if (x1 - x0 >= 0.03 && y1 - y0 >= 0.03) {
        return [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
        ]
      }
    }
  } else if (rect && typeof rect === 'object') {
    const r = rect as {
      x?: unknown
      y?: unknown
      w?: unknown
      h?: unknown
      width?: unknown
      height?: unknown
    }
    const x = Number(r.x)
    const y = Number(r.y)
    const w = Number(r.w ?? r.width)
    const h = Number(r.h ?? r.height)
    if ([x, y, w, h].every(Number.isFinite) && w >= 0.03 && h >= 0.03) {
      const x0 = clamp(x, 0.01, 0.99)
      const y0 = clamp(y, 0.01, 0.99)
      const x1 = clamp(x + w, 0.01, 0.99)
      const y1 = clamp(y + h, 0.01, 0.99)
      if (x1 - x0 >= 0.03 && y1 - y0 >= 0.03) {
        return [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
        ]
      }
    }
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
  const areas = doc.objects.filter(
    (o): o is AreaObj =>
      o.kind === 'area' &&
      o.x + o.w / 2 >= sheet.x &&
      o.x + o.w / 2 <= sheet.x + sw &&
      o.y + o.h / 2 >= sheet.y &&
      o.y + o.h / 2 <= sheet.y + sh,
  )

  return areas
    .map((a) => {
      const poly: NormPoint[] =
        a.poly && a.poly.length >= 3
          ? a.poly.map((p) => [
              Number(clamp((p.x - sheet.x) / sw, 0.005, 0.995).toFixed(4)),
              Number(clamp((p.y - sheet.y) / sh, 0.005, 0.995).toFixed(4)),
            ])
          : [
              [
                Number(clamp((a.x - sheet.x) / sw, 0.005, 0.995).toFixed(4)),
                Number(clamp((a.y - sheet.y) / sh, 0.005, 0.995).toFixed(4)),
              ],
              [
                Number(clamp((a.x + a.w - sheet.x) / sw, 0.005, 0.995).toFixed(4)),
                Number(clamp((a.y - sheet.y) / sh, 0.005, 0.995).toFixed(4)),
              ],
              [
                Number(clamp((a.x + a.w - sheet.x) / sw, 0.005, 0.995).toFixed(4)),
                Number(clamp((a.y + a.h - sheet.y) / sh, 0.005, 0.995).toFixed(4)),
              ],
              [
                Number(clamp((a.x - sheet.x) / sw, 0.005, 0.995).toFixed(4)),
                Number(clamp((a.y + a.h - sheet.y) / sh, 0.005, 0.995).toFixed(4)),
              ],
            ]
      const bbox = polygonBounds(poly)
      const areaType: AreaType = isAreaType(a.areaType) ? a.areaType : inferAreaType(a.name)
      return {
        id: a.id,
        name: a.name,
        areaType,
        poly,
        bbox,
      }
    })
    .filter((a) => polygonArea(a.poly) >= 0.0005)
}

export function buildSmartPointsVisionPrompt(opts: {
  projectName: string
  sheetName: string
  includeLighting: boolean
  existingAreas: ExistingSheetAreaAnchor[]
  allowedDeviceTypes?: string[]
  contentBounds?: [number, number, number, number] | null
}): string {
  const validAreaTypes = AREA_TYPES.map((a) => `${a.value}(${a.label})`).join('、')
  const baseTypes = opts.includeLighting
    ? [...SMART_POINTS_NON_LIGHTING_TYPES, ...SMART_POINTS_LIGHTING_TYPES]
    : [...SMART_POINTS_NON_LIGHTING_TYPES]
  const allowedList = opts.allowedDeviceTypes?.length
    ? baseTypes.filter((t) => opts.allowedDeviceTypes!.includes(t))
    : baseTypes
  const allowedText = allowedList.map((t) => `${t}（${deviceTypeOf(t)?.name ?? t}）`).join('、')
  const boundsHint = opts.contentBounds
    ? `提示：已检测到本图纸的有效建筑内容主体位于整图归一化区间 x∈[${opts.contentBounds[0].toFixed(3)}, ${opts.contentBounds[2].toFixed(3)}], y∈[${opts.contentBounds[1].toFixed(3)}, ${opts.contentBounds[3].toFixed(3)}]，区间外为纯白留白，所有房间多边形与点位都必须落在该有效户型区域内。`
    : ''

  const areaInstruction = opts.existingAreas.length
    ? [
        '【重要：用户已手画房间区域锚点】',
        `用户在图纸上已手动划分了 ${opts.existingAreas.length} 个房间区域，请严格尊重用户划分，不要改动、删除或新增假房间，直接将每个点位落入对应已有房间的真实边界内（roomId 填写下方 id）：`,
        JSON.stringify(
          opts.existingAreas.map((a) => ({
            id: a.id,
            name: a.name,
            areaType: a.areaType,
            poly: a.poly,
          })),
        ),
      ].join('\n')
    : [
        '【任务一：精准识别图纸上真实存在的全部房间区域】',
        '请仔细观察平面图的深灰实墙、门窗洞口、家具与中文房间名称标注：',
        '1. 逐一识别图中真实存在的每一个功能空间（主卧、次卧、儿童房、书房、客厅、餐厅、厨房、主卫、客卫/公卫、衣帽间、玄关、过道、阳台、家政间、车库等——有几个识别几个，绝不编造图上不存在的房间，也绝不漏掉有明确文字或墙体围合的真实房间）；',
        '2. 每个房间给出紧贴墙体内边缘的 poly 多边形顶点（4~8 个归一化 [x, y] 坐标，顺时针闭合，L 形/异形空间请准确描出折角，矩形给 4 顶点）；',
        '3. 坐标必须以整张图片的左上角 (0, 0) 到右下角 (1, 1) 为基准，把四周白边也算在内，绝不能把裁切后的户型外框当作 (0, 0)~(1, 1)！',
        ...(boundsHint ? [`   ${boundsHint}`] : []),
        `4. areaType 必须从以下标准枚举中选择：${validAreaTypes}。`,
      ].join('\n')

  return [
    `请分析项目「${opts.projectName}」图纸「${opts.sheetName}」的规范建筑平面图，并完成真实房间识别与全屋智能点位规划。`,
    '',
    areaInstruction,
    '',
    '【任务二：结合门洞、窗户、家具与功能区精准排布智能点位】',
    `本次允许输出的 deviceType 仅限：${allowedText}。`,
    opts.includeLighting
      ? '本次【开启照明布点】：请结合客厅/餐厅/卧室/过道/厨卫吊顶与家具位置，合理排布筒灯(downlight)、射灯(spotlight)、吸顶灯(ceiling-light)、吊灯(pendant-light)、灯带(light-strip)等无主灯及基础照明点位。'
      : '本次【关闭照明布点】：严禁输出任何灯具类型（downlight/spotlight/ceiling-light/pendant-light/light-strip/track-light/wall-light/panel-light）。',
    '点位落位必须遵循真实住宅弱电与安装规范：',
    '- 入户门洞处：smart-lock（智能门锁）+ contact-sensor（门磁）；入户门内侧墙面放 touch-panel（中控屏）或 switch-2；玄关顶面放 motion-sensor（人体存在传感器）；',
    '- 外窗/落地窗/阳台推拉门内侧紧贴窗边：curtain-track（电动窗帘轨，只放在有真实外窗/阳台门的房间窗边，不要放在房间正中）；',
    '- 客厅：gateway（弱电箱或电视柜附近，整层 1 个）、vrf-controller（客厅墙面，整层 1 个）、touch-panel（客厅主入口墙面）、switch-3（门侧/通道墙）、ceiling-ap 或 ap-node（客厅开阔顶面）、network-panel（电视墙）；',
    '- 餐厅：餐桌上方（开启照明时放 pendant-light）与近通道墙 switch-2、speaker（客厅或餐厅/书房按需放置）；',
    '- 厨房：水槽/橱柜附近放 water-sensor（水浸）、顶面中部放 smoke-sensor（烟感）、门侧放 switch-1；',
    '- 主卧 / 次卧 / 儿童房 / 书房：房门内侧墙放 switch-2，外窗内侧放 curtain-track，大平层/远处卧室顶面按覆盖需求补放 ap-node 或 ceiling-ap（避免重复扎堆），主卧可放 motion-sensor（起夜联动）与 temp-sensor，书房书桌墙面放 network-panel；',
    '- 卫生间（主卫/客卫/公卫）：门口墙侧放 switch-1、洗手盆/马桶/淋浴旁放 water-sensor、顶面放 motion-sensor；',
    '- 过道 / 衣帽间 / 玄关：顶面放 motion-sensor 与对应开关/筒灯；若图中有车库则放 garage-door-ctrl / ev-charger / camera；',
    '- 摄像头 camera 整层最多 2 个（入户或客厅角落，绝不放卧室/卫生间）。',
    '- 每个点位的 (x, y) 必须严格落在所属真实房间的多边形内部，同类点位和相邻点位之间留出清晰间距，绝不重叠堆叠或飞出户型外墙！',
    '',
    '严格只输出一个合法 JSON 对象（不要 Markdown 代码块前后废话）：',
    '{"rooms":[{"id":"r1","name":"客厅","areaType":"living","poly":[[0.52,0.38],[0.90,0.38],[0.90,0.68],[0.52,0.68]]}],"placements":[{"roomId":"r1","room":"客厅","deviceType":"touch-panel","x":0.56,"y":0.44,"reason":"客厅通道门侧墙面"}],"notes":"60字以内简明说明"}',
  ].join('\n')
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
  placed: ReadonlyArray<{ x: number; y: number; deviceType: string }>,
  sheetW: number,
  sheetH: number,
): NormPoint {
  const minBaseDist = 26
  const minSameTypeDist = 34

  const isFree = (nx: number, ny: number) => {
    const px = nx * sheetW
    const py = ny * sheetH
    for (const other of placed) {
      const req = other.deviceType === deviceType ? minSameTypeDist : minBaseDist
      if (Math.hypot(px - other.x * sheetW, py - other.y * sheetH) < req) return false
    }
    return true
  }

  if (isFree(desiredX, desiredY)) return [desiredX, desiredY]

  const minClearance = (x: number, y: number) => {
    let best = Number.POSITIVE_INFINITY
    const px = x * sheetW
    const py = y * sheetH
    for (const other of placed) {
      const d = Math.hypot(px - other.x * sheetW, py - other.y * sheetH)
      if (d < best) best = d
    }
    return best
  }

  let fallbackPt: NormPoint = [desiredX, desiredY]
  let fallbackClearance = minClearance(desiredX, desiredY)

  for (const radiusPx of [28, 38, 50, 64, 80]) {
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

/**
 * 解析并校核视觉 AI 返回的房间与点位结果：
 * - 若用户已手画房间区域，严格保留并复用用户区域，绝不覆写；
 * - 若未手画区域，严禁伪造固定 7 房模板，必须至少识别出 1 个真实房间；
 * - 每个点位均严格钳制在所属真实房间多边形内部，并在画布坐标系去重叠。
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
    filterDeviceType?: (deviceType: string) => boolean
  },
): ValidatedSmartPointsPlan {
  const parsed = extractJson<{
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

  const rawPlacements = Array.isArray(parsed.placements)
    ? parsed.placements
    : Array.isArray(parsed.points)
      ? parsed.points
      : []

  const placements: ValidatedVisionPlacement[] = []
  const countByType = new Map<string, number>()

  for (const item of rawPlacements) {
    if (placements.length >= MAX_POINTS_PER_SHEET) break
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const deviceType = normalizeSmartPointDeviceType(rec.deviceType ?? rec.type)
    if (!deviceType) continue
    if (!opts.includeLighting && LIGHTING_DEVICE_TYPES.has(deviceType)) continue
    if (opts.filterDeviceType && !opts.filterDeviceType(deviceType)) continue

    const cap = FLOOR_CAP_BY_TYPE[deviceType]
    if (cap !== undefined && (countByType.get(deviceType) ?? 0) >= cap) continue

    const rawX = Number(rec.x)
    const rawY = Number(rec.y)
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue
    if (rawX < -0.05 || rawX > 1.05 || rawY < -0.05 || rawY > 1.05) continue

    const ownerRoom = findOwningRoom(rooms, rec.roomId, rec.room, rawX, rawY)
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

    const [clampedX, clampedY] = clampPointIntoRoom(ownerRoom, rawX, rawY, deviceType)
    const [finalX, finalY] = deOverlapPointInRoom(
      ownerRoom,
      clampedX,
      clampedY,
      deviceType,
      placements,
      sheetW,
      sheetH,
    )

    const reason =
      typeof rec.reason === 'string' && rec.reason.trim()
        ? rec.reason.trim().slice(0, 60)
        : undefined

    placements.push({
      roomId: ownerRoom.id,
      roomName: ownerRoom.name,
      deviceType,
      x: Number(finalX.toFixed(4)),
      y: Number(finalY.toFixed(4)),
      canvasX: Math.round(opts.sheetX + finalX * sheetW),
      canvasY: Math.round(opts.sheetY + finalY * sheetH),
      ...(reason ? { reason } : {}),
    })
    countByType.set(deviceType, (countByType.get(deviceType) ?? 0) + 1)
  }

  if (!placements.length) {
    throw new PointMapSmartGenerateError(
      SMART_POINTS_UNAVAILABLE_MESSAGE,
      502,
      'VISION_EMPTY_POINTS',
    )
  }

  const notes =
    typeof parsed.notes === 'string' && parsed.notes.trim()
      ? parsed.notes.trim().slice(0, 120)
      : null

  return {
    rooms,
    placements,
    preservedExistingAreas,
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
        data: {
          deviceType: pt.deviceType,
          aiPlanned: true,
          ...(pt.reason ? { aiReason: pt.reason } : {}),
        },
      },
      { x: pt.canvasX, y: pt.canvasY },
    )
    workingDoc = createdPt.doc
    addedPoints++
  }

  return { doc: workingDoc, addedPoints, removedPoints, addedAreas }
}
