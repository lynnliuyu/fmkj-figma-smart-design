// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { useBoardHistory } from '@/board/core/history'
import type { BoardDoc, SheetObj } from '@/board/core/types'
import { fitBox } from '@/board/core/viewport'
import { createDomHarness, makeSheetObj } from '@/test-utils/pointmap-fixtures'

import { usePointMapViewport } from './use-point-map-viewport'

const INSETS = { top: 2, right: 2, bottom: 4, left: 2 }
const sheetFrame = (s: Pick<SheetObj, 'x' | 'y' | 'w' | 'h'>) => ({
  x: s.x,
  y: s.y - 24,
  w: s.w,
  h: s.h + 24,
})

const dom = createDomHarness()

type HookApi = ReturnType<typeof usePointMapViewport>

async function mountViewportHook(sheets: SheetObj[]) {
  const doc: BoardDoc = { objects: sheets }
  let latest!: HookApi
  function Harness() {
    const board = useBoardHistory(() => doc)
    const [selection, setSelection] = React.useState<Set<string>>(() => new Set())
    const editorRootRef = React.useRef<HTMLDivElement | null>(null)
    latest = usePointMapViewport({
      board,
      sheetObjs: sheets,
      rulers: false,
      selection,
      setSelection,
      editorRootRef,
    })
    return <div ref={editorRootRef} />
  }
  await dom.mount(<Harness />)
  return { get: () => latest }
}

beforeEach(() => {
  dom.setup()
})

afterEach(async () => {
  await dom.teardown()
})

describe('usePointMapViewport (#861 r2)', () => {
  it('窗口缩小 / 打开 AI 侧栏触发 onSize 时，使用新尺寸重算 bounds 并平滑回落到 1.0×，不被旧 minZoom 锁死过放大', async () => {
    const sheet1 = makeSheetObj({ id: 'sh-1', sheetId: 'sh-1', x: 0, y: 0, w: 1200, h: 900 })
    const h = await mountViewportHook([sheet1])

    const wide = { w: 1200, h: 900 }
    await act(async () => {
      h.get().onSize(wide)
    })
    const wideFit = fitBox(sheetFrame(sheet1), wide, 0.99, INSETS).zoom
    expect(h.get().ready).toBe(true)
    expect(h.get().viewport.zoom).toBeCloseTo(wideFit, 5)
    expect(h.get().zoomPct).toBe(100)

    // 模拟打开右侧 AI 侧栏 / 缩小窗口到 720×900
    const narrow = { w: 720, h: 900 }
    await act(async () => {
      h.get().onSize(narrow)
    })
    const narrowFit = fitBox(sheetFrame(sheet1), narrow, 0.99, INSETS).zoom
    expect(narrowFit).toBeLessThan(wideFit)
    expect(h.get().viewport.zoom).toBeCloseTo(narrowFit, 5)
    expect(h.get().zoomPct).toBe(100)
    expect(h.get().viewportBounds?.minZoom).toBeCloseTo(narrowFit, 5)
  })

  it('多楼层图纸 maxZoom 取所有楼层 fitZoom 最大值，避免小面积 2F / 阁楼被 1F 锁住缩放上限', async () => {
    const floor1 = makeSheetObj({
      id: 'sh-1',
      sheetId: 'sh-1',
      name: '一层',
      x: 0,
      y: 0,
      w: 1600,
      h: 1200,
    })
    const floor2 = makeSheetObj({
      id: 'sh-2',
      sheetId: 'sh-2',
      name: '阁楼',
      x: 1800,
      y: 0,
      w: 600,
      h: 450,
    })
    const h = await mountViewportHook([floor1, floor2])
    const size = { w: 1200, h: 800 }

    await act(async () => {
      h.get().onSize(size)
    })

    const fit1 = fitBox(sheetFrame(floor1), size, 0.99, INSETS).zoom
    const fit2 = fitBox(sheetFrame(floor2), size, 0.99, INSETS).zoom
    expect(fit2).toBeGreaterThan(fit1)
    expect(h.get().viewportBounds?.maxZoom).toBeCloseTo(fit2 * 3, 5)

    await act(async () => {
      h.get().fitSheet('sh-2', false)
    })
    expect(h.get().viewport.zoom).toBeCloseTo(fit2, 5)
    expect(h.get().zoomPct).toBe(100)

    await act(async () => {
      h.get().zoomBy(3)
    })
    expect(h.get().viewport.zoom).toBeCloseTo(fit2 * 3, 5)
    expect(h.get().zoomPct).toBe(300)
  })
})
