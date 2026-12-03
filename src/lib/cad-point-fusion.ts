import { inferAreaType, isAreaType } from './area-types'
import {
  buildCadDetectionSummary,
  isLightType,
  type CadDetectionResult,
  type DetectedCadArea,
  type DetectedCadPoint,
} from './cad-point-detector'
import { deviceTypeLabel, isDeviceType } from './device-types'

export type VisionFullPoint = { type: string; x: number; y: number; room?: string }
export type VisionFullAnalysis = {
  drawingType?: string
  legend: string[]
  annotatedCounts: Record<string, number>
  socketCount?: number
  points: VisionFullPoint[]
  areas: DetectedCadArea[]
  summary?: string
  brief?: string
  issues: string[]
}

const SOCKET_POINT_TYPES = new Set(['socket', 'socket-double', 'socket-usb'])

export const isSwitchFamily = (type: string) => type.startsWith('switch-') || type === 'touch-panel'
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

function readNumber(value: unknown) {
  if (typeof value === 'number') return value
  return typeof value === 'string' && value.trim() ? Number(value) : NaN
}

/** 校验并规整视觉模型整图分析的 JSON（坐标裁剪到图内、类型过滤、房间类型推断）。 */
export function normalizeVisionAnalysis(raw: unknown): VisionFullAnalysis | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const points: VisionFullPoint[] = []
  if (Array.isArray(r.points)) {
    for (const p of r.points.slice(0, 240)) {
      if (!p || typeof p !== 'object') continue
      const o = p as Record<string, unknown>
      const type = typeof o.type === 'string' ? o.type.trim() : ''
      const x = readNumber(o.x)
      const y = readNumber(o.y)
      if (!type || !isDeviceType(type) || !Number.isFinite(x) || !Number.isFinite(y)) continue
      points.push({
        type,
        x: clamp01(x),
        y: clamp01(y),
        ...(typeof o.room === 'string' && o.room.trim()
          ? { room: o.room.trim().slice(0, 24) }
          : {}),
      })
    }
  }
  const areas: DetectedCadArea[] = []
  if (Array.isArray(r.areas)) {
    for (const a of r.areas.slice(0, 30)) {
      if (!a || typeof a !== 'object') continue
      const o = a as Record<string, unknown>
      const rect = Array.isArray(o.rect) ? o.rect.map(readNumber) : []
      if (rect.length !== 4 || !rect.every(Number.isFinite)) continue
      const [x, y, w, h] = rect
      if (w < 0.03 || h < 0.03 || x < 0 || y < 0 || x + w > 1.01 || y + h > 1.01) continue
      const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 24) : '房间'
      const type = typeof o.type === 'string' && isAreaType(o.type) ? o.type : inferAreaType(name)
      areas.push({
        name,
        type,
        rect: [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)],
      })
    }
  }
  const annotatedCounts: Record<string, number> = {}
  if (r.annotatedCounts && typeof r.annotatedCounts === 'object') {
    for (const [k, v] of Object.entries(r.annotatedCounts as Record<string, unknown>)) {
      const n = Math.round(Number(v))
      if (isDeviceType(k) && Number.isFinite(n) && n > 0 && n < 500) annotatedCounts[k] = n
    }
  }
  const strList = (v: unknown, max: number) =>
    Array.isArray(v)
      ? v
          .filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
          .map((s) => s.trim().slice(0, 120))
          .slice(0, max)
      : []
  const socketCount = Math.round(Number(r.socketCount))
  return {
    drawingType: typeof r.drawingType === 'string' ? r.drawingType.slice(0, 40) : undefined,
    legend: strList(r.legend, 20),
    annotatedCounts,
    socketCount: Number.isFinite(socketCount) && socketCount > 0 ? socketCount : undefined,
    points,
    areas,
    summary: typeof r.summary === 'string' ? r.summary.trim().slice(0, 200) : undefined,
    brief: typeof r.brief === 'string' ? r.brief.trim().slice(0, 320) : undefined,
    issues: strList(r.issues, 8),
  }
}

const inRect = (a: DetectedCadArea, x: number, y: number) =>
  x >= a.rect[0] && x <= a.rect[0] + a.rect[2] && y >= a.rect[1] && y <= a.rect[1] + a.rect[3]

const SWITCH_LABEL: Record<string, string> = {
  'switch-1': '单开',
  'switch-2': '双开',
  'switch-3': '三开',
  'switch-4': '四开',
  'touch-panel': '智能屏',
}

export function buildVisionDetection(
  vision: VisionFullAnalysis,
  modelLabel: string,
): CadDetectionResult {
  const points: DetectedCadPoint[] = []
  for (const point of vision.points) {
    if (SOCKET_POINT_TYPES.has(point.type)) continue
    if (
      points.some((p) => p.type === point.type && Math.hypot(p.x - point.x, p.y - point.y) < 0.006)
    )
      continue
    const room = vision.areas.find((area) => inRect(area, point.x, point.y))?.name ?? point.room
    points.push({ ...point, room })
  }
  const switchPoints = points.filter(({ type }) => isSwitchFamily(type))
  const lightPoints = points.filter(({ type }) => isLightType(type))
  const summary = buildCadDetectionSummary(points, vision.areas)
  const lines = [`${modelLabel} 识别到 ${summary.total} 个点位，${summary.areas} 个房间。`]
  const counts = Object.entries(summary.byType).map(
    ([type, n]) => `${SWITCH_LABEL[type] ?? deviceTypeLabel(type)} ${n}`,
  )
  if (counts.length) lines.push(`识别数量：${counts.join(' · ')}。`)
  const annotated = Object.entries(vision.annotatedCounts).filter(([type]) => isSwitchFamily(type))
  if (annotated.length) {
    const labels = annotated.map(([type, count]) => `${SWITCH_LABEL[type] ?? type} ${count}`)
    const matches = annotated.every(([type, count]) => (summary.byType[type] ?? 0) === count)
    lines.push(
      `图纸文字标注：${labels.join(' / ')}。${matches ? '与识别结果一致。' : '与识别数量有差异，请在点位图中核对。'}`,
    )
  }
  if (vision.socketCount) lines.push(`另有插座约 ${vision.socketCount} 个，仅统计数量。`)
  summary.confirmText = lines.join('\n')
  return { points, switchPoints, lightPoints, areas: vision.areas, summary }
}
