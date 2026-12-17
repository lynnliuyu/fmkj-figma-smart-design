// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WorkspaceChromeProvider, useWorkspaceChrome } from '@/components/workspace-chrome'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import {
  bodySlot,
  createDomHarness,
  expectSlots,
  expectText,
  jsonResponse,
  makeSampleTwinShellPayload,
  makeSheetPreview,
  makeTwin3dWorkspaceProps,
} from '@/test-utils/commerce-fixtures'

const pushMock = vi.fn()
const refreshMock = vi.fn()
const toastMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock, replace: vi.fn() }),
}))
vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))
vi.mock('@astryxdesign/core/Toast', () => ({ useToast: () => toastMock }))

const highlightPointsMock = vi.fn()
const setViewModeMock = vi.fn()
const setThemeMock = vi.fn()
const setSmartPanelOpenMock = vi.fn()
const controlFirstPersonTourMock = vi.fn()
const requestSnapshotMock = vi.fn()
let lastOnPointSelected: ((msg: { pointId?: string | null }) => void) | undefined
let lastOnReady: (() => void) | undefined
let lastOnSmartPanelStateChange: ((open: boolean) => void) | undefined
let lastOnFirstPersonTourStateChange:
  | ((msg: { active: boolean; roomName?: string | null }) => void)
  | undefined
let lastOnViewModeChanged: ((viewMode: '2d' | '3d') => void) | undefined
let lastHostProps: Record<string, unknown> | undefined

vi.mock('@/components/twin-3d/Twin3dIframeHost', () => ({
  Twin3dIframeHost: React.forwardRef(function MockTwin3dIframeHost(
    props: {
      payload: { projectName?: string } | null
      hud?: string
      initialTheme?: string
      intro?: boolean
      onReady?: () => void
      onPointSelected?: (msg: { pointId?: string | null }) => void
      onSmartPanelStateChange?: (open: boolean) => void
      onFirstPersonTourStateChange?: (msg: { active: boolean; roomName?: string | null }) => void
      onViewModeChanged?: (viewMode: '2d' | '3d') => void
    },
    ref,
  ) {
    lastHostProps = props as Record<string, unknown>
    lastOnReady = props.onReady
    lastOnPointSelected = props.onPointSelected
    lastOnSmartPanelStateChange = props.onSmartPanelStateChange
    lastOnFirstPersonTourStateChange = props.onFirstPersonTourStateChange
    lastOnViewModeChanged = props.onViewModeChanged
    const onReadyRef = React.useRef(props.onReady)
    onReadyRef.current = props.onReady
    React.useImperativeHandle(ref, () => ({
      highlightPoints: highlightPointsMock,
      setViewMode: setViewModeMock,
      setTheme: setThemeMock,
      setSmartPanelOpen: setSmartPanelOpenMock,
      controlFirstPersonTour: controlFirstPersonTourMock,
      setWifiCoverage: vi.fn(),
      requestSnapshot: requestSnapshotMock,
      isReady: () => true,
    }))
    React.useEffect(() => {
      onReadyRef.current?.()
    }, [])
    return (
      <div
        data-slot="twin3d-iframe-host"
        data-hud={props.hud ?? 'default'}
        data-initial-theme={props.initialTheme ?? ''}
        data-ready="true"
      >
        {props.payload?.projectName ?? '3D Viewport'}
      </div>
    )
  }),
}))

import { Twin3dWorkspace, type FloorplanPreviewSummary } from './twin-3d-workspace'

const SAMPLE_SHELL = makeSampleTwinShellPayload()
const dom = createDomHarness()
const RAW_PREVIEW: Partial<FloorplanPreviewSummary> = {
  isStandardized: false,
  sheetId: 'sh-raw',
  sheetName: '原始户型图',
  imageUrl: '/api/media/file/raw-160.jpg',
  areaCount: 0,
  pointCount: 0,
  areaNames: [],
}
const STD_PREVIEW: Partial<FloorplanPreviewSummary> = {
  sheetName: '标准底图',
  imageUrl: '/api/media/file/std.png',
  areaCount: 1,
  pointCount: 1,
  areaNames: ['客厅'],
}

const twinPoint = (
  id: string,
  code: string,
  deviceType: string,
  productName: string,
  brandName: string,
  unitPrice: number,
  over: Record<string, unknown> = {},
) => ({ id, code, deviceType, productName, brandName, unitPrice, areaId: 'a1', ...over })

const expectDialogSlots = (present: readonly string[] = [], absent: readonly string[] = []) =>
  expectSlots(document.body, present, absent, 'dialog[open] ')

