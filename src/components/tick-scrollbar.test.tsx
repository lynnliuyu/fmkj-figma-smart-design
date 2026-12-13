// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ProposalDrawer } from './home-stage/proposal-drawer'
import { computeTickMetrics, normalizeTickCount, TickScrollArea } from './tick-scrollbar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function mockScrollMetrics(
  el: HTMLElement,
  {
    scrollHeight,
    clientHeight,
    scrollTop = 0,
  }: { scrollHeight: number; clientHeight: number; scrollTop?: number },
) {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight })
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight })
  el.scrollTop = scrollTop
}

describe('computeTickMetrics (高斯波浪刻度算法)', () => {
  it('默认 21 条横杠，且限制在 16–28 范围内', () => {
    expect(normalizeTickCount()).toBe(21)
    expect(normalizeTickCount(10)).toBe(16)
    expect(normalizeTickCount(22)).toBe(22)
    expect(normalizeTickCount(99)).toBe(28)
  })

  it('滚动进度中心 3–5 条横杠呈对称高斯波浪伸长（活跃 6→16px，静止 6→11px）', () => {
    const activeCenter = computeTickMetrics(10, 21, 0.5, true)
    const activeAdjacent = computeTickMetrics(11, 21, 0.5, true)
    const activeFar = computeTickMetrics(0, 21, 0.5, true)

    expect(activeCenter.intensity).toBeCloseTo(1, 3)
    expect(activeCenter.widthPx).toBe(16)
    expect(activeAdjacent.widthPx).toBeGreaterThan(12)
    expect(activeAdjacent.widthPx).toBeLessThan(16)
    expect(activeFar.intensity).toBe(0)
    expect(activeFar.widthPx).toBe(6)

    const idleCenter = computeTickMetrics(10, 21, 0.5, false)
    expect(idleCenter.widthPx).toBe(11)
  })

  it('悬停在远离当前滚动进度的刻度时产生柔和跟随波浪', () => {
    const hoveredBottom = computeTickMetrics(20, 21, 0, true, 1)
    expect(hoveredBottom.intensity).toBeGreaterThan(0.6)
    expect(hoveredBottom.widthPx).toBeGreaterThan(12)
  })
})

