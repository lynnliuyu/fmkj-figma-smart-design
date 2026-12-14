import Image from 'next/image'

import { deviceLook } from '@/board/packs/smart-home/look'
import { deviceTypeLabel, isDeviceType } from '@/lib/device-types'
import { markerUrl } from '@/lib/point-markers'
import { cn } from '@/lib/utils'

const BASE_MARKER_CLASS = 'size-6 shrink-0 object-contain select-none'
const markerInfoCache = new Map<string, { src: string; label: string }>()
const markerClassCache = new Map<string, string>()

function getMarkerInfo(type: string) {
  let info = markerInfoCache.get(type)
  if (!info) {
    const art = deviceLook(type).art
    info = { src: art ? art.srcSm : markerUrl(type), label: deviceTypeLabel(type) }
    markerInfoCache.set(type, info)
  }
  return info
}

function getMarkerClassName(className: string | undefined): string {
  if (!className) return BASE_MARKER_CLASS
  let merged = markerClassCache.get(className)
  if (merged === undefined) {
    merged = cn(BASE_MARKER_CLASS, className)
    if (markerClassCache.size < 256) markerClassCache.set(className, merged)
  }
  return merged
}

/**
 * 点位标记图标：与点位图画布上放置后的图形完全一致（同一张设备图，见 board/packs/smart-home/look）。
 * 没有设备图的类型才回退到圆形标记。
 */
export function PointMarker({
  type,
  className,
  title,
}: {
  type: string | null | undefined
  className?: string
  title?: boolean
}) {
  const t = isDeviceType(type) ? type : 'other'
  const info = getMarkerInfo(t)
  return (
    <Image
      src={info.src}
      alt={title ? info.label : ''}
      width={64}
      height={64}
      unoptimized
      draggable={false}
      className={getMarkerClassName(className)}
    />
  )
}
