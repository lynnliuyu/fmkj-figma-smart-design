// @vitest-environment happy-dom
import React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _p,
    ...rest
  }: Record<string, unknown> & { href: string }) => (
    <a href={href} {...rest}>
      {children as React.ReactNode}
    </a>
  ),
}))

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { unoptimized: _u, priority: _p, ...rest } = props
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt="" {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)} />
  },
}))

vi.mock('@/app/(frontend)/(workspace)/projects/[id]/overview-2d-stage', () => ({
  Overview2dStage: () => <div data-slot="mock-2d-stage" />,
}))

vi.mock('@/app/(frontend)/(workspace)/projects/[id]/overview-2d-lightbox', () => ({
  Overview2dLightbox: () => null,
}))

vi.mock('@/components/scaled-deck-iframe', () => ({
  ScaledDeckIframe: () => <div data-slot="mock-deck-iframe" />,
}))

vi.mock('@/components/twin-3d/Twin3dFramelessChrome', () => ({
  Twin3dFramelessStage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useTwin3dFramelessState: () => ({
    resetForReload: vi.fn(),
    handleReady: vi.fn(),
    handleViewModeChanged: vi.fn(),
    handleSmartPanelStateChange: vi.fn(),
    handleFirstPersonTourStateChange: vi.fn(),
  }),
}))

vi.mock('@/components/twin-3d/Twin3dIframeViewport', () => ({
  Twin3dIframeViewport: () => <div data-slot="mock-3d-viewport" />,
}))

import { DemoProjectOverview } from '@/app/(frontend)/demo/_components/demo-project-overview'
import type { PlannerCatalogItem } from '@/lib/owner-planner'
import * as fx from '@/test-utils/ui-fixtures'

const INITIAL_SLIM_CATALOG: PlannerCatalogItem[] = [
  {
    id: 'p-dl-1',
    name: 'Yeelight T3 智能筒灯',
    sku: 'YL-T3',
    deviceType: 'downlight',
    priceYuan: 129,
    unit: '套',
    brand: 'Yeelight',
    imageUrl: null,
    hasJdLink: false,
    hasTaobaoUrl: false,
    hasTaobaoTpwd: false,
  },
]

const FULL_CATALOG: PlannerCatalogItem[] = [
  ...INITIAL_SLIM_CATALOG,
  {
    id: 'p-dl-2',
    name: 'Yeelight T4 升级筒灯',
    sku: 'YL-T4',
    deviceType: 'downlight',
    priceYuan: 229,
    unit: '套',
    brand: 'Yeelight',
    imageUrl: null,
    hasJdLink: false,
    hasTaobaoUrl: false,
    hasTaobaoTpwd: false,
  },
  {
    id: 'p-dl-aq',
    name: 'Aqara 筒灯 T2',
    sku: 'AQ-T2',
    deviceType: 'downlight',
    priceYuan: 199,
    unit: '套',
    brand: 'Aqara',
    imageUrl: null,
    hasJdLink: false,
    hasTaobaoUrl: false,
    hasTaobaoTpwd: false,
  },
]

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function queryDialog(selector: string) {
  return document.body.querySelector<HTMLElement>(selector)
}

function openDownlightSwap(dom: ReturnType<typeof fx.createDomHarness>) {
  dom.click('[data-slot="demo-quote-edit-btn"]')
  dom.click('[data-slot="demo-swap-product-downlight"]')
}

