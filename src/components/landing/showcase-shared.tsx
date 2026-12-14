'use client'

import { deviceTypeOf } from '@/lib/device-types'
import type { ShowcaseLine } from '@/lib/landing-showcase'

/** 展示组件共用：设备类型中文名 */
export const deviceTypeName = (type: string) => deviceTypeOf(type)?.name ?? '设备'

/** 展示组件共用：按设备类型索引首条报价行 */
export function buildLineByType(lines: ShowcaseLine[] | undefined): Map<string, ShowcaseLine> {
  const map = new Map<string, ShowcaseLine>()
  for (const line of lines ?? []) {
    if (!map.has(line.type)) map.set(line.type, line)
  }
  return map
}
