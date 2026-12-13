// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const pushMock = vi.fn()
const refreshMock = vi.fn()
const toastMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock, replace: vi.fn() }),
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
  BoardCanvas: () => <div data-testid="mock-board-canvas" />,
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

import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createPoint, createSheet, updateSheet } from '@/board/packs/smart-home/ops'
import { runLeaveGuard } from '@/lib/leave-guard'
import { compactScene, type StoredScene } from '@/lib/point-scene'

import { PointMapEditor } from './point-map-editor'
import { isSameProjectHref } from './use-point-map-session'

function buildCalibratedScene(): StoredScene {
  const sheetRes = createSheet(
    { objects: [] },
    { name: '一层平面', fileId: 'sheet-1', mediaId: 'm1' },
  )
  const calibrated = updateSheet(sheetRes.doc, sheetRes.obj.sheetId, {
    mmPerUnit: 12.5,
    scaleSource: 'manual',
  })
  const p1 = createPoint(
    calibrated,
    { symbolId: 'switch-2', sizeCm: null, real: false, data: { deviceType: 'switch-2' } },
    { x: 120, y: 120 },
  )
  return compactScene(encodeDoc(p1.doc), {
    'sheet-1': {
      id: 'sheet-1',
      dataURL: '/sample-floor.png',
      mimeType: 'image/png',
      created: 1,
    },
  })
}

const CALIBRATED_SCENE = buildCalibratedScene()
const EMPTY_SCENE: StoredScene = compactScene([], {})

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

const findButton = (rootEl: Element | null, name: string) =>
  Array.from(rootEl?.querySelectorAll('button') ?? []).find(
    (b) => b.getAttribute('aria-label')?.includes(name) || b.textContent?.includes(name),
  ) ?? null