describe('TickScrollArea / TickScrollbar', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.useFakeTimers()
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('内容未溢出时不显示横杠刻度条；溢出后渲染 21 条横杠并隐藏原生滚动条', async () => {
    const viewportRef = React.createRef<HTMLDivElement>()
    await act(async () => {
      root.render(
        <TickScrollArea viewportRef={viewportRef} viewportId="demo-scroll" label="示例刻度">
          <div>短内容</div>
        </TickScrollArea>,
      )
    })

    const viewport = viewportRef.current!
    expect(viewport.className).toContain('tick-scroll-native-hidden')
    expect(container.querySelector('[data-slot="tick-scrollbar"]')).toBeNull()

    // 模拟内容纵向溢出（vi.useFakeTimers 下推进一帧 rAF 完成重测）
    mockScrollMetrics(viewport, { scrollHeight: 1400, clientHeight: 400, scrollTop: 0 })
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
      vi.advanceTimersByTime(32)
    })

    const bar = container.querySelector<HTMLDivElement>('[data-slot="tick-scrollbar"]')!
    expect(bar).not.toBeNull()
    expect(bar.getAttribute('role')).toBe('scrollbar')
    expect(bar.getAttribute('aria-controls')).toBe('demo-scroll')
    expect(bar.getAttribute('aria-valuenow')).toBe('0')
    expect(bar.querySelectorAll('[data-slot="tick-scrollbar-mark"]')).toHaveLength(21)
  })

  it('原生滚动时实时更新进度与波浪峰值，静止空闲后柔和退隐', async () => {
    const viewportRef = React.createRef<HTMLDivElement>()
    await act(async () => {
      root.render(
        <TickScrollArea viewportRef={viewportRef} label="长列表刻度">
          <div>长内容</div>
        </TickScrollArea>,
      )
    })

    const viewport = viewportRef.current!
    mockScrollMetrics(viewport, { scrollHeight: 1500, clientHeight: 500, scrollTop: 500 })
    await act(async () => {
      viewport.dispatchEvent(new Event('scroll'))
    })

    const bar = container.querySelector<HTMLDivElement>('[data-slot="tick-scrollbar"]')!
    expect(bar.getAttribute('data-active')).toBe('true')
    expect(bar.getAttribute('aria-valuenow')).toBe('50')

    const marks = Array.from(bar.querySelectorAll<HTMLElement>('[data-slot="tick-scrollbar-mark"]'))
    // 50% 滚动位置对应正中第 10 号刻度为峰值（16px）
    expect(marks[10]?.getAttribute('data-peak')).toBe('true')
    expect(marks[10]?.getAttribute('data-width-px')).toBe('16')
    expect(marks[0]?.getAttribute('data-width-px')).toBe('6')

    // 空闲 900ms 后自动退隐到非活跃态
    await act(async () => {
      vi.advanceTimersByTime(950)
    })
    expect(bar.getAttribute('data-active')).toBe('false')
    expect(marks[10]?.getAttribute('data-width-px')).toBe('11')
  })

  it('支持直接点击定位、按住拖动 1:1 跟手滚动与键盘导航', async () => {
    const viewportRef = React.createRef<HTMLDivElement>()
    await act(async () => {
      root.render(
        <TickScrollArea viewportRef={viewportRef}>
          <div>可拖动内容</div>
        </TickScrollArea>,
      )
    })

    const viewport = viewportRef.current!
    mockScrollMetrics(viewport, { scrollHeight: 1400, clientHeight: 400, scrollTop: 0 })
    await act(async () => {
      viewport.dispatchEvent(new Event('scroll'))
    })

    const bar = container.querySelector<HTMLDivElement>('[data-slot="tick-scrollbar"]')!
    vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue({
      x: 380,
      y: 100,
      top: 100,
      left: 380,
      right: 400,
      bottom: 300,
      width: 20,
      height: 200,
      toJSON: () => ({}),
    })

    // 1. 直接点击轨道 80% 处（y = 260）
    await act(async () => {
      bar.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 260, bubbles: true }))
      bar.dispatchEvent(new PointerEvent('pointerup', { button: 0, clientY: 260, bubbles: true }))
    })
    expect(viewport.scrollTop).toBe(800)
    expect(bar.getAttribute('aria-valuenow')).toBe('80')

    // 2. 按住拖动到轨道 25% 处（y = 150）
    await act(async () => {
      bar.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 260, bubbles: true }))
      bar.dispatchEvent(new PointerEvent('pointermove', { button: 0, clientY: 150, bubbles: true }))
    })
    expect(bar.getAttribute('data-dragging')).toBe('true')
    expect(viewport.scrollTop).toBe(250)
    expect(bar.getAttribute('aria-valuenow')).toBe('25')

    await act(async () => {
      bar.dispatchEvent(new PointerEvent('pointerup', { button: 0, clientY: 150, bubbles: true }))
    })
    expect(bar.getAttribute('data-dragging')).toBe('false')

    // 3. 键盘 End / Home 快速跳转（happy-dom 的 scrollTo 在 top=0 时不回写 scrollTop，校验 smooth 调用与进度归零）
    const scrollToSpy = vi.spyOn(viewport, 'scrollTo')
    await act(async () => {
      bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })
    expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 1000, behavior: 'smooth' })
    expect(bar.getAttribute('aria-valuenow')).toBe('100')

    await act(async () => {
      bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' })
    expect(bar.getAttribute('aria-valuenow')).toBe('0')
  })

  it('首页「报价与方案」抽屉接入 TickScrollArea，内容溢出时展示 21 条横杠刻度', async () => {
    vi.spyOn(Element.prototype, 'animate').mockReturnValue({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      finished: Promise.resolve(),
    } as unknown as Animation)

    await act(async () => {
      root.render(
        <ProposalDrawer
          isDarkChrome={false}
          ecosystemId="mijia_practical"
          quoteMode="owner"
          onEcosystemChange={() => {}}
          onQuoteModeChange={() => {}}
          onClose={() => {}}
          onPreviewAutomationScript={() => {}}
        />,
      )
    })

    const viewport = container.querySelector<HTMLElement>(
      '[data-slot="proposal-tab-quote"] [data-slot="tick-scroll-viewport"]',
    )!
    expect(viewport).not.toBeNull()
    expect(viewport.className).toContain('tick-scroll-native-hidden')

    mockScrollMetrics(viewport, { scrollHeight: 2200, clientHeight: 680, scrollTop: 380 })
    await act(async () => {
      viewport.dispatchEvent(new Event('scroll'))
    })

    const bar = container.querySelector<HTMLElement>(
      '[data-slot="proposal-tab-quote"] [data-slot="tick-scrollbar"]',
    )!
    expect(bar).not.toBeNull()
    expect(bar.getAttribute('aria-label')).toBe('报价明细滚动刻度')
    expect(bar.querySelectorAll('[data-slot="tick-scrollbar-mark"]')).toHaveLength(21)
  })
})
