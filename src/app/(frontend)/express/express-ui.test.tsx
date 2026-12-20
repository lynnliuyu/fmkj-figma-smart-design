// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const pushMock = vi.fn()
const fetchMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    unoptimized: _unoptimized,
    fill: _fill,
    ...rest
  }: {
    src: string
    alt: string
    unoptimized?: boolean
    fill?: boolean
  }) => React.createElement('img', { src, alt, ...rest }),
}))

vi.mock('@/components/twin-3d/Twin3dIframeHost', () => ({
  Twin3dIframeHost: React.forwardRef(function MockExpressTwin3dIframeHost(
    {
      shareTitle,
      hud,
      initialTheme,
      intro,
      onReady,
    }: {
      shareTitle?: string
      hud?: string
      initialTheme?: string
      intro?: boolean
      onReady?: () => void
    },
    ref,
  ) {
    const onReadyRef = React.useRef(onReady)
    onReadyRef.current = onReady
    React.useImperativeHandle(ref, () => ({
      setTheme: vi.fn(),
      setSmartPanelOpen: vi.fn(),
      setViewMode: vi.fn(),
      controlFirstPersonTour: vi.fn(),
      isReady: () => true,
    }))
    React.useEffect(() => {
      onReadyRef.current?.()
    }, [])
    return (
      <div
        data-slot="mock-twin3d-iframe"
        data-hud={hud ?? 'default'}
        data-initial-theme={initialTheme ?? ''}
        data-intro={String(intro)}
      >
        {shareTitle || '3D 实景'}
      </div>
    )
  }),
}))

import type { ExpressRunSnapshot } from '@/lib/express-runner'

import { ExpressResultView } from './_components/express-result-view'
import { ExpressWizard } from './_components/express-wizard'

let host: HTMLDivElement
let root: Root

function mount(node: React.ReactNode) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => {
    root.render(node)
  })
}