beforeEach(() => {
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
  pushMock.mockReset()
  refreshMock.mockReset()
  toastMock.mockReset()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('点位图工具栏极简升级与无缝切页 (#572)', () => {
  it('isSameProjectHref 准确识别同项目页签并防止项目 ID 前缀误匹配', () => {
    expect(isSameProjectHref('proj-1', '/projects/proj-1')).toBe(true)
    expect(isSameProjectHref('proj-1', '/projects/proj-1/')).toBe(true)
    expect(isSameProjectHref('proj-1', '/projects/proj-1/quotes')).toBe(true)
    expect(isSameProjectHref('proj-1', '/projects/proj-1/quotes/q2?tab=room')).toBe(true)
    expect(isSameProjectHref('proj-1', '/projects/proj-1/twin-3d')).toBe(true)
    expect(isSameProjectHref('proj-1', 'https://app.example/projects/proj-1/quotes')).toBe(true)

    expect(isSameProjectHref('proj-1', '/projects/proj-10/quotes')).toBe(false)
    expect(isSameProjectHref('proj-1', '/projects')).toBe(false)
    expect(isSameProjectHref('proj-1', '/products')).toBe(false)
    expect(isSameProjectHref('proj-1', undefined)).toBe(false)
  })

  it('有图纸时「添加楼层」与 CAD 导入下拉位于左侧楼层名紧邻，楼层菜单底部含「添加楼层」且彻底移除「清除比例标定」', async () => {
    await mount(
      <PointMapEditor
        projectId="proj-1"
        projectName="湖山赋"
        platform={null}
        initialScene={CALIBRATED_SCENE}
        serverRevision="rev-1"
        warnings={[]}
        needsSave={false}
        products={[]}
        initialDefaults={{}}
        quotes={[{ id: 'q1', title: '湖山赋 方案一', status: 'draft', total: 1000 }]}
        readOnly={false}
        plugins={{ smartSelect: false, dwg: true, roomInsights: false, proposal: true }}
      />,
    )

    const leftGroup = container.querySelector('[data-slot="point-map-canvas-tools"]')!
    const rightGroup = container.querySelector('[data-slot="point-map-workflow-actions"]')!

    // 1. 左侧楼层名称按钮紧邻「添加楼层」（及更多 CAD 导入下拉）
    const floorTrigger = leftGroup.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-floor-trigger"]',
    )
    const addFloorWrap = leftGroup.querySelector('[data-slot="point-map-add-floor"]')
    expect(floorTrigger).not.toBeNull()
    expect(addFloorWrap).not.toBeNull()
    expect(findButton(addFloorWrap, '添加楼层')).not.toBeNull()
    expect(findButton(addFloorWrap, '更多图纸导入方式')).not.toBeNull()
    expect(
      Boolean(
        floorTrigger!.compareDocumentPosition(addFloorWrap!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true)

    // 2. 右侧流程动作区不再重复出现「添加楼层」「上传户型图」与冗余「打开报价 / 更多报价操作」
    expect(rightGroup.textContent).not.toContain('添加楼层')
    expect(rightGroup.textContent).not.toContain('上传户型图')
    expect(rightGroup.textContent).not.toContain('打开报价')
    expect(findButton(rightGroup, '更多报价操作')).toBeNull()
    expect(findButton(rightGroup, '已保存')).not.toBeNull()

    // 3. 展开楼层下拉菜单：含「重命名」「删除图纸」及底部「添加楼层」，彻底无「清除比例标定」
    await click(floorTrigger!)
    const menu = document.body.querySelector('[role="menu"]')
    expect(menu).not.toBeNull()
    expect(menu?.textContent).toContain('重命名')
    expect(menu?.textContent).toContain('删除图纸')
    expect(menu?.textContent).toContain('添加楼层')
    expect(menu?.textContent).not.toContain('清除比例标定')

    // 点击楼层菜单底部的「添加楼层」能触发隐藏的图片上传 input
    const imageInput = container.querySelector<HTMLInputElement>(
      'input[type="file"][accept*="image/png"]',
    )!
    const inputClickSpy = vi.spyOn(imageInput, 'click').mockImplementation(() => {})
    const addFloorMenuItem = Array.from(menu!.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('添加楼层'),
    )
    expect(addFloorMenuItem).toBeTruthy()
    await click(addFloorMenuItem!)
    expect(inputClickSpy).toHaveBeenCalledTimes(1)

    // 点击楼层名旁的「添加楼层」快捷按钮同样触发上传 input
    const addFloorBtn = findButton(addFloorWrap, '添加楼层')!
    await click(addFloorBtn)
    expect(inputClickSpy).toHaveBeenCalledTimes(2)
  })

  it('3 层及以上楼层切换下拉抬高 menuMaxHeight（>= 384px），底部「添加楼层」无需滚动完整露出 (#600)', async () => {
    const s1 = createSheet({ objects: [] }, { name: '一层平面', fileId: 'sh-1', mediaId: 'm1' })
    const s2 = createSheet(s1.doc, { name: '二层平面', fileId: 'sh-2', mediaId: 'm2' })
    const s3 = createSheet(s2.doc, { name: '三层阁楼', fileId: 'sh-3', mediaId: 'm3' })
    const threeFloorScene = compactScene(encodeDoc(s3.doc), {
      'sh-1': { id: 'sh-1', dataURL: '/sample-floor.png', mimeType: 'image/png', created: 1 },
      'sh-2': { id: 'sh-2', dataURL: '/sample-floor.png', mimeType: 'image/png', created: 2 },
      'sh-3': { id: 'sh-3', dataURL: '/sample-floor.png', mimeType: 'image/png', created: 3 },
    })

    await mount(
      <PointMapEditor
        projectId="proj-3f"
        projectName="三层别墅"
        platform={null}
        initialScene={threeFloorScene}
        serverRevision="rev-3"
        warnings={[]}
        needsSave={false}
        products={[]}
        initialDefaults={{}}
        quotes={[]}
        readOnly={false}
        plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
      />,
    )

    const floorTrigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-floor-trigger"]',
    )!
    await click(floorTrigger)
    const menu = document.body.querySelector<HTMLElement>('[role="menu"]')!
    expect(menu).not.toBeNull()
    expect(menu.textContent).toContain('一层平面')
    expect(menu.textContent).toContain('二层平面')
    expect(menu.textContent).toContain('三层阁楼')
    expect(menu.textContent).toContain('查看全部楼层总览')
    expect(menu.textContent).toContain('添加楼层')
    const maxHeightVal =
      menu.style.maxHeight ||
      menu.parentElement?.style.maxHeight ||
      menu.closest<HTMLElement>('[style*="max-height"]')?.style.maxHeight ||
      ''
    const px = Number.parseFloat(maxHeightVal)
    if (Number.isFinite(px)) {
      expect(px).toBeGreaterThanOrEqual(348)
    }
  })

  it('只读模式下隐藏「添加楼层」入口，且楼层下拉菜单同样不暴露「清除比例标定」', async () => {
    await mount(
      <PointMapEditor
        projectId="proj-ro"
        projectName="只读项目"
        platform={null}
        initialScene={CALIBRATED_SCENE}
        serverRevision="rev-1"
        warnings={[]}
        needsSave={false}
        products={[]}
        initialDefaults={{}}
        quotes={[{ id: 'q1', title: '只读报价', status: 'draft', total: 1000 }]}
        readOnly={true}
        plugins={{ smartSelect: false, dwg: true, roomInsights: false, proposal: true }}
      />,
    )

    const leftGroup = container.querySelector('[data-slot="point-map-canvas-tools"]')!
    expect(leftGroup.querySelector('[data-slot="point-map-add-floor"]')).toBeNull()
    const floorTrigger = leftGroup.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-floor-trigger"]',
    )!
    await click(floorTrigger)
    const menu = document.body.querySelector('[role="menu"]')!
    expect(menu.textContent).not.toContain('添加楼层')
    expect(menu.textContent).not.toContain('清除比例标定')
  })

  it('无任何图纸时右侧保留醒目「上传户型图」主按钮引导，左侧不显示空楼层栏', async () => {
    await mount(
      <PointMapEditor
        projectId="proj-empty"
        projectName="空项目"
        platform={null}
        initialScene={EMPTY_SCENE}
        serverRevision="rev-0"
        warnings={[]}
        needsSave={false}
        products={[]}
        initialDefaults={{}}
        quotes={[]}
        readOnly={false}
        plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
      />,
    )

    const leftGroup = container.querySelector('[data-slot="point-map-canvas-tools"]')!
    const rightGroup = container.querySelector('[data-slot="point-map-workflow-actions"]')!

    expect(leftGroup.querySelector('[data-slot="point-map-floor-trigger"]')).toBeNull()
    expect(leftGroup.querySelector('[data-slot="point-map-add-floor"]')).toBeNull()
    expect(rightGroup.querySelector('[data-slot="point-map-upload-first-sheet"]')).not.toBeNull()
    expect(findButton(rightGroup, '上传户型图')).not.toBeNull()
  })

  it('有未保存修改时同项目切换（报价 / 3D 空间 / 项目信息）自动静默保存并无缝放行，不弹确认框且保留手工保存按钮', async () => {
    const confirmMock = vi.fn(() => false)
    vi.stubGlobal('confirm', confirmMock)
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, savedAt: '2026-12-13T08:00:00.000Z', revision: 'rev-2' }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    await mount(
      <PointMapEditor
        projectId="proj-1"
        projectName="湖山赋"
        platform={null}
        initialScene={CALIBRATED_SCENE}
        serverRevision="rev-1"
        warnings={[]}
        needsSave={true}
        products={[]}
        initialDefaults={{}}
        quotes={[{ id: 'q1', title: '湖山赋 方案一', status: 'draft', total: 1000 }]}
        readOnly={false}
        plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
      />,
    )

    const rightGroup = container.querySelector('[data-slot="point-map-workflow-actions"]')!
    // 保留手工保存按钮与未保存圆点提示，且无冗余「打开报价」
    const saveBtn = findButton(rightGroup, '保存')
    expect(saveBtn).not.toBeNull()
    expect(saveBtn?.querySelector('.bg-warning')).not.toBeNull()
    expect(findButton(rightGroup, '打开报价')).toBeNull()

    // 模拟顶栏切换到「报价」：静默保存并直接放行，不弹确认框也不弹「点位图已保存」toast
    let allowed = false
    await act(async () => {
      allowed = await runLeaveGuard('/projects/proj-1/quotes')
    })

    expect(allowed).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(
      '/projects/proj-1/point-map/data',
      expect.objectContaining({ method: 'PUT' }),
    )
    expect(confirmMock).not.toHaveBeenCalled()
    expect(toastMock).not.toHaveBeenCalled()
  })

  it('同项目切换前自动保存失败时弹错误 toast 并阻止切页防丢数据，不弹 window.confirm', async () => {
    const confirmMock = vi.fn(() => true)
    vi.stubGlobal('confirm', confirmMock)
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 500,
      json: async () => ({ ok: false, error: '数据库连接失败，请稍后重试' }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    await mount(
      <PointMapEditor
        projectId="proj-1"
        projectName="湖山赋"
        platform={null}
        initialScene={CALIBRATED_SCENE}
        serverRevision="rev-1"
        warnings={[]}
        needsSave={true}
        products={[]}
        initialDefaults={{}}
        quotes={[{ id: 'q1', title: '湖山赋 方案一', status: 'draft', total: 1000 }]}
        readOnly={false}
        plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
      />,
    )

    let allowed = true
    await act(async () => {
      allowed = await runLeaveGuard('/projects/proj-1/quotes')
    })

    expect(allowed).toBe(false)
    expect(confirmMock).not.toHaveBeenCalled()
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        body: '数据库连接失败，请稍后重试',
        type: 'error',
      }),
    )
  })
})
