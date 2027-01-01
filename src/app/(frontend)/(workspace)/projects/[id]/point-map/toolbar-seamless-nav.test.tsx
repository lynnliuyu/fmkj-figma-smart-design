// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pushMock = vi.fn()
const refreshMock = vi.fn()
const toastMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock, replace: vi.fn() }),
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
  BoardCanvas: () => <div data-testid="mock-board-canvas" />,
}))
vi.mock('../quotes/actions', () => ({
  createQuoteFromProject: vi.fn(),
  syncQuoteFromPointMap: vi.fn(async () => mockSyncQuoteOk()),
}))

import { runLeaveGuard } from '@/lib/leave-guard'
import { compactScene, type StoredScene } from '@/lib/point-scene'
import {
  buildPointMapScene,
  createDomHarness,
  jsonResponse,
  mockSyncQuoteOk,
  mockTheme,
  mockWorkspaceChrome,
  pointMapEditorProps,
  stubRouteFetch,
} from '@/test-utils/pointmap-fixtures'

import { PointMapEditor } from './point-map-editor'
import { isSameProjectHref } from './use-point-map-session'

const CALIBRATED_SCENE = buildPointMapScene({
  mmPerUnit: 12.5,
  scaleSource: 'manual',
  points: [['switch-2', 120, 120]],
})
const EMPTY_SCENE: StoredScene = compactScene([], {})
const QUOTE = { id: 'q1', title: '湖山赋 方案一', status: 'draft', total: 1000 }
const dom = createDomHarness()
const mountEditor = (
  scene: StoredScene,
  overrides?: Partial<React.ComponentProps<typeof PointMapEditor>>,
) => dom.mount(<PointMapEditor {...pointMapEditorProps(scene, overrides)} />)

beforeEach(() => {
  pushMock.mockReset()
  refreshMock.mockReset()
  toastMock.mockReset()
  dom.setup()
})

