// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pushMock = vi.fn()
const refreshMock = vi.fn()
const toastMock = vi.fn()
const setDisplayProfileMock = vi.fn(async () => ({ ok: true as const }))
const syncQuoteMock = vi.fn(async () => mockSyncQuoteOk('q2', 1200))
const boardCanvasSpy = vi.fn()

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
import { AI_PAGE_ACTION } from '@/lib/ai-bridge'
import type { StoredScene } from '@/lib/point-scene'
import {
  buildPointMapScene,
  createDomHarness,
  deferred,
  expectedRefund502,
  jsonResponse,
  makeCanvasPaneProps,
  makeDialogsProps,
  makeSheetObj,
  makeSmartGenOkPayload,
  makeStandardizeOkPayload,
  mockSyncQuoteOk,
  mockTheme,
  mockWorkspaceChrome,
  pointMapEditorProps,
  stubRouteFetch,
  toastWith,
} from '@/test-utils/pointmap-fixtures'

import { PointMapCanvasPane } from './editor-canvas-pane'
import { PointMapDialogs } from './editor-dialogs'
import { PointMapStatusBar } from './editor-status-bar'
import { PointMapEditor } from './point-map-editor'

const SCENE: StoredScene = buildPointMapScene({
  points: [
    ['switch-2', 120, 120],
    ['downlight', 240, 200],
  ],
})

const dom = createDomHarness()
const statusText = () => dom.slot('statusbar')?.textContent
const pressed = (el: Element | null) => el?.getAttribute('aria-pressed')
const readSheetId = (init?: RequestInit) =>
  typeof init?.body === 'string'
    ? ((JSON.parse(init.body) as { sheetId?: string }).sheetId ?? 'sheet-1')
    : 'sheet-1'
const mountEditor = (overrides?: Partial<React.ComponentProps<typeof PointMapEditor>>) =>
  dom.mount(<PointMapEditor {...pointMapEditorProps(SCENE, overrides)} />)
const callsEnding = (mock: ReturnType<typeof vi.fn>, suffix: string) =>
  mock.mock.calls.filter(([u]) => String(u).endsWith(suffix))
const latestCanvas = () =>
  boardCanvasSpy.mock.calls.at(-1)?.[0] as {
    doc: { objects: Array<{ kind: string }> }
    view: { layers: { area: boolean; shape: boolean; symbol: boolean; sheet: boolean } }
    tool: string
    readOnly: boolean
    dropType?: string
    onDrop?: unknown
  }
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

beforeEach(() => {
  pushMock.mockReset()
  refreshMock.mockReset()
  toastMock.mockReset()
  boardCanvasSpy.mockReset()
  setDisplayProfileMock.mockReset().mockResolvedValue({ ok: true })
  syncQuoteMock.mockReset().mockResolvedValue(mockSyncQuoteOk('q2', 1200))
  dom.setup()
})

afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  await dom.teardown()
  vi.restoreAllMocks()
})

