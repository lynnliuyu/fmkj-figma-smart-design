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
  BoardCanvas: ({ onSize }: { onSize?: (s: { w: number; h: number }) => void }) => {
    React.useEffect(() => {
      onSize?.({ w: 1200, h: 800 })
    }, [onSize])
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

import { decodeScene } from '@/board/packs/smart-home/codec'
import { auditIgnoreStorageKey, auditPointMap } from '@/lib/point-map-audit'
import { markerFileId } from '@/lib/point-markers'
import {
  buildPointElements,
  buildSheetElements,
  compactScene,
  markerFile,
  type StoredScene,
} from '@/lib/point-scene'
import { stubBrowserApis } from '@/test-utils/ui-fixtures'
import {
  buildPointMapScene,
  createDomHarness,
  mockSyncQuoteOk,
  mockTheme,
  mockWorkspaceChrome,
  pointMapEditorProps,
} from '@/test-utils/pointmap-fixtures'

import { PointMapEditor } from './point-map-editor'
import { usePointMapAudit } from './use-point-map-audit'

const dom = createDomHarness()

const mountEditor = (
  scene: StoredScene,
  overrides?: Partial<React.ComponentProps<typeof PointMapEditor>>,
) => dom.mount(<PointMapEditor {...pointMapEditorProps(scene, overrides)} />)

beforeEach(() => {
  stubBrowserApis('animate')
  pushMock.mockReset()
  refreshMock.mockReset()
  toastMock.mockReset()
  window.localStorage.clear()
  dom.setup()
})

afterEach(async () => {
  await dom.teardown()
  window.localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Issue #768 · 2D 点位避坑体检徽章、右侧紧凑抽屉、脉冲高亮与忽略持久化', () => {
  it('空画布（0 有效点位）完全隐藏体检徽章，零视觉干扰', async () => {
    const empty = buildPointMapScene({ points: [] })
    await mountEditor(empty)
    expect(dom.q('[data-slot="point-map-audit-badge"]')).toBeNull()
    expect(dom.q('[data-slot="point-map-audit-drawer"]')).toBeNull()

    await dom.teardown()
    dom.setup()
    await mountEditor(compactScene([], {}))
    expect(dom.q('[data-slot="point-map-audit-badge"]')).toBeNull()
  })

  it('有效点位且 0 问题时，顶栏显示轻灰「体检 ✓」徽章，展开抽屉显示体检通过', async () => {
    const clean = buildPointMapScene({
      mmPerUnit: 10,
      scaleSource: 'manual',
      points: [['ac-router', 400, 350]],
    })
    await mountEditor(clean)

    const badge = dom.q<HTMLButtonElement>('[data-slot="point-map-audit-badge"]')
    expect(badge).not.toBeNull()
    expect(badge?.getAttribute('data-audit-status')).toBe('clean')
    expect(badge?.textContent).toContain('体检 ✓')

    await dom.click(badge!)
    const drawer = dom.q('[data-slot="point-map-audit-drawer"]')
    expect(drawer).not.toBeNull()
    expect(dom.q('[data-slot="point-map-audit-empty"]')?.textContent).toContain('体检通过')
  })

  it('存在冲突点位时显示分级计数徽章，点击打开抽屉并支持聚焦脉冲高亮 + 单条忽略持久化', async () => {
    // 两个重叠插座（间距 60mm < 120mm => error）+ 孤立开关（warning）
    const conflictScene = buildPointMapScene({
      mmPerUnit: 10,
      scaleSource: 'manual',
      points: [
        ['socket', 200, 200],
        ['socket', 206, 200],
        ['switch-2', 800, 500],
      ],
    })
    await mountEditor(conflictScene, { projectId: 'proj-audit-2d' })

    const badge = dom.q<HTMLButtonElement>('[data-slot="point-map-audit-badge"]')
    expect(badge).not.toBeNull()
    expect(badge?.getAttribute('data-audit-status')).toBe('error')
    expect(Number(badge?.getAttribute('data-audit-errors'))).toBeGreaterThanOrEqual(1)

    // 打开右侧紧凑抽屉
    await dom.click(badge!)
    const drawer = dom.q('[data-slot="point-map-audit-drawer"]')!
    expect(drawer).not.toBeNull()
    const items = drawer.querySelectorAll('[data-slot="point-map-audit-item"]')
    expect(items.length).toBeGreaterThanOrEqual(2)

    // 点击第一条聚焦 -> 画布出现脉冲高亮环
    const firstFocus = items[0]!.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-audit-focus"]',
    )!
    await dom.click(firstFocus)
    expect(dom.q('[data-slot="point-map-audit-pulse"]')).not.toBeNull()

    // 忽略第一条 -> 持久化至 localStorage 且列表减少 1 条
    const firstId = items[0]!.getAttribute('data-finding-id')!
    const firstIgnore = items[0]!.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-audit-ignore"]',
    )!
    await dom.click(firstIgnore)
    expect(window.localStorage.getItem(auditIgnoreStorageKey('proj-audit-2d'))).toContain(firstId)
    expect(drawer.querySelectorAll('[data-slot="point-map-audit-item"]').length).toBe(
      items.length - 1,
    )

    // 重挂载后忽略状态依然生效
    await dom.teardown()
    dom.setup()
    await mountEditor(conflictScene, { projectId: 'proj-audit-2d' })
    const badgeAfter = dom.q<HTMLButtonElement>('[data-slot="point-map-audit-badge"]')!
    await dom.click(badgeAfter)
    expect(dom.q(`[data-slot="point-map-audit-item"][data-finding-id="${firstId}"]`)).toBeNull()
  })

  it('N2 双楼层回归：在 2F 打开体检抽屉清理陈旧忽略项时，保留 1F 仍有效的忽略记录并仅清除已删条目', async () => {
    const sh1 = buildSheetElements({ index: 0, name: '一层', fileId: 'f1', sheetId: 'sheet-1f' })
    const sh2 = buildSheetElements({ index: 1, name: '二层', fileId: 'f2', sheetId: 'sheet-2f' })
    sh1[0]!.customData = { ...sh1[0]!.customData, mmPerUnit: 10, scaleSource: 'manual' }
    sh2[0]!.customData = { ...sh2[0]!.customData, mmPerUnit: 10, scaleSource: 'manual' }
    const sw1 = buildPointElements({
      deviceType: 'switch-2',
      cx: 200,
      cy: 200,
      code: 'K1',
      productId: null,
    })
    const sw2 = buildPointElements({
      deviceType: 'switch-2',
      cx: sh2[0]!.x + 200,
      cy: sh2[0]!.y + 200,
      code: 'K2',
      productId: null,
    })
    const twoFloorScene = compactScene([...sh1, ...sh2, ...sw1, ...sw2], {
      f1: { id: 'f1', dataURL: '/f1.png', mimeType: 'image/png' },
      f2: { id: 'f2', dataURL: '/f2.png', mimeType: 'image/png' },
      [markerFileId('switch-2')]: markerFile('switch-2'),
    })
    const f1FindingId = auditPointMap({ scene: twoFloorScene, sheetId: 'sheet-1f' }).findings[0]!.id
    const staleFindingId = 'overlap:deleted-pt-a:deleted-pt-b'
    window.localStorage.setItem(
      auditIgnoreStorageKey('proj-2f-prune'),
      JSON.stringify([f1FindingId, staleFindingId]),
    )

    const doc = decodeScene(twoFloorScene)
    const files = twoFloorScene.files ?? {}
    function Harness() {
      const audit = usePointMapAudit({
        projectId: 'proj-2f-prune',
        doc,
        files,
        activeSheetId: 'sheet-2f',
        isOriginalReferenceView: false,
        focusCoords: vi.fn(),
      })
      return (
        <button type="button" data-slot="open-2f-audit" onClick={() => audit.setOpen(true)}>
          open
        </button>
      )
    }

    await dom.mount(<Harness />)
    await dom.click(dom.q<HTMLButtonElement>('[data-slot="open-2f-audit"]')!)

    const saved = JSON.parse(
      window.localStorage.getItem(auditIgnoreStorageKey('proj-2f-prune')) || '[]',
    ) as string[]
    expect(saved).toContain(f1FindingId)
    expect(saved).not.toContain(staleFindingId)
  })
})
