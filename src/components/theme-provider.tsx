'use client'

import * as React from 'react'
import { ThemeProvider as NextThemesProvider, useTheme } from 'next-themes'

type ThemeProviderProps = React.ComponentProps<typeof NextThemesProvider>

function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      {...props}
    >
      <ThemeHotkey />
      {children}
    </NextThemesProvider>
  )
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  return (
    target.isContentEditable ||
    Boolean(target.closest('[contenteditable="true"]')) ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  )
}

/**
 * 主题快捷键与 DOM 属性同步（#528 D6）：
 * - 移除裸按 D 键全局切深浅色，避免在画布/列表操作时误触闪屏；
 * - 保留 Cmd/Ctrl+J 全局切换（若 WorkspaceShell 已拦截则尊重 event.defaultPrevented 不重复切换）；
 * - 同步更新 `<html data-theme>`，与 head 首屏脚本保持一致。
 */
function ThemeHotkey() {
  const { resolvedTheme, setTheme } = useTheme()

  React.useEffect(() => {
    if (resolvedTheme === 'light' || resolvedTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', resolvedTheme)
    }
  }, [resolvedTheme])

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) {
        return
      }

      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return
      }

      if (event.key?.toLowerCase() !== 'j') {
        return
      }

      if (isTypingTarget(event.target) || isTypingTarget(document.activeElement)) {
        return
      }

      event.preventDefault()
      setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
    }

    window.addEventListener('keydown', onKeyDown)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [resolvedTheme, setTheme])

  return null
}

export { ThemeProvider }
