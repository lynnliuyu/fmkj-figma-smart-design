import {
  normalizeRawStripPath,
  type PointInfo,
  type SceneEl,
  type SheetInfo,
} from '@/lib/point-scene'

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
  return normalizeRawStripPath(opts.rawEl?.customData?.path, opts.primarySheet) ?? {}
}
