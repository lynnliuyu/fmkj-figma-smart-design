// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EEVEE_TWIN3D_PROTOCOL_VERSION } from '@/lib/twin3d-payload'
import {
  TWIN3D_PREHYDRATION_KEY,
  buildTwin3dPrehydrationScript,
  type Twin3dPrehydrationBuffer,
} from '@/lib/twin3d-prehydration'
import { createDomHarness } from '@/test-utils/commerce-fixtures'

import { Twin3dIframeViewport } from './Twin3dIframeViewport'

const dom = createDomHarness()

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<!doctype html><html><body></body></html>', { status: 200 })),
  )
  dom.mount()
})

afterEach(() => {
  const hostWin = window as Window & { [TWIN3D_PREHYDRATION_KEY]?: Twin3dPrehydrationBuffer }
  hostWin[TWIN3D_PREHYDRATION_KEY]?.stop?.()
  dom.unmountSync()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PR #865 r2 · Twin3dIframeViewport 预水合 twin:ready 竞态守卫', () => {
  it('twin:loading_progress 先于 twin:ready 到达时立即升格 ready，且 onReady 仅触发一次', () => {
    const onReady = vi.fn()
    const onLoadingProgress = vi.fn()

    dom.renderSync(
      <Twin3dIframeViewport
        mode="hero"
        payload={null}
        initialHostOrigin={window.location.origin}
        plan="reference_residence_110"
        onReady={onReady}
        onLoadingProgress={onLoadingProgress}
      />,
    )

    const host = dom.slot('twin3d-iframe-host')
    const iframe = dom.q<HTMLIFrameElement>('iframe')
    expect(host?.getAttribute('data-ready')).toBe('false')
    expect(iframe).not.toBeNull()
    const sourceWin = iframe!.contentWindow
    const origin = window.location.origin

    // 不可信来源/源域的 loading_progress 不得升格 ready
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          source: sourceWin,
          data: {
            protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
            kind: 'twin:loading_progress',
            percent: 25,
            stage: 'shell',
            loadedCount: 1,
            totalCount: 4,
            loadedBytes: 100,
            totalBytes: 400,
            done: false,
          },
        }),
      )
    })
    expect(onReady).not.toHaveBeenCalled()
    expect(host?.getAttribute('data-ready')).toBe('false')

    // 可信 loading_progress 先到达 -> 立刻升格 ready 并回调 onReady + onLoadingProgress
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin,
          source: sourceWin,
          data: {
            protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
            kind: 'twin:loading_progress',
            percent: 30,
            stage: 'shell',
            loadedCount: 1,
            totalCount: 4,
            loadedBytes: 120,
            totalBytes: 400,
            done: false,
          },
        }),
      )
    })
    expect(host?.getAttribute('data-ready')).toBe('true')
    expect(onReady).toHaveBeenCalledTimes(1)
    expect(onLoadingProgress).toHaveBeenCalledTimes(1)

    // 随后 twin:ready 抵达，不应重复触发 onReady
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin,
          source: sourceWin,
          data: {
            protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
            kind: 'twin:ready',
            planId: 'reference_residence_110',
            entityCount: 12,
          },
        }),
      )
    })
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it('消费并清理 SSR 预水合缓冲中的 twin:ready，过滤伪造来源且仅触发一次 onReady', () => {
    const onReady = vi.fn()
    const origin = window.location.origin
    const hostWin = window as Window & { [TWIN3D_PREHYDRATION_KEY]?: Twin3dPrehydrationBuffer }

    // 安装内联预水合缓冲脚本（模拟 page.tsx 首屏执行）
    new Function(buildTwin3dPrehydrationScript(origin))()
    expect(hostWin[TWIN3D_PREHYDRATION_KEY]).toBeDefined()

    // 先插入伪造来源与错误 origin 的消息
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://spoof.example',
        source: window,
        data: {
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:ready',
          planId: 'fake',
          entityCount: 1,
        },
      }),
    )
    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: window,
        data: {
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:ready',
          planId: 'spoofed_same_origin_source',
          entityCount: 1,
        },
      }),
    )
    // 只有错源消息被脚本拒收，同源非 iframe source 会在消费时被 isTrustedTwinMessageEvent 拒收
    expect(hostWin[TWIN3D_PREHYDRATION_KEY]?.queue).toHaveLength(1)

    // 先创建真实 iframe（模拟 SSR 输出），在 React 挂载前提前推入来自该 iframe 的 twin:ready
    const preMountedIframe = document.createElement('iframe')
    document.body.appendChild(preMountedIframe)
    const iframeWin = preMountedIframe.contentWindow!
    hostWin[TWIN3D_PREHYDRATION_KEY]!.queue.push({
      origin,
      source: iframeWin,
      data: {
        protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
        kind: 'twin:ready',
        planId: 'reference_residence_110',
        entityCount: 10,
      },
    })

    // 挂载 Twin3dIframeViewport 并让其 ref.contentWindow 指向同一 window 验证 source 精确匹配
    const origGetter = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: () => iframeWin,
    })
    try {
      dom.renderSync(
        <Twin3dIframeViewport
          mode="hero"
          payload={null}
          initialHostOrigin={origin}
          plan="reference_residence_110"
          onReady={onReady}
        />,
      )
    } finally {
      if (origGetter) {
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', origGetter)
      }
      preMountedIframe.remove()
    }

    expect(hostWin[TWIN3D_PREHYDRATION_KEY]).toBeUndefined()
    expect(dom.slot('twin3d-iframe-host')?.getAttribute('data-ready')).toBe('true')
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it('同源 iframe 已挂载 window.__EEVEE_3D__.engine 时直接升格 ready，跨域异常静默忽略', () => {
    const onReady = vi.fn()
    const origin = window.location.origin
    const origGetter = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')

    // 1. 跨域 SecurityError 不崩溃、不误报 ready
    const crossOriginWin = {
      get location() {
        throw new DOMException('Blocked cross-origin frame', 'SecurityError')
      },
    }
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: () => crossOriginWin,
    })
    try {
      dom.renderSync(
        <Twin3dIframeViewport
          mode="hero"
          payload={null}
          initialHostOrigin={origin}
          plan="reference_residence_110"
          onReady={onReady}
        />,
      )
      expect(dom.slot('twin3d-iframe-host')?.getAttribute('data-ready')).toBe('false')
      expect(onReady).not.toHaveBeenCalled()

      // 2. 同源已挂载 __EEVEE_3D__.engine 时，切换 plan 或触发 onLoad 立即升格 ready
      const sameOriginMountedWin = {
        location: { origin },
        __EEVEE_3D__: { engine: {} },
      }
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        get: () => sameOriginMountedWin,
      })
      dom.remount()
      dom.renderSync(
        <Twin3dIframeViewport
          mode="hero"
          payload={null}
          initialHostOrigin={origin}
          plan="villa_180"
          onReady={onReady}
        />,
      )
      expect(dom.slot('twin3d-iframe-host')?.getAttribute('data-ready')).toBe('true')
      expect(onReady).toHaveBeenCalledTimes(1)
    } finally {
      if (origGetter) {
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', origGetter)
      }
    }
  })
})
