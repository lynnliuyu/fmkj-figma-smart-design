// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: vi.fn() }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
  ToastViewport: ({ children }: { children?: React.ReactNode }) => children,
}))

vi.mock('@/components/workspace-chrome', () => ({
  useWorkspaceChrome: () => ({
    sidebarCollapsed: false,
    setSidebarCollapsed: vi.fn(),
    activeRightPanel: 'none',
  }),
}))

vi.mock('@/board/canvas/board-canvas', () => ({
  BoardCanvas: () => React.createElement('div', { 'data-testid': 'mock-board-canvas' }),
}))

vi.mock('./display-profile-action', () => ({
  setDisplayProfile: vi.fn(async () => ({ ok: true as const })),
}))

vi.mock('../quotes/actions', () => ({
  createQuoteFromProject: vi.fn(),
  syncQuoteFromPointMap: vi.fn(),
}))

import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createPoint, createSheet } from '@/board/packs/smart-home/ops'
import { compactScene } from '@/lib/point-scene'
import { buildReloginHref, ModalErrorAlert } from './auth-expired-alert'
import { PointMapDialogs } from './editor-dialogs'
import { draftKey } from './editor-model'
import { PointMapEditor } from './point-map-editor'

describe('401 弹窗一键重登组件与防开放重定向 (#472)', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    window.history.replaceState({}, '', '/projects/proj-472/point-map?sheet=s1')
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('buildReloginHref 严格校验相对路径，拦截外部域名、双斜杠、反斜杠、控制字符与 /login 自套娃', () => {
    expect(buildReloginHref('/projects/p1/point-map?sheet=s1')).toBe(
      '/login?from=%2Fprojects%2Fp1%2Fpoint-map%3Fsheet%3Ds1',
    )
    expect(buildReloginHref('https://evil.example/phish', '/projects/p1/twin-3d')).toBe(
      '/login?from=%2Fprojects%2Fp1%2Ftwin-3d',
    )
    expect(buildReloginHref('//evil.example/phish', '/projects/p1/point-map')).toBe(
      '/login?from=%2Fprojects%2Fp1%2Fpoint-map',
    )
    expect(buildReloginHref('/\\evil.example', '/projects/p1/point-map')).toBe(
      '/login?from=%2Fprojects%2Fp1%2Fpoint-map',
    )
    expect(buildReloginHref('/projects/p1\r\nLocation: evil', '/projects/p1/point-map')).toBe(
      '/login?from=%2Fprojects%2Fp1%2Fpoint-map',
    )
    expect(buildReloginHref('javascript:alert(1)', 'https://evil.example')).toBe(
      '/login?from=%2Fprojects',
    )
    expect(buildReloginHref('/login?from=/projects/p1', '/projects/p1/point-map')).toBe(
      '/login?from=%2Fprojects%2Fp1%2Fpoint-map',
    )
  })

  it('401 态在红字下方展示「去重新登录」主按钮并携带当前安全相对路径；非 401 错误不展示按钮', () => {
    act(() => {
      root.render(
        React.createElement(ModalErrorAlert, {
          dataSlot: 'point-map-standardize-error',
          message: '登录已过期，请重新登录',
          requiresRelogin: true,
          fallbackPath: '/projects/proj-472/point-map',
        }),
      )
    })

    const alert = host.querySelector('[data-slot="point-map-standardize-error"]')!
    expect(alert.textContent).toContain('登录已过期，请重新登录')
    const reloginLink = alert.querySelector<HTMLAnchorElement>('[data-slot="auth-relogin-button"]')!
    expect(reloginLink).not.toBeNull()
    expect(reloginLink.textContent).toContain('去重新登录')
    expect(reloginLink.getAttribute('href')).toBe(
      '/login?from=%2Fprojects%2Fproj-472%2Fpoint-map%3Fsheet%3Ds1',
    )

    // 常规 502 错误不展示重登按钮
    act(() => {
      root.render(
        React.createElement(ModalErrorAlert, {
          dataSlot: 'point-map-standardize-error',
          message: '上游图像服务繁忙，请稍后重试',
          requiresRelogin: false,
          fallbackPath: '/projects/proj-472/point-map',
        }),
      )
    })
    expect(host.querySelector('[data-slot="auth-relogin-button"]')).toBeNull()
    expect(host.textContent).toContain('上游图像服务繁忙')
  })

  it('PointMapDialogs 的「规范复刻」与「AI 智能布点」弹窗在 401 时均渲染「去重新登录」主按钮', () => {
    const noop = async () => {}
    const setNoop = () => {}
    act(() => {
      root.render(
        React.createElement(PointMapDialogs, {
          projectId: 'proj-472',
          renaming: null,
          setRenaming: setNoop,
          renameSheet: setNoop,
          confirmDelete: null,
          setConfirmDelete: setNoop,
          snap: { elements: [], sheets: [], areas: [], points: [] },
          deleteSheet: setNoop,
          calib: null,
          setCalib: setNoop,
          applyCalibration: setNoop,
          quotePickerOpen: false,
          setQuotePickerOpen: setNoop,
          scope: 'all',
          quotes: [],
          activeQuote: null,
          syncingQuote: false,
          syncQuote: noop,
          autoGenOpen: true,
          setAutoGenOpen: setNoop,
          autoGenScope: 'current',
          setAutoGenScope: setNoop,
          activeSheet: null,
          autoGenIncludeLighting: true,
          setAutoGenIncludeLighting: setNoop,
          autoGenAnnotationMode: 'preserve_and_supplement',
          setAutoGenAnnotationMode: setNoop,
          activeSheetId: 'sh-1',
          smartPointsCost: 2,
          smartGenerating: false,
          smartGenStage: null,
          smartGenError: '登录已过期，请重新登录',
          smartGenAuthExpired: true,
          runAutoGeneratePoints: noop,
          standardizeConfirmSheetId: 'sh-1',
          standardizing: false,
          setStandardizeConfirmSheetId: setNoop,
          standardizeCost: 2,
          standardizeError: '登录已过期，请重新登录',
          standardizeAuthExpired: true,
          runStandardize: noop,
          aiStyleOpen: false,
          setAiStyleOpen: setNoop,
          aiStyleSource: null,
          aiCopilot: false,
        }),
      )
    })

    const smartErr = document.body.querySelector('[data-slot="point-map-smart-gen-error"]')!
    const smartBtn = smartErr.querySelector<HTMLAnchorElement>('[data-slot="auth-relogin-button"]')!
    expect(smartBtn).not.toBeNull()
    expect(smartBtn.textContent).toContain('去重新登录')
    expect(smartBtn.getAttribute('href')).toBe(
      '/login?from=%2Fprojects%2Fproj-472%2Fpoint-map%3Fsheet%3Ds1',
    )

    const stdErr = document.body.querySelector('[data-slot="point-map-standardize-error"]')!
    const stdBtn = stdErr.querySelector<HTMLAnchorElement>('[data-slot="auth-relogin-button"]')!
    expect(stdBtn).not.toBeNull()
    expect(stdBtn.textContent).toContain('去重新登录')
    expect(stdBtn.getAttribute('href')).toBe(
      '/login?from=%2Fprojects%2Fproj-472%2Fpoint-map%3Fsheet%3Ds1',
    )
  })

  it('红线 3：带内嵌图片的真实 PointMapEditor 确认规范复刻时图片上传返回 401，立即落盘本地草稿并展示「去重新登录」按钮；重试返回 502 时隐藏按钮', async () => {
    vi.useFakeTimers()
    localStorage.clear()
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }

    const sheetRes = createSheet(
      { objects: [] },
      { name: '一层平面', fileId: 'sheet-inline', mediaId: 'm1' },
    )
    const withPt = createPoint(
      sheetRes.doc,
      { symbolId: 'switch-2', sizeCm: null, real: false, data: { deviceType: 'switch-2' } },
      { x: 100, y: 100 },
    )
    const inlineDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII='
    const inlineScene = compactScene(encodeDoc(withPt.doc), {
      'sheet-inline': {
        id: 'sheet-inline',
        dataURL: inlineDataUrl,
        mimeType: 'image/png',
        created: 1,
      },
    })

    let uploadStatus = 401
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('data:')) {
        return new Response(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }))
      }
      if (url.endsWith('/point-map/sheets')) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: uploadStatus === 401 ? '登录已过期，请重新登录' : '图片服务暂不可用',
          }),
          { status: uploadStatus, headers: { 'Content-Type': 'application/json' } },
        )
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    try {
      await act(async () => {
        root.render(
          React.createElement(PointMapEditor, {
            projectId: 'proj-472',
            projectName: '测试项目',
            platform: null,
            initialScene: inlineScene,
            serverRevision: 'rev-1',
            warnings: [],
            needsSave: true,
            products: [],
            initialDefaults: {},
            quotes: [],
            readOnly: false,
            plugins: { smartSelect: false, dwg: false, roomInsights: false, proposal: true },
          }),
        )
        await Promise.resolve()
      })

      const moreTrigger = host.querySelector<HTMLButtonElement>(
        '[data-slot="point-map-more-menu-trigger"]',
      )!
      expect(moreTrigger).not.toBeNull()
      await act(async () => {
        moreTrigger.click()
        await Promise.resolve()
      })

      const stdTrigger = document.body.querySelector<HTMLButtonElement>(
        '[data-slot="point-map-standardize-button"]',
      )!
      expect(stdTrigger).not.toBeNull()
      await act(async () => {
        stdTrigger.click()
        await Promise.resolve()
      })

      // 未触及 1 秒防抖定时器前，本地草稿为空
      expect(localStorage.getItem(draftKey('proj-472'))).toBeNull()

      const confirmBtn = document.body.querySelector<HTMLButtonElement>(
        '[data-slot="point-map-confirm-standardize"]',
      )!
      expect(confirmBtn).not.toBeNull()

      // 第 1 次点击确认规范复刻：内嵌图片上传接口返回 401
      await act(async () => {
        confirmBtn.click()
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
      })

      // 立即写入本地草稿（未推进防抖定时器）且弹窗展示「去重新登录」按钮
      expect(localStorage.getItem(draftKey('proj-472'))).not.toBeNull()
      const errBox = document.body.querySelector('[data-slot="point-map-standardize-error"]')!
      expect(errBox).not.toBeNull()
      const reloginBtn = errBox.querySelector<HTMLAnchorElement>(
        '[data-slot="auth-relogin-button"]',
      )
      expect(reloginBtn).not.toBeNull()
      expect(reloginBtn!.textContent).toContain('去重新登录')
      expect(reloginBtn!.getAttribute('href')).toBe(
        '/login?from=%2Fprojects%2Fproj-472%2Fpoint-map%3Fsheet%3Ds1',
      )

      // 第 2 次重试：图片上传接口返回 502（非 401），重登按钮立刻消失
      uploadStatus = 502
      await act(async () => {
        confirmBtn.click()
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
      })
      const errBoxRetry = document.body.querySelector('[data-slot="point-map-standardize-error"]')!
      expect(errBoxRetry).not.toBeNull()
      expect(errBoxRetry.querySelector('[data-slot="auth-relogin-button"]')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
      localStorage.clear()
    }
  })
})
