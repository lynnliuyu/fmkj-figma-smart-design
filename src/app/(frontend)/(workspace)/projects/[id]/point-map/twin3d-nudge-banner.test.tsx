// @vitest-environment happy-dom
import * as React from 'react'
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
vi.mock('./display-profile-action', () => ({
  setDisplayProfile: vi.fn(async () => ({ ok: true as const })),
}))
vi.mock('../quotes/actions', () => ({
  createQuoteFromProject: vi.fn(),
  syncQuoteFromPointMap: vi.fn(async () => mockSyncQuoteOk()),
}))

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
import { twin3dNudgeDismissKey } from './twin3d-nudge-banner'

const SCENE_WITH_POINTS = buildPointMapScene({
  points: [
    ['switch-2', 120, 120],
    ['downlight', 240, 180],
    ['motion-sensor', 360, 140],
  ],
})
const SCENE_NO_POINTS = buildPointMapScene({ points: [] })
const SCENE_BLANK_WITH_POINT = buildPointMapScene({
  blank: true,
  points: [['switch-2', 120, 120]],
})
const EMPTY_SCENE: StoredScene = compactScene([], {})

const TWIN3D_PLUGINS = {
  smartSelect: false,
  dwg: false,
  roomInsights: false,
  proposal: true,
  twin3d: true,
}

const dom = createDomHarness()
const mountEditor = (
  scene: StoredScene,
  overrides?: Partial<React.ComponentProps<typeof PointMapEditor>>,
) => dom.mount(<PointMapEditor {...pointMapEditorProps(scene, overrides)} />)

beforeEach(() => {
  pushMock.mockReset()
  refreshMock.mockReset()
  toastMock.mockReset()
  sessionStorage.clear()
  dom.setup()
})

afterEach(async () => {
  await dom.teardown()
  sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Issue #758 · 2D 布点完成后顺手引导一键升 3D（克制不打扰）', () => {
  it('已有底图+点位且未生成 3D 时：工具栏标示「生成 3D 展厅」并展示可关闭提示条，点击「立即生成 3D」静默保存直达 /twin-3d', async () => {
    const fetchMock = stubRouteFetch({}, () =>
      jsonResponse({ ok: true, savedAt: '2026-12-18T08:00:00.000Z', revision: 'rev-2' }),
    )

    await mountEditor(SCENE_WITH_POINTS, {
      projectId: 'proj-nudge-1',
      needsSave: true,
      hasTwin3d: false,
      plugins: TWIN3D_PLUGINS,
    })

    const rightGroup = dom.slot<HTMLElement>('workflow-actions')!
    const toolbar3dBtn = rightGroup.querySelector('[data-slot="point-map-twin3d-btn"]')
    expect(toolbar3dBtn?.textContent).toContain('生成 3D 展厅')

    const nudge = dom.q('[data-slot="point-map-twin3d-nudge"]')
    expect(nudge).not.toBeNull()
    expect(nudge?.textContent).toContain('已布好 3 个点位')
    expect(nudge?.textContent).toContain('一键升级可交互 3D 智控空间，支持录 10 秒视频发业主')

    const cta = dom.q<HTMLButtonElement>('[data-slot="point-map-twin3d-nudge-cta"]')!
    expect(cta.textContent).toContain('立即生成 3D')
    await dom.click(cta)

    expect(fetchMock).toHaveBeenCalledWith(
      '/projects/proj-nudge-1/point-map/data',
      expect.objectContaining({ method: 'PUT' }),
    )
    expect(pushMock).toHaveBeenCalledWith('/projects/proj-nudge-1/twin-3d')
  })

  it('关闭引导条后按项目写入 sessionStorage，同会话重新打开编辑器不再重复打扰', async () => {
    await mountEditor(SCENE_WITH_POINTS, {
      projectId: 'proj-dismiss-1',
      hasTwin3d: false,
      plugins: TWIN3D_PLUGINS,
    })

    expect(dom.q('[data-slot="point-map-twin3d-nudge"]')).not.toBeNull()
    const closeBtn = dom.q<HTMLButtonElement>('[data-slot="point-map-twin3d-nudge-close"]')!
    await dom.click(closeBtn)

    expect(dom.q('[data-slot="point-map-twin3d-nudge"]')).toBeNull()
    expect(sessionStorage.getItem(twin3dNudgeDismissKey('proj-dismiss-1'))).toBe('1')

    await dom.teardown()
    dom.setup()
    await mountEditor(SCENE_WITH_POINTS, {
      projectId: 'proj-dismiss-1',
      hasTwin3d: false,
      plugins: TWIN3D_PLUGINS,
    })
    expect(dom.q('[data-slot="point-map-twin3d-nudge"]')).toBeNull()
  })

  it('已有 3D 时：绝不弹引导条且工具栏保持「3D 空间」', async () => {
    await mountEditor(SCENE_WITH_POINTS, {
      projectId: 'proj-has-3d',
      hasTwin3d: true,
      plugins: TWIN3D_PLUGINS,
    })
    expect(dom.q('[data-slot="point-map-twin3d-nudge"]')).toBeNull()
    expect(dom.q('[data-slot="point-map-twin3d-btn"]')?.textContent).toContain('3D 空间')
  })

  it.each([
    [
      '0 点位',
      SCENE_NO_POINTS,
      { projectId: 'proj-no-pts', hasTwin3d: false, plugins: TWIN3D_PLUGINS },
    ],
    [
      '仅空白占位底图',
      SCENE_BLANK_WITH_POINT,
      { projectId: 'proj-blank', hasTwin3d: false, plugins: TWIN3D_PLUGINS },
    ],
    ['空画布', EMPTY_SCENE, { projectId: 'proj-empty', hasTwin3d: false, plugins: TWIN3D_PLUGINS }],
    [
      '只读模式',
      SCENE_WITH_POINTS,
      { projectId: 'proj-ro', readOnly: true, hasTwin3d: false, plugins: TWIN3D_PLUGINS },
    ],
    [
      '未开启 twin-3d',
      SCENE_WITH_POINTS,
      {
        projectId: 'proj-no-plugin',
        hasTwin3d: false,
        plugins: { ...TWIN3D_PLUGINS, twin3d: false },
      },
    ],
  ] as const)('%s 时：绝不弹 3D 引导条', async (_label, scene, extra) => {
    await mountEditor(scene, extra)
    expect(dom.q('[data-slot="point-map-twin3d-nudge"]')).toBeNull()
    if (extra.plugins.twin3d && !('readOnly' in extra && extra.readOnly)) {
      expect(dom.q('[data-slot="point-map-twin3d-btn"]')?.textContent).toContain('3D 空间')
    }
  })
})
