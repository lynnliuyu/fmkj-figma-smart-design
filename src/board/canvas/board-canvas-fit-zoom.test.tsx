// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { smartHomePack } from '@/board/packs/smart-home'
import type { BoardDoc, SheetObj, Viewport, ViewSettings } from '@/board/core/types'
import { toScene } from '@/board/core/viewport'
import { createDomHarness, makeSheetObj } from '@/test-utils/pointmap-fixtures'

import { BoardCanvas } from './board-canvas'

const dom = createDomHarness()

const BASE_VIEW: ViewSettings = {
  layers: { sheet: true, area: true, symbol: true, shape: true },
  sheetOpacity: 1,
  grid: true,
  rulers: true,
  labels: true,
  symbolStyle: 'plan',
  symbolSize: 28,
  iconStyle: 'default',
  sheetStyle: 'cad',
  coverageMode: 'selected',
  overlays: {},
}

beforeEach(() => {
  dom.setup()
  class MockResizeObserver {
    private cb: ResizeObserverCallback
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb
    }
    observe() {
      this.cb(
        [
          {
            contentRect: { width: 1200, height: 800 } as DOMRectReadOnly,
          } as ResizeObserverEntry,
        ],
        this as unknown as ResizeObserver,
      )
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await dom.teardown()
  vi.restoreAllMocks()
})

describe('BoardCanvas 满屏连续网格与细腻滚轮缩放 (#872)', () => {
  const sheet: SheetObj = makeSheetObj({
    id: 'sh-1',
    sheetId: 'sh-1',
    name: '一层平面图',
    x: 0,
    y: 0,
    w: 800,
    h: 1000,
    mmPerUnit: 12.5,
  })
  const doc: BoardDoc = {
    objects: [
      sheet,
      {
        kind: 'area',
        id: 'ar-1',
        name: '客厅',
        areaType: 'living',
        x: 180,
        y: 200,
        w: 440,
        h: 560,
      },
    ],
  }

  it('浅色单图画布铺满统一清爽底板，连续网格横跨整个可视视口左右区域而不局限于居中窄纸框', async () => {
    // 视口宽度 1200 > 图纸宽度 800，scrollX = 200 → 视口可见 scene X ∈ [-200, 1000]，覆盖图纸左右大片区域
    const viewport: Viewport = { zoom: 1, scrollX: 200, scrollY: 40 }
    await dom.mount(
      <BoardCanvas
        doc={doc}
        files={{}}
        pack={smartHomePack}
        view={BASE_VIEW}
        viewport={viewport}
        onViewport={vi.fn()}
        onSize={vi.fn()}
        tool="select"
        armed={null}
        selection={new Set()}
        onSelection={vi.fn()}
        onCommit={vi.fn()}
        onPlace={vi.fn()}
        onCreateArea={vi.fn()}
        onCalibrateLine={vi.fn()}
        onContextMenu={vi.fn()}
      />,
    )

    const backdrop = dom.q<SVGRectElement>('[data-slot="board-canvas-backdrop"]')
    expect(backdrop).not.toBeNull()
    expect(backdrop?.getAttribute('fill')).toBe('#ffffff')

    const grid = dom.q<SVGGElement>('[data-slot="board-canvas-grid"]')
    expect(grid).not.toBeNull()
    expect(grid?.getAttribute('data-full-bleed')).toBe('true')

    const paths = Array.from(grid!.querySelectorAll('path')).map((p) => p.getAttribute('d') ?? '')
    expect(paths.some((d) => d.includes('M-'))).toBe(true)
    expect(paths.some((d) => /M9\d\d\s/.test(d) || /M8[2-9]\d\s/.test(d))).toBe(true)
  })

  it('鼠标滚轮单格（deltaY=±120）缩放变化 ≤ 8%，且严格保持光标所指场景坐标不动', async () => {
    const onViewport = vi.fn()
    const viewport: Viewport = { zoom: 1, scrollX: 150, scrollY: 60 }

    await dom.mount(
      <BoardCanvas
        doc={doc}
        files={{}}
        pack={smartHomePack}
        view={BASE_VIEW}
        viewport={viewport}
        onViewport={onViewport}
        onSize={vi.fn()}
        tool="select"
        armed={null}
        selection={new Set()}
        onSelection={vi.fn()}
        onCommit={vi.fn()}
        onPlace={vi.fn()}
        onCreateArea={vi.fn()}
        onCalibrateLine={vi.fn()}
        onContextMenu={vi.fn()}
      />,
    )

    const boardEl = dom.q<HTMLDivElement>('[role="application"]')!
    Object.defineProperty(boardEl, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(0, 0, 1200, 800),
    })

    const cursor = { x: 640, y: 380 }
    const beforeScene = toScene(viewport, cursor.x, cursor.y)

    const makeWheel = (init: { deltaY: number; deltaMode: number; ctrlKey: boolean }) => {
      const ev = new WheelEvent('wheel', {
        ctrlKey: init.ctrlKey,
        deltaY: init.deltaY,
        deltaMode: init.deltaMode,
        clientX: cursor.x,
        clientY: cursor.y,
        bubbles: true,
        cancelable: true,
      })
      // happy-dom 的 WheelEvent 构造函数不会透传部分 MouseEventInit 字段，显式补齐确保走缩放分支
      Object.defineProperties(ev, {
        ctrlKey: { value: init.ctrlKey },
        deltaY: { value: init.deltaY },
        deltaMode: { value: init.deltaMode },
        clientX: { value: cursor.x },
        clientY: { value: cursor.y },
      })
      return ev
    }

    // 向上滚一格（放大）：单格增量 ≤ 8%（约 5.5%）
    await act(async () => {
      boardEl.dispatchEvent(makeWheel({ ctrlKey: true, deltaY: -120, deltaMode: 0 }))
    })
    expect(onViewport).toHaveBeenCalledTimes(1)
    const zoomedIn = onViewport.mock.calls[0]![0] as Viewport
    expect(zoomedIn.zoom).toBeGreaterThan(1.04)
    expect(zoomedIn.zoom - 1).toBeLessThanOrEqual(0.08)

    const afterScene = toScene(zoomedIn, cursor.x, cursor.y)
    expect(afterScene.x).toBeCloseTo(beforeScene.x, 4)
    expect(afterScene.y).toBeCloseTo(beforeScene.y, 4)

    // 向下滚一格（缩小，行模式 deltaMode=1）：同样受限幅保护 ≤ 8%
    await act(async () => {
      boardEl.dispatchEvent(makeWheel({ ctrlKey: true, deltaY: 3, deltaMode: 1 }))
    })
    expect(onViewport).toHaveBeenCalledTimes(2)
    const zoomedOut = onViewport.mock.calls[1]![0] as Viewport
    expect(1 - zoomedOut.zoom).toBeGreaterThan(0.04)
    expect(1 - zoomedOut.zoom).toBeLessThanOrEqual(0.08)
  })

  it('深色模式下标题落入白底图纸内部时自动切回深色字并保留白底光晕，标题在图纸上方时维持浅色字 (#872 r2)', async () => {
    const viewport: Viewport = { zoom: 1, scrollX: 200, scrollY: 40 }
    // 1) 带大白边的 doc：contentBox 落在图纸内部，标题落于白纸面内（onPaper=true）
    await dom.mount(
      <BoardCanvas
        doc={doc}
        files={{}}
        pack={smartHomePack}
        view={BASE_VIEW}
        viewport={viewport}
        dark={true}
        onViewport={vi.fn()}
        onSize={vi.fn()}
        tool="select"
        armed={null}
        selection={new Set()}
        onSelection={vi.fn()}
        onCommit={vi.fn()}
        onPlace={vi.fn()}
        onCreateArea={vi.fn()}
        onCalibrateLine={vi.fn()}
        onContextMenu={vi.fn()}
      />,
    )

    const onPaperTitle = Array.from(dom.container.querySelectorAll('svg text')).find(
      (t) => t.textContent?.trim() === '一层平面图',
    )
    expect(onPaperTitle).not.toBeUndefined()
    expect(onPaperTitle?.getAttribute('fill')).toBe('#3f3f46')
    expect(onPaperTitle?.getAttribute('stroke')).toBe('#ffffff')
    expect(onPaperTitle?.getAttribute('paint-order')).toBe('stroke')

    // 2) 无裁白边的整图（仅 sheet，标题在 s.y - 8 处，位于深色画布背景上，onPaper=false）：保留浅色高对比度字
    await dom.mount(
      <BoardCanvas
        doc={{ objects: [sheet] }}
        files={{}}
        pack={smartHomePack}
        view={BASE_VIEW}
        viewport={viewport}
        dark={true}
        onViewport={vi.fn()}
        onSize={vi.fn()}
        tool="select"
        armed={null}
        selection={new Set()}
        onSelection={vi.fn()}
        onCommit={vi.fn()}
        onPlace={vi.fn()}
        onCreateArea={vi.fn()}
        onCalibrateLine={vi.fn()}
        onContextMenu={vi.fn()}
      />,
    )

    const offPaperTitle = Array.from(dom.container.querySelectorAll('svg text')).find(
      (t) => t.textContent?.trim() === '一层平面图',
    )
    expect(offPaperTitle).not.toBeUndefined()
    expect(offPaperTitle?.getAttribute('fill')).toBe('#d4d4d8')
    expect(offPaperTitle?.getAttribute('stroke')).toBeNull()
  })
})
