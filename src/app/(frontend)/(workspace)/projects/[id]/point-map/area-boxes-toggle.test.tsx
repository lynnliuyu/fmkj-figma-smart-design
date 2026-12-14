// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const toastMock = vi.fn()
const boardCanvasSpy = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: vi.fn() }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => toastMock,
  ToastViewport: ({ children }: { children?: React.ReactNode }) => children,
}))

vi.mock('@/components/workspace-chrome', () => ({
  useWorkspaceChrome: () => ({
    sidebarCollapsed: false,
    setSidebarCollapsed: vi.fn(),
    activeRightPanel: 'none',
  }),
}))

vi.mock('@/board/canvas/board-canvas', () => ({
  BoardCanvas: (props: Record<string, unknown>) => {
    boardCanvasSpy(props)
    return <div data-testid="mock-board-canvas" />
  },
}))

vi.mock('./display-profile-action', () => ({
  setDisplayProfile: vi.fn(async () => ({ ok: true as const })),
}))

vi.mock('../quotes/actions', () => ({
  createQuoteFromProject: vi.fn(),
  syncQuoteFromPointMap: vi.fn(async () => ({
    ok: true as const,
    quoteId: 'q1',
    pending: 0,
    total: 1000,
    scope: 'all' as const,
  })),
}))

import { VIEW_SETTINGS_STORAGE_KEY } from '@/board/canvas/use-view-settings'
import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createArea, createPoint, createSheet } from '@/board/packs/smart-home/ops'
import { compactScene, type StoredScene } from '@/lib/point-scene'

import { PointMapEditor } from './point-map-editor'

function buildSceneWithArea(): StoredScene {
  const sheetRes = createSheet(
    { objects: [] },
    { name: '一层平面', fileId: 'sheet-1', mediaId: 'm1' },
  )
  const areaRes = createArea(sheetRes.doc, { x: 100, y: 100, w: 400, h: 300 }, 'living', '客厅')
  const ptRes = createPoint(
    areaRes.doc,
    { symbolId: 'switch-2', sizeCm: null, real: false, data: { deviceType: 'switch-2' } },
    { x: 220, y: 200 },
  )
  return compactScene(encodeDoc(ptRes.doc), {
    'sheet-1': {
      id: 'sheet-1',
      dataURL: '/sample-floor.png',
      mimeType: 'image/png',
      created: 1,
    },
  })
}

const SCENE_WITH_AREA = buildSceneWithArea()

let container: HTMLDivElement
let root: Root

async function mount(ui: React.ReactElement) {
  await act(async () => {
    root.render(ui)
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await Promise.resolve()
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
  toastMock.mockReset()
  boardCanvasSpy.mockReset()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  localStorage.removeItem(VIEW_SETTINGS_STORAGE_KEY)
  vi.restoreAllMocks()
})

function renderEditor() {
  return (
    <PointMapEditor
      projectId="proj-616"
      projectName="云境测试项目"
      platform={null}
      initialScene={SCENE_WITH_AREA}
      serverRevision="rev-1"
      warnings={[]}
      needsSave={false}
      products={[]}
      initialDefaults={{}}
      quotes={[]}
      readOnly={false}
      plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
    />
  )
}

function latestCanvasProps() {
  return boardCanvasSpy.mock.calls.at(-1)?.[0] as {
    doc: { objects: Array<{ kind: string; id: string }> }
    view: { layers: { area: boolean; symbol: boolean } }
    tool: string
  }
}

describe('PointMapEditor 一键区域框显隐与绘制自动展开 (#616)', () => {
  it('顶栏一键隐藏区域框：持久化 view.layers.area=false、100% 保留底层区域数据，并与显示设置同步', async () => {
    await mount(renderEditor())

    const toggleBtn = container.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-area-layer-toggle"]',
    )
    expect(toggleBtn).not.toBeNull()
    expect(toggleBtn?.getAttribute('aria-pressed')).toBe('true')
    expect(toggleBtn?.textContent).toContain('区域框')
    expect(latestCanvasProps().view.layers.area).toBe(true)
    expect(latestCanvasProps().doc.objects.filter((o) => o.kind === 'area')).toHaveLength(1)

    // 一键隐藏区域框
    await click(toggleBtn!)
    expect(toggleBtn?.getAttribute('aria-pressed')).toBe('false')
    expect(toggleBtn?.textContent).toContain('区域框已隐藏')
    expect(latestCanvasProps().view.layers.area).toBe(false)
    // 底层区域数据零改动（doc 中的 area 对象与右侧「区域 1」tab 计数完整保留）
    expect(latestCanvasProps().doc.objects.filter((o) => o.kind === 'area')).toHaveLength(1)
    expect(container.textContent).toContain('区域1')
    expect(JSON.parse(localStorage.getItem(VIEW_SETTINGS_STORAGE_KEY) ?? '{}').layers.area).toBe(
      false,
    )
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining('房间归属与报价分组仍完整保留') }),
    )

    // 打开右侧「区域」tab 时有明确提示与快捷显示按钮
    const areasTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('区域'),
    )
    expect(areasTab).toBeTruthy()
    await click(areasTab!)
    const notice = container.querySelector('[data-slot="areas-panel-hidden-notice"]')
    expect(notice).not.toBeNull()
    expect(notice?.textContent).toContain('画布区域框已隐藏')

    // 卸载重挂后仍保持隐藏状态（本机持久化生效）
    await act(async () => root.unmount())
    root = createRoot(container)
    await mount(renderEditor())
    expect(latestCanvasProps().view.layers.area).toBe(false)
    expect(
      container
        .querySelector('[data-slot="point-map-area-layer-toggle"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('false')
  })

  it('区域框隐藏状态下点击「区域」绘制工具或按 A 快捷键，自动展开显示并轻提示', async () => {
    localStorage.setItem(
      VIEW_SETTINGS_STORAGE_KEY,
      JSON.stringify({ layers: { sheet: true, area: false, shape: true, symbol: true } }),
    )

    await mount(renderEditor())
    expect(latestCanvasProps().view.layers.area).toBe(false)

    // 1. 点击工具栏「绘制房间区域轮廓」按钮 → 自动开启 area 图层并轻提示
    const areaToolBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="绘制房间区域轮廓"]',
    )
    expect(areaToolBtn).not.toBeNull()
    await click(areaToolBtn!)

    expect(latestCanvasProps().tool).toBe('area')
    expect(latestCanvasProps().view.layers.area).toBe(true)
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining('已自动显示区域框') }),
    )

    // 2. 再次隐藏区域框后，按键盘快捷键 A → 同样自动展开并轻提示
    const toggleBtn = container.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-area-layer-toggle"]',
    )!
    await click(toggleBtn)
    expect(latestCanvasProps().view.layers.area).toBe(false)
    expect(latestCanvasProps().tool).toBe('select')

    toastMock.mockClear()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(latestCanvasProps().tool).toBe('area')
    expect(latestCanvasProps().view.layers.area).toBe(true)
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining('已自动显示区域框') }),
    )
  })
})
