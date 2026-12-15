// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const pushMock = vi.fn()
const refreshMock = vi.fn()
const toastMock = vi.fn()
const setDisplayProfileMock = vi.fn(async () => ({ ok: true as const }))
const syncQuoteMock = vi.fn(async () => ({
  ok: true as const,
  quoteId: 'q2',
  pending: 0,
  total: 1200,
  scope: 'all' as const,
}))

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

const boardCanvasSpy = vi.fn()

vi.mock('@/board/canvas/board-canvas', () => ({
  BoardCanvas: (props: Record<string, unknown>) => {
    boardCanvasSpy(props)
    return <div data-testid="mock-board-canvas" />
  },
}))

vi.mock('./display-profile-action', () => ({
  setDisplayProfile: (...args: unknown[]) =>
    (setDisplayProfileMock as (...a: unknown[]) => unknown)(...args),
}))

vi.mock('../quotes/actions', () => ({
  createQuoteFromProject: vi.fn(),
  syncQuoteFromPointMap: (...args: unknown[]) =>
    (syncQuoteMock as (...a: unknown[]) => unknown)(...args),
}))

import { ProposalDisplayProfileSwitcher } from '@/app/(frontend)/print/projects/[id]/proposal/display-profile-switcher'
import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createPoint, createSheet } from '@/board/packs/smart-home/ops'
import { AI_PAGE_ACTION } from '@/lib/ai-bridge'
import { compactScene, type StoredScene } from '@/lib/point-scene'

import { PointMapStatusBar } from './editor-status-bar'
import { PointMapCanvasPane } from './editor-canvas-pane'
import { PointMapDialogs } from './editor-dialogs'
import { PointMapEditor } from './point-map-editor'

function buildTestScene(): StoredScene {
  const sheetRes = createSheet(
    { objects: [] },
    { name: '一层平面', fileId: 'sheet-1', mediaId: 'm1' },
  )
  const p1 = createPoint(
    sheetRes.doc,
    { symbolId: 'switch-2', sizeCm: null, real: false, data: { deviceType: 'switch-2' } },
    { x: 120, y: 120 },
  )
  const p2 = createPoint(
    p1.doc,
    { symbolId: 'downlight', sizeCm: null, real: false, data: { deviceType: 'downlight' } },
    { x: 240, y: 200 },
  )
  return compactScene(encodeDoc(p2.doc), {
    'sheet-1': {
      id: 'sheet-1',
      dataURL: '/sample-floor.png',
      mimeType: 'image/png',
      created: 1,
    },
  })
}