const genOkRes = (balanceAfter = 170) =>
  jsonResponse({ ok: true, charged: 30, balanceAfter, project: SAMPLE_SHELL })

const stubFetch = (fn = vi.fn()) => {
  vi.stubGlobal('fetch', fn)
  return fn
}

const renderWorkspace = (
  over: Partial<React.ComponentProps<typeof Twin3dWorkspace>> = {},
  previewOver?: Partial<FloorplanPreviewSummary>,
) =>
  dom.renderSync(
    <Twin3dWorkspace
      {...makeTwin3dWorkspaceProps({
        ...over,
        ...(previewOver ? { sheetPreview: makeSheetPreview(previewOver) } : {}),
      })}
    />,
  )

beforeEach(() => {
  dom.mount()
  toastMock.mockReset()
  refreshMock.mockReset()
  highlightPointsMock.mockReset()
  setViewModeMock.mockReset()
  setThemeMock.mockReset()
  setSmartPanelOpenMock.mockReset()
  controlFirstPersonTourMock.mockReset()
  requestSnapshotMock.mockReset()
  lastHostProps = undefined
})

afterEach(() => {
  dom.unmountSync()
  vi.unstubAllGlobals()
})

describe('Twin3dWorkspace 交互与 30 积分规则', () => {
  it('twin3d == null 时绝不自动生成或扣费，且真实项目移除示范白模壳入口', () => {
    const fetchMock = stubFetch()
    renderWorkspace(
      {},
      {
        ...RAW_PREVIEW,
        hasSheet: false,
        isStandardized: undefined,
        sheetId: undefined,
        sheetName: null,
        imageUrl: null,
      },
    )

    expect(fetchMock).not.toHaveBeenCalled()
    expectText(document.body.textContent, ['请先在 2D 点位图上传户型图'], ['载入示范白模壳'])
    const genBtn = dom.slot<HTMLButtonElement>('twin3d-generate-button')
    expect(genBtn).not.toBeNull()
    expect(genBtn?.disabled || genBtn?.getAttribute('aria-disabled') === 'true').toBe(true)
  })

  it('有真实户型图时展示预览并经确认弹窗扣 30 积分生成，生成后切换 2D/3D 0 扣费', async () => {
    const fetchMock = stubFetch(vi.fn(async () => genOkRes()))
    renderWorkspace()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(dom.q('img[src="/demo-plans/gy-1f-light.png"]')).not.toBeNull()
    expectText(dom.container.textContent, ['3D 空间仅用于呈现户型立体结构'], ['Projects.twin3d'])

    dom.clickSlot('twin3d-generate-button')
    expectText(document.body.textContent, ['30 积分', '失败自动全额退还', '0 扣费'])
    expect(fetchMock).not.toHaveBeenCalled()

    await dom.clickAsync(bodySlot<HTMLButtonElement>('twin3d-confirm-generate'), 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/projects/proj-1/twin-3d/generate',
      expect.objectContaining({ method: 'POST' }),
    )
    expectSlots(
      dom.container,
      ['twin3d-fullscreen-shell', 'twin3d-iframe-host'],
      ['twin3d-view-2d', 'twin3d-host-wifi-toggle', 'twin3d-points-drawer'],
    )
    expect(dom.slot('twin3d-back-point-map')?.getAttribute('href')).toBe(
      '/projects/proj-1/point-map',
    )
    expect(dom.slot('twin3d-iframe-host')?.getAttribute('data-hud')).toBe('frameless')
    expect(dom.slot('twin3d-tools-menu')).toBeNull()

    dom.clickSlot('twin3d-tools-menu-trigger')
    expect(dom.slotText('twin3d-regenerate-button')).toContain('重新生成 3D')
    dom.clickSlot('twin3d-points-drawer-toggle')
    expect(dom.slot('twin3d-points-drawer')).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('生成进行中在确认弹窗展示清晰等待文案与可见按钮文字，不再空白转圈', async () => {
    let resolveRes!: (value: Response) => void
    stubFetch(
      vi.fn(
        () =>
          new Promise<Response>((r) => {
            resolveRes = r
          }),
      ),
    )
    renderWorkspace({ projectId: 'proj-loading' }, { areaNames: ['客厅'] })

    dom.clickSlot('twin3d-generate-button')
    const confirmBtn = bodySlot<HTMLButtonElement>('twin3d-confirm-generate')!
    dom.click(confirmBtn)
    expect(bodySlot('twin3d-generating-status')?.textContent).toContain(
      '正在识别户型并生成 3D，通常需要 1–2 分钟，请勿关闭页面',
    )
    expect(confirmBtn.textContent).toContain('正在生成 3D…')

    await act(async () => {
      resolveRes(genOkRes())
      await Promise.resolve()
    })
    expect(dom.slot('twin3d-iframe-host')).not.toBeNull()
  })

  it('全屏态同步打开工作区沉浸标记并支持点位浮层联动，空态与卸载自动恢复', () => {
    const fetchMock = stubFetch()
    const Probe = ({ payload }: { payload: EeveeProjectTwinPayload | null }) => {
      const { immersiveFullscreen } = useWorkspaceChrome()
      return (
        <div data-immersive={immersiveFullscreen ? 'true' : 'false'}>
          <Twin3dWorkspace
            {...makeTwin3dWorkspaceProps({
              projectId: 'proj-fs',
              projectName: '海珀外滩',
              initialPayload: payload,
              sheetPreview: makeSheetPreview({
                ...STD_PREVIEW,
                isStandardized: undefined,
                sheetId: undefined,
                sheetName: '平面图',
                imageUrl: '/demo-plans/gy-1f-light.png',
              }),
            })}
          />
        </div>
      )
    }

    dom.renderSync(
      <WorkspaceChromeProvider>
        <Probe
          payload={{
            ...SAMPLE_SHELL,
            projectId: 'proj-fs',
            points: [twinPoint('pt-1', 'K1', 'switch-2', 'Aqara H1 开关', 'Aqara', 199)],
          }}
        />
      </WorkspaceChromeProvider>,
    )

    expect(dom.q('[data-immersive="true"]')).not.toBeNull()
    expect(dom.slot('twin3d-points-drawer')).toBeNull()
    dom.clickSlot('twin3d-tools-menu-trigger')
    expect(dom.slotText('twin3d-points-drawer-toggle')).toContain('点位清单(1)')

    dom.clickSlot('twin3d-points-drawer-toggle')
    const drawer = dom.slot('twin3d-points-drawer')!
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('true')
    expect(drawer.getAttribute('data-theme-surface')).toBe('obsidian-glass')
    expect(drawer.className).toContain('bg-neutral-950/82')
    expect(drawer.className).not.toContain('bg-card/95')

    dom.click(drawer.querySelector<HTMLButtonElement>('button[data-point-id="pt-1"]'))
    expect(highlightPointsMock).toHaveBeenCalledWith(['pt-1'], true)
    expect(
      drawer.querySelector('[data-slot="twin3d-selected-product-card"]')?.textContent,
    ).toContain('Aqara H1 开关')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('未规范复刻底图拦截 3D 生成入口（0 扣 30 积分），支持就地一键规范复刻（2 积分）后立即放行，存量 twin3d 正常查看但重生成仍需规范复刻', async () => {
    const fetchMock = stubFetch(
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/point-map/standardize')) {
          return jsonResponse({
            ok: true,
            charged: 2,
            balanceAfter: 198,
            sheetId: 'sh-raw',
            standardizedImageUrl: '/api/media/file/std-plan.png',
          })
        }
        if (url.endsWith('/twin-3d/generate')) return genOkRes(168)
        throw new Error(`Unexpected fetch: ${url}`)
      }),
    )

    renderWorkspace(
      { projectId: 'proj-unstd', projectName: '未复刻新项目' },
      {
        ...RAW_PREVIEW,
        imageUrl: '/api/media/file/raw-plan.png',
        areaCount: 3,
        pointCount: 4,
        areaNames: ['客厅'],
      },
    )

    expectSlots(dom.container, ['twin3d-standardize-required-banner', 'twin3d-standardize-button'])
    const gotoLink = dom.slot<HTMLAnchorElement>('twin3d-goto-point-map')!
    expect(gotoLink.textContent).toContain('去点位图完成规范复刻（2 积分）→')
    expect(gotoLink.getAttribute('href')).toBe('/projects/proj-unstd/point-map?action=standardize')

    const genBtn = dom.slot<HTMLButtonElement>('twin3d-generate-button')!
    expect(genBtn.disabled).toBe(true)
    dom.click(genBtn)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(bodySlot('twin3d-confirm-generate', true)).toBeNull()

    dom.clickSlot('twin3d-standardize-button')
    const confirmStdBtn = bodySlot<HTMLButtonElement>('twin3d-confirm-standardize', true)
    expect(confirmStdBtn).not.toBeNull()
    await dom.clickAsync(confirmStdBtn)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/point-map/standardize')
    expect(dom.container.textContent).toContain('余额 198 积分')
    expect(dom.q('img[src="/api/media/file/std-plan.png"]')).not.toBeNull()
    expect(dom.slot('twin3d-standardize-required-banner')).toBeNull()

    dom.clickSlot('twin3d-generate-button')
    const confirmGenBtn = bodySlot<HTMLButtonElement>('twin3d-confirm-generate', true)
    expect(confirmGenBtn).not.toBeNull()
    await dom.clickAsync(confirmGenBtn)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/twin-3d/generate')
    expect(dom.slot('twin3d-fullscreen-shell')).not.toBeNull()
  })

  it('存量已有 twin3d 的项目（未规范复刻）仍可正常查看/交互，仅在触发重新生成 3D 时拦截引导复刻', () => {
    const fetchMock = stubFetch()
    renderWorkspace(
      { projectId: 'proj-legacy', projectName: '存量 3D 项目', initialPayload: SAMPLE_SHELL },
      {
        ...RAW_PREVIEW,
        sheetId: 'sh-legacy',
        sheetName: '旧项目原图',
        imageUrl: '/api/media/file/legacy.png',
      },
    )

    expect(dom.slot('twin3d-fullscreen-shell')).not.toBeNull()
    dom.clickSlot('twin3d-tools-menu-trigger')
    dom.clickSlot('twin3d-regenerate-button')
    expect(fetchMock).not.toHaveBeenCalled()
    expectDialogSlots(['twin3d-confirm-standardize'], ['twin3d-confirm-generate'])
  })

  it('3D 生成与规范复刻弹窗遇到 401 时在红字下方提供「去重新登录」按钮并携带安全相对路径 (#472)', async () => {
    const fetchMock = stubFetch()
    window.history.replaceState({}, '', '/projects/proj-401/twin-3d')
    const res401 = () => jsonResponse({ ok: false, error: '登录已过期，请重新登录' }, 401)
    const expect401Relogin = (errSlot: string) => {
      const box = bodySlot(errSlot, true)!
      expect(box.textContent).toContain('登录已过期')
      const link = box.querySelector<HTMLAnchorElement>('[data-slot="auth-relogin-button"]')!
      expect(link.textContent).toContain('去重新登录')
      expect(link.getAttribute('href')).toBe('/login?from=%2Fprojects%2Fproj-401%2Ftwin-3d')
    }

    fetchMock.mockResolvedValueOnce(res401())
    renderWorkspace(
      { projectId: 'proj-401', projectName: '401 重登测试项目' },
      {
        ...STD_PREVIEW,
        sheetId: 'sh-401',
        areaCount: 3,
        pointCount: 8,
        areaNames: ['客厅', '主卧'],
      },
    )
    dom.clickSlot('twin3d-generate-button')
    const confirmBtn = bodySlot<HTMLButtonElement>('twin3d-confirm-generate', true)!
    await dom.clickAsync(confirmBtn, 1)
    expect401Relogin('twin3d-generate-error')

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: false, error: '上游服务暂不可用' }, 502))
    await dom.clickAsync(confirmBtn, 1)
    const errBox502 = bodySlot('twin3d-generate-error', true)!
    expect(errBox502.textContent).toContain('上游服务暂不可用')
    expect(errBox502.querySelector('[data-slot="auth-relogin-button"]')).toBeNull()

    dom.remount()
    fetchMock.mockResolvedValueOnce(res401())
    renderWorkspace(
      { projectId: 'proj-401', projectName: '401 复刻重登测试项目' },
      {
        ...RAW_PREVIEW,
        sheetId: 'sh-401-raw',
        sheetName: '未复刻底图',
        imageUrl: '/api/media/file/raw.png',
      },
    )
    dom.clickSlot('twin3d-standardize-button')
    await dom.clickAsync(bodySlot<HTMLButtonElement>('twin3d-confirm-standardize', true), 1)
    expect401Relogin('twin3d-standardize-error')
  })

  it('在 3D 画布中直接点击设备（onPointSelected）时自动唤起黑曜石点位抽屉，且点击关闭按钮可正常关闭', () => {
    lastOnPointSelected = undefined
    renderWorkspace(
      {
        projectId: 'proj-click',
        projectName: '西班牙泳池别墅',
        initialPayload: {
          ...SAMPLE_SHELL,
          points: [
            twinPoint('pt-lock', 'D1', 'smart-lock', '鹿客 R1 智能门锁', '鹿客', 2199, {
              productModel: 'LOOCK-R1',
              quoteQty: 1,
              quoteId: 'q-1',
            }),
          ],
        },
      },
      STD_PREVIEW,
    )

    expect(dom.slot('twin3d-points-drawer')).toBeNull()
    act(() => lastOnPointSelected?.({ pointId: 'pt-lock' }))
    expect(dom.slot('twin3d-points-drawer')?.getAttribute('data-theme-surface')).toBe(
      'obsidian-glass',
    )
    expect(dom.slotText('twin3d-selected-product-card')).toContain('鹿客 · 鹿客 R1 智能门锁')

    const closeBtn = dom.slot<HTMLButtonElement>('twin3d-points-drawer-close')
    expect(closeBtn).not.toBeNull()
    dom.click(closeBtn)
    expect(dom.slot('twin3d-points-drawer')).toBeNull()
  })

  it('3D 点位抽屉列表每行统一展示「方案共 N 件」而非易误导的「×N」(#492)', () => {
    renderWorkspace(
      {
        projectId: 'proj-qty',
        projectName: '万科朗拾',
        initialPayload: {
          ...SAMPLE_SHELL,
          areas: [
            {
              id: 'a-guest',
              name: '次卧',
              areaType: 'bedroom',
              x: 0,
              y: 0,
              width: 320,
              height: 300,
            },
          ],
          points: [
            twinPoint('pt-downlight', 'L1', 'downlight', '苏米深防眩智能筒灯', '苏米', 129, {
              areaId: 'a-guest',
              productModel: 'SM-DL01',
              quoteQty: 33,
              quoteId: 'q-33',
            }),
          ],
        },
      },
      { ...STD_PREVIEW, sheetId: 'sh-qty', areaNames: ['次卧'] },
    )

    dom.clickSlot('twin3d-tools-menu-trigger')
    dom.clickSlot('twin3d-points-drawer-toggle')
    const rowBtn = dom.q<HTMLButtonElement>('[data-point-id="pt-downlight"]')!
    expectText(rowBtn.textContent, ['次卧 · SM-DL01 · 方案共 33 件'], ['×33'])
    dom.click(rowBtn)
    expectText(dom.slotText('twin3d-selected-product-card'), ['次卧 · 方案共 33 件'], ['×33'])
  })

  it('生成 3D 与就地规范复刻加载态均展示实时读秒计时与 3 段步骤安抚 (#492)', () => {
    vi.useFakeTimers()
    try {
      stubFetch(vi.fn(() => new Promise<Response>(() => {})))
      renderWorkspace(
        { projectId: 'proj-progress', projectName: '汤臣一品 500㎡' },
        {
          ...STD_PREVIEW,
          sheetId: 'sh-p',
          sheetName: '大平层标准底图',
          areaCount: 8,
          pointCount: 42,
          areaNames: ['客厅', '主卧'],
        },
      )

      dom.clickSlot('twin3d-generate-button')
      dom.click(bodySlot<HTMLButtonElement>('twin3d-confirm-generate'))

      const status = bodySlot('twin3d-generating-status')!
      expectText(status.textContent, [
        '已耗时 0 秒',
        '1/3 识图解析墙体与空间',
        '2/3 匹配精模与点位',
        '3/3 写入交互场景',
      ])
      act(() => vi.advanceTimersByTime(25_000))
      expect(status.textContent).toContain('已耗时 25 秒')
      expect(
        status
          .querySelector('[data-slot="ai-task-steps"] > li[data-step-index="1"]')
          ?.getAttribute('data-step-state'),
      ).toBe('active')
    } finally {
      vi.useRealTimers()
    }
  })

  it('Issue #681 P0-2：未规范复刻时可点击「跳过规范复刻，直接基于原图继续（30 积分）」并以 allowOriginalFallback=true 生成 3D', async () => {
    const fetchMock = stubFetch(vi.fn().mockResolvedValueOnce(genOkRes()))
    renderWorkspace({ projectId: 'proj-fb-3d', projectName: '原图兜底 3D 测试' }, RAW_PREVIEW)

    const fallbackBtn = dom.slot<HTMLButtonElement>('twin3d-skip-standardize-fallback')
    expect(fallbackBtn?.textContent).toContain('跳过规范复刻')
    dom.click(fallbackBtn)

    const openDialog = document.body.querySelector('dialog[open]')!
    expect(
      openDialog.querySelectorAll('[data-slot="twin3d-original-fallback-notice"]'),
    ).toHaveLength(1)
    expectText(openDialog.textContent, ['（基于原图直建）'], ['（已规范复刻）'])

    await dom.clickAsync(bodySlot<HTMLButtonElement>('twin3d-confirm-generate', true))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toContain('/api/projects/proj-fb-3d/twin-3d/generate')
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      sheetId: 'sh-raw',
      allowOriginalFallback: true,
    })
    expect(dom.slot('twin3d-fullscreen-shell')).not.toBeNull()
  })

  it('Issue #691 P3：3D 规范复刻弹窗在正常态与报错态均仅渲染 1 个「跳过规范复刻，直接基于原图继续」按钮', async () => {
    stubFetch(
      vi.fn().mockResolvedValueOnce(
        jsonResponse(
          {
            ok: false,
            error: '规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
          },
          502,
        ),
      ),
    )
    renderWorkspace(
      { projectId: 'proj-std-dedup', projectName: '3D 复刻弹窗去重测试' },
      RAW_PREVIEW,
    )

    const openStdBtn = dom.slot<HTMLButtonElement>('twin3d-standardize-button')
    expect(openStdBtn).not.toBeNull()
    dom.click(openStdBtn)

    const countSkipButtons = () =>
      [...document.body.querySelectorAll('dialog[open] button')].filter((b) =>
        b.textContent?.includes('跳过规范复刻，直接基于原图继续'),
      )

    expect(countSkipButtons()).toHaveLength(1)
    expectDialogSlots(
      ['twin3d-modal-footer-skip-standardize'],
      ['twin3d-modal-skip-standardize-fallback'],
    )

    await dom.clickAsync(bodySlot<HTMLButtonElement>('twin3d-confirm-standardize', true))
    expect(countSkipButtons()).toHaveLength(1)
    expectDialogSlots(
      ['twin3d-modal-skip-standardize-fallback'],
      ['twin3d-modal-footer-skip-standardize'],
    )
  })

  it('Issue #748：工作台全屏 3D 统一为官网同款极简无框 UI（日照/天气/3D-2D/漫游隐让/全屋智控双向隐让/更多菜单全功能保真）', async () => {
    renderWorkspace(
      {
        projectId: 'proj-748',
        projectName: '极简无框测试项目',
        initialPayload: {
          ...SAMPLE_SHELL,
          projectId: 'proj-748',
          points: [twinPoint('pt-1', 'K1', 'switch-2', 'Aqara H1 开关', 'Aqara', 199)],
        },
      },
      STD_PREVIEW,
    )

    // 1. iframe 必须走 hud=frameless + initialTheme=night + intro=false，彻底告别旧 HudOverlay 和底部自动化栏
    expect(lastHostProps?.hud).toBe('frameless')
    expect(lastHostProps?.initialTheme).toBe('night')
    expect(lastHostProps?.intro).toBe(false)
    expect(dom.slot('twin3d-frameless-topbar')).not.toBeNull()
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('false')

    // 2. 顶部居中：日照时间浮层 + 天气循环 + 3D/2D 切换
    const timeBtn = dom.q<HTMLButtonElement>('[data-picker="time"] button')!
    expect(timeBtn.textContent).toContain('时间')
    dom.click(timeBtn)
    expect(dom.q('[data-slot="solar-time-popover"]')).not.toBeNull()
    const middayOpt = [...dom.container.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent?.includes('日间'),
    )!
    dom.click(middayOpt)
    expect(setThemeMock).toHaveBeenCalledWith(
      'sunny',
      expect.objectContaining({ solarHour: 11.2, weather: 'clear', translucentMode: true }),
    )
    expect(dom.q('.t3d-stage')?.getAttribute('data-dark-stage')).toBe('false')

    const weatherBtn = dom.q<HTMLButtonElement>('[data-action="cycle-weather"]')!
    dom.click(weatherBtn)
    expect(weatherBtn.getAttribute('data-weather')).toBe('cloudy')
    expect(setThemeMock).toHaveBeenCalledWith(
      'sunny',
      expect.objectContaining({ weather: 'cloudy', translucentMode: true }),
    )

    // 3. 右侧「全屋 智控」展开后右侧入口自动隐让；双向同步收起后恢复显示
    const smartBtn = dom.q<HTMLButtonElement>('[data-action="smart-control-toggle"]')!
    dom.click(smartBtn)
    expect(setSmartPanelOpenMock).toHaveBeenCalledWith(true)
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('true')
    act(() => lastOnSmartPanelStateChange?.(false))
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('false')

    // 4. 2D 视图自动隐藏「全屋 智控」入口，切回 3D 恢复
    dom.click(dom.q<HTMLButtonElement>('[data-view-mode-btn="2d"]'))
    expect(setViewModeMock).toHaveBeenCalledWith('2d', true)
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('true')
    act(() => lastOnViewModeChanged?.('3d'))
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('false')

    // 5. 第一人称漫游自动隐让顶栏与右侧入口，退出漫游后恢复
    dom.click(dom.q<HTMLButtonElement>('[data-action="first-person-tour-toggle"]'))
    expect(controlFirstPersonTourMock).toHaveBeenCalledWith('start')
    expect(dom.q('.t3d-stage')?.getAttribute('data-first-person-tour')).toBe('true')
    expect(dom.slot('twin3d-frameless-topbar')?.getAttribute('aria-hidden')).toBe('true')
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('true')
    act(() => lastOnFirstPersonTourStateChange?.({ active: false }))
    expect(dom.q('.t3d-stage')?.getAttribute('data-first-person-tour')).toBe('false')
    expect(dom.slot('twin3d-frameless-topbar')?.getAttribute('aria-hidden')).toBeNull()
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('false')

    // 6. 右上角「更多」收纳全部 4 项工作台专属能力（点位清单 / 保存封面快照 / 重新生成 3D / 去分享）
    dom.clickSlot('twin3d-tools-menu-trigger')
    expectSlots(dom.container, [
      'twin3d-tools-menu',
      'twin3d-points-drawer-toggle',
      'twin3d-capture-snapshot',
      'twin3d-regenerate-button',
      'twin3d-share-link',
    ])
    expect(dom.slot('twin3d-share-link')?.getAttribute('href')).toBe('/projects/proj-748/share')
    await dom.clickAsync(dom.slot('twin3d-capture-snapshot'), 2)
    expect(requestSnapshotMock).toHaveBeenCalledTimes(1)
  })

  it('Issue #748 r2 回归（🔴-1）：点位抽屉打开时「更多」菜单层级高于 z-50 抽屉，2K 快照条定位右下角不遮挡顶栏与全屋智控', async () => {
    const cssText = readFileSync(
      path.resolve(process.cwd(), 'src/components/twin-3d/twin3d-frameless.css'),
      'utf8',
    )
    expect(cssText).toMatch(
      /\.t3d-stage:is\(\[data-time-open='true'\],\s*\[data-tools-open='true'\]\)\s*\.t3d-topbar\s*\{[^}]*z-index:\s*60;/,
    )
    expect(cssText).toContain(':where(.t3d-topbar, .t3d-right-rail) :where(button, a)')

    requestSnapshotMock.mockResolvedValueOnce({
      ok: true,
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    })
    stubFetch(
      vi.fn(async () =>
        jsonResponse({
          ok: true,
          mediaId: 'm-snap-1',
          url: '/api/media/file/snap-2k.png',
          width: 2048,
          height: 1152,
        }),
      ),
    )

    renderWorkspace(
      {
        projectId: 'proj-748-z',
        projectName: '层级避让回归测试',
        initialPayload: {
          ...SAMPLE_SHELL,
          projectId: 'proj-748-z',
          points: [twinPoint('pt-1', 'K1', 'switch-2', 'Aqara H1 开关', 'Aqara', 199)],
        },
      },
      STD_PREVIEW,
    )

    // 1. 先打开点位清单抽屉（z-50），再打开右上角「更多」菜单：舞台标记 data-tools-open="true" 将顶栏提至 z-60
    dom.clickSlot('twin3d-tools-menu-trigger')
    dom.clickSlot('twin3d-points-drawer-toggle')
    expect(dom.slot('twin3d-points-drawer')).not.toBeNull()
    dom.clickSlot('twin3d-tools-menu-trigger')
    expect(dom.q('.t3d-stage')?.getAttribute('data-tools-open')).toBe('true')
    expect(dom.slot('twin3d-tools-menu')).not.toBeNull()
    expect(dom.slotText('twin3d-points-drawer-toggle')).toContain('已打开')

    // 2. 触发保存 2K 快照，成功提示条落在右下角 bottom-5 right-5 z-40（绝不占据 top-14 z-50 遮挡顶栏/全屋智控）
    await dom.clickAsync(dom.slot('twin3d-capture-snapshot'), 4)
    const banner = dom.slot('twin3d-snapshot-banner')!
    expect(banner).not.toBeNull()
    expect(banner.className).toContain('bottom-5')
    expect(banner.className).toContain('right-5')
    expect(banner.className).toContain('z-40')
    expect(banner.className).not.toContain('top-14')
    expect(banner.className).not.toContain('z-50')
  })

  it('Issue #748 r2 回归（🔴-2）：多楼层切换失败绝不锁死顶栏/智控，展开钛金属 iPhone 时切层自动向 iframe 发送收起指令', async () => {
    const payload1F: EeveeProjectTwinPayload = {
      ...SAMPLE_SHELL,
      projectId: 'proj-748-mf',
      projectName: '多层切层测试',
      sheet: {
        id: 'sh-1f',
        name: '一层',
        imageUrl: '/demo-plans/gy-1f-light.png',
        width: 1200,
        height: 800,
      },
    }
    const payload2F: EeveeProjectTwinPayload = {
      ...SAMPLE_SHELL,
      projectId: 'proj-748-mf',
      projectName: '多层切层测试 · 二层',
      sheet: {
        id: 'sh-2f',
        name: '二层',
        imageUrl: '/demo-plans/gy-2f-light.png',
        width: 1200,
        height: 800,
      },
    }
    const floors = [
      {
        sheetId: 'sh-1f',
        name: '一层',
        floorTag: '1F',
        hasShell: true,
        isDefault: true,
        isStandardized: true,
        imageUrl: '/demo-plans/gy-1f-light.png',
        areaCount: 2,
        pointCount: 4,
        areaNames: ['客厅'],
      },
      {
        sheetId: 'sh-2f',
        name: '二层',
        floorTag: '2F',
        hasShell: true,
        isDefault: false,
        isStandardized: true,
        imageUrl: '/demo-plans/gy-2f-light.png',
        areaCount: 2,
        pointCount: 3,
        areaNames: ['主卧'],
      },
    ]

    const fetchMock = stubFetch(
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ ok: false, error: '服务端临时超时' }, 500))
        .mockResolvedValueOnce(jsonResponse({ ok: true, project: payload2F, floors })),
    )

    renderWorkspace(
      {
        projectId: 'proj-748-mf',
        projectName: '多层切层测试',
        initialPayload: payload1F,
        floors,
        initialSheetId: 'sh-1f',
      },
      { ...STD_PREVIEW, sheetId: 'sh-1f', sheetName: '一层' },
    )

    const controlsFieldset = () => dom.slot<HTMLFieldSetElement>('twin3d-frameless-controls')!
    const rightRailFieldset = () => dom.slot<HTMLFieldSetElement>('twin3d-right-rail')!
    expect(controlsFieldset().disabled).toBe(false)
    expect(rightRailFieldset().disabled).toBe(false)

    // 1. 展开钛金属 iPhone 后切至 2F，但 2F 接口返回 500：
    //    - 立即向 iframe 发送 setSmartPanelOpen(false) 收起 iPhone；
    //    - 失败后 activeSheetId 仍停留在 1F，且 ready 保持 true，顶栏与全屋智控绝不卡死！
    dom.click(dom.q<HTMLButtonElement>('[data-action="smart-control-toggle"]'))
    expect(setSmartPanelOpenMock).toHaveBeenLastCalledWith(true)
    await dom.clickAsync(dom.q<HTMLButtonElement>('[data-floor-sheet-id="sh-2f"]'), 3)

    expect(setSmartPanelOpenMock).toHaveBeenLastCalledWith(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', body: '服务端临时超时' }),
    )
    expect(dom.q('[data-floor-sheet-id="sh-1f"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(controlsFieldset().disabled).toBe(false)
    expect(rightRailFieldset().disabled).toBe(false)

    // 2. 再次展开钛金属 iPhone 后成功切至 2F：
    //    - 先发 setSmartPanelOpen(false) 关闭旧 iPhone 防叠压；
    //    - 2F payload 就位并重置 ready 等待新 twin:ready，就绪后恢复可操控且右侧入口可见。
    dom.click(dom.q<HTMLButtonElement>('[data-action="smart-control-toggle"]'))
    expect(setSmartPanelOpenMock).toHaveBeenLastCalledWith(true)
    await dom.clickAsync(dom.q<HTMLButtonElement>('[data-floor-sheet-id="sh-2f"]'), 3)

    expect(setSmartPanelOpenMock).toHaveBeenLastCalledWith(false)
    expect(dom.q('[data-floor-sheet-id="sh-2f"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(dom.slotText('twin3d-iframe-host')).toContain('二层')
    expect(controlsFieldset().disabled).toBe(true)

    act(() => lastOnReady?.())
    expect(controlsFieldset().disabled).toBe(false)
    expect(rightRailFieldset().disabled).toBe(false)
    expect(rightRailFieldset().getAttribute('data-hidden')).toBe('false')
  })
})