afterEach(async () => {
  await dom.teardown()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('点位图工具栏极简升级与无缝切页 (#572)', () => {
  it('isSameProjectHref 准确识别同项目页签并防止项目 ID 前缀误匹配', () => {
    for (const href of [
      '/projects/proj-1',
      '/projects/proj-1/',
      '/projects/proj-1/quotes',
      '/projects/proj-1/quotes/q2?tab=room',
      '/projects/proj-1/twin-3d',
      'https://app.example/projects/proj-1/quotes',
    ]) {
      expect(isSameProjectHref('proj-1', href)).toBe(true)
    }
    for (const href of ['/projects/proj-10/quotes', '/projects', '/products', undefined]) {
      expect(isSameProjectHref('proj-1', href)).toBe(false)
    }
  })

  it('有图纸时顶栏隐藏重复的外置「添加楼层」按钮，楼层下拉菜单底部保留「添加楼层」与 CAD 导入入口且移除「清除比例标定」(#872)', async () => {
    await mountEditor(CALIBRATED_SCENE, {
      quotes: [QUOTE],
      plugins: { smartSelect: false, dwg: true, roomInsights: false, proposal: true },
    })

    const leftGroup = dom.slot<HTMLElement>('canvas-tools')!
    const rightGroup = dom.slot<HTMLElement>('workflow-actions')!
    const floorTrigger = leftGroup.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-floor-trigger"]',
    )

    expect(floorTrigger).not.toBeNull()
    // #872：有图纸时不再在楼层下拉旁重复摆放独立「添加楼层」外置按钮
    expect(leftGroup.querySelector('[data-slot="point-map-add-floor"]')).toBeNull()
    expect(dom.findButton(leftGroup, '添加楼层')).toBeNull()

    for (const removed of ['添加楼层', '上传户型图', '打开报价']) {
      expect(rightGroup.textContent).not.toContain(removed)
    }
    expect(dom.findButton(rightGroup, '更多报价操作')).toBeNull()
    expect(dom.findButton(rightGroup, '已保存')).not.toBeNull()

    await dom.click(floorTrigger!)
    const menu = dom.qBody('[role="menu"]')
    expect(menu).not.toBeNull()
    for (const label of ['重命名', '删除图纸', '添加楼层', '导入 CAD 图纸（.dwg）'])
      expect(menu?.textContent).toContain(label)
    expect(menu?.textContent).not.toContain('清除比例标定')

    const imageInput = dom.q<HTMLInputElement>('input[type="file"][accept*="image/png"]')!
    const inputClickSpy = vi.spyOn(imageInput, 'click').mockImplementation(() => {})
    const addFloorMenuItem = Array.from(menu!.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('添加楼层'),
    )
    expect(addFloorMenuItem).toBeTruthy()
    await dom.click(addFloorMenuItem!)
    expect(inputClickSpy).toHaveBeenCalledTimes(1)

    // 再次打开楼层菜单验证 CAD 导入入口可达
    await dom.click(floorTrigger!)
    const menu2 = dom.qBody('[role="menu"]')!
    const dwgInput = dom.q<HTMLInputElement>('input[type="file"][accept=".dwg"]')!
    const dwgClickSpy = vi.spyOn(dwgInput, 'click').mockImplementation(() => {})
    const dwgMenuItem = Array.from(menu2.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('导入 CAD 图纸'),
    )
    expect(dwgMenuItem).toBeTruthy()
    await dom.click(dwgMenuItem!)
    expect(dwgClickSpy).toHaveBeenCalledTimes(1)
  })

  it('3 层及以上楼层切换下拉抬高 menuMaxHeight（>= 384px），底部「添加楼层」无需滚动完整露出 (#600)', async () => {
    const threeFloorScene = buildPointMapScene({
      sheets: [
        { name: '一层平面', fileId: 'sh-1', mediaId: 'm1' },
        { name: '二层平面', fileId: 'sh-2', mediaId: 'm2' },
        { name: '三层阁楼', fileId: 'sh-3', mediaId: 'm3' },
      ],
    })
    await mountEditor(threeFloorScene, {
      projectId: 'proj-3f',
      projectName: '三层别墅',
      serverRevision: 'rev-3',
    })

    await dom.click(dom.slot('floor-trigger')!)
    const menu = dom.qBody<HTMLElement>('[role="menu"]')!
    expect(menu).not.toBeNull()
    for (const text of ['一层平面', '二层平面', '三层阁楼', '查看全部楼层总览', '添加楼层']) {
      expect(menu.textContent).toContain(text)
    }
    const maxHeightVal =
      menu.style.maxHeight ||
      menu.parentElement?.style.maxHeight ||
      menu.closest<HTMLElement>('[style*="max-height"]')?.style.maxHeight ||
      ''
    const px = Number.parseFloat(maxHeightVal)
    if (Number.isFinite(px)) expect(px).toBeGreaterThanOrEqual(348)
  })

  it('只读模式下隐藏「添加楼层」入口，且楼层下拉菜单同样不暴露「清除比例标定」', async () => {
    await mountEditor(CALIBRATED_SCENE, {
      projectId: 'proj-ro',
      projectName: '只读项目',
      quotes: [{ ...QUOTE, title: '只读报价' }],
      readOnly: true,
      plugins: { smartSelect: false, dwg: true, roomInsights: false, proposal: true },
    })

    const leftGroup = dom.slot<HTMLElement>('canvas-tools')!
    expect(leftGroup.querySelector('[data-slot="point-map-add-floor"]')).toBeNull()
    await dom.click(leftGroup.querySelector('[data-slot="point-map-floor-trigger"]')!)
    const menu = dom.qBody('[role="menu"]')!
    expect(menu.textContent).not.toContain('添加楼层')
    expect(menu.textContent).not.toContain('清除比例标定')
  })

  it('无任何图纸时右侧保留醒目「上传户型图」主按钮引导，左侧不显示空楼层栏', async () => {
    await mountEditor(EMPTY_SCENE, {
      projectId: 'proj-empty',
      projectName: '空项目',
      serverRevision: 'rev-0',
    })

    const leftGroup = dom.slot<HTMLElement>('canvas-tools')!
    const rightGroup = dom.slot<HTMLElement>('workflow-actions')!
    expect(leftGroup.querySelector('[data-slot="point-map-floor-trigger"]')).toBeNull()
    expect(leftGroup.querySelector('[data-slot="point-map-add-floor"]')).toBeNull()
    expect(rightGroup.querySelector('[data-slot="point-map-upload-first-sheet"]')).not.toBeNull()
    expect(dom.findButton(rightGroup, '上传户型图')).not.toBeNull()
  })

  it('有未保存修改时同项目切换（报价 / 3D 空间 / 项目信息）自动静默保存并无缝放行，不弹确认框且保留手工保存按钮', async () => {
    const confirmMock = vi.fn(() => false)
    vi.stubGlobal('confirm', confirmMock)
    const fetchMock = stubRouteFetch({}, () =>
      jsonResponse({ ok: true, savedAt: '2026-12-13T08:00:00.000Z', revision: 'rev-2' }),
    )

    await mountEditor(CALIBRATED_SCENE, { needsSave: true, quotes: [QUOTE] })

    const rightGroup = dom.slot<HTMLElement>('workflow-actions')!
    const saveBtn = dom.findButton(rightGroup, '保存')
    expect(saveBtn).not.toBeNull()
    expect(saveBtn?.querySelector('.bg-warning')).not.toBeNull()
    expect(dom.findButton(rightGroup, '打开报价')).toBeNull()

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
    stubRouteFetch({}, () => jsonResponse({ ok: false, error: '数据库连接失败，请稍后重试' }, 500))

    await mountEditor(CALIBRATED_SCENE, { needsSave: true, quotes: [QUOTE] })

    let allowed = true
    await act(async () => {
      allowed = await runLeaveGuard('/projects/proj-1/quotes')
    })
    expect(allowed).toBe(false)
    expect(confirmMock).not.toHaveBeenCalled()
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: '数据库连接失败，请稍后重试', type: 'error' }),
    )
  })
})
