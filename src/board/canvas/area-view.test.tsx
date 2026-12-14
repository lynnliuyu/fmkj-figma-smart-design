// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

import type { AreaObj, BoardDoc } from '../core/types'
import { smartHomePack } from '../packs/smart-home'
import { BoardCanvas } from './board-canvas'
import { AreaView } from './layers'
import {
  DEFAULT_VIEW,
  mergeViewSettings,
  parseStoredViewSettings,
  useViewSettings,
  VIEW_SETTINGS_STORAGE_KEY,
} from './use-view-settings'

const SAMPLE_AREA: AreaObj = {
  kind: 'area',
  id: 'area-living',
  x: 100,
  y: 100,
  w: 320,
  h: 220,
  name: '客厅',
  areaType: 'living',
}

let container: HTMLDivElement
let root: Root

async function mount(ui: React.ReactElement) {
  await act(async () => {
    root.render(ui)
    await Promise.resolve()
  })
}

beforeEach(() => {
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
  localStorage.removeItem(VIEW_SETTINGS_STORAGE_KEY)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  localStorage.removeItem(VIEW_SETTINGS_STORAGE_KEY)
})

describe('AreaView（#616 默认淡化、悬停/选中高亮与彩平风格保真）', () => {
  it('CAD 模式下默认未选中区域框呈现极淡细虚线轮廓与轻量房名，悬停/选中/绘制态逐级清晰高亮', async () => {
    // 1. 默认未选中态（idle）
    await mount(
      <svg>
        <AreaView a={SAMPLE_AREA} selected={false} sheetStyle="cad" />
      </svg>,
    )
    const idleGroup = container.querySelector('[data-area-id="area-living"]')
    expect(idleGroup?.getAttribute('data-area-state')).toBe('idle')
    const idlePoly = idleGroup?.querySelector('polygon')
    expect(idlePoly?.getAttribute('stroke-dasharray')).toBe('4 4')
    expect(Number(idlePoly?.getAttribute('stroke-opacity'))).toBeLessThanOrEqual(0.4)
    expect(Number(idlePoly?.getAttribute('stroke-width'))).toBe(1)
    const idleText = idleGroup?.querySelector('text')
    expect(idleText?.textContent).toBe('客厅')
    expect(Number(idleText?.getAttribute('fill-opacity'))).toBeLessThanOrEqual(0.6)
    expect(idleText?.getAttribute('font-weight')).toBe('500')

    // 2. 悬停态（hovered）：实线强调色高亮
    await mount(
      <svg>
        <AreaView a={SAMPLE_AREA} selected={false} hovered sheetStyle="cad" />
      </svg>,
    )
    const hoverGroup = container.querySelector('[data-area-id="area-living"]')
    expect(hoverGroup?.getAttribute('data-area-state')).toBe('hovered')
    const hoverPoly = hoverGroup?.querySelector('polygon')
    expect(hoverPoly?.getAttribute('stroke')).toBe('var(--board-accent)')
    expect(hoverPoly?.getAttribute('stroke-dasharray')).toBeNull()
    expect(Number(hoverPoly?.getAttribute('stroke-opacity'))).toBeGreaterThanOrEqual(0.8)
    expect(hoverGroup?.querySelector('text')?.getAttribute('fill')).toBe('var(--board-accent)')

    // 3. 选中态（selected）：粗实线 + 完整强调色
    await mount(
      <svg>
        <AreaView a={SAMPLE_AREA} selected sheetStyle="cad" />
      </svg>,
    )
    const selGroup = container.querySelector('[data-area-id="area-living"]')
    expect(selGroup?.getAttribute('data-area-state')).toBe('selected')
    const selPoly = selGroup?.querySelector('polygon')
    expect(selPoly?.getAttribute('stroke')).toBe('var(--board-accent)')
    expect(Number(selPoly?.getAttribute('stroke-width'))).toBe(2)
    expect(Number(selPoly?.getAttribute('stroke-opacity'))).toBe(1)
    expect(selGroup?.querySelector('text')?.getAttribute('fill-opacity')).toBe('1')

    // 4. 正在绘制区域态（editing）：参考轮廓清晰度温和提升，方便对齐现有房间
    await mount(
      <svg>
        <AreaView a={SAMPLE_AREA} selected={false} editing sheetStyle="cad" />
      </svg>,
    )
    const editGroup = container.querySelector('[data-area-id="area-living"]')
    expect(editGroup?.getAttribute('data-area-state')).toBe('editing')
    const editPoly = editGroup?.querySelector('polygon')
    expect(editPoly?.getAttribute('stroke-dasharray')).toBe('5 3')
    expect(Number(editPoly?.getAttribute('stroke-opacity'))).toBeGreaterThan(0.5)
  })

  it('暖木彩平 / 现代极简 / 工程蓝图底图风格保持原有配色与正片叠底，悬停或选中仍正常高亮', async () => {
    for (const sheetStyle of ['warm', 'modern', 'blueprint'] as const) {
      await mount(
        <svg>
          <AreaView a={SAMPLE_AREA} selected={false} sheetStyle={sheetStyle} />
        </svg>,
      )
      const poly = container.querySelector('[data-area-id="area-living"] polygon') as SVGElement
      expect(poly.style.mixBlendMode).toBe('multiply')
      expect(poly.getAttribute('stroke-dasharray')).toBe('5 3')
      expect(Number(poly.getAttribute('stroke-opacity'))).toBe(0.65)
      expect(
        container.querySelector('[data-area-id="area-living"] text')?.getAttribute('fill-opacity'),
      ).toBe('1')
    }
  })
})