const SCENE: StoredScene = buildTestScene()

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
  pushMock.mockReset()
  refreshMock.mockReset()
  toastMock.mockReset()
  boardCanvasSpy.mockReset()
  setDisplayProfileMock.mockReset().mockResolvedValue({ ok: true })
  syncQuoteMock.mockReset().mockResolvedValue({
    ok: true,
    quoteId: 'q2',
    pending: 0,
    total: 1200,
    scope: 'all',
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe('PointMapStatusBar', () => {
  it('展示画布状态、常用快捷键 kbd 提示并可展开全部快捷键速查', async () => {
    const onCalibrate = vi.fn()
    await mount(
      <PointMapStatusBar
        sheetName="一层平面"
        sheetIndex={0}
        totalSheets={1}
        scope="switch"
        scopedPointCount={4}
        totalPointCount={12}
        calibrated={false}
        readOnly={false}
        onCalibrateClick={onCalibrate}
      />,
    )

    const footer = container.querySelector('[data-slot="point-map-statusbar"]')
    expect(footer).not.toBeNull()
    expect(footer?.textContent).toContain('1F · 一层平面')
    expect(footer?.textContent).toContain('仅开关 · 4/12 点位')
    expect(footer?.textContent).toContain('未标定比例')
    expect(footer?.querySelectorAll('kbd').length).toBeGreaterThanOrEqual(8)

    const calibBtn = Array.from(footer?.querySelectorAll('button') ?? []).find((b) =>
      b.textContent?.includes('未标定比例'),
    )
    expect(calibBtn).toBeTruthy()
    await click(calibBtn!)
    expect(onCalibrate).toHaveBeenCalledTimes(1)

    const allBtn = container.querySelector('button[aria-label="全部快捷键"]') as HTMLButtonElement
    expect(allBtn).not.toBeNull()
    await click(allBtn)

    const cheatSheet = document.querySelector('[data-slot="point-map-shortcuts-popover"]')
    expect(cheatSheet).not.toBeNull()
    expect(cheatSheet?.textContent).toContain('适配当前图纸')
    expect(cheatSheet?.textContent).toContain('原位复制副本')
    expect(cheatSheet?.textContent).toContain('微调移动 1px / 10px')
    expect(cheatSheet?.textContent).toContain('删除选中对象')
  })

  it('只读模式隐藏编辑类快捷键', async () => {
    await mount(
      <PointMapStatusBar
        sheetName="一层平面"
        sheetIndex={0}
        totalSheets={1}
        scope="all"
        scopedPointCount={12}
        totalPointCount={12}
        calibrated={true}
        readOnly={true}
      />,
    )

    const footer = container.querySelector('[data-slot="point-map-statusbar"]')
    expect(footer?.textContent).toContain('比例已标定')
    expect(footer?.textContent).not.toContain('撤销')
    expect(footer?.textContent).not.toContain('保存')
  })
})

describe('ProposalDisplayProfileSwitcher', () => {
  it('可在方案演示页切换显示方案并触发 router.refresh() 刷新实时渲染', async () => {
    await mount(<ProposalDisplayProfileSwitcher projectId="proj-1" initial="construction" />)

    const trigger = container.querySelector('button') as HTMLButtonElement
    expect(trigger.textContent).toContain('显示：施工图')
    await click(trigger)

    const pop = document.querySelector('[data-slot="proposal-display-profile-popover"]')
    expect(pop).not.toBeNull()
    expect(pop?.textContent).toContain('业主展示')
    expect(pop?.textContent).toContain('技术交底')
    expect(pop?.textContent).toContain('汇报演示')

    const ownerOption = Array.from(pop?.querySelectorAll('input,button,[role="radio"]') ?? []).find(
      (el) =>
        el.getAttribute('aria-label')?.includes('业主展示') || el.textContent?.includes('业主展示'),
    )
    expect(ownerOption).toBeTruthy()
    await click(ownerOption!)

    expect(setDisplayProfileMock).toHaveBeenCalledWith('proj-1', 'owner')
    expect(refreshMock).toHaveBeenCalledTimes(1)
    expect(trigger.textContent).toContain('显示：业主展示')
  })
})

describe('PointMapEditor 工具栏整合、显示范围修复与报价无缝跳转', () => {
  const findButton = (rootEl: Element | null, name: string) =>
    Array.from(rootEl?.querySelectorAll('button') ?? []).find(
      (b) => b.getAttribute('aria-label')?.includes(name) || b.textContent?.includes(name),
    ) ?? null

  it('缩放/显示设置/导出导入并入左侧工具栏，显示弹窗无显示方案且 4 个范围全部可见', async () => {
    await mount(
      <PointMapEditor
        projectId="proj-1"
        projectName="湖山赋"
        platform={null}
        initialScene={SCENE}
        serverRevision="rev-1"
        warnings={[]}
        needsSave={false}
        products={[]}
        initialDefaults={{}}
        quotes={[]}
        readOnly={false}
        plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
      />,
    )

    const leftGroup = container.querySelector('[data-slot="point-map-canvas-tools"]')
    const rightGroup = container.querySelector('[data-slot="point-map-workflow-actions"]')
    expect(leftGroup).not.toBeNull()
    expect(rightGroup).not.toBeNull()

    // 缩放、显示设置、导出导入、全屏全部在左侧工具组内
    expect(findButton(leftGroup, '缩小')).not.toBeNull()
    expect(findButton(leftGroup, '放大')).not.toBeNull()
    const viewBtn = findButton(leftGroup, '显示设置')
    expect(viewBtn).not.toBeNull()
    expect(findButton(leftGroup, '导出 / 导入')).not.toBeNull()
    expect(findButton(leftGroup, '全屏画布')).not.toBeNull()

    // 无报价时右侧显示「生成报价」
    expect(rightGroup?.textContent).toContain('生成报价')

    // 打开显示设置：确认没有「显示方案（方案模板中）」，4 个范围选项全部清晰渲染
    await click(viewBtn!)
    const viewPopover = document.querySelector('[data-slot="point-map-view-popover"]')
    expect(viewPopover).not.toBeNull()
    expect(viewPopover?.textContent).not.toContain('显示方案（方案模板中）')

    const scopeGroup = viewPopover?.querySelector('[role="radiogroup"][aria-label="显示范围"]')
    expect(scopeGroup).not.toBeNull()
    const radios = Array.from(scopeGroup?.querySelectorAll('[role="radio"]') ?? [])
    expect(radios.map((r) => r.textContent?.replace(/\d+$/, '').trim())).toEqual([
      '全部',
      '不含灯具',
      '仅开关',
      '开关+灯光',
    ])

    // 点击「仅开关」，画布状态栏立即从 2 点位变为 1/2 点位
    await click(radios[2]!)
    const status = container.querySelector('[data-slot="point-map-statusbar"]')
    expect(status?.textContent).toContain('仅开关 · 1/2 点位')
  })

  it('隐藏的 dialog/menu 不应拦截 H/V/G 快捷键，真实可见浮层打开时应拦截', async () => {
    // 模拟页面常驻的未打开 Astryx 浮层/菜单 DOM
    const hiddenDialog = document.createElement('div')
    hiddenDialog.setAttribute('role', 'dialog')
    hiddenDialog.style.display = 'none'
    const hiddenMenu = document.createElement('div')
    hiddenMenu.setAttribute('role', 'menu')
    hiddenMenu.setAttribute('aria-hidden', 'true')
    document.body.append(hiddenDialog, hiddenMenu)

    let visibleDialog: HTMLDialogElement | null = null
    try {
      await mount(
        <PointMapEditor
          projectId="proj-1"
          projectName="湖山赋"
          platform={null}
          initialScene={SCENE}
          serverRevision="rev-1"
          warnings={[]}
          needsSave={false}
          products={[]}
          initialDefaults={{}}
          quotes={[]}
          readOnly={false}
          plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
        />,
      )

      const selectBtn = container.querySelector('button[aria-label="选择与移动"]')
      const panBtn = container.querySelector('button[aria-label="平移画布"]')
      expect(selectBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(panBtn?.getAttribute('aria-pressed')).toBe('false')

      // 仅存在隐藏浮层时，H / V / G 正常生效
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
        await Promise.resolve()
      })
      expect(panBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(selectBtn?.getAttribute('aria-pressed')).toBe('false')

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true }))
        await Promise.resolve()
      })
      expect(selectBtn?.getAttribute('aria-pressed')).toBe('true')

      // 按 G 切换网格，打开显示设置确认网格按钮状态已变化
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }))
        await Promise.resolve()
      })
      const viewBtn = findButton(
        container.querySelector('[data-slot="point-map-canvas-tools"]'),
        '显示设置',
      )
      await click(viewBtn!)
      const popover = document.querySelector('[data-slot="point-map-view-popover"]')
      const gridBtn = findButton(popover, '网格')
      const gridAfterFirstG = gridBtn?.getAttribute('aria-pressed')
      expect(gridAfterFirstG).toBe('false')
      // 关闭弹窗（再次点击触发器）
      await click(viewBtn!)

      // 挂载真正可见的打开 dialog 时，H 与 G 应被拦截
      visibleDialog = document.createElement('dialog')
      visibleDialog.setAttribute('open', '')
      visibleDialog.setAttribute('role', 'dialog')
      Object.defineProperty(visibleDialog, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          width: 320,
          height: 200,
          top: 20,
          left: 20,
          right: 340,
          bottom: 220,
          x: 20,
          y: 20,
          toJSON: () => ({}),
        }),
      })
      document.body.append(visibleDialog)

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }))
        await Promise.resolve()
      })
      expect(selectBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(panBtn?.getAttribute('aria-pressed')).toBe('false')

      // 移除可见弹窗后恢复快捷键响应
      visibleDialog.remove()
      visibleDialog = null

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
        await Promise.resolve()
      })
      expect(panBtn?.getAttribute('aria-pressed')).toBe('true')
    } finally {
      hiddenDialog.remove()
      hiddenMenu.remove()
      visibleDialog?.remove()
    }
  })

  it('工具栏展示「规范复刻（2 积分）」入口，确认复刻后支持「规范底图 / 原图」0 扣费切换且保留点位', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/point-map/standardize')) {
        const parsedBody =
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as { sheetId?: string })
            : { sheetId: undefined }
        const actualSheetId = parsedBody.sheetId || 'sheet-1'
        return new Response(
          JSON.stringify({
            ok: true,
            charged: 2,
            balanceAfter: 18,
            model: 'gpt-image-2.5-flare',
            durationMs: 1100,
            sheetId: actualSheetId,
            fileId: 'sheet-1',
            mediaId: 'std-media-1',
            url: '/api/media/file/std-floor.png',
            width: 2400,
            height: 1600,
            originalImageUrl: '/sample-floor.png',
            originalMediaId: 'm1',
            standardizedImageUrl: '/api/media/file/std-floor.png',
            standardizedMediaId: 'std-media-1',
            activeBackdrop: 'standardized',
            revision: 'rev-std-2',
            savedAt: '2026-12-07T16:40:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({ ok: true, savedAt: '2026-12-07T16:41:00.000Z', revision: 'rev-std-3' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    try {
      await mount(
        <PointMapEditor
          projectId="proj-1"
          projectName="湖山赋"
          platform={null}
          initialScene={SCENE}
          serverRevision="rev-1"
          warnings={[]}
          needsSave={false}
          products={[]}
          initialDefaults={{}}
          quotes={[]}
          readOnly={false}
          plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
        />,
      )

      const getLatestCanvasProps = () =>
        boardCanvasSpy.mock.calls.at(-1)?.[0] as {
          doc: { objects: Array<{ kind: string }> }
          view: { layers: { area: boolean; shape: boolean; symbol: boolean; sheet: boolean } }
          readOnly: boolean
          dropType?: string
          onDrop?: unknown
        }

      // 未规范复刻前：原上传图正常显示全部 2 个点位且允许编辑与拖放
      expect(getLatestCanvasProps().doc.objects.filter((o) => o.kind === 'symbol')).toHaveLength(2)
      expect(getLatestCanvasProps().view.layers.symbol).toBe(true)
      expect(getLatestCanvasProps().readOnly).toBe(false)
      expect(getLatestCanvasProps().dropType).toBeTruthy()
      expect(container.querySelector('[data-slot="point-map-original-backdrop-banner"]')).toBeNull()

      const stdBtn = container.querySelector(
        '[data-slot="point-map-standardize-button"]',
      ) as HTMLButtonElement | null
      expect(stdBtn).not.toBeNull()
      expect(stdBtn?.textContent).toContain('规范复刻（2 积分）')
      expect(container.querySelector('[data-slot="point-map-backdrop-toggle"]')).toBeNull()

      await click(stdBtn!)
      const confirmBtn = document.body.querySelector(
        '[data-slot="point-map-confirm-standardize"]',
      ) as HTMLButtonElement | null
      expect(confirmBtn).not.toBeNull()
      expect(confirmBtn?.textContent).toContain('确认规范复刻（扣 2 积分）')

      await click(confirmBtn!)

      const stdCalls = fetchMock.mock.calls.filter(([u]) =>
        String(u).endsWith('/point-map/standardize'),
      )
      expect(stdCalls).toHaveLength(1)

      const origSwitchBtn = container.querySelector(
        '[data-slot="point-map-backdrop-original"]',
      ) as HTMLButtonElement | null
      const stdSwitchBtn = container.querySelector(
        '[data-slot="point-map-backdrop-standardized"]',
      ) as HTMLButtonElement | null
      expect(stdSwitchBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(origSwitchBtn?.getAttribute('aria-pressed')).toBe('false')
      expect(getLatestCanvasProps().doc.objects.filter((o) => o.kind === 'symbol')).toHaveLength(2)
      expect(getLatestCanvasProps().view.layers.symbol).toBe(true)
      expect(getLatestCanvasProps().readOnly).toBe(false)

      // 切换回原图：0 次额外 /standardize 扣费调用；画布彻底隐藏点位/区域/灯带并禁放，底层 2 个点位 100% 保留
      await click(origSwitchBtn!)
      expect(origSwitchBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(
        fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/point-map/standardize')),
      ).toHaveLength(1)
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ body: expect.stringContaining('0 扣费') }),
      )

      const origCanvasProps = getLatestCanvasProps()
      expect(origCanvasProps.doc.objects.every((o) => o.kind === 'sheet')).toBe(true)
      expect(origCanvasProps.view.layers.symbol).toBe(false)
      expect(origCanvasProps.view.layers.area).toBe(false)
      expect(origCanvasProps.view.layers.shape).toBe(false)
      expect(origCanvasProps.view.layers.sheet).toBe(true)
      expect(origCanvasProps.readOnly).toBe(true)
      expect(origCanvasProps.dropType).toBeUndefined()
      expect(origCanvasProps.onDrop).toBeUndefined()
      // 底层点位数量完好保留（状态栏仍显示 2 点位）
      expect(container.querySelector('[data-slot="point-map-statusbar"]')?.textContent).toContain(
        '2 点位',
      )

      const origBanner = container.querySelector('[data-slot="point-map-original-backdrop-banner"]')
      expect(origBanner).not.toBeNull()
      expect(origBanner?.textContent).toContain('当前为原始底图对照视图（点位已按规范图隐藏）')

      // 点击关闭按钮立即隐藏原始底图提示条（不遮挡看图），仍停留在原始底图对照视图
      const origBannerCloseBtn = container.querySelector(
        '[data-slot="point-map-original-backdrop-banner-close"]',
      ) as HTMLButtonElement | null
      expect(origBannerCloseBtn).not.toBeNull()
      expect(origBannerCloseBtn?.getAttribute('aria-label')).toBe('关闭提示')
      await click(origBannerCloseBtn!)
      expect(container.querySelector('[data-slot="point-map-original-backdrop-banner"]')).toBeNull()
      expect(origSwitchBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(getLatestCanvasProps().readOnly).toBe(true)

      // 切回规范底图后再次进入原始底图对照视图，提示条自然恢复（绝不永久隐藏）
      await click(stdSwitchBtn!)
      expect(stdSwitchBtn?.getAttribute('aria-pressed')).toBe('true')
      await click(origSwitchBtn!)
      expect(origSwitchBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(
        container.querySelector('[data-slot="point-map-original-backdrop-banner"]'),
      ).not.toBeNull()

      // 点击提示条中的「切回规范底图」立即恢复全部 2 个点位与可编辑状态
      const switchBackBtn = container.querySelector(
        '[data-slot="point-map-switch-back-standardized"]',
      ) as HTMLButtonElement | null
      expect(switchBackBtn).not.toBeNull()
      await click(switchBackBtn!)

      expect(stdSwitchBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(container.querySelector('[data-slot="point-map-original-backdrop-banner"]')).toBeNull()
      const restoredCanvasProps = getLatestCanvasProps()
      expect(restoredCanvasProps.doc.objects.filter((o) => o.kind === 'symbol')).toHaveLength(2)
      expect(restoredCanvasProps.view.layers.symbol).toBe(true)
      expect(restoredCanvasProps.view.layers.area).toBe(true)
      expect(restoredCanvasProps.readOnly).toBe(false)
      expect(restoredCanvasProps.dropType).toBeTruthy()
      expect(restoredCanvasProps.onDrop).toBeTypeOf('function')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('未完成规范复刻时工具栏「智能生成点位」与 AI generate-points 均拦截并弹出复刻确认，复刻后调用真视觉接口生成且支持撤销与透明报错', async () => {
    let smartGenShouldFail = false
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/point-map/standardize')) {
        const parsedBody =
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as { sheetId?: string })
            : { sheetId: undefined }
        const actualSheetId = parsedBody.sheetId || 'sheet-1'
        return new Response(
          JSON.stringify({
            ok: true,
            charged: 2,
            balanceAfter: 198,
            sheetId: actualSheetId,
            mediaId: 'std-media-1',
            url: '/api/media/file/std-floor.png',
            originalImageUrl: '/sample-floor.png',
            originalMediaId: 'm1',
            standardizedImageUrl: '/api/media/file/std-floor.png',
            standardizedMediaId: 'std-media-1',
            revision: 'rev-std-2',
            savedAt: '2026-12-07T12:00:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.endsWith('/point-map/smart-generate')) {
        if (smartGenShouldFail) {
          return new Response(
            JSON.stringify({
              ok: false,
              code: 'VISION_FAILED',
              error: 'AI 视觉智能布点服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
              refunded: true,
              refundedCredits: 2,
            }),
            { status: 502, headers: { 'Content-Type': 'application/json' } },
          )
        }
        const sheetRes = createSheet(
          { objects: [] },
          { name: '一层平面', fileId: 'sheet-1', mediaId: 'std-media-1' },
        )
        const r1 = createPoint(
          sheetRes.doc,
          { symbolId: 'gateway', sizeCm: null, real: false, data: { deviceType: 'gateway' } },
          { x: 420, y: 300 },
        )
        const r2 = createPoint(
          r1.doc,
          { symbolId: 'ap-node', sizeCm: null, real: false, data: { deviceType: 'ap-node' } },
          { x: 540, y: 320 },
        )
        const r3 = createPoint(
          r2.doc,
          {
            symbolId: 'curtain-track',
            sizeCm: null,
            real: false,
            data: { deviceType: 'curtain-track' },
          },
          { x: 760, y: 260 },
        )
        const nextScene = compactScene(encodeDoc(r3.doc), {
          'sheet-1': {
            id: 'sheet-1',
            dataURL: '/api/media/file/std-floor.png',
            mimeType: 'image/png',
            created: 1,
          },
        })
        return new Response(
          JSON.stringify({
            ok: true,
            charged: 2,
            balanceAfter: 196,
            modelId: 'gemini-4-neon',
            durationMs: 1200,
            addedPoints: 3,
            removedPoints: 2,
            addedAreas: 2,
            roomsCount: 2,
            preservedExistingAreas: false,
            pointMap: nextScene,
            revision: 'rev-smart-3',
            savedAt: '2026-12-11T12:00:00.000Z',
            notes: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({ ok: true, savedAt: '2026-12-07T12:00:00.000Z', revision: 'rev-save' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    try {
      await mount(
        <PointMapEditor
          projectId="proj-1"
          projectName="湖山赋"
          platform={null}
          initialScene={SCENE}
          serverRevision="rev-1"
          warnings={[]}
          needsSave={false}
          products={[]}
          initialDefaults={{}}
          quotes={[]}
          readOnly={false}
          plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
        />,
      )

      const autoGenBtn = container.querySelector(
        '[data-slot="point-map-auto-generate-button"]',
      ) as HTMLButtonElement | null
      expect(autoGenBtn).not.toBeNull()

      // 1. 未规范复刻时点击工具栏「智能生成点位」：拦截自动布点并弹出规范复刻弹窗，原 2 个点位保持不变
      await click(autoGenBtn!)
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('请先规范复刻底图'),
        }),
      )
      expect(
        document.body.querySelector('dialog[open] [data-slot="point-map-confirm-standardize"]'),
      ).not.toBeNull()
      expect(container.querySelector('[data-slot="point-map-statusbar"]')?.textContent).toContain(
        '2 点位',
      )

      // 取消弹窗后通过 AI 侧栏事件 generate-points 触发：同样被拦截并打开规范复刻弹窗
      const cancelStdBtn = Array.from(document.body.querySelectorAll('dialog[open] button')).find(
        (b) => b.textContent?.trim() === '取消',
      )
      expect(cancelStdBtn).toBeTruthy()
      await click(cancelStdBtn!)
      expect(
        document.body.querySelector('dialog[open] [data-slot="point-map-confirm-standardize"]'),
      ).toBeNull()

      toastMock.mockClear()
      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(AI_PAGE_ACTION, {
            detail: { action: 'generate-points', projectId: 'proj-1' },
          }),
        )
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('请先规范复刻底图'),
        }),
      )
      const confirmStdBtn = document.body.querySelector(
        'dialog[open] [data-slot="point-map-confirm-standardize"]',
      ) as HTMLButtonElement | null
      expect(confirmStdBtn).not.toBeNull()

      // 手工切换绘制工具等交互依然不受限
      const selectBtn = container.querySelector('button[aria-label="选择与移动"]')
      expect(selectBtn?.getAttribute('aria-pressed')).toBe('true')

      // 2. 确认完成规范复刻（扣 2 积分）
      await click(confirmStdBtn!)
      expect(
        fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/point-map/standardize')),
      ).toHaveLength(1)

      // 3. 视觉 AI 失败时明确报错且绝不静默套用假 7 房覆盖原 2 个点位
      smartGenShouldFail = true
      await click(autoGenBtn!)
      expect(
        document.body.querySelector('dialog[open] [data-slot="point-map-confirm-standardize"]'),
      ).toBeNull()
      const confirmSmartBtn = document.body.querySelector(
        'dialog[open] [data-slot="point-map-confirm-smart-generate"]',
      ) as HTMLButtonElement | null
      expect(confirmSmartBtn).not.toBeNull()
      expect(confirmSmartBtn?.textContent).toContain('2 积分')
      await click(confirmSmartBtn!)
      expect(
        document.body.querySelector('[data-slot="point-map-smart-gen-error"]')?.textContent,
      ).toContain('全额退还')
      expect(container.querySelector('[data-slot="point-map-statusbar"]')?.textContent).toContain(
        '2 点位',
      )

      // 4. 视觉 AI 成功时调用服务端接口写入真实点位（2 -> 3 点位），并支持 Ctrl/⌘+Z 一键撤销回到 2 点位
      smartGenShouldFail = false
      toastMock.mockClear()
      await click(confirmSmartBtn!)
      expect(
        fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/point-map/smart-generate')),
      ).toHaveLength(2)
      expect(container.querySelector('[data-slot="point-map-statusbar"]')?.textContent).toContain(
        '3 点位',
      )
      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
        )
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(container.querySelector('[data-slot="point-map-statusbar"]')?.textContent).toContain(
        '2 点位',
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('携带 action=standardize 参数打开未规范项目时自动弹出规范复刻确认', async () => {
    await mount(
      <PointMapEditor
        projectId="proj-1"
        projectName="湖山赋"
        platform={null}
        initialScene={SCENE}
        serverRevision="rev-1"
        warnings={[]}
        needsSave={false}
        products={[]}
        initialDefaults={{}}
        quotes={[]}
        initialFocus={{
          quoteId: null,
          sheet: null,
          area: null,
          point: null,
          scope: null,
          action: 'standardize',
        }}
        readOnly={false}
        plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
      />,
    )

    expect(
      document.body.querySelector('[data-slot="point-map-confirm-standardize"]'),
    ).not.toBeNull()
    expect(document.body.textContent).toContain(
      '原图会完整留存，后续智能布点会自动对照原图保留现有点位',
    )
  })

  it('智能生成点位弹窗支持双模式切换（preserve_and_supplement 默认 / preserve_only），提交对应参数并展示原图复刻统计提示 (#461)', async () => {
    const standardizedScene: StoredScene = {
      ...SCENE,
      elements: SCENE.elements.map((el) =>
        el.type === 'image'
          ? {
              ...el,
              customData: {
                ...(el.customData ?? {}),
                activeBackdrop: 'standardized',
                originalImageUrl: '/api/media/file/original-lighting.png',
                standardizedImageUrl: '/api/media/file/standardized-lighting.png',
              },
            }
          : el,
      ),
    }

    const postedBodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/point-map/smart-generate')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        postedBodies.push(body)
        const mode =
          body.annotationMode === 'preserve_only' ? 'preserve_only' : 'preserve_and_supplement'
        return new Response(
          JSON.stringify({
            ok: true,
            charged: 2,
            balanceAfter: 18,
            modelId: 'gemini-4-neon',
            durationMs: 1200,
            addedPoints: mode === 'preserve_only' ? 24 : 30,
            removedPoints: 2,
            addedAreas: 0,
            roomsCount: 5,
            preservedExistingAreas: true,
            annotationSummary: {
              hasExistingAnnotations: true,
              drawingType: 'lighting_plan',
              mode,
              preservedCount: 24,
              supplementedCount: mode === 'preserve_only' ? 0 : 6,
              totalCount: mode === 'preserve_only' ? 24 : 30,
            },
            pointMap: standardizedScene,
            revision: 'rev-dual-1',
            savedAt: '2026-12-11T22:30:00.000Z',
            notes: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    try {
      await mount(
        <PointMapEditor
          projectId="proj-dual"
          projectName="一层灯光图"
          platform={null}
          initialScene={standardizedScene}
          serverRevision="rev-1"
          warnings={[]}
          needsSave={false}
          products={[]}
          initialDefaults={{}}
          quotes={[]}
          readOnly={false}
          plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
        />,
      )

      const autoGenBtn = container.querySelector('[data-slot="point-map-auto-generate-button"]')
      expect(autoGenBtn).not.toBeNull()
      await click(autoGenBtn!)

      const modeGroup = document.body.querySelector(
        'dialog[open] [data-slot="point-map-annotation-mode-group"]',
      )
      expect(modeGroup).not.toBeNull()
      const optSupplement = modeGroup!.querySelector(
        '[data-annotation-mode="preserve_and_supplement"]',
      ) as HTMLButtonElement | null
      const optPreserveOnly = modeGroup!.querySelector(
        '[data-annotation-mode="preserve_only"]',
      ) as HTMLButtonElement | null
      expect(optSupplement?.getAttribute('aria-checked')).toBe('true')
      expect(optPreserveOnly?.getAttribute('aria-checked')).toBe('false')
      expect(optSupplement?.textContent).toContain('保留原图点位 + 智能补全缺失设备（推荐）')
      expect(optPreserveOnly?.textContent).toContain('仅还原原图点位（不额外新增设备）')

      // 切换到「仅还原原图点位」并确认提交
      await click(optPreserveOnly!)
      expect(optPreserveOnly?.getAttribute('aria-checked')).toBe('true')
      const confirmBtn = document.body.querySelector(
        'dialog[open] [data-slot="point-map-confirm-smart-generate"]',
      ) as HTMLButtonElement | null
      expect(confirmBtn).not.toBeNull()
      await click(confirmBtn!)

      expect(postedBodies).toHaveLength(1)
      expect(postedBodies[0]?.annotationMode).toBe('preserve_only')
      const lastToastArg = toastMock.mock.calls.at(-1)?.[0] as { body?: unknown } | undefined
      expect(JSON.stringify(lastToastArg?.body ?? '')).toContain(
        '检测到原图自带 24 个点位已忠实复刻',
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('规范复刻与 AI 智能布点加载态均展示实时读秒计时与 3 段步骤安抚 (#492)', async () => {
    vi.useFakeTimers()
    let resolveStd!: (res: Response) => void
    let resolveSmart!: (res: Response) => void
    let standardizedSheetId = 'sheet-1'
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/point-map/standardize')) {
        if (typeof init?.body === 'string') {
          const parsed = JSON.parse(init.body) as { sheetId?: string }
          if (parsed.sheetId) standardizedSheetId = parsed.sheetId
        }
        return new Promise<Response>((resolve) => {
          resolveStd = resolve
        })
      }
      if (url.endsWith('/point-map/smart-generate')) {
        return new Promise<Response>((resolve) => {
          resolveSmart = resolve
        })
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    try {
      await mount(
        <PointMapEditor
          projectId="proj-progress"
          projectName="大平层进度测试"
          platform={null}
          initialScene={SCENE}
          serverRevision="rev-1"
          warnings={[]}
          needsSave={false}
          products={[]}
          initialDefaults={{}}
          quotes={[]}
          readOnly={false}
          plugins={{ smartSelect: false, dwg: false, roomInsights: false, proposal: true }}
        />,
      )

      // 1. 触发规范复刻并保持请求挂起 → 展示真实 60–120 秒预期、3 段步骤安抚与实时读秒
      const stdBtn = container.querySelector<HTMLButtonElement>(
        '[data-slot="point-map-standardize-button"]',
      )!
      await click(stdBtn)
      const openDialog = document.body.querySelector('dialog[open]')!
      expect(openDialog.textContent).toContain('约 60–120 秒')
      expect(openDialog.textContent).not.toContain('约 20 秒')
      expect(
        openDialog.querySelector('[data-slot="point-map-standardize-steps-preview"]')?.textContent,
      ).toContain('识别墙体门窗 → 重绘矢量底图 → 校对空间标注')
      const confirmStdBtn = openDialog.querySelector<HTMLButtonElement>(
        '[data-slot="point-map-confirm-standardize"]',
      )!
      await act(async () => {
        confirmStdBtn.click()
        await Promise.resolve()
      })

      const stdStatus = document.body.querySelector('[data-slot="point-map-standardize-status"]')!
      expect(stdStatus).not.toBeNull()
      expect(stdStatus.textContent).toContain('已耗时 0 秒')
      expect(stdStatus.textContent).toContain('约 60–120 秒')
      expect(stdStatus.textContent).toContain('识别墙体门窗 → 重绘矢量底图 → 校对空间标注')
      expect(stdStatus.textContent).toContain('1/3')
      expect(stdStatus.textContent).toContain('2/3')
      expect(stdStatus.textContent).toContain('3/3')

      act(() => {
        vi.advanceTimersByTime(15_000)
      })
      expect(stdStatus.textContent).toContain('已耗时 15 秒')
      expect(
        stdStatus
          .querySelector('[data-slot="ai-task-steps"] > li[data-step-index="1"]')
          ?.getAttribute('data-step-state'),
      ).toBe('active')

      // 完成规范复刻
      await act(async () => {
        resolveStd(
          new Response(
            JSON.stringify({
              ok: true,
              charged: 2,
              sheetId: standardizedSheetId,
              mediaId: 'm-std',
              url: '/api/media/file/std.png',
              originalImageUrl: '/sample-floor.png',
              originalMediaId: 'm1',
              standardizedImageUrl: '/api/media/file/std.png',
              standardizedMediaId: 'm-std',
              revision: 'rev-std',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        await Promise.resolve()
        await Promise.resolve()
      })

      // 2. 触发 AI 智能布点并保持请求挂起 → 展示实时读秒与 3 段步骤
      const autoGenBtn = container.querySelector<HTMLButtonElement>(
        '[data-slot="point-map-auto-generate-button"]',
      )!
      await click(autoGenBtn)
      const confirmSmartBtn = document.body.querySelector<HTMLButtonElement>(
        'dialog[open] [data-slot="point-map-confirm-smart-generate"]',
      )!
      await act(async () => {
        confirmSmartBtn.click()
        await Promise.resolve()
      })

      const smartStatus = document.body.querySelector('[data-slot="point-map-smart-gen-status"]')!
      expect(smartStatus).not.toBeNull()
      expect(smartStatus.textContent).toContain('已耗时 0 秒')
      expect(smartStatus.textContent).toContain('1/3')
      expect(smartStatus.textContent).toContain('2/3')
      expect(smartStatus.textContent).toContain('3/3')

      act(() => {
        vi.advanceTimersByTime(60_000)
      })
      expect(smartStatus.textContent).toContain('已耗时 1 分 00 秒')
      expect(
        smartStatus
          .querySelector('[data-slot="ai-task-steps"] > li[data-step-index="2"]')
          ?.getAttribute('data-step-state'),
      ).toBe('active')

      await act(async () => {
        resolveSmart(
          new Response(JSON.stringify({ ok: false, error: 'done' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        await Promise.resolve()
      })
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('PointMapCanvasPane：切换图纸重置原始底图提示条关闭态，规范复刻提示条也支持右上角关闭按钮', async () => {
    const setStandardizeBannerSheet = vi.fn()
    const baseProps: React.ComponentProps<typeof PointMapCanvasPane> = {
      doc: { objects: [] },
      files: {},
      view: {
        grid: false,
        rulers: false,
        labels: true,
        symbolStyle: 'plan',
        symbolSize: 28,
        sheetOpacity: 1,
        layers: { sheet: true, area: true, shape: true, symbol: true },
        overlays: {},
      },
      viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
      setViewport: vi.fn(),
      onSize: vi.fn(),
      tool: 'select',
      armed: null,
      selection: new Set(),
      setSelection: vi.fn(),
      setCtxMenu: vi.fn(),
      hidden: new Set(),
      readOnly: false,
      isOriginalReferenceView: true,
      switchSheetBackdrop: vi.fn(),
      mounted: true,
      resolvedTheme: 'light',
      ready: true,
      activeSheetId: 'sheet-1',
      commit: vi.fn(),
      placePoint: vi.fn(),
      createAreaBox: vi.fn(),
      onCalibrateLine: vi.fn(),
      startCalibrate: vi.fn(),
      onContextMenu: vi.fn(),
      onDrop: vi.fn(),
      productImage: () => null,
      defaults: {},
      armedLabel: '',
      setArmed: vi.fn(),
      setTool: vi.fn(),
      standardizeBannerSheet: null,
      activeSheet: null,
      activeBackdrop: null,
      standardizeCost: 2,
      openStandardizeConfirm: vi.fn(),
      setStandardizeBannerSheet,
      ctxMenu: null,
      updatePointType: vi.fn(),
      duplicate: vi.fn(),
      removeIds: vi.fn(),
      updateArea: vi.fn(),
      addAreaAt: vi.fn(),
      fitSheet: vi.fn(),
      draft: null,
      serverUpdatedAt: null,
      setFiles: vi.fn(),
      setDraft: vi.fn(),
      showToast: vi.fn(),
      projectId: 'p1',
      notices: [],
      missingSheets: 0,
      setNotices: vi.fn(),
      snap: { elements: [], sheets: [], areas: [], points: [] },
      dwgEnabled: false,
      aiCopilot: false,
    }

    await mount(<PointMapCanvasPane {...baseProps} />)
    const closeOrig = container.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-original-backdrop-banner-close"]',
    )
    expect(closeOrig).not.toBeNull()
    await click(closeOrig!)
    expect(container.querySelector('[data-slot="point-map-original-backdrop-banner"]')).toBeNull()

    // 切换到另一张图纸后，提示条自然恢复显示
    await mount(<PointMapCanvasPane {...baseProps} activeSheetId="sheet-2" />)
    expect(
      container.querySelector('[data-slot="point-map-original-backdrop-banner"]'),
    ).not.toBeNull()

    // 规范复刻提示条也具备一致风格关闭按钮
    const activeSheet = {
      kind: 'sheet' as const,
      id: 'el-s2',
      sheetId: 'sheet-2',
      name: '二层平面',
      x: 0,
      y: 0,
      w: 1000,
      h: 800,
      fileId: 'f2',
      mediaId: 'm2',
      mmPerUnit: null,
      scaleSource: null,
    }
    await mount(
      <PointMapCanvasPane
        {...baseProps}
        isOriginalReferenceView={false}
        activeSheetId="sheet-2"
        activeSheet={activeSheet}
        standardizeBannerSheet={{ sheetId: 'sheet-2', name: '二层平面' }}
      />,
    )
    const closeStd = container.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-standardize-banner-close"]',
    )
    expect(closeStd).not.toBeNull()
    expect(closeStd?.getAttribute('aria-label')).toBe('关闭提示')
    await click(closeStd!)
    expect(setStandardizeBannerSheet).toHaveBeenCalledWith(null)
  })

  it('Issue #691 P3: 规范复刻弹窗在正常态与报错态均仅渲染 1 个「跳过规范复刻，直接基于原图继续」按钮', async () => {
    const onSkip = vi.fn()
    const baseDialogProps = {
      projectId: 'p1',
      renaming: null,
      setRenaming: vi.fn(),
      renameSheet: vi.fn(),
      confirmDelete: null,
      setConfirmDelete: vi.fn(),
      snap: { elements: [], sheets: [], areas: [], points: [] },
      deleteSheet: vi.fn(),
      calib: null,
      setCalib: vi.fn(),
      applyCalibration: vi.fn(),
      quotePickerOpen: false,
      setQuotePickerOpen: vi.fn(),
      scope: 'all' as const,
      quotes: [],
      activeQuote: null,
      syncingQuote: false,
      syncQuote: vi.fn(async () => {}),
      autoGenOpen: false,
      setAutoGenOpen: vi.fn(),
      autoGenScope: 'current' as const,
      setAutoGenScope: vi.fn(),
      activeSheet: null,
      autoGenIncludeLighting: true,
      setAutoGenIncludeLighting: vi.fn(),
      autoGenAnnotationMode: 'preserve_and_supplement' as const,
      setAutoGenAnnotationMode: vi.fn(),
      activeSheetId: 'sheet-1',
      smartPointsCost: 2,
      smartGenerating: false,
      smartGenStage: null,
      smartGenError: null,
      runAutoGeneratePoints: vi.fn(async () => {}),
      standardizeConfirmSheetId: 'sheet-1',
      standardizing: false,
      setStandardizeConfirmSheetId: vi.fn(),
      standardizeCost: 2,
      standardizeError: null as string | null,
      standardizeAuthExpired: false,
      runStandardize: vi.fn(async () => {}),
      onSkipStandardizeToAutoGen: onSkip,
      aiStyleOpen: false,
      setAiStyleOpen: vi.fn(),
      aiStyleSource: null,
      aiCopilot: false,
    }

    const countSkipButtons = () =>
      [...document.querySelectorAll('button')].filter((b) =>
        b.textContent?.includes('跳过规范复刻，直接基于原图继续'),
      )

    // 正常态：仅底栏展示 1 枚按钮
    await mount(<PointMapDialogs {...baseDialogProps} />)
    expect(countSkipButtons()).toHaveLength(1)
    expect(document.querySelector('[data-slot="point-map-footer-skip-standardize"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="point-map-skip-standardize-fallback"]')).toBeNull()

    // 报错态（如 502 UPSTREAM_TIMEOUT）：仅错误引导区展示 1 枚按钮，底栏不再重复渲染
    await mount(
      <PointMapDialogs
        {...baseDialogProps}
        standardizeError="规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）"
      />,
    )
    const errorSkipBtns = countSkipButtons()
    expect(errorSkipBtns).toHaveLength(1)
    expect(
      document.querySelector('[data-slot="point-map-skip-standardize-fallback"]'),
    ).not.toBeNull()
    expect(document.querySelector('[data-slot="point-map-footer-skip-standardize"]')).toBeNull()
    await click(errorSkipBtns[0]!)
    expect(onSkip).toHaveBeenCalledTimes(1)
  })
})
