// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

import { buildReloginHref, ModalErrorAlert } from './auth-expired-alert'
import { PointMapDialogs } from './editor-dialogs'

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
})