describe('useViewSettings（#616 区域图层偏好合并与持久化）', () => {
  it('mergeViewSettings 支持局部更新 layers.area 且不影响其他图层，parseStoredViewSettings 恢复布尔值并防脏数据', () => {
    const next = mergeViewSettings(DEFAULT_VIEW, { layers: { area: false } })
    expect(next.layers).toEqual({ sheet: true, area: false, shape: true, symbol: true })

    const parsed = parseStoredViewSettings(JSON.stringify(next))
    expect(parsed.layers.area).toBe(false)
    expect(parsed.layers.symbol).toBe(true)

    const sanitized = parseStoredViewSettings(
      JSON.stringify({ layers: { area: 'invalid', symbol: false } }),
    )
    expect(sanitized.layers.area).toBe(true)
    expect(sanitized.layers.symbol).toBe(false)
  })

  it('useViewSettings 切换 layers.area 会持久化到 localStorage 并在重载后恢复', async () => {
    let latestView = DEFAULT_VIEW
    let setLatestView: ReturnType<typeof useViewSettings>[1] = () => {}

    function Harness() {
      const [view, setView] = useViewSettings()
      latestView = view
      setLatestView = setView
      return null
    }

    await mount(<Harness />)
    expect(latestView.layers.area).toBe(true)

    await act(async () => {
      setLatestView({ layers: { area: false } })
      await Promise.resolve()
    })
    expect(latestView.layers.area).toBe(false)
    expect(JSON.parse(localStorage.getItem(VIEW_SETTINGS_STORAGE_KEY) ?? '{}').layers.area).toBe(
      false,
    )

    // 卸载重挂，模拟刷新页面后读取本机偏好
    await act(async () => root.unmount())
    root = createRoot(container)
    await mount(<Harness />)
    expect(latestView.layers.area).toBe(false)
  })
})

describe('BoardCanvas（#616 隐藏区域框与绘制态联动）', () => {
  const doc: BoardDoc = {
    objects: [
      {
        kind: 'sheet',
        id: 'sh-1',
        sheetId: 'sheet-1',
        name: '一层',
        x: 0,
        y: 0,
        w: 1200,
        h: 800,
        fileId: null,
        mmPerUnit: null,
      },
      SAMPLE_AREA,
    ],
  }

  const baseProps = {
    doc,
    files: {},
    pack: smartHomePack,
    viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
    onViewport: vi.fn(),
    onSize: vi.fn(),
    tool: 'select' as const,
    armed: null,
    onSelection: vi.fn(),
    onCommit: vi.fn(),
    onPlace: vi.fn(),
    onCreateArea: vi.fn(),
    onCalibrateLine: vi.fn(),
    onContextMenu: vi.fn(),
  }

  it('layers.area 为 false 时彻底隐藏区域框与残留顶点手柄；切到 area 工具时进入 editing 高亮态', async () => {
    // 1. 区域已选中但 layers.area = false：画布不渲染区域框，也不残留顶点方框
    await mount(
      <BoardCanvas
        {...baseProps}
        view={mergeViewSettings(DEFAULT_VIEW, { layers: { area: false } })}
        selection={new Set(['area-living'])}
      />,
    )
    expect(container.querySelectorAll('[data-area-id]').length).toBe(0)
    expect(container.querySelectorAll('rect[rx]').length).toBe(0)

    // 2. layers.area = true + tool = 'area'：已有区域以 editing 态清晰显示
    await mount(
      <BoardCanvas {...baseProps} view={DEFAULT_VIEW} tool="area" selection={new Set()} />,
    )
    const areaEl = container.querySelector('[data-area-id="area-living"]')
    expect(areaEl?.getAttribute('data-area-state')).toBe('editing')
  })
})