describe('PointMapStatusBar', () => {
  const baseBar = {
    sheetName: '一层平面',
    sheetIndex: 0,
    totalSheets: 1,
    totalPointCount: 12,
  } as const

  it('展示画布状态、常用快捷键 kbd 提示并可展开全部快捷键速查', async () => {
    const onCalibrate = vi.fn()
    await dom.mount(
      <PointMapStatusBar
        {...baseBar}
        scope="switch"
        scopedPointCount={4}
        calibrated={false}
        readOnly={false}
        onCalibrateClick={onCalibrate}
      />,
    )
    const footer = dom.slot<HTMLElement>('statusbar')
    expect(footer).not.toBeNull()
    for (const s of ['1F · 一层平面', '仅开关 · 4/12 点位', '未标定比例']) {
      expect(footer?.textContent).toContain(s)
    }
    expect(footer?.querySelectorAll('kbd').length).toBeGreaterThanOrEqual(8)

    const calibBtn = dom.findButton(footer, '未标定比例')
    expect(calibBtn).toBeTruthy()
    await dom.click(calibBtn!)
    expect(onCalibrate).toHaveBeenCalledTimes(1)

    const allBtn = dom.q<HTMLButtonElement>('button[aria-label="全部快捷键"]')!
    expect(allBtn).not.toBeNull()
    await dom.click(allBtn)

    const cheatSheet = dom.bodySlot<HTMLElement>('shortcuts-popover')
    expect(cheatSheet).not.toBeNull()
    for (const s of ['适配当前图纸', '原位复制副本', '微调移动 1px / 10px', '删除选中对象']) {
      expect(cheatSheet?.textContent).toContain(s)
    }
  })

  it('只读模式隐藏编辑类快捷键', async () => {
    await dom.mount(
      <PointMapStatusBar
        {...baseBar}
        scope="all"
        scopedPointCount={12}
        calibrated={true}
        readOnly={true}
      />,
    )
    const footer = dom.slot<HTMLElement>('statusbar')
    expect(footer?.textContent).toContain('比例已标定')
    expect(footer?.textContent).not.toContain('撤销')
    expect(footer?.textContent).not.toContain('保存')
  })
})

describe('ProposalDisplayProfileSwitcher', () => {
  it('可在方案演示页切换显示方案并触发 router.refresh() 刷新实时渲染', async () => {
    await dom.mount(<ProposalDisplayProfileSwitcher projectId="proj-1" initial="construction" />)
    const trigger = dom.q<HTMLButtonElement>('button')!
    expect(trigger.textContent).toContain('显示：施工图')
    await dom.click(trigger)

    const pop = dom.qBody('[data-slot="proposal-display-profile-popover"]')
    expect(pop).not.toBeNull()
    for (const s of ['业主展示', '技术交底', '汇报演示']) expect(pop?.textContent).toContain(s)

    const ownerOption = Array.from(pop?.querySelectorAll('input,button,[role="radio"]') ?? []).find(
      (el) =>
        el.getAttribute('aria-label')?.includes('业主展示') || el.textContent?.includes('业主展示'),
    )
    expect(ownerOption).toBeTruthy()
    await dom.click(ownerOption!)

    expect(setDisplayProfileMock).toHaveBeenCalledWith('proj-1', 'owner')
    expect(refreshMock).toHaveBeenCalledTimes(1)
    expect(trigger.textContent).toContain('显示：业主展示')
  })
})