async function clickEl(el: Element | null | undefined) {
  if (!el) throw new Error('Expected element to exist')
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

function makeSnapshot(role: 'owner' | 'integrator', with3d = false): ExpressRunSnapshot {
  return {
    projectId: 'proj-express-1',
    projectName: role === 'owner' ? '绿地公园 110㎡ 方案' : '集成商项目 A',
    platform: 'Aqara Home',
    needSummary: role === 'owner' ? '户型与阶段：平层（3 室 2 厅，约 110㎡，毛坯）' : null,
    run: {
      runId: 'run-1',
      role,
      preset: role === 'owner' ? 'light' : 'full',
      subsystems: ['wifi', 'switch', 'gateway'],
      include3d: with3d,
      status: 'completed',
      currentStep: 'done',
      steps: {
        standardize: 'completed',
        pointsAndQuote: 'completed',
        twin3d: with3d ? 'completed' : 'skipped',
      },
      quoteId: 'q-1',
      pendingSelectionCount: 0,
      chargedCredits: with3d ? 82 : 2,
      refundedCredits: 0,
      retryable: false,
      failedStep: null,
      error: null,
      startedAt: '2026-12-07T12:00:00.000Z',
      updatedAt: '2026-12-07T12:01:00.000Z',
      completedAt: '2026-12-07T12:01:00.000Z',
    },
    floorplan: {
      hasSheet: true,
      isStandardized: true,
      sheetId: 'sh-1',
      sheetName: '一层平面图',
      previewImageUrl: '/api/media/file/std-floor.png',
      standardizedImageUrl: '/api/media/file/std-floor.png',
      areaCount: 2,
      pointCount: 2,
      countsBySubsystem: {
        wifi: 1,
        switch: 1,
        lighting: 0,
        sensor: 0,
        lock: 0,
        vrf: 0,
        curtain: 0,
        gateway: 0,
      },
      areas: [{ id: 'a1', name: '客厅', areaType: 'living', x0: 0.1, y0: 0.1, x1: 0.6, y1: 0.6 }],
      points: [
        {
          id: 'p1',
          type: 'switch-2',
          code: 'S1',
          subsystem: 'switch',
          rx: 0.25,
          ry: 0.35,
          room: '客厅',
        },
        {
          id: 'p2',
          type: 'ap-node',
          code: 'AP1',
          subsystem: 'wifi',
          rx: 0.45,
          ry: 0.4,
          room: '客厅',
        },
      ],
    },
    quote:
      role === 'owner'
        ? {
            id: 'q-1',
            title: '绿地公园 智能家居报价（业主参考）',
            role: 'owner',
            status: 'draft',
            pricingStatus: 'priced',
            productTotal: 598,
            total: 598,
            totalLabel: '¥598.00',
            pendingSelectionCount: 0,
            notes: '设备单价为公开市场/京东参考价',
            items: [
              {
                id: 'qi-1',
                productId: 'cat-sw-2',
                deviceType: 'switch-2',
                imageUrl: null,
                name: 'Aqara 双键智能开关',
                shortName: '双键开关',
                sku: 'AQ-SW-2',
                unit: '个',
                quantity: 2,
                unitPrice: 299,
                subtotal: 598,
                priceLabel: '¥299',
                hasJdLink: true,
                jdRedirectPath: '/go/p/cat-sw-2',
              },
            ],
          }
        : {
            id: 'q-2',
            title: '集成商项目 A 智能设备清单（集成商待定价）',
            role: 'integrator',
            status: 'draft',
            pricingStatus: 'unpriced',
            productTotal: null,
            total: null,
            totalLabel: '待定价',
            pendingSelectionCount: 0,
            notes: '单价与总价留空，请在桌面专业版内核价',
            items: [
              {
                id: 'qi-2',
                productId: 'cat-sw-2',
                deviceType: 'switch-2',
                imageUrl: null,
                name: 'Aqara 双键智能开关',
                shortName: '双键开关',
                sku: 'AQ-SW-2',
                unit: '个',
                quantity: 2,
                unitPrice: null,
                subtotal: null,
                priceLabel: '待定价',
                hasJdLink: false,
                jdRedirectPath: null,
              },
            ],
          },
    twin3d: with3d
      ? ({
          projectId: 'proj-express-1',
          projectName: '绿地公园 110㎡ 方案',
          shell: { walls: [], rooms: [], openings: [], furniture: [] },
          points: [],
          areas: [],
        } as never)
      : null,
    credits: {
      estimate: {
        standardizeCost: 2,
        aiPlanQuoteCost: 0,
        twin3dCost: with3d ? 80 : 0,
        totalCost: with3d ? 82 : 2,
      },
      chargedCredits: with3d ? 82 : 2,
      refundedCredits: 0,
      currentBalance: 10,
    },
  }
}

beforeEach(() => {
  pushMock.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  if (!URL.createObjectURL) {
    URL.createObjectURL = vi.fn(() => 'blob:mock-preview')
  }
  if (!URL.revokeObjectURL) {
    URL.revokeObjectURL = vi.fn()
  }
})

afterEach(() => {
  act(() => {
    root?.unmount()
  })
  host?.remove()
  vi.unstubAllGlobals()
})

describe('Express 3-step wizard & immersive result UI (#359)', () => {
  it('第 2 步严格按身份区分：业主展示小程序图文引导，集成商跳过科普直传户型图', async () => {
    mount(
      <ExpressWizard
        userEmail="owner@example.com"
        initialBalance={10}
        standardizeCost={2}
        twin3dCost={80}
        recentRuns={[]}
      />,
    )

    // Step 1 默认选中业主 -> 下一步进入 Step 2 应看到小程序引导与图解素材
    await clickEl(host.querySelector('[data-slot="express-step1-next"]'))
    expect(host.querySelector('[data-slot="express-owner-guide"]')).not.toBeNull()
    expect(host.innerHTML).toContain('/need-assets/lighting-main-vs-none.png')
    expect(host.innerHTML).toContain('/need-assets/color-temp-3up.png')
    expect(host.textContent).toContain('清晰拍图')

    // 返回 Step 1 切换集成商 -> Step 2 应跳过业主引导
    await clickEl(host.querySelector('[data-slot="express-step2-prev"]'))
    await clickEl(host.querySelector('[data-slot="express-role-integrator"]'))
    await clickEl(host.querySelector('[data-slot="express-step1-next"]'))
    expect(host.querySelector('[data-slot="express-owner-guide"]')).toBeNull()
    expect(host.textContent).toContain('集成商极速模式')
  })

  it('第 3 步档位联动 8 大子系统、选项 A 计费（2 vs 82）与提交编排跳转', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, snapshot: { projectId: 'proj-created-1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    mount(
      <ExpressWizard
        userEmail="user@example.com"
        initialBalance={10}
        standardizeCost={2}
        twin3dCost={80}
        recentRuns={[]}
      />,
    )

    // Step 1 -> Step 2
    await clickEl(host.querySelector('[data-slot="express-step1-next"]'))
    const fileInput = host.querySelector('input[type="file"]') as HTMLInputElement
    const mockFile = new File([new Uint8Array([137, 80, 78, 71])], 'plan.png', {
      type: 'image/png',
    })
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [mockFile], configurable: true })
      fileInput.dispatchEvent(new Event('change', { bubbles: true }))
    })

    // Step 2 -> Step 3
    await clickEl(host.querySelector('[data-slot="express-step2-next"]'))
    expect(host.querySelector('[data-slot="express-total-cost"]')?.textContent).toBe('2 积分')

    // 切换轻智能自动取消 vrf & curtain；开启 3D 变为 82 积分且余额不足 82 时给出 2 积分降级直跑
    await clickEl(host.querySelector('[data-slot="express-preset-light"]'))
    expect(
      host.querySelector('[data-slot="express-subsystem-vrf"]')?.getAttribute('aria-pressed'),
    ).toBe('false')
    expect(
      host.querySelector('[data-slot="express-subsystem-wifi"]')?.getAttribute('aria-pressed'),
    ).toBe('true')

    const switchInput = host.querySelector('input[role="switch"]') as HTMLInputElement
    await clickEl(switchInput)
    expect(host.querySelector('[data-slot="express-total-cost"]')?.textContent).toBe('82 积分')
    expect(host.textContent).toContain('还差 72 积分')

    // 关闭 3D 恢复 2 积分并提交
    await clickEl(switchInput)
    await clickEl(host.querySelector('[data-slot="express-submit-button"]'))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/express/runs')
    expect(pushMock).toHaveBeenCalledWith('/express/proj-created-1')
  })

  it('结果页业主显示京东参考价与 /go/p 链接（无内部隐私），未生成 3D 可一键补生', async () => {
    const snapOwner = makeSnapshot('owner', false)
    mount(<ExpressResultView initialSnapshot={snapOwner} twin3dCost={80} desktopAllowed={false} />)

    expect(host.querySelector('[data-slot="express-plan-viewer"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="express-quote-total"]')?.textContent).toBe('¥598.00')
    const jdLink = host.querySelector('[data-slot="express-jd-link"]') as HTMLAnchorElement
    expect(jdLink).not.toBeNull()
    expect(jdLink.getAttribute('href')).toBe('/go/p/cat-sw-2')
    expect(host.innerHTML).not.toContain('jdSkuId')
    expect(host.innerHTML).not.toContain('jdAffiliateUrl')
    expect(host.innerHTML).not.toContain('jdUrl')

    // 切到 3D Tab 展示补生按钮；点击顶部「调整点位」弹出专业版桌面端引导卡
    await clickEl(host.querySelector('[data-slot="express-cta-adjust-points"]'))
    const proDialog = document.body.querySelector('[data-slot="express-desktop-pro-dialog"]')
    expect(proDialog).not.toBeNull()
    expect(proDialog?.textContent).toContain('已云端同步')
    expect(proDialog?.innerHTML).toContain('href="/projects/proj-express-1"')
    expect(proDialog?.innerHTML).not.toContain('href="/download"')
  })

  it('结果页未生成 3D 时可一键补生 3D 并切换至 3D 漫游', async () => {
    const with3dSnap = makeSnapshot('owner', true)
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, snapshot: with3dSnap }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    mount(
      <ExpressResultView
        initialSnapshot={makeSnapshot('owner', false)}
        twin3dCost={80}
        desktopAllowed={false}
      />,
    )

    expect(host.querySelector('[data-slot="express-generate-3d-shortcut"]')).not.toBeNull()
    await clickEl(host.querySelector('[data-slot="express-generate-3d-shortcut"]'))
    expect(fetchMock).toHaveBeenCalledWith('/api/express/runs/proj-express-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'generate3d' }),
    })
    expect(host.querySelector('[data-slot="mock-twin3d-iframe"]')).not.toBeNull()
  })

  it('结果页集成商模式价格全为待定价、无京东购物按钮且 3D 可直连漫游', async () => {
    const snapInt = makeSnapshot('integrator', true)
    mount(<ExpressResultView initialSnapshot={snapInt} twin3dCost={80} desktopAllowed={false} />)

    const iframeHost = host.querySelector('[data-slot="mock-twin3d-iframe"]')
    expect(iframeHost).not.toBeNull()
    expect(iframeHost?.getAttribute('data-hud')).toBe('frameless')
    expect(iframeHost?.getAttribute('data-initial-theme')).toBe('night')
    expect(iframeHost?.getAttribute('data-intro')).toBe('false')
    const stage3d = host.querySelector('[data-slot="express-stage-3d"]')
    expect(stage3d?.getAttribute('data-density')).toBe('card')
    expect(stage3d?.querySelector('[data-action="cycle-weather"]')).not.toBeNull()
    expect(stage3d?.querySelector('[data-action="smart-control-toggle"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="express-quote-total"]')?.textContent).toBe('待定价')
    expect(host.querySelector('[data-slot="express-jd-link"]')).toBeNull()
    expect(host.querySelector('[data-slot="express-jd-link-mobile"]')).toBeNull()
    expect(host.textContent).not.toContain('jd.com')
  })
})
