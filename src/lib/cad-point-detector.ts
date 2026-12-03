export type DetectedCadPoint = {
  type: string
  x: number
  y: number
  category?: 'switch' | 'light' | 'other'
  room?: string
}

export type DetectedCadArea = {
  name: string
  type: string
  rect: [number, number, number, number]
}

export type DetectedCadSummary = {
  total: number
  switches: number
  lights: number
  others: number
  areas: number
  byType: Record<string, number>
  confirmText: string
}

export type CadDetectionResult = {
  points: DetectedCadPoint[]
  switchPoints: DetectedCadPoint[]
  lightPoints: DetectedCadPoint[]
  areas: DetectedCadArea[]
  summary: DetectedCadSummary
  /** 是否识别到了彩色/淡黄色专用图层符号（false 表示是纯黑白单色图纸，适合交给视觉大模型增强识图） */
  hasColorSymbols?: boolean
}

const isSwitchType = (t: string) => t.startsWith('switch-')
export const isLightType = (t: string) =>
  t === 'downlight' ||
  t === 'spotlight' ||
  t === 'ceiling-light' ||
  t === 'panel-light' ||
  t === 'light-strip' ||
  t === 'track-light' ||
  t === 'pendant-light' ||
  t === 'wall-light'

export function buildCadDetectionSummary(
  points: DetectedCadPoint[],
  areas: DetectedCadArea[],
): DetectedCadSummary {
  const byType: Record<string, number> = {}
  let switches = 0
  let lights = 0
  let others = 0
  for (const p of points) {
    byType[p.type] = (byType[p.type] ?? 0) + 1
    if (isSwitchType(p.type)) switches++
    else if (isLightType(p.type)) lights++
    else others++
  }
  const swParts: string[] = []
  if (byType['switch-1']) swParts.push(`单极 ${byType['switch-1']}`)
  if (byType['switch-2']) swParts.push(`双极 ${byType['switch-2']}`)
  if (byType['switch-3']) swParts.push(`三极 ${byType['switch-3']}`)
  if (byType['switch-4']) swParts.push(`四极 ${byType['switch-4']}`)
  const swDetail = swParts.length ? `（${swParts.join(' · ')}）` : ''
  const confirmText =
    points.length > 0
      ? `识别到 ${points.length} 个符号：\n- 开关 ${switches}${swDetail}\n- 筒灯/射灯 ${lights}\n- 其他 ${others}`
      : '未识别到标准点位符号'
  return {
    total: points.length,
    switches,
    lights,
    others,
    areas: areas.length,
    byType,
    confirmText,
  }
}
