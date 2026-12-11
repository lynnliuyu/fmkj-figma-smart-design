'use client'

import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { Maximize2 } from 'lucide-react'

import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { deviceTypeOf } from '@/lib/device-types'
import type { LandingShowcase, ShowcaseLine } from '@/lib/landing-showcase'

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

/** 展示组件共用：点位代号自然序排序（K1, K2, K10） */
export const byCode = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

/** 主平台对应的联动协议（与方案模型 deck/model.ts 保持一致） */
const PROTOCOL: Record<string, string> = {
  米家: 'Zigbee / 蓝牙 Mesh',
  'Aqara Home': 'Zigbee 3.0',
  'Apple Home': 'Thread / Matter',
  华为鸿蒙智家: 'PLC / 星闪',
  KNX: 'KNX 总线',
  Control4: 'Zigbee Pro / IP',
  '网络/弱电': 'PoE / 以太网',
}

export const SWITCH_TYPES = ['switch-1', 'switch-2', 'switch-3', 'switch-4']
export const AP_TYPES = ['ap-node', 'ceiling-ap']

export type DemoFactPoint = LandingShowcase['sheets'][number]['points'][number] & {
  floor: string
  displayRoom: string
}

export type DemoFacts = {
  points: DemoFactPoint[]
  count: (list: string[]) => number
  has: (...list: string[]) => boolean
  bedrooms: number
  protocol: string
}

/** 示例/真实项目的点位事实：方案页所有文案均由此推导，不写死设备 */
export function buildDemoFacts(data: LandingShowcase): DemoFacts {
  const points: DemoFactPoint[] = data.sheets.flatMap((sh) =>
    sh.points.map((pt) => ({
      ...pt,
      floor: sh.floor,
      displayRoom: pt.room ? `${sh.floor} · ${pt.room}` : `${sh.floor} · 公共区域`,
    })),
  )
  const types = new Set(points.map((p) => p.type))
  const count = (list: string[]) => points.filter((p) => list.includes(p.type)).length
  const has = (...list: string[]) => list.some((t) => types.has(t))
  const bedrooms = new Set(points.filter((p) => p.room?.includes('卧')).map((p) => p.displayRoom))
    .size
  const protocol = PROTOCOL[data.project.platform] ?? '无线协议'
  return { points, count, has, bedrooms, protocol }
}

/** 「客厅、餐厅等3处」 */
export const joinRooms = (rooms: string[], max = 2) => {
  const list = [...new Set(rooms)]
  return list.length > max ? `${list.slice(0, max).join('、')}等${list.length}处` : list.join('、')
}

export function codeRange(codes: string[]) {
  const c = [...new Set(codes.filter(Boolean))].sort(byCode)
  if (c.length <= 2) return c.join(' / ')
  const parts = c.map((x) => /^(\D*)(\d+)$/.exec(x))
  const contiguous = parts.every(
    (m, i) =>
      m && m[1] === parts[0]![1] && (i === 0 || Number(m[2]) === Number(parts[i - 1]![2]) + 1),
  )
  if (contiguous) return `${c[0]}～${c[c.length - 1]}`
  return c.length <= 3 ? c.join(' / ') : `${c.slice(0, 3).join(' / ')} 等${c.length}个`
}

/** 按容器宽度自动计算等比缩放倍率（主视图与放大弹窗共用） */
export function useElementScale(
  ref: RefObject<HTMLDivElement | null>,
  baseWidth: number,
  initialScale: number,
  enabled = true,
  delayMs = 0,
): number {
  const [scale, setScale] = useState(initialScale)

  useEffect(() => {
    if (!enabled) return
    let ro: ResizeObserver | null = null
    const bind = () => {
      const el = ref.current
      if (!el) return
      const update = () => {
        const w = el.clientWidth
        if (w > 0) setScale(w / baseWidth)
      }
      update()
      ro = new ResizeObserver(update)
      ro.observe(el)
    }
    if (delayMs > 0) {
      const timer = setTimeout(bind, delayMs)
      return () => {
        clearTimeout(timer)
        ro?.disconnect()
      }
    }
    bind()
    return () => ro?.disconnect()
  }, [ref, baseWidth, enabled, delayMs])

  return scale
}

/** 展示卡片右上角悬浮放大按钮（方案演示 / 报价单样张共用） */
export function ShowcaseZoomTrigger({
  ariaLabel,
  onClick,
}: {
  ariaLabel: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="放大查看"
      aria-label={ariaLabel}
      className="absolute top-4 right-4 z-10 flex size-9 items-center justify-center rounded-[var(--radius-element)] bg-background/90 text-foreground shadow-sm ring-1 ring-foreground/10 backdrop-blur transition-colors hover:bg-background"
    >
      <Maximize2 className="size-4" />
    </button>
  )
}

/** 展示卡片高清放大弹窗壳（方案演示 / 报价单样张共用） */
export function ShowcaseZoomDialog({
  isOpen,
  onOpenChange,
  width,
  title,
  subtitle,
  controls,
  children,
}: {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  width: string
  title: string
  subtitle: string
  controls: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={width} maxHeight="92vh">
      <Layout
        header={
          <DialogHeader title={title} subtitle={subtitle} onOpenChange={onOpenChange} hasDivider />
        }
        content={
          <LayoutContent padding={5} className="bg-muted/60">
            {/* 切换器放在内容区：DialogHeader 的 endContent 仅适合图标按钮，两组 Tab 放进去会把标题挤成竖线 */}
            <div className="mb-4 flex flex-wrap items-center gap-2">{controls}</div>
            {children}
          </LayoutContent>
        }
      />
    </Dialog>
  )
}