describe('PointMapEditor 工具栏整合、显示范围修复与报价无缝跳转', () => {
  it('缩放保留在左侧工具栏，导出/导入/视图设置/显示范围收进「更多」菜单且 4 个范围全部可见', async () => {
    await mountEditor()

    const leftGroup = dom.slot<HTMLElement>('canvas-tools')
    const rightGroup = dom.slot<HTMLElement>('workflow-actions')
    expect(leftGroup).not.toBeNull()
    expect(rightGroup).not.toBeNull()
    for (const name of ['缩小', '放大']) {
      expect(dom.findButton(leftGroup, name)).not.toBeNull()
    }
    expect(rightGroup?.textContent).toContain('生成报价')

    const moreMenu = await openMoreMenu()
    for (const name of [
      '导出当前图纸 PNG（含图例）',
      '导出画板 JSON',
      '导入画板 JSON',
      '全屏画布',
    ]) {
      expect(dom.findButton(moreMenu, name)).not.toBeNull()
    }
    const viewBtn = dom.findButton(moreMenu, '视图设置')
    expect(viewBtn).not.toBeNull()
    expect(viewBtn?.getAttribute('aria-expanded')).toBe('false')

    await dom.click(viewBtn!)
    expect(viewBtn?.getAttribute('aria-expanded')).toBe('true')
    expect(moreMenu.textContent).not.toContain('显示方案（方案模板中）')

    const scopeGroup = moreMenu.querySelector('[role="radiogroup"][aria-label="显示范围"]')
    expect(scopeGroup).not.toBeNull()
    const radios = Array.from(scopeGroup?.querySelectorAll('[role="radio"]') ?? [])
    expect(radios.map((r) => r.textContent?.replace(/\d+$/, '').trim())).toEqual([
      '全部',
      '不含灯具',
      '仅开关',
      '开关+灯光',
    ])

    await dom.click(radios[2]!)
    expect(statusText()).toContain('仅开关 · 1/2 点位')
  })

  it('隐藏的 dialog/menu 不应拦截 H/V/G 快捷键，真实可见浮层打开时应拦截', async () => {
    const hiddenDialog = document.createElement('div')
    hiddenDialog.setAttribute('role', 'dialog')
    hiddenDialog.style.display = 'none'
    const hiddenMenu = document.createElement('div')
    hiddenMenu.setAttribute('role', 'menu')
    hiddenMenu.setAttribute('aria-hidden', 'true')
    document.body.append(hiddenDialog, hiddenMenu)

    let visibleDialog: HTMLDialogElement | null = null
    try {
      await mountEditor()
      const moreMenu = await openMoreMenu()
      const selectBtn = findMenuToolButton(moreMenu, '选择')
      const panBtn = findMenuToolButton(moreMenu, '平移')
      expect([pressed(selectBtn), pressed(panBtn)]).toEqual(['true', 'false'])

      await dom.keydown('h')
      expect([pressed(panBtn), pressed(selectBtn)]).toEqual(['true', 'false'])

      await dom.keydown('v')
      expect(pressed(selectBtn)).toBe('true')

      await dom.keydown('g')
      const viewBtn = dom.findButton(moreMenu, '视图设置')!
      await dom.click(viewBtn)
      expect(pressed(dom.findButton(moreMenu, '网格'))).toBe('false')
      await dom.click(viewBtn)

      visibleDialog = document.createElement('dialog')
      visibleDialog.setAttribute('open', '')
      visibleDialog.setAttribute('role', 'dialog')
      Object.defineProperty(visibleDialog, 'getBoundingClientRect', {
        configurable: true,
        value: () => new DOMRect(20, 20, 320, 200),
      })
      document.body.append(visibleDialog)

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }))
        await Promise.resolve()
      })
      expect([pressed(selectBtn), pressed(panBtn)]).toEqual(['true', 'false'])

      visibleDialog.remove()
      visibleDialog = null
      await dom.keydown('h')
      expect(pressed(panBtn)).toBe('true')
    } finally {
      hiddenDialog.remove()
      hiddenMenu.remove()
      visibleDialog?.remove()
    }
  })

  it('工具栏展示「规范复刻（2 积分）」入口，确认复刻后支持「规范底图 / 原图」0 扣费切换且保留点位', async () => {
    const fetchMock = stubRouteFetch(
      {
        '/point-map/standardize': (init) =>
          jsonResponse(makeStandardizeOkPayload(readSheetId(init))),
      },
      () => jsonResponse({ ok: true, savedAt: '2026-12-07T16:41:00.000Z', revision: 'rev-std-3' }),
    )
    await mountEditor()

    expect(latestCanvas().doc.objects.filter((o) => o.kind === 'symbol')).toHaveLength(2)
    expect(latestCanvas().view.layers.symbol).toBe(true)
    expect(latestCanvas().readOnly).toBe(false)
    expect(latestCanvas().dropType).toBeTruthy()
    expect(dom.slot('original-backdrop-banner')).toBeNull()

    const stdBtn = dom.slot('standardize-button')
    expect(stdBtn).not.toBeNull()
    expect(stdBtn?.textContent).toContain('规范复刻（2 积分）')
    expect(dom.slot('backdrop-toggle')).toBeNull()

    await dom.click(stdBtn!)
    const confirmBtn = dom.bodySlot('confirm-standardize')
    expect(confirmBtn).not.toBeNull()
    expect(confirmBtn?.textContent).toContain('确认规范复刻（扣 2 积分）')

    await dom.click(confirmBtn!)
    expect(callsEnding(fetchMock, '/point-map/standardize')).toHaveLength(1)

    const origSwitchBtn = dom.slot('backdrop-original')
    const stdSwitchBtn = dom.slot('backdrop-standardized')
    expect([pressed(stdSwitchBtn), pressed(origSwitchBtn)]).toEqual(['true', 'false'])
    expect(latestCanvas().doc.objects.filter((o) => o.kind === 'symbol')).toHaveLength(2)
    expect(latestCanvas().view.layers.symbol).toBe(true)
    expect(latestCanvas().readOnly).toBe(false)

    await dom.click(origSwitchBtn!)
    expect(pressed(origSwitchBtn)).toBe('true')
    expect(callsEnding(fetchMock, '/point-map/standardize')).toHaveLength(1)
    expect(toastMock).toHaveBeenCalledWith(toastWith('0 扣费'))

    const origCanvas = latestCanvas()
    expect(origCanvas.doc.objects.every((o) => o.kind === 'sheet')).toBe(true)
    expect(origCanvas.view.layers).toEqual({
      symbol: false,
      area: false,
      shape: false,
      sheet: true,
    })
    expect(origCanvas.readOnly).toBe(true)
    expect(origCanvas.dropType).toBeUndefined()
    expect(origCanvas.onDrop).toBeUndefined()
    expect(statusText()).toContain('2 点位')

    const origBanner = dom.slot('original-backdrop-banner')
    expect(origBanner).not.toBeNull()
    expect(origBanner?.textContent).toContain('当前为原始底图对照视图（点位已按规范图隐藏）')

    const origBannerCloseBtn = dom.slot('original-backdrop-banner-close')
    expect(origBannerCloseBtn).not.toBeNull()
    expect(origBannerCloseBtn?.getAttribute('aria-label')).toBe('关闭提示')
    await dom.click(origBannerCloseBtn!)
    expect(dom.slot('original-backdrop-banner')).toBeNull()
    expect(pressed(origSwitchBtn)).toBe('true')
    expect(latestCanvas().readOnly).toBe(true)

    await dom.click(stdSwitchBtn!)
    expect(pressed(stdSwitchBtn)).toBe('true')
    await dom.click(origSwitchBtn!)
    expect(pressed(origSwitchBtn)).toBe('true')
    expect(dom.slot('original-backdrop-banner')).not.toBeNull()

    const switchBackBtn = dom.slot('switch-back-standardized')
    expect(switchBackBtn).not.toBeNull()
    await dom.click(switchBackBtn!)

    expect(pressed(stdSwitchBtn)).toBe('true')
    expect(dom.slot('original-backdrop-banner')).toBeNull()
    const restored = latestCanvas()
    expect(restored.doc.objects.filter((o) => o.kind === 'symbol')).toHaveLength(2)
    expect(restored.view.layers.symbol).toBe(true)
    expect(restored.view.layers.area).toBe(true)
    expect(restored.readOnly).toBe(false)
    expect(restored.dropType).toBeTruthy()
    expect(restored.onDrop).toBeTypeOf('function')
  })

  it('未完成规范复刻时工具栏「智能生成点位」与 AI generate-points 均拦截并弹出复刻确认，复刻后调用真视觉接口生成且支持撤销与透明报错', async () => {
    let smartGenShouldFail = false
    const nextScene = buildPointMapScene({
      mediaId: 'std-media-1',
      imageUrl: '/api/media/file/std-floor.png',
      points: [
        ['gateway', 420, 300],
        ['ap-node', 540, 320],
        ['curtain-track', 760, 260],
      ],
    })
    const fetchMock = stubRouteFetch(
      {
        '/point-map/standardize': (init) =>
          jsonResponse(
            makeStandardizeOkPayload(readSheetId(init), {
              balanceAfter: 198,
              savedAt: '2026-12-07T12:00:00.000Z',
            }),
          ),
        '/point-map/smart-generate': () =>
          smartGenShouldFail
            ? jsonResponse(expectedRefund502('VISION_FAILED', 'smart').body, 502)
            : jsonResponse(makeSmartGenOkPayload(nextScene)),
      },
      () => jsonResponse({ ok: true, savedAt: '2026-12-07T12:00:00.000Z', revision: 'rev-save' }),
    )
    await mountEditor()

    const moreMenu = await openMoreMenu()
    const autoGenBtn = dom.bodySlot('auto-generate-button')
    expect(autoGenBtn).not.toBeNull()

    await dom.click(autoGenBtn!)
    expect(toastMock).toHaveBeenCalledWith(toastWith('请先规范复刻底图'))
    expect(dom.openSlot('confirm-standardize')).not.toBeNull()
    expect(statusText()).toContain('2 点位')

    const cancelStdBtn = Array.from(document.body.querySelectorAll('dialog[open] button')).find(
      (b) => b.textContent?.trim() === '取消',
    )
    expect(cancelStdBtn).toBeTruthy()
    await dom.click(cancelStdBtn!)
    expect(dom.openSlot('confirm-standardize')).toBeNull()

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
    expect(toastMock).toHaveBeenCalledWith(toastWith('请先规范复刻底图'))
    const confirmStdBtn = dom.openSlot('confirm-standardize')
    expect(confirmStdBtn).not.toBeNull()
    expect(pressed(findMenuToolButton(moreMenu, '选择'))).toBe('true')
    expect(latestCanvas().tool).toBe('select')

    await dom.click(confirmStdBtn!)
    expect(callsEnding(fetchMock, '/point-map/standardize')).toHaveLength(1)

    smartGenShouldFail = true
    await dom.click(autoGenBtn!)
    expect(dom.openSlot('confirm-standardize')).toBeNull()
    const confirmSmartBtn = dom.openSlot('confirm-smart-generate')
    expect(confirmSmartBtn).not.toBeNull()
    expect(confirmSmartBtn?.textContent).toContain('2 积分')
    await dom.click(confirmSmartBtn!)
    expect(dom.bodySlot('smart-gen-error')?.textContent).toContain('全额退还')
    expect(statusText()).toContain('2 点位')

    smartGenShouldFail = false
    toastMock.mockClear()
    await dom.click(confirmSmartBtn!)
    expect(callsEnding(fetchMock, '/point-map/smart-generate')).toHaveLength(2)
    expect(statusText()).toContain('3 点位')
    await dom.keydown('z', { ctrlKey: true })
    expect(statusText()).toContain('2 点位')
  })

  it('携带 action=standardize 参数打开未规范项目时自动弹出规范复刻确认', async () => {
    await mountEditor({
      initialFocus: {
        quoteId: null,
        sheet: null,
        area: null,
        point: null,
        scope: null,
        action: 'standardize',
      },
    })
    expect(dom.bodySlot('confirm-standardize')).not.toBeNull()
    expect(document.body.textContent).toContain(
      '原图会完整留存，后续智能布点会自动对照原图保留现有点位',
    )
  })

  it('智能生成点位弹窗支持双模式切换（preserve_and_supplement 默认 / preserve_only），提交对应参数并展示原图复刻统计提示 (#461)', async () => {
    const standardizedScene = buildPointMapScene({
      points: [
        ['switch-2', 120, 120],
        ['downlight', 240, 200],
      ],
      standardized: {
        origUrl: '/api/media/file/original-lighting.png',
        url: '/api/media/file/standardized-lighting.png',
      },
    })
    const postedBodies: Array<Record<string, unknown>> = []
    stubRouteFetch({
      '/point-map/smart-generate': (init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        postedBodies.push(body)
        const mode =
          body.annotationMode === 'preserve_only' ? 'preserve_only' : 'preserve_and_supplement'
        const total = mode === 'preserve_only' ? 24 : 30
        return jsonResponse(
          makeSmartGenOkPayload(standardizedScene, {
            balanceAfter: 18,
            addedPoints: total,
            addedAreas: 0,
            roomsCount: 5,
            preservedExistingAreas: true,
            annotationSummary: {
              hasExistingAnnotations: true,
              drawingType: 'lighting_plan',
              mode,
              preservedCount: 24,
              supplementedCount: total - 24,
              totalCount: total,
            },
            revision: 'rev-dual-1',
            savedAt: '2026-12-11T22:30:00.000Z',
          }),
        )
      },
    })

    await mountEditor({
      projectId: 'proj-dual',
      projectName: '一层灯光图',
      initialScene: standardizedScene,
    })
    const autoGenBtn = dom.slot('auto-generate-button')
    expect(autoGenBtn).not.toBeNull()
    await dom.click(autoGenBtn!)

    const modeGroup = dom.openSlot<HTMLElement>('annotation-mode-group')
    expect(modeGroup).not.toBeNull()
    const optSupplement = modeGroup!.querySelector<HTMLButtonElement>(
      '[data-annotation-mode="preserve_and_supplement"]',
    )
    const optPreserveOnly = modeGroup!.querySelector<HTMLButtonElement>(
      '[data-annotation-mode="preserve_only"]',
    )
    expect(optSupplement?.getAttribute('aria-checked')).toBe('true')
    expect(optPreserveOnly?.getAttribute('aria-checked')).toBe('false')
    expect(optSupplement?.textContent).toContain('保留原图点位 + 智能补全缺失设备（推荐）')
    expect(optPreserveOnly?.textContent).toContain('仅还原原图点位（不额外新增设备）')

    await dom.click(optPreserveOnly!)
    expect(optPreserveOnly?.getAttribute('aria-checked')).toBe('true')
    const confirmBtn = dom.openSlot('confirm-smart-generate')
    expect(confirmBtn).not.toBeNull()
    await dom.click(confirmBtn!)

    expect(postedBodies).toHaveLength(1)
    expect(postedBodies[0]?.annotationMode).toBe('preserve_only')
    const lastToastArg = toastMock.mock.calls.at(-1)?.[0] as { body?: unknown } | undefined
    expect(JSON.stringify(lastToastArg?.body ?? '')).toContain('检测到原图自带 24 个点位已忠实复刻')
  })

  it('规范复刻与 AI 智能布点加载态均展示实时读秒计时与 3 段步骤安抚 (#492)', async () => {
    vi.useFakeTimers()
    const stdReq = deferred<Response>()
    const smartReq = deferred<Response>()
    let standardizedSheetId = 'sheet-1'
    stubRouteFetch({
      '/point-map/standardize': (init) => {
        standardizedSheetId = readSheetId(init)
        return stdReq.promise
      },
      '/point-map/smart-generate': () => smartReq.promise,
    })

    const stepState = (el: Element, idx: number) =>
      el
        .querySelector(`[data-slot="ai-task-steps"] > li[data-step-index="${idx}"]`)
        ?.getAttribute('data-step-state')
    const clickRaw = (el: HTMLElement) =>
      act(async () => {
        el.click()
        await Promise.resolve()
      })
    const advance = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms)
      })

    await mountEditor({ projectId: 'proj-progress', projectName: '大平层进度测试' })

    await dom.click(dom.slot('standardize-button')!)
    const openDialog = dom.qBody('dialog[open]')!
    expect(openDialog.textContent).toContain('约 60–120 秒')
    expect(openDialog.textContent).not.toContain('约 20 秒')
    expect(dom.openSlot('standardize-steps-preview')?.textContent).toContain(
      '识别墙体门窗 → 重绘矢量底图 → 校对空间标注',
    )
    await clickRaw(dom.openSlot('confirm-standardize')!)

    const stdStatus = dom.bodySlot<HTMLElement>('standardize-status')!
    expect(stdStatus).not.toBeNull()
    for (const s of '已耗时 0 秒|约 60–120 秒|识别墙体门窗 → 重绘矢量底图 → 校对空间标注|1/3|2/3|3/3'.split(
      '|',
    )) {
      expect(stdStatus.textContent).toContain(s)
    }
    advance(15_000)
    expect(stdStatus.textContent).toContain('已耗时 15 秒')
    expect(stepState(stdStatus, 1)).toBe('active')

    await act(async () => {
      stdReq.resolve(
        jsonResponse(
          makeStandardizeOkPayload(standardizedSheetId, {
            mediaId: 'm-std',
            url: '/api/media/file/std.png',
            standardizedImageUrl: '/api/media/file/std.png',
            standardizedMediaId: 'm-std',
            revision: 'rev-std',
          }),
        ),
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    await dom.click(dom.slot('auto-generate-button')!)
    await clickRaw(dom.openSlot('confirm-smart-generate')!)

    const smartStatus = dom.bodySlot<HTMLElement>('smart-gen-status')!
    expect(smartStatus).not.toBeNull()
    for (const s of ['已耗时 0 秒', '1/3', '2/3', '3/3'])
      expect(smartStatus.textContent).toContain(s)

    advance(60_000)
    expect(smartStatus.textContent).toContain('已耗时 1 分 00 秒')
    expect(stepState(smartStatus, 2)).toBe('active')

    await act(async () => {
      smartReq.resolve(jsonResponse({ ok: false, error: 'done' }, 500))
      await Promise.resolve()
    })
  })

  it('PointMapCanvasPane：切换图纸重置原始底图提示条关闭态，规范复刻提示条也支持右上角关闭按钮', async () => {
    const setStandardizeBannerSheet = vi.fn()
    const baseProps = makeCanvasPaneProps({ setStandardizeBannerSheet })

    await dom.mount(<PointMapCanvasPane {...baseProps} />)
    const closeOrig = dom.slot('original-backdrop-banner-close')
    expect(closeOrig).not.toBeNull()
    await dom.click(closeOrig!)
    expect(dom.slot('original-backdrop-banner')).toBeNull()

    await dom.mount(<PointMapCanvasPane {...baseProps} activeSheetId="sheet-2" />)
    expect(dom.slot('original-backdrop-banner')).not.toBeNull()

    const activeSheet = makeSheetObj({
      id: 'el-s2',
      sheetId: 'sheet-2',
      name: '二层平面',
      fileId: 'f2',
      mediaId: 'm2',
      mmPerUnit: null,
      scaleSource: null,
    })
    await dom.mount(
      <PointMapCanvasPane
        {...baseProps}
        isOriginalReferenceView={false}
        activeSheetId="sheet-2"
        activeSheet={activeSheet}
        standardizeBannerSheet={{ sheetId: 'sheet-2', name: '二层平面' }}
      />,
    )
    const closeStd = dom.slot('standardize-banner-close')
    expect(closeStd).not.toBeNull()
    expect(closeStd?.getAttribute('aria-label')).toBe('关闭提示')
    await dom.click(closeStd!)
    expect(setStandardizeBannerSheet).toHaveBeenCalledWith(null)
  })

  it('Issue #691 P3: 规范复刻弹窗在正常态与报错态均仅渲染 1 个「跳过规范复刻，直接基于原图继续」按钮', async () => {
    const onSkip = vi.fn()
    const baseDialogProps = makeDialogsProps({ onSkipStandardizeToAutoGen: onSkip })
    const countSkipButtons = () =>
      [...document.querySelectorAll('button')].filter((b) =>
        b.textContent?.includes('跳过规范复刻，直接基于原图继续'),
      )

    await dom.mount(<PointMapDialogs {...baseDialogProps} />)
    expect(countSkipButtons()).toHaveLength(1)
    expect(dom.bodySlot('footer-skip-standardize')).not.toBeNull()
    expect(dom.bodySlot('skip-standardize-fallback')).toBeNull()

    await dom.mount(
      <PointMapDialogs
        {...baseDialogProps}
        standardizeError="规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）"
      />,
    )
    const errorSkipBtns = countSkipButtons()
    expect(errorSkipBtns).toHaveLength(1)
    expect(dom.bodySlot('skip-standardize-fallback')).not.toBeNull()
    expect(dom.bodySlot('footer-skip-standardize')).toBeNull()
    await dom.click(errorSkipBtns[0]!)
    expect(onSkip).toHaveBeenCalledTimes(1)
  })
})
