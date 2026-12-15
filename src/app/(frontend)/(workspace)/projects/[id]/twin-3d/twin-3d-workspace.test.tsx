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

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => toastMock,
}))

const highlightPointsMock = vi.fn()
let lastOnPointSelected: ((msg: { pointId?: string | null }) => void) | undefined

vi.mock('@/components/twin-3d/Twin3dIframeHost', () => ({
  Twin3dIframeHost: React.forwardRef(function MockTwin3dIframeHost(
    props: {
      payload: { projectName?: string } | null
      onReady?: () => void
      onPointSelected?: (msg: { pointId?: string | null }) => void
    },
    ref,
  ) {
    lastOnPointSelected = props.onPointSelected
    React.useImperativeHandle(ref, () => ({
      highlightPoints: highlightPointsMock,
      setViewMode: vi.fn(),
      setWifiCoverage: vi.fn(),
      requestSnapshot: vi.fn(),
      isReady: () => true,
    }))
    React.useEffect(() => {
      props.onReady?.()
    }, [props])
    return React.createElement(
      'div',
      { 'data-slot': 'twin3d-iframe-host', 'data-ready': 'true' },
      props.payload?.projectName ?? '3D Viewport',
    )
  }),
}))

import { WorkspaceChromeProvider, useWorkspaceChrome } from '@/components/workspace-chrome'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { Twin3dWorkspace } from './twin-3d-workspace'

const SAMPLE_SHELL_PAYLOAD: EeveeProjectTwinPayload = {
  projectId: 'proj-1',
  projectName: '汤臣一品 1201',
  areas: [{ id: 'a1', name: '客厅', areaType: 'living', x: 0, y: 0, width: 600, height: 400 }],
  points: [],
  shell: {
    walls: [
      { id: 'W1', start: [0, 0], end: [6000, 0], type: 'exterior' },
      { id: 'W2', start: [6000, 0], end: [6000, 4000], type: 'exterior' },
      { id: 'W3', start: [6000, 4000], end: [0, 4000], type: 'exterior' },
    ],
    openings: [],
    rooms: [
      {
        id: 'a1',
        name: '客厅',
        type: 'living',
        polygon: [
          [0, 0],
          [6000, 0],
          [6000, 4000],
          [0, 4000],
        ],
      },
    ],
  },
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  toastMock.mockReset()
  refreshMock.mockReset()
  highlightPointsMock.mockReset()
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  host.remove()
  vi.unstubAllGlobals()
})

