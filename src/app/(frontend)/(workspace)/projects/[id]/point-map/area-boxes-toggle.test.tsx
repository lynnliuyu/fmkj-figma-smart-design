// @vitest-environment happy-dom
import * as React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toastMock = vi.fn()
const boardCanvasSpy = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))
vi.mock('next-themes', () => ({ useTheme: () => mockTheme() }))
vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => toastMock,
  ToastViewport: ({ children }: { children?: React.ReactNode }) => children,
}))
vi.mock('@/components/workspace-chrome', () => ({
  useWorkspaceChrome: () => mockWorkspaceChrome(),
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
  syncQuoteFromPointMap: vi.fn(async () => mockSyncQuoteOk()),
}))

import { VIEW_SETTINGS_STORAGE_KEY } from '@/board/canvas/use-view-settings'
import {
  buildPointMapScene,
  createDomHarness,
  mockSyncQuoteOk,
  mockTheme,
  mockWorkspaceChrome,
  pointMapEditorProps,
  toastWith,
} from '@/test-utils/pointmap-fixtures'

import { PointMapEditor } from './point-map-editor'

const SCENE_WITH_AREA = buildPointMapScene({
  areas: [[100, 100, 400, 300, 'living', '客厅']],
  points: [['switch-2', 220, 200]],
})
const dom = createDomHarness()
const renderEditor = () => (
  <PointMapEditor
    {...pointMapEditorProps(SCENE_WITH_AREA, {
      projectId: 'proj-616',
      projectName: '云境测试项目',
    })}
  />
)
const latestCanvas = () =>
  boardCanvasSpy.mock.calls.at(-1)?.[0] as {
    doc: { objects: Array<{ kind: string; id: string }> }
    view: { layers: { area: boolean; symbol: boolean } }
    tool: string
  }

beforeEach(() => {
  localStorage.removeItem(VIEW_SETTINGS_STORAGE_KEY)
  toastMock.mockReset()
  boardCanvasSpy.mockReset()
  dom.setup()
})

afterEach(async () => {
  await dom.teardown()
  localStorage.removeItem(VIEW_SETTINGS_STORAGE_KEY)
  vi.restoreAllMocks()
})

const openMoreMenu = async () => {
  let menu = dom.bodySlot<HTMLElement>('more-menu')
  if (!menu) {
    const trigger = dom.slot('more-menu-trigger')
    expect(trigger).not.toBeNull()
    await dom.click(trigger!)
    menu = dom.bodySlot<HTMLElement>('more-menu')
  }
  expect(menu).not.toBeNull()
  return menu!
}
const findMenuToolButton = (menu: Element, shortLabel: string) =>
  Array.from(menu.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) =>
      b.getAttribute('data-slot') !== 'point-map-area-layer-toggle' &&
      b.querySelector('span > span.truncate')?.textContent?.trim() === shortLabel,
  ) ?? null

describe('PointMapEditor 一键区域框显隐与绘制自动展开 (#616)', () => {
  it('「更多」菜单一键隐藏区域框：持久化 view.layers.area=false、100% 保留底层区域数据，并与显示设置同步', async () => {
    await dom.mount(renderEditor())

    await openMoreMenu()
    const toggleBtn = dom.bodySlot('area-layer-toggle')
    expect(toggleBtn).not.toBeNull()
    expect(toggleBtn?.getAttribute('aria-pressed')).toBe('true')
    expect(toggleBtn?.textContent).toContain('隐藏画布区域框')
    expect(latestCanvas().view.layers.area).toBe(true)
    expect(latestCanvas().doc.objects.filter((o) => o.kind === 'area')).toHaveLength(1)

    await dom.click(toggleBtn!)
    expect(toggleBtn?.getAttribute('aria-pressed')).toBe('false')
    expect(toggleBtn?.textContent).toContain('显示画布区域框')
    expect(latestCanvas().view.layers.area).toBe(false)
    expect(latestCanvas().doc.objects.filter((o) => o.kind === 'area')).toHaveLength(1)
    expect(dom.container.textContent).toContain('区域1')
    expect(JSON.parse(localStorage.getItem(VIEW_SETTINGS_STORAGE_KEY) ?? '{}').layers.area).toBe(
      false,
    )
    expect(toastMock).toHaveBeenCalledWith(toastWith('房间归属与报价分组仍完整保留'))

    const areasTab = Array.from(dom.container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('区域'),
    )
    expect(areasTab).toBeTruthy()
    await dom.click(areasTab!)
    const notice = dom.q('[data-slot="areas-panel-hidden-notice"]')
    expect(notice).not.toBeNull()
    expect(notice?.textContent).toContain('画布区域框已隐藏')

    await dom.remount(renderEditor())
    expect(latestCanvas().view.layers.area).toBe(false)
    await openMoreMenu()
    expect(dom.bodySlot('area-layer-toggle')?.getAttribute('aria-pressed')).toBe('false')
    expect(dom.bodySlot('area-layer-toggle')?.textContent).toContain('显示画布区域框')
  })

  it('区域框隐藏状态下点击「更多」菜单中的「区域」绘制工具或按 A 快捷键，自动展开显示并轻提示', async () => {
    localStorage.setItem(
      VIEW_SETTINGS_STORAGE_KEY,
      JSON.stringify({ layers: { sheet: true, area: false, shape: true, symbol: true } }),
    )
    await dom.mount(renderEditor())
    expect(latestCanvas().view.layers.area).toBe(false)

    const moreMenu = await openMoreMenu()
    const areaToolBtn = findMenuToolButton(moreMenu, '区域')
    expect(areaToolBtn).not.toBeNull()
    await dom.click(areaToolBtn!)
    expect(latestCanvas().tool).toBe('area')
    expect(latestCanvas().view.layers.area).toBe(true)
    expect(toastMock).toHaveBeenCalledWith(toastWith('已自动显示区域框'))

    await openMoreMenu()
    await dom.click(dom.bodySlot('area-layer-toggle')!)
    expect(latestCanvas().view.layers.area).toBe(false)
    expect(latestCanvas().tool).toBe('select')

    toastMock.mockClear()
    await dom.keydown('a')
    expect(latestCanvas().tool).toBe('area')
    expect(latestCanvas().view.layers.area).toBe(true)
    expect(toastMock).toHaveBeenCalledWith(toastWith('已自动显示区域框'))
  })
})