describe('DemoProjectOverview lazy catalog fetch & SwapProductDialog states', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  beforeEach(() => {
    fx.stubBrowserApis('animate')
    dom = fx.createDomHarness('div')
  })

  afterEach(() => {
    dom.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('打开更换弹窗时展示加载态（绝不闪现残缺候选），不带 eco 参数请求共享缓存并去重并发', async () => {
    const deferred = createDeferred<Response>()
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => deferred.promise)
    vi.stubGlobal('fetch', fetchMock)

    dom.render(
      <DemoProjectOverview
        slug="110"
        catalog={INITIAL_SLIM_CATALOG}
        initialCandidateCounts={{ downlight: 3 }}
      />,
    )

    // 先切换生态再点击更换商品，两次触发应共享同一个在途请求且 URL 不含 eco 参数
    const aqaraBtn = dom
      .qa('[data-slot="demo-ecosystem-switcher"] button')
      .find((b) => b.textContent?.includes('Aqara'))!
    dom.click(aqaraBtn)
    openDownlightSwap(dom)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/demo/catalog?house=110')
    expect(queryDialog('[data-slot="swap-catalog-loading"]')).not.toBeNull()
    expect(queryDialog('[data-slot="swap-candidate-item"]')).toBeNull()

    await act(async () => {
      deferred.resolve(
        new Response(JSON.stringify({ items: FULL_CATALOG }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      await deferred.promise
    })
    await fx.flushMicrotasks(4)

    expect(queryDialog('[data-slot="swap-catalog-loading"]')).toBeNull()
    expect(queryDialog('[data-slot="swap-catalog-error"]')).toBeNull()
    expect(document.body.querySelectorAll('[data-slot="swap-candidate-item"]').length).toBe(3)
  })

  it('接口返回空数组但初始 catalog 非空时视为失败并允许弹窗内重试恢复', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: FULL_CATALOG }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    dom.render(
      <DemoProjectOverview
        slug="110"
        catalog={INITIAL_SLIM_CATALOG}
        initialCandidateCounts={{ downlight: 3 }}
      />,
    )

    openDownlightSwap(dom)
    await fx.flushMicrotasks(6)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(queryDialog('[data-slot="swap-catalog-error"]')).not.toBeNull()
    expect(queryDialog('[data-slot="swap-candidate-item"]')).toBeNull()
    // 未覆盖初始选型报价（筒灯单价仍为 ¥129，未清零为待选型）
    expect(dom.slot('overview-quote-total')?.textContent).not.toBe('待选型')

    const retryBtn = queryDialog('[data-slot="swap-catalog-retry"]')
    expect(retryBtn).not.toBeNull()
    await dom.clickAsync(retryBtn!, 6)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(queryDialog('[data-slot="swap-catalog-error"]')).toBeNull()
    expect(document.body.querySelectorAll('[data-slot="swap-candidate-item"]').length).toBe(3)
  })

  it('卸载时主动 abort 在途请求且忽略迟到的旧响应', async () => {
    const req1 = createDeferred<Response>()
    const signals: AbortSignal[] = []
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal)
      return req1.promise
    })
    vi.stubGlobal('fetch', fetchMock)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    dom.render(
      <DemoProjectOverview
        slug="110"
        catalog={INITIAL_SLIM_CATALOG}
        initialCandidateCounts={{ downlight: 3 }}
      />,
    )

    openDownlightSwap(dom)
    expect(signals).toHaveLength(1)
    expect(signals[0]?.aborted).toBe(false)

    // 切换生态不会绕过单飞锁
    const aqaraBtn = dom
      .qa('[data-slot="demo-ecosystem-switcher"] button')
      .find((b) => b.textContent?.includes('Aqara'))!
    dom.click(aqaraBtn)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // 卸载时自动 abort 在途请求
    dom.unmount()
    expect(signals[0]?.aborted).toBe(true)

    // 迟到的旧响应即使 resolve 也不应触发任何 React 状态更新错误
    await act(async () => {
      req1.resolve(
        new Response(JSON.stringify({ items: FULL_CATALOG }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      await req1.promise
    })
    await fx.flushMicrotasks(4)
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('网络失败后展示错误与重试按钮，重试时进入加载态并在成功后渲染完整候选', async () => {
    const errDeferred = createDeferred<Response>()
    const okDeferred = createDeferred<Response>()
    const signals: AbortSignal[] = []
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal)
      return signals.length === 1 ? errDeferred.promise : okDeferred.promise
    })
    vi.stubGlobal('fetch', fetchMock)

    dom.render(
      <DemoProjectOverview
        slug="110"
        catalog={INITIAL_SLIM_CATALOG}
        initialCandidateCounts={{ downlight: 3 }}
      />,
    )
    openDownlightSwap(dom)

    await act(async () => {
      errDeferred.reject(new Error('network down'))
      await errDeferred.promise.catch(() => {})
    })
    await fx.flushMicrotasks(6)

    expect(queryDialog('[data-slot="swap-catalog-error"]')).not.toBeNull()
    expect(queryDialog('[data-slot="swap-candidate-item"]')).toBeNull()

    dom.click(queryDialog('[data-slot="swap-catalog-retry"]')!)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(queryDialog('[data-slot="swap-catalog-loading"]')).not.toBeNull()

    await act(async () => {
      okDeferred.resolve(
        new Response(JSON.stringify({ items: FULL_CATALOG }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      await okDeferred.promise
    })
    await fx.flushMicrotasks(6)

    expect(queryDialog('[data-slot="swap-catalog-error"]')).toBeNull()
    expect(queryDialog('[data-slot="swap-catalog-loading"]')).toBeNull()
    expect(document.body.querySelectorAll('[data-slot="swap-candidate-item"]').length).toBe(3)
  })
})
