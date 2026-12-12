import type { PointInfo, SceneEl, SheetInfo } from '@/lib/point-scene'

/**
 * 抽取 EeveePointPayload 的 2D→3D 折线灯带契约字段（Issue #496 / #497）：
 * - 优先使用 scenePoints 已归一化好的 `stripPath` / `stripLengthMm`；
 * - 若中点恰好略出图纸框导致 scenePoints 未绑定图纸，则相对主图纸做坐标换算；
 * - 历史单点 `light-strip` 与非灯带设备返回空对象，保持 100% 向后兼容。
 */
export function resolveTwin3dStripFields(opts: {
  deviceType: string
  point: Pick<PointInfo, 'stripPath' | 'stripLengthMm'>
  rawEl?: SceneEl
  primarySheet: Pick<SheetInfo, 'x' | 'y' | 'width' | 'height' | 'mmPerUnit'> | null
}): { stripPath?: Array<[number, number]>; stripLengthMm?: number | null } {
  if (opts.deviceType !== 'light-strip') return {}

  if (opts.point.stripPath && opts.point.stripPath.length >= 2) {
    return {
      stripPath: opts.point.stripPath,
      stripLengthMm:
        typeof opts.point.stripLengthMm === 'number' && Number.isFinite(opts.point.stripLengthMm)
          ? opts.point.stripLengthMm
          : null,
    }
  }

  const sheet = opts.primarySheet
  const rawPath = opts.rawEl?.customData?.path
  if (!sheet || !(sheet.width > 0) || !(sheet.height > 0) || !Array.isArray(rawPath)) {
    return {}
  }

  const scenePts: Array<[number, number]> = []
  for (const item of rawPath) {
    let px = Number.NaN
    let py = Number.NaN
    if (Array.isArray(item) && item.length >= 2) {
      px = Number(item[0])
      py = Number(item[1])
    } else if (item && typeof item === 'object') {
      const rec = item as { x?: unknown; y?: unknown }
      px = Number(rec.x)
      py = Number(rec.y)
    }
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue
    const prev = scenePts[scenePts.length - 1]
    if (!prev || Math.hypot(px - prev[0], py - prev[1]) >= 0.5) {
      scenePts.push([px, py])
    }
  }
  if (scenePts.length < 2) return {}

  const stripPath: Array<[number, number]> = scenePts.map(([px, py]) => [
    Math.round(((px - sheet.x) / sheet.width) * 100000) / 100000,
    Math.round(((py - sheet.y) / sheet.height) * 100000) / 100000,
  ])

  let stripLengthMm: number | null = null
  if (
    typeof sheet.mmPerUnit === 'number' &&
    Number.isFinite(sheet.mmPerUnit) &&
    sheet.mmPerUnit > 0
  ) {
    let totalUnits = 0
    for (let i = 1; i < scenePts.length; i++) {
      totalUnits += Math.hypot(
        scenePts[i][0] - scenePts[i - 1][0],
        scenePts[i][1] - scenePts[i - 1][1],
      )
    }
    stripLengthMm = Math.round(totalUnits * sheet.mmPerUnit)
  }

  return { stripPath, stripLengthMm }
}
