// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const setThemeMock = vi.fn()
let currentResolvedTheme: 'light' | 'dark' = 'light'

vi.mock('next-themes', () => ({
  ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useTheme: () => ({
    theme: currentResolvedTheme,
    resolvedTheme: currentResolvedTheme,
    setTheme: setThemeMock,
  }),
}))

import { ThemeProvider } from './theme-provider'

describe('ThemeProvider (#528 D6)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    setThemeMock.mockReset()
    currentResolvedTheme = 'light'
    document.documentElement.removeAttribute('data-theme')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  it('移除裸按 D 键全局切深浅色，保留 Cmd/Ctrl+J 切换并同步 html[data-theme]', async () => {
    await act(async () => {
      root.render(
        <ThemeProvider>
          <div>内容</div>
        </ThemeProvider>,
      )
    })

    expect(document.documentElement.getAttribute('data-theme')).toBe('light')

    // 裸按 d / D 均不触发切换
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }))
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'D', shiftKey: true, bubbles: true }),
      )
    })
    expect(setThemeMock).not.toHaveBeenCalled()

    // Cmd+J / Ctrl+J 正常切换
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', metaKey: true, bubbles: true }))
    })
    expect(setThemeMock).toHaveBeenCalledTimes(1)
    expect(setThemeMock).toHaveBeenLastCalledWith('dark')

    // 输入框内按 Ctrl+J 不误触
    const input = document.createElement('input')
    document.body.append(input)
    try {
      input.focus()
      await act(async () => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true }),
        )
      })
      expect(setThemeMock).toHaveBeenCalledTimes(1)
    } finally {
      input.remove()
    }
  })
})