describe('Twin3dWorkspace 交互与 30 积分规则', () => {
  it('twin3d == null 时绝不自动生成或扣费，且真实项目移除示范白模壳入口', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-1',
          projectName: '汤臣一品 1201',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: null,
          sheetPreview: {
            hasSheet: false,
            sheetName: null,
            imageUrl: null,
            areaCount: 0,
            pointCount: 0,
            areaNames: [],
          },
          generateCost: 30,
          initialCredits: 200,
        }),
      )
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('载入示范白模壳')
    expect(document.body.textContent).toContain('请先在 2D 点位图上传户型图')
    const genBtn = host.querySelector(
      '[data-slot="twin3d-generate-button"]',
    ) as HTMLButtonElement | null
    expect(genBtn).not.toBeNull()
    expect(genBtn?.disabled || genBtn?.getAttribute('aria-disabled') === 'true').toBe(true)
  })

  it('有真实户型图时展示预览并经确认弹窗扣 30 积分生成，生成后切换 2D/3D 0 扣费', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ok: true,
            charged: 30,
            balanceAfter: 170,
            project: SAMPLE_SHELL_PAYLOAD,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    )
    vi.stubGlobal('fetch', fetchMock)

    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-1',
          projectName: '汤臣一品 1201',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: null,
          sheetPreview: {
            hasSheet: true,
            isStandardized: true,
            sheetId: 'sh-1',
            sheetName: '一层户型图',
            imageUrl: '/demo-plans/gy-1f-light.png',
            areaCount: 5,
            pointCount: 12,
            areaNames: ['客厅', '主卧'],
          },
          generateCost: 30,
          initialCredits: 200,
        }),
      )
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(host.querySelector('img[src="/demo-plans/gy-1f-light.png"]')).not.toBeNull()
    expect(host.textContent).not.toContain('Projects.twin3d')
    expect(host.textContent).toContain('3D 空间仅用于呈现户型立体结构')

    const genBtn = host.querySelector('[data-slot="twin3d-generate-button"]') as HTMLButtonElement
    act(() => {
      genBtn.click()
    })

    // 确认弹窗已展示扣 30 积分、失败自动退还、查看分享 0 扣费
    const dialogText = document.body.textContent ?? ''
    expect(dialogText).toContain('30 积分')
    expect(dialogText).toContain('失败自动全额退还')
    expect(dialogText).toContain('0 扣费')
    expect(fetchMock).not.toHaveBeenCalled()

    const confirmBtn = document.body.querySelector(
      '[data-slot="twin3d-confirm-generate"]',
    ) as HTMLButtonElement
    await act(async () => {
      confirmBtn.click()
      await Promise.resolve()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/projects/proj-1/twin-3d/generate',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(host.querySelector('[data-slot="twin3d-fullscreen-shell"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="twin3d-iframe-host"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="twin3d-view-2d"]')).toBeNull()
    expect(host.querySelector('[data-slot="twin3d-host-wifi-toggle"]')).toBeNull()
    expect(host.querySelector('[data-slot="twin3d-back-point-map"]')?.getAttribute('href')).toBe(
      '/projects/proj-1/point-map',
    )
    expect(host.querySelector('[data-slot="twin3d-regenerate-button"]')?.textContent).toContain(
      '重新生成 3D',
    )

    // 默认收起点位浮层，展开后联动高亮点位且 0 额外扣费请求
    expect(host.querySelector('[data-slot="twin3d-points-drawer"]')).toBeNull()
    const drawerBtn = host.querySelector(
      '[data-slot="twin3d-points-drawer-toggle"]',
    ) as HTMLButtonElement
    act(() => {
      drawerBtn.click()
    })
    expect(host.querySelector('[data-slot="twin3d-points-drawer"]')).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('生成进行中在确认弹窗展示清晰等待文案与可见按钮文字，不再空白转圈', async () => {
    let resolveResponse!: (value: Response) => void
    const pendingFetch = new Promise<Response>((resolve) => {
      resolveResponse = resolve
    })
    const fetchMock = vi.fn(() => pendingFetch)
    vi.stubGlobal('fetch', fetchMock)

    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-loading',
          projectName: '汤臣一品 1201',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: null,
          sheetPreview: {
            hasSheet: true,
            isStandardized: true,
            sheetId: 'sh-1',
            sheetName: '一层户型图',
            imageUrl: '/demo-plans/gy-1f-light.png',
            areaCount: 5,
            pointCount: 12,
            areaNames: ['客厅'],
          },
          generateCost: 30,
          initialCredits: 200,
        }),
      )
    })

    const genBtn = host.querySelector('[data-slot="twin3d-generate-button"]') as HTMLButtonElement
    act(() => {
      genBtn.click()
    })

    const confirmBtn = document.body.querySelector(
      '[data-slot="twin3d-confirm-generate"]',
    ) as HTMLButtonElement
    act(() => {
      confirmBtn.click()
    })

    const statusBanner = document.body.querySelector('[data-slot="twin3d-generating-status"]')
    expect(statusBanner?.textContent).toContain(
      '正在识别户型并生成 3D，通常需要 1–2 分钟，请勿关闭页面',
    )
    expect(confirmBtn.textContent).toContain('正在生成 3D…')

    await act(async () => {
      resolveResponse(
        new Response(
          JSON.stringify({
            ok: true,
            charged: 30,
            balanceAfter: 170,
            project: SAMPLE_SHELL_PAYLOAD,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      await Promise.resolve()
    })

    expect(host.querySelector('[data-slot="twin3d-iframe-host"]')).not.toBeNull()
  })

  it('全屏态同步打开工作区沉浸标记并支持点位浮层联动，空态与卸载自动恢复', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const Probe = ({ payload }: { payload: EeveeProjectTwinPayload | null }) => {
      const { immersiveFullscreen } = useWorkspaceChrome()
      return React.createElement(
        'div',
        { 'data-immersive': immersiveFullscreen ? 'true' : 'false' },
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-fs',
          projectName: '海珀外滩',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: payload,
          sheetPreview: {
            hasSheet: true,
            sheetName: '平面图',
            imageUrl: '/demo-plans/gy-1f-light.png',
            areaCount: 1,
            pointCount: 1,
            areaNames: ['客厅'],
          },
          generateCost: 30,
          initialCredits: 200,
        }),
      )
    }

    const withPoint: EeveeProjectTwinPayload = {
      ...SAMPLE_SHELL_PAYLOAD,
      projectId: 'proj-fs',
      points: [
        {
          id: 'pt-1',
          code: 'K1',
          deviceType: 'switch-2',
          productName: 'Aqara H1 开关',
          brandName: 'Aqara',
          unitPrice: 199,
          areaId: 'a1',
        },
      ],
    }

    act(() => {
      root.render(
        React.createElement(
          WorkspaceChromeProvider,
          null,
          React.createElement(Probe, { payload: withPoint }),
        ),
      )
    })

    expect(host.querySelector('[data-immersive="true"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="twin3d-points-drawer"]')).toBeNull()

    const toggleBtn = host.querySelector(
      '[data-slot="twin3d-points-drawer-toggle"]',
    ) as HTMLButtonElement
    expect(toggleBtn.textContent).toContain('点位(1)')
    act(() => {
      toggleBtn.click()
    })
    const drawer = host.querySelector('[data-slot="twin3d-points-drawer"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.getAttribute('data-theme-surface')).toBe('obsidian-glass')
    expect(drawer?.className).toContain('bg-neutral-950/82')
    expect(drawer?.className).not.toContain('bg-card/95')

    const ptBtn = drawer?.querySelector('button[data-point-id="pt-1"]') as HTMLButtonElement
    act(() => {
      ptBtn.click()
    })
    expect(highlightPointsMock).toHaveBeenCalledWith(['pt-1'], true)
    expect(
      drawer?.querySelector('[data-slot="twin3d-selected-product-card"]')?.textContent,
    ).toContain('Aqara H1 开关')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('未规范复刻底图拦截 3D 生成入口（0 扣 30 积分），支持就地一键规范复刻（2 积分）后立即放行，存量 twin3d 正常查看但重生成仍需规范复刻', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/point-map/standardize')) {
        return new Response(
          JSON.stringify({
            ok: true,
            charged: 2,
            balanceAfter: 198,
            sheetId: 'sh-raw',
            standardizedImageUrl: '/api/media/file/std-plan.png',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.endsWith('/twin-3d/generate')) {
        return new Response(
          JSON.stringify({
            ok: true,
            charged: 30,
            balanceAfter: 168,
            project: SAMPLE_SHELL_PAYLOAD,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-unstd',
          projectName: '未复刻新项目',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: null,
          sheetPreview: {
            hasSheet: true,
            isStandardized: false,
            sheetId: 'sh-raw',
            sheetName: '原始户型图',
            imageUrl: '/api/media/file/raw-plan.png',
            areaCount: 3,
            pointCount: 4,
            areaNames: ['客厅'],
          },
          generateCost: 30,
          standardizeCost: 2,
          initialCredits: 200,
        }),
      )
    })

    expect(host.querySelector('[data-slot="twin3d-standardize-required-banner"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="twin3d-standardize-button"]')).not.toBeNull()

    // 未规范复刻时明确展示直达按钮「去点位图完成规范复刻（2 积分）→」
    const gotoLink = host.querySelector('[data-slot="twin3d-goto-point-map"]') as HTMLAnchorElement
    expect(gotoLink).not.toBeNull()
    expect(gotoLink.textContent).toContain('去点位图完成规范复刻（2 积分）→')
    expect(gotoLink.getAttribute('href')).toBe('/projects/proj-unstd/point-map?action=standardize')

    // 未规范化时生成 3D 按钮处于明确禁用态（绝不留伪可点按钮），点击 0 弹窗、0 请求、0 扣 30 积分
    const genBtn = host.querySelector('[data-slot="twin3d-generate-button"]') as HTMLButtonElement
    expect(genBtn.disabled).toBe(true)
    act(() => {
      genBtn.click()
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      document.body.querySelector('dialog[open] [data-slot="twin3d-confirm-generate"]'),
    ).toBeNull()

    // 点击「就地一键规范复刻（2 积分）」按钮打开复刻确认弹窗
    const stdBtn = host.querySelector(
      '[data-slot="twin3d-standardize-button"]',
    ) as HTMLButtonElement
    act(() => {
      stdBtn.click()
    })
    expect(
      document.body.querySelector('dialog[open] [data-slot="twin3d-confirm-standardize"]'),
    ).not.toBeNull()

    // 确认就地规范复刻（扣 2 积分）
    const confirmStdBtn = document.body.querySelector(
      'dialog[open] [data-slot="twin3d-confirm-standardize"]',
    ) as HTMLButtonElement
    await act(async () => {
      confirmStdBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/point-map/standardize')
    expect(host.textContent).toContain('余额 198 积分')
    expect(host.querySelector('img[src="/api/media/file/std-plan.png"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="twin3d-standardize-required-banner"]')).toBeNull()

    // 复刻完成后立即放行：再次点生成 3D 按钮打开 30 积分确认框并可成功生成
    const genBtnAfter = host.querySelector(
      '[data-slot="twin3d-generate-button"]',
    ) as HTMLButtonElement
    act(() => {
      genBtnAfter.click()
    })
    const confirmGenBtn = document.body.querySelector(
      'dialog[open] [data-slot="twin3d-confirm-generate"]',
    ) as HTMLButtonElement
    expect(confirmGenBtn).not.toBeNull()
    await act(async () => {
      confirmGenBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/twin-3d/generate')
    expect(host.querySelector('[data-slot="twin3d-fullscreen-shell"]')).not.toBeNull()
  })

  it('存量已有 twin3d 的项目（未规范复刻）仍可正常查看/交互，仅在触发重新生成 3D 时拦截引导复刻', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-legacy',
          projectName: '存量 3D 项目',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: SAMPLE_SHELL_PAYLOAD,
          sheetPreview: {
            hasSheet: true,
            isStandardized: false,
            sheetId: 'sh-legacy',
            sheetName: '旧项目原图',
            imageUrl: '/api/media/file/legacy.png',
            areaCount: 2,
            pointCount: 1,
            areaNames: ['客厅'],
          },
          generateCost: 30,
          standardizeCost: 2,
          initialCredits: 200,
        }),
      )
    })
    expect(host.querySelector('[data-slot="twin3d-fullscreen-shell"]')).not.toBeNull()
    const regenBtn = host.querySelector(
      '[data-slot="twin3d-regenerate-button"]',
    ) as HTMLButtonElement
    act(() => {
      regenBtn.click()
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      document.body.querySelector('dialog[open] [data-slot="twin3d-confirm-generate"]'),
    ).toBeNull()
    expect(
      document.body.querySelector('dialog[open] [data-slot="twin3d-confirm-standardize"]'),
    ).not.toBeNull()
  })

  it('3D 生成与规范复刻弹窗遇到 401 时在红字下方提供「去重新登录」按钮并携带安全相对路径 (#472)', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    window.history.replaceState({}, '', '/projects/proj-401/twin-3d')
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: '登录已过期，请重新登录' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-401',
          projectName: '401 重登测试项目',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: null,
          sheetPreview: {
            hasSheet: true,
            isStandardized: true,
            sheetId: 'sh-401',
            sheetName: '标准底图',
            imageUrl: '/api/media/file/std.png',
            areaCount: 3,
            pointCount: 8,
            areaNames: ['客厅', '主卧'],
          },
          generateCost: 30,
          standardizeCost: 2,
          initialCredits: 200,
        }),
      )
    })

    const openBtn = host.querySelector<HTMLButtonElement>('[data-slot="twin3d-generate-button"]')!
    act(() => openBtn.click())

    const confirmBtn = document.body.querySelector<HTMLButtonElement>(
      'dialog[open] [data-slot="twin3d-confirm-generate"]',
    )!
    await act(async () => {
      confirmBtn.click()
      await Promise.resolve()
    })

    const errBox = document.body.querySelector('dialog[open] [data-slot="twin3d-generate-error"]')!
    expect(errBox.textContent).toContain('登录已过期')
    const relogin = errBox.querySelector<HTMLAnchorElement>('[data-slot="auth-relogin-button"]')!
    expect(relogin).not.toBeNull()
    expect(relogin.textContent).toContain('去重新登录')
    expect(relogin.getAttribute('href')).toBe('/login?from=%2Fprojects%2Fproj-401%2Ftwin-3d')

    // 非 401（如 502）不展示重登按钮
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: '上游服务暂不可用' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await act(async () => {
      confirmBtn.click()
      await Promise.resolve()
    })
    const errBox502 = document.body.querySelector(
      'dialog[open] [data-slot="twin3d-generate-error"]',
    )!
    expect(errBox502.textContent).toContain('上游服务暂不可用')
    expect(errBox502.querySelector('[data-slot="auth-relogin-button"]')).toBeNull()

    // 3D 页内的「规范复刻」弹窗遇到 401 同样展示「去重新登录」按钮
    act(() => root.unmount())
    root = createRoot(host)
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: '登录已过期，请重新登录' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-401',
          projectName: '401 复刻重登测试项目',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: null,
          sheetPreview: {
            hasSheet: true,
            isStandardized: false,
            sheetId: 'sh-401-raw',
            sheetName: '未复刻底图',
            imageUrl: '/api/media/file/raw.png',
            areaCount: 2,
            pointCount: 4,
            areaNames: ['客厅'],
          },
          generateCost: 30,
          standardizeCost: 2,
          initialCredits: 200,
        }),
      )
    })

    const stdOpenBtn = host.querySelector<HTMLButtonElement>(
      '[data-slot="twin3d-standardize-button"]',
    )!
    act(() => stdOpenBtn.click())
    const stdConfirmBtn = document.body.querySelector<HTMLButtonElement>(
      'dialog[open] [data-slot="twin3d-confirm-standardize"]',
    )!
    await act(async () => {
      stdConfirmBtn.click()
      await Promise.resolve()
    })

    const stdErr = document.body.querySelector(
      'dialog[open] [data-slot="twin3d-standardize-error"]',
    )!
    expect(stdErr.textContent).toContain('登录已过期')
    const stdRelogin = stdErr.querySelector<HTMLAnchorElement>('[data-slot="auth-relogin-button"]')!
    expect(stdRelogin).not.toBeNull()
    expect(stdRelogin.getAttribute('href')).toBe('/login?from=%2Fprojects%2Fproj-401%2Ftwin-3d')
  })

  it('在 3D 画布中直接点击设备（onPointSelected）时自动唤起黑曜石点位抽屉，且点击关闭按钮可正常关闭', () => {
    lastOnPointSelected = undefined
    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-click',
          projectName: '西班牙泳池别墅',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: {
            ...SAMPLE_SHELL_PAYLOAD,
            points: [
              {
                id: 'pt-lock',
                code: 'D1',
                deviceType: 'smart-lock',
                areaId: 'a1',
                productName: '鹿客 R1 智能门锁',
                brandName: '鹿客',
                productModel: 'LOOCK-R1',
                unitPrice: 2199,
                quoteQty: 1,
                quoteId: 'q-1',
              },
            ],
          },
          sheetPreview: {
            hasSheet: true,
            isStandardized: true,
            sheetId: 'sh-1',
            sheetName: '标准底图',
            imageUrl: '/api/media/file/std.png',
            areaCount: 1,
            pointCount: 1,
            areaNames: ['客厅'],
          },
          generateCost: 30,
          initialCredits: 200,
        }),
      )
    })

    // 初始抽屉收起
    expect(host.querySelector('[data-slot="twin3d-points-drawer"]')).toBeNull()

    // 从 3D 画布直接点中 D1 设备 → 自动唤起黑曜石抽屉并展示选中设备卡
    act(() => {
      lastOnPointSelected?.({ pointId: 'pt-lock' })
    })
    const drawer = host.querySelector('[data-slot="twin3d-points-drawer"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.getAttribute('data-theme-surface')).toBe('obsidian-glass')
    expect(host.querySelector('[data-slot="twin3d-selected-product-card"]')?.textContent).toContain(
      '鹿客 · 鹿客 R1 智能门锁',
    )

    // 点击关闭按钮收起抽屉
    const closeBtn = host.querySelector<HTMLButtonElement>(
      '[data-slot="twin3d-points-drawer-close"]',
    )
    expect(closeBtn).not.toBeNull()
    act(() => {
      closeBtn!.click()
    })
    expect(host.querySelector('[data-slot="twin3d-points-drawer"]')).toBeNull()
  })

  it('3D 点位抽屉列表每行统一展示「方案共 N 件」而非易误导的「×N」(#492)', () => {
    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-qty',
          projectName: '万科朗拾',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: {
            ...SAMPLE_SHELL_PAYLOAD,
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
              {
                id: 'pt-downlight',
                code: 'L1',
                deviceType: 'downlight',
                areaId: 'a-guest',
                productName: '苏米深防眩智能筒灯',
                brandName: '苏米',
                productModel: 'SM-DL01',
                unitPrice: 129,
                quoteQty: 33,
                quoteId: 'q-33',
              },
            ],
          },
          sheetPreview: {
            hasSheet: true,
            isStandardized: true,
            sheetId: 'sh-qty',
            sheetName: '标准底图',
            imageUrl: '/api/media/file/std.png',
            areaCount: 1,
            pointCount: 1,
            areaNames: ['次卧'],
          },
          generateCost: 30,
          initialCredits: 200,
        }),
      )
    })

    const drawerToggle = host.querySelector<HTMLButtonElement>(
      '[data-slot="twin3d-points-drawer-toggle"]',
    )!
    act(() => {
      drawerToggle.click()
    })

    const rowBtn = host.querySelector<HTMLButtonElement>('[data-point-id="pt-downlight"]')!
    expect(rowBtn).not.toBeNull()
    expect(rowBtn.textContent).toContain('次卧 · SM-DL01 · 方案共 33 件')
    expect(rowBtn.textContent).not.toContain('×33')

    // 选中后上方详情卡同样统一口径
    act(() => {
      rowBtn.click()
    })
    const card = host.querySelector('[data-slot="twin3d-selected-product-card"]')!
    expect(card.textContent).toContain('次卧 · 方案共 33 件')
    expect(card.textContent).not.toContain('×33')
  })

  it('生成 3D 与就地规范复刻加载态均展示实时读秒计时与 3 段步骤安抚 (#492)', () => {
    vi.useFakeTimers()
    try {
      const pendingFetch = new Promise<Response>(() => {})
      vi.stubGlobal(
        'fetch',
        vi.fn(() => pendingFetch),
      )

      act(() => {
        root.render(
          React.createElement(Twin3dWorkspace, {
            projectId: 'proj-progress',
            projectName: '汤臣一品 500㎡',
            readOnly: false,
            archived: false,
            pluginEnabled: true,
            initialPayload: null,
            sheetPreview: {
              hasSheet: true,
              isStandardized: true,
              sheetId: 'sh-p',
              sheetName: '大平层标准底图',
              imageUrl: '/api/media/file/std.png',
              areaCount: 8,
              pointCount: 42,
              areaNames: ['客厅', '主卧'],
            },
            generateCost: 30,
            initialCredits: 200,
          }),
        )
      })

      act(() => {
        host.querySelector<HTMLButtonElement>('[data-slot="twin3d-generate-button"]')!.click()
      })
      act(() => {
        document.body
          .querySelector<HTMLButtonElement>('[data-slot="twin3d-confirm-generate"]')!
          .click()
      })

      const status = document.body.querySelector('[data-slot="twin3d-generating-status"]')!
      expect(status.textContent).toContain('已耗时 0 秒')
      expect(status.textContent).toContain('1/3 识图解析墙体与空间')
      expect(status.textContent).toContain('2/3 匹配精模与点位')
      expect(status.textContent).toContain('3/3 写入交互场景')

      act(() => {
        vi.advanceTimersByTime(25_000)
      })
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
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          charged: 30,
          balanceAfter: 170,
          project: SAMPLE_SHELL_PAYLOAD,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-fb-3d',
          projectName: '原图兜底 3D 测试',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: null,
          sheetPreview: {
            hasSheet: true,
            isStandardized: false,
            sheetId: 'sh-raw',
            sheetName: '原始户型图',
            imageUrl: '/api/media/file/raw-160.jpg',
            areaCount: 0,
            pointCount: 0,
            areaNames: [],
          },
          generateCost: 30,
          standardizeCost: 2,
          initialCredits: 200,
        }),
      )
    })

    // 默认「开始生成 3D」按钮保持需先复刻提示，但旁边提供显式兜底按钮
    const fallbackBtn = host.querySelector<HTMLButtonElement>(
      '[data-slot="twin3d-skip-standardize-fallback"]',
    )
    expect(fallbackBtn).not.toBeNull()
    expect(fallbackBtn?.textContent).toContain('跳过规范复刻')

    act(() => {
      fallbackBtn!.click()
    })

    // 确认弹窗仅展示 1 份原图兜底提示条（绝不重复渲染），且副标题动态显示「（基于原图直建）」而非「（已规范复刻）」
    const openDialog = document.body.querySelector('dialog[open]')!
    expect(
      openDialog.querySelectorAll('[data-slot="twin3d-original-fallback-notice"]'),
    ).toHaveLength(1)
    expect(openDialog.textContent).toContain('（基于原图直建）')
    expect(openDialog.textContent).not.toContain('（已规范复刻）')
    const confirmBtn = document.body.querySelector<HTMLButtonElement>(
      'dialog[open] [data-slot="twin3d-confirm-generate"]',
    )!
    await act(async () => {
      confirmBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toContain('/api/projects/proj-fb-3d/twin-3d/generate')
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      sheetId: 'sh-raw',
      allowOriginalFallback: true,
    })
    expect(host.querySelector('[data-slot="twin3d-fullscreen-shell"]')).not.toBeNull()
  })

  it('Issue #691 P3：3D 规范复刻弹窗在正常态与报错态均仅渲染 1 个「跳过规范复刻，直接基于原图继续」按钮', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: false,
          error: '规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
        }),
        { status: 502, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    act(() => {
      root.render(
        React.createElement(Twin3dWorkspace, {
          projectId: 'proj-std-dedup',
          projectName: '3D 复刻弹窗去重测试',
          readOnly: false,
          archived: false,
          pluginEnabled: true,
          initialPayload: null,
          sheetPreview: {
            hasSheet: true,
            isStandardized: false,
            sheetId: 'sh-raw',
            sheetName: '原始户型图',
            imageUrl: '/api/media/file/raw-160.jpg',
            areaCount: 0,
            pointCount: 0,
            areaNames: [],
          },
          generateCost: 30,
          standardizeCost: 2,
          initialCredits: 200,
        }),
      )
    })

    // 打开 3D 页规范复刻确认弹窗
    const openStdBtn = host.querySelector<HTMLButtonElement>(
      '[data-slot="twin3d-standardize-button"]',
    )
    expect(openStdBtn).not.toBeNull()
    act(() => {
      openStdBtn!.click()
    })

    const countSkipButtons = () =>
      [...document.body.querySelectorAll('dialog[open] button')].filter((b) =>
        b.textContent?.includes('跳过规范复刻，直接基于原图继续'),
      )

    // 正常态：仅底栏 1 枚按钮
    expect(countSkipButtons()).toHaveLength(1)
    expect(
      document.body.querySelector(
        'dialog[open] [data-slot="twin3d-modal-footer-skip-standardize"]',
      ),
    ).not.toBeNull()
    expect(
      document.body.querySelector(
        'dialog[open] [data-slot="twin3d-modal-skip-standardize-fallback"]',
      ),
    ).toBeNull()

    // 触发复刻 502 报错后：仅错误引导卡展示 1 枚按钮，底栏不再重复渲染
    const confirmStdBtn = document.body.querySelector<HTMLButtonElement>(
      'dialog[open] [data-slot="twin3d-confirm-standardize"]',
    )
    expect(confirmStdBtn).not.toBeNull()
    await act(async () => {
      confirmStdBtn!.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(countSkipButtons()).toHaveLength(1)
    expect(
      document.body.querySelector(
        'dialog[open] [data-slot="twin3d-modal-skip-standardize-fallback"]',
      ),
    ).not.toBeNull()
    expect(
      document.body.querySelector(
        'dialog[open] [data-slot="twin3d-modal-footer-skip-standardize"]',
      ),
    ).toBeNull()
  })
})
