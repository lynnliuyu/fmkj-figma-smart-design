// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { useBoardHistory } from '@/board/core/history'
import { sheetContentBox, sheetContentFrame, sheetFrame } from '@/board/core/sheet-content-bounds'
import type { AreaObj, BoardDoc, BoardObj, SheetObj, SymbolObj } from '@/board/core/types'
import { FIT_ZOOM_MAX_RATIO, FIT_ZOOM_MIN_RATIO, fitBox, visibleBox } from '@/board/core/viewport'
import { createDomHarness, makeSheetObj } from '@/test-utils/pointmap-fixtures'

import { POINT_MAP_FIT_FACTOR, usePointMapViewport } from './use-point-map-viewport'

const INSETS = { top: 12, right: 12, bottom: 14, left: 12 }
const RULER_INSETS = { top: 30, right: 12, bottom: 14, left: 28 }

const dom = createDomHarness()

type HookApi = ReturnType<typeof usePointMapViewport>

async function mountViewportHook(
  sheets: SheetObj[],
  extraObjects: BoardObj[] = [],
  opts: { rulers?: boolean } = {},
) {
  const doc: BoardDoc = { objects: [...sheets, ...extraObjects] }
  let latest!: HookApi
  function Harness() {
    const board = useBoardHistory(() => doc)
    const [selection, setSelection] = React.useState<Set<string>>(() => new Set())
    const editorRootRef = React.useRef<HTMLDivElement | null>(null)
    latest = usePointMapViewport({
      board,
      sheetObjs: sheets,
      rulers: opts.rulers ?? false,
      selection,
      setSelection,
      editorRootRef,
    })
    return <div ref={editorRootRef} />
  }
  await dom.mount(<Harness />)
  return { get: () => latest, doc }
}

function makeArea(id: string, name: string, x: number, y: number, w: number, h: number): AreaObj {
  return { kind: 'area', id, name, areaType: 'living', x, y, w, h }
}

function makeSymbol(id: string, x: number, y: number): SymbolObj {
  return {
    kind: 'symbol',
    id,
    symbolId: 'switch-2',
    x,
    y,
    angle: 0,
    code: id,
    sizeCm: null,
    real: false,
    data: { deviceType: 'switch-2' },
  }
}

beforeEach(() => {
  dom.setup()
})

afterEach(async () => {
  await dom.teardown()
})

