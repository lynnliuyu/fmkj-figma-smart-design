import { iterateValidPointElements } from '@/lib/point-filter'

/** 点位图里的点位数量（未删除、非标签/区域/底图元素、按 ID 去重且带有效设备类型或产品 ID）。 */
export function countScenePoints(pointMap: unknown): number {
  return iterateValidPointElements(pointMap).length
}
