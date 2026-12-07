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

vi.mock('@/components/twin-3d/Twin3dIframeHost', () => ({
  Twin3dIframeHost: React.forwardRef(function MockTwin3dIframeHost(
    props: {
      payload: { projectName?: string } | null
      onReady?: () => void
    },
    ref,
  ) {
    React.useImperativeHandle(ref, () => ({
      highlightPoints: vi.fn(),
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
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  host.remove()
  vi.unstubAllGlobals()
})

describe('Twin3dWorkspace 交互与 80 积分规则', () => {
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
          generateCost: 80,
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

  it('有真实户型图时展示预览并经确认弹窗扣 80 积分生成，生成后切换 2D/3D 0 扣费', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ok: true,
            charged: 80,
            balanceAfter: 120,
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
            sheetName: '一层户型图',
            imageUrl: '/demo-plans/gy-1f-light.png',
            areaCount: 5,
            pointCount: 12,
            areaNames: ['客厅', '主卧'],
          },
          generateCost: 80,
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

    // 确认弹窗已展示扣 80 积分、失败自动退还、查看分享 0 扣费
    const dialogText = document.body.textContent ?? ''
    expect(dialogText).toContain('80 积分')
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
    expect(host.querySelector('[data-slot="twin3d-iframe-host"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="twin3d-regenerate-button"]')?.textContent).toContain(
      '重新生成 3D（消耗 80 积分）',
    )

    // 切换 2D/3D 绝不再触发额外扣费请求
    const view2dBtn = host.querySelector('[data-slot="twin3d-view-2d"]') as HTMLButtonElement
    act(() => {
      view2dBtn.click()
    })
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
            sheetName: '一层户型图',
            imageUrl: '/demo-plans/gy-1f-light.png',
            areaCount: 5,
            pointCount: 12,
            areaNames: ['客厅'],
          },
          generateCost: 80,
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
            charged: 80,
            balanceAfter: 120,
            project: SAMPLE_SHELL_PAYLOAD,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      await Promise.resolve()
    })

    expect(host.querySelector('[data-slot="twin3d-iframe-host"]')).not.toBeNull()
  })
})