describe('usePointMapViewport (#861 / #872)', () => {
  it('窗口缩小 / 打开 AI 侧栏触发 onSize 时，使用新尺寸重算 bounds 并平滑回落到 100%，不被旧 minZoom 锁死过放大', async () => {
    const sheet1 = makeSheetObj({ id: 'sh-1', sheetId: 'sh-1', x: 0, y: 0, w: 1200, h: 900 })
    const h = await mountViewportHook([sheet1])

    const wide = { w: 1200, h: 900 }
    await act(async () => {
      h.get().onSize(wide)
    })
    const wideFit = fitBox(sheetFrame(sheet1), wide, POINT_MAP_FIT_FACTOR, INSETS).zoom
    expect(h.get().ready).toBe(true)
    expect(h.get().viewport.zoom).toBeCloseTo(wideFit, 5)
    expect(h.get().zoomPct).toBe(100)

    // 模拟打开右侧 AI 侧栏 / 缩小窗口到 720×900
    const narrow = { w: 720, h: 900 }
    await act(async () => {
      h.get().onSize(narrow)
    })
    const narrowFit = fitBox(sheetFrame(sheet1), narrow, POINT_MAP_FIT_FACTOR, INSETS).zoom
    expect(narrowFit).toBeLessThan(wideFit)
    expect(h.get().viewport.zoom).toBeCloseTo(narrowFit, 5)
    expect(h.get().zoomPct).toBe(100)
    expect(h.get().viewportBounds?.minZoom).toBeCloseTo(narrowFit * FIT_ZOOM_MIN_RATIO, 5)
  })

  it('多楼层图纸 maxZoom 取所有楼层内容适配 fitZoom 最大值，避免小面积 2F / 阁楼被 1F 锁住缩放上限', async () => {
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

    const fit1 = fitBox(sheetFrame(floor1), size, POINT_MAP_FIT_FACTOR, INSETS).zoom
    const fit2 = fitBox(sheetFrame(floor2), size, POINT_MAP_FIT_FACTOR, INSETS).zoom
    expect(fit2).toBeGreaterThan(fit1)
    expect(h.get().viewportBounds?.maxZoom).toBeCloseTo(fit2 * FIT_ZOOM_MAX_RATIO, 5)

    await act(async () => {
      h.get().fitSheet('sh-2', false)
    })
    expect(h.get().viewport.zoom).toBeCloseTo(fit2, 5)
    expect(h.get().zoomPct).toBe(100)

    await act(async () => {
      h.get().zoomBy(3.5)
    })
    expect(h.get().viewport.zoom).toBeCloseTo(fit2 * 3.5, 5)
    expect(h.get().zoomPct).toBe(350)
  })

  it('有房间与点位时默认适配自动避开四周 22% 白边聚焦真实户型（显著放大且完整无裁切），同时 minZoom 仍允许缩小看全图 (#872)', async () => {
    // 复现老板实拍：1000×1200 竖版图纸四周带 ~22% 白边，真实户型位于中央 [220..780] × [220..940]
    const paddedSheet = makeSheetObj({
      id: 'sh-padded',
      sheetId: 'sh-padded',
      name: '一层平面图',
      x: 0,
      y: 0,
      w: 1000,
      h: 1200,
    })
    const areas = [
      makeArea('a-dining', '餐厅', 220, 220, 220, 260),
      makeArea('a-living', '客厅', 220, 480, 260, 320),
      makeArea('a-master', '主卧室', 540, 480, 240, 320),
      makeArea('a-balcony', '露台', 220, 800, 240, 140),
    ]
    const symbols = [
      makeSymbol('p-1', 260, 260),
      makeSymbol('p-2', 740, 760),
      makeSymbol('p-3', 300, 880),
    ]

    const h = await mountViewportHook([paddedSheet], [...areas, ...symbols], { rulers: true })
    const size = { w: 1280, h: 780 }

    await act(async () => {
      h.get().onSize(size)
    })

    const fullSheetZoom = fitBox(
      sheetFrame(paddedSheet),
      size,
      POINT_MAP_FIT_FACTOR,
      RULER_INSETS,
    ).zoom
    const expectedContentFrame = sheetContentFrame(paddedSheet, h.doc)
    const expectedContentZoom = fitBox(
      expectedContentFrame,
      size,
      POINT_MAP_FIT_FACTOR,
      RULER_INSETS,
    ).zoom

    // 1) 自动避开外围大白边，默认缩放比整张文件外框大 ~1.4× 以上，且显示为 100%
    expect(expectedContentZoom / fullSheetZoom).toBeGreaterThanOrEqual(1.38)
    expect(h.get().viewport.zoom).toBeCloseTo(expectedContentZoom, 5)
    expect(h.get().zoomPct).toBe(100)

    // 2) 真实内容（含顶部标题预留与底边呼吸空间）100% 落在可见视口内且不挤占标尺
    const vis = visibleBox(h.get().viewport, size)
    expect(vis.x).toBeLessThanOrEqual(expectedContentFrame.x)
    expect(vis.x + vis.w).toBeGreaterThanOrEqual(expectedContentFrame.x + expectedContentFrame.w)
    expect(vis.y).toBeLessThanOrEqual(expectedContentFrame.y)
    expect(vis.y + vis.h).toBeGreaterThanOrEqual(expectedContentFrame.y + expectedContentFrame.h)

    // 3) 默认 100% 仍允许继续缩小（canZoomOut=true），最低可平滑缩回 85% 整张图纸全貌不丢边
    expect(h.get().canZoomOut).toBe(true)
    expect(h.get().viewportBounds?.minZoom).toBeCloseTo(fullSheetZoom * FIT_ZOOM_MIN_RATIO, 5)
    expect(h.get().viewportBounds!.minZoom).toBeLessThan(fullSheetZoom)

    // 4) 缩到整图后点重置适应（fitSheet）立刻回到 100% 真实户型最大化视口
    await act(async () => {
      h.get().zoomBy(0.2)
    })
    expect(h.get().viewport.zoom).toBeCloseTo(fullSheetZoom * FIT_ZOOM_MIN_RATIO, 5)
    expect(h.get().canZoomOut).toBe(false)

    await act(async () => {
      h.get().fitSheet('sh-padded', false)
    })
    expect(h.get().viewport.zoom).toBeCloseTo(expectedContentZoom, 5)
    expect(h.get().zoomPct).toBe(100)
  })

  it('zoomStep 按 10% 整档步长细腻缩放（100% → 110% → 120% / 100% → 90% → 80%）(#872)', async () => {
    const sheet = makeSheetObj({ id: 'sh-1', sheetId: 'sh-1', x: 0, y: 0, w: 1000, h: 1200 })
    const area = makeArea('a-1', '客厅', 200, 200, 600, 700)
    const h = await mountViewportHook([sheet], [area])

    await act(async () => {
      h.get().onSize({ w: 1200, h: 800 })
    })
    expect(h.get().zoomPct).toBe(100)

    await act(async () => {
      h.get().zoomStep(1)
    })
    expect(h.get().zoomPct).toBe(110)

    await act(async () => {
      h.get().zoomStep(1)
    })
    expect(h.get().zoomPct).toBe(120)

    await act(async () => {
      h.get().zoomStep(-1)
    })
    expect(h.get().zoomPct).toBe(110)

    await act(async () => {
      h.get().zoomStep(-1)
    })
    expect(h.get().zoomPct).toBe(100)

    await act(async () => {
      h.get().zoomStep(-1)
    })
    expect(h.get().zoomPct).toBe(90)

    await act(async () => {
      h.get().zoomStep(-1)
    })
    expect(h.get().zoomPct).toBe(80)
  })

  it('图纸仅有孤立单点位或空图纸时回退整张图纸框（不误放大到单个开关），传入图片非白内容框时自动生效 (#872)', () => {
    const sheet = makeSheetObj({ id: 'sh-1', sheetId: 'sh-1', x: 0, y: 0, w: 1000, h: 1000 })
    const lonePointDoc: BoardDoc = { objects: [sheet, makeSymbol('p-only', 500, 500)] }

    // 孤立单个点位不做危险放大，回退整张图纸
    expect(sheetContentBox(sheet, lonePointDoc, null)).toBeNull()
    expect(sheetContentFrame(sheet, lonePointDoc, null)).toEqual(sheetFrame(sheet))

    // 若提供轻量图片非白内容框（如 [200..800]），空图纸也能自动避开四周白边
    const detected = { x: 200, y: 200, w: 600, h: 600 }
    const fromImage = sheetContentBox(sheet, { objects: [sheet] }, detected)
    expect(fromImage).not.toBeNull()
    expect(fromImage!.w).toBeLessThan(sheet.w * 0.8)
    expect(fromImage!.h).toBeLessThan(sheet.h * 0.8)

    // 仅标注了左侧局部房间（如仅 1 个「客厅」）时，与图片非白内容框取并集，不裁掉右侧未标注房间且仍剔除外围白边
    const partialDoc: BoardDoc = {
      objects: [sheet, makeArea('a-left', '客厅', 220, 420, 240, 320)],
    }
    const merged = sheetContentBox(sheet, partialDoc, detected)
    expect(merged).not.toBeNull()
    expect(merged!.x).toBeLessThanOrEqual(detected.x)
    expect(merged!.x + merged!.w).toBeGreaterThanOrEqual(detected.x + detected.w)
    expect(merged!.y).toBeLessThanOrEqual(detected.y)
    expect(merged!.y + merged!.h).toBeGreaterThanOrEqual(detected.y + detected.h)
    expect(merged!.w).toBeLessThan(sheet.w * 0.8)
  })
})
