'use client'

import { useEffect, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

/**
 * 按原尺寸排版、整体缩放到容器宽度的画框（模板缩略图用）：
 * 子元素按 width × height 原尺寸渲染，外框保持同样比例并铺满容器宽度。
 *
 * ## 为什么不再用 JS 量宽度（#295）
 *
 * 旧实现在 `useEffect` 里量 `clientWidth` 再 `setScale`，初始 `scale = 0`、
 * `opacity: 0`。effect 在**首次绘制之后**才跑，于是每一处用到 ScaledFrame 的地方
 * （名片主预览、模板缩略图、方案模板库、海报弹窗）进入时都会先闪一片空框再淡入。
 *
 * 现在把缩放交给 CSS：外框声明 `container-type: inline-size`，内层用
 * `transform: scale(calc(100cqw / <width>px))`。容器查询单位在**首次绘制时就有值**，
 * 所以首帧即正确缩放 —— 不需要量、不需要淡入、不产生空白框。
 * 容器宽度变化由浏览器自己重算，连 ResizeObserver 都省了。
 *
 * 内层仍然按 `width × height` 原尺寸排版，所以画布内部的 px 一律是印刷像素，
 * 与导出截图保持完全一致。
 */
export function ScaledFrame({
  width,
  height,
  children,
  className,
  label,
}: {
  width: number
  height: number
  children: React.ReactNode
  className?: string
  label?: string
}) {
  return (
    <div
      role={label ? 'img' : undefined}
      aria-label={label}
      className={cn('relative w-full overflow-hidden [container-type:inline-size]', className)}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <div
        aria-hidden
        inert
        className="pointer-events-none absolute top-0 left-0 origin-top-left select-none"
        style={{
          width,
          height,
          transform: `scale(calc(100cqw / ${width}px))`,
        }}
      >
        {children}
      </div>
    </div>
  )
}

/**
 * 一整列按原宽度排版的页面（例如 1440px 的横版方案），缩放到容器宽度显示，高度跟着内容走。
 * 容器比原宽度宽时不放大。
 *
 * ⚠️ 这里**不能**照搬 ScaledFrame 的纯 CSS 方案：高度取决于内容（一段合同可能三千像素），
 * CSS 拿不到缩放后的内容高度，只能先按原尺寸排版再读 `scrollHeight`。
 * 所以保留原来的 JS 测量 —— 它不在 #295 的闪烁清单里（这些页面进入时本来就整页淡入）。
 */
export function ScaledStack({
  width,
  children,
  className,
}: {
  width: number
  children: React.ReactNode
  className?: string
}) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  const [height, setHeight] = useState(0)

  useEffect(() => {
    const o = outer.current
    const i = inner.current
    if (!o || !i) return
    const update = () => {
      if (o.clientWidth) setScale(Math.min(1, o.clientWidth / width))
      setHeight(i.scrollHeight)
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(o)
    ro.observe(i)
    return () => ro.disconnect()
  }, [width])

  return (
    <div
      ref={outer}
      className={cn(
        'relative w-full overflow-hidden print:!h-auto print:!max-w-none print:!overflow-visible print:!px-0',
        className,
      )}
      style={{ height: scale ? height * scale : undefined }}
    >
      <div
        ref={inner}
        className="origin-top-left print:!w-auto print:![transform:none] print:!opacity-100"
        style={{ width, transform: `scale(${scale || 1})`, opacity: scale ? 1 : 0 }}
      >
        {children}
      </div>
    </div>
  )
}
