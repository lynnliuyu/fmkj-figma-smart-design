'use strict'

// 桌面端窗口内核加固纯逻辑（#849）：
// 不直接 require('electron')，可由 desktop/scripts/test-kernel-hardening.mjs 在纯 Node 下完整单测：
//   1. will-prevent-unload 原生中文确认框（解决有未保存改动时关不掉/F5失灵/更新重启卡死）；
//   2. 启动恢复安全守卫（仅上次正常退出且非崩溃/黑名单页才恢复，避免循环白屏）；
//   3. setWindowOpenHandler 外链跳转直通（同源 /go/* 直接走系统浏览器不弹空子窗）；
//   4. 鼠标侧键 / Alt+← / Cmd+[ 后退走 desktop:go-back 离开守卫 + 无 ACK 降级原生后退。

const WILL_PREVENT_UNLOAD_DIALOG = Object.freeze({
  type: 'question',
  title: '离开确认',
  message: '当前页面有未保存修改，确定离开吗？',
  detail: '离开或关闭当前页面后，未保存的更改将会丢失。',
  buttons: ['离开', '取消'],
  defaultId: 1,
  cancelId: 1,
  noLink: true,
})

/**
 * 处理 Electron webContents 的 `will-prevent-unload` 同步事件：
 * 弹出原生中文确认框；用户选择「离开」（index 0）时调用 `event.preventDefault()` 放行关闭/刷新/更新重启。
 */
function handleWillPreventUnload(event, { dialog, win } = {}) {
  if (!event || typeof event.preventDefault !== 'function' || !dialog || typeof dialog.showMessageBoxSync !== 'function') {
    return false
  }
  const hasAliveWin = Boolean(win && (typeof win.isDestroyed !== 'function' || !win.isDestroyed()))
  let choice = 1
  try {
    choice = hasAliveWin
      ? dialog.showMessageBoxSync(win, WILL_PREVENT_UNLOAD_DIALOG)
      : dialog.showMessageBoxSync(WILL_PREVENT_UNLOAD_DIALOG)
  } catch {
    return false
  }
  if (choice === 0) {
    event.preventDefault()
    return true
  }
  return false
}

/**
 * 判定 `setWindowOpenHandler` 对目标 URL 的处理策略：
 * - 同源 `/go/*` 外链中转（京东/淘宝跳转）或非同源链接 → `'external'`（直接交系统浏览器并 deny，不建空子窗）；
 * - 其余同源链接 → `'allow'`，并附带是否需降级原生标题栏标志。
 */
function decideWindowOpenAction(
  url,
  { serverOrigin, isSameOrigin, isExternalRedirectPath, shouldUseNativeTitleBarForChildUrl },
) {
  if (isExternalRedirectPath(url, serverOrigin)) {
    return { action: 'external', reason: 'same-origin-go-redirect' }
  }
  if (isSameOrigin(url, serverOrigin)) {
    return {
      action: 'allow',
      nativeTitleBar: Boolean(shouldUseNativeTitleBarForChildUrl && shouldUseNativeTitleBarForChildUrl(url)),
    }
  }
  return { action: 'external', reason: 'cross-origin' }
}

/**
 * 启动恢复与正常退出标记控制器（防崩溃/白屏循环）：
 * - 仅当上次 session.json 显式带有 `cleanExit: true`、同服务器且路径通过 `shouldRememberVisitPath` 时恢复；
 * - 启动消费时立即落盘 `cleanExit: false`，确保若本次启动页即崩溃或强杀，下次自动回安全首页；
 * - 渲染进程异常退出（render-process-gone）时清空 `lastPath` 并标记崩溃态，即便随后从离线页点关闭也不恢复故障页；
 * - 正常退出（will-quit）时同步刷新防抖并写入 `cleanExit: true`。
 */
function createSessionRestoreController({
  readJson,
  writeJson,
  sessionFile = 'session.json',
  getServerUrl,
  shouldRememberVisitPath,
  isSameOrigin,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  debounceMs = 800,
}) {
  let saveTimer = null
  let currentLastPath = null
  let rendererCrashed = false

  function clearTimer() {
    if (saveTimer !== null) {
      clearTimeoutFn(saveTimer)
      saveTimer = null
    }
  }

  function consumeInitialRestoreUrl() {
    const server = getServerUrl()
    const saved = readJson(sessionFile, {}) || {}
    let restoredUrl = null
    let restoredPath = null

    if (
      saved.cleanExit === true &&
      saved.server === server &&
      typeof saved.lastPath === 'string' &&
      saved.lastPath.startsWith('/') &&
      saved.lastPath !== '/'
    ) {
      try {
        const parsed = new URL(saved.lastPath, server)
        if (shouldRememberVisitPath(parsed.pathname) && isSameOrigin(parsed.href, server)) {
          restoredUrl = parsed.href
          restoredPath = `${parsed.pathname}${parsed.search}`
        }
      } catch {
        restoredUrl = null
      }
    }

    currentLastPath = restoredPath
    rendererCrashed = false
    // 立刻将磁盘标记置为未正常退出：如果恢复页引发白屏/闪退/强杀，下次重启不再恢复它
    writeJson(sessionFile, { server, lastPath: restoredPath, cleanExit: false })
    return restoredUrl
  }

  function recordVisit(url) {
    const server = getServerUrl()
    if (!isSameOrigin(url, server)) return false
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      return false
    }
    if (!shouldRememberVisitPath(parsed.pathname)) return false
    rendererCrashed = false
    currentLastPath = `${parsed.pathname}${parsed.search}`
    clearTimer()
    saveTimer = setTimeoutFn(() => {
      saveTimer = null
      writeJson(sessionFile, { server: getServerUrl(), lastPath: currentLastPath, cleanExit: false })
    }, debounceMs)
    return true
  }

  function markRendererCrashed() {
    clearTimer()
    rendererCrashed = true
    currentLastPath = null
    writeJson(sessionFile, { server: getServerUrl(), lastPath: null, cleanExit: false })
  }

  function markCleanExit({ currentUrl = '', isLocalPage, forceClear = false } = {}) {
    clearTimer()
    const onLocalFallback =
      Boolean(forceClear) || Boolean(currentUrl && typeof isLocalPage === 'function' && isLocalPage(currentUrl))
    const safeLastPath = rendererCrashed || onLocalFallback ? null : currentLastPath
    writeJson(sessionFile, { server: getServerUrl(), lastPath: safeLastPath, cleanExit: true })
  }

  function resetForServerChange() {
    clearTimer()
    rendererCrashed = false
    currentLastPath = null
    writeJson(sessionFile, { server: getServerUrl(), lastPath: null, cleanExit: false })
  }

  return {
    consumeInitialRestoreUrl,
    recordVisit,
    markRendererCrashed,
    markCleanExit,
    resetForServerChange,
  }
}

/**
 * 鼠标侧键 / Alt+← / Cmd+[ 后退守卫控制器：
 * - 非同源工作台页、本地离线页或原生标题栏子窗直接原生 `navigationHistory.goBack()`；
 * - 同源前端 SPA 页发送 `desktop:go-back`（带 `requestId`）让渲染层经 `runLeaveGuard` 后退；
 * - 若渲染层未在 `fallbackDelayMs` 内发回 `desktop:go-back-ack`（如 /admin、旧版服务端或异常页），自动降级原生后退。
 */
function createGuardedGoBackController({
  getServerUrl,
  isSameOrigin,
  shouldUseNativeTitleBarForChildUrl,
  fallbackDelayMs = 250,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) {
  let seq = 0
  const pending = new Map()

  function requestGoBack(win) {
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) {
      return { ok: false, mode: 'noop' }
    }
    const contents = win.webContents
    const history = contents && contents.navigationHistory
    if (!history || typeof history.canGoBack !== 'function' || !history.canGoBack()) {
      return { ok: false, mode: 'noop' }
    }

    const currentUrl = typeof contents.getURL === 'function' ? contents.getURL() : ''
    const isSpaEligible =
      isSameOrigin(currentUrl, getServerUrl()) &&
      !(shouldUseNativeTitleBarForChildUrl && shouldUseNativeTitleBarForChildUrl(currentUrl)) &&
      typeof contents.send === 'function'

    if (!isSpaEligible) {
      history.goBack()
      return { ok: true, mode: 'native' }
    }

    seq += 1
    const requestId = `gb-${seq}`
    const webContentsId = contents.id
    const timer = setTimeoutFn(() => {
      pending.delete(requestId)
      if (typeof win.isDestroyed === 'function' && win.isDestroyed()) return
      if (typeof contents.isDestroyed === 'function' && contents.isDestroyed()) return
      if (history.canGoBack()) history.goBack()
    }, fallbackDelayMs)

    pending.set(requestId, { timer, webContentsId })
    contents.send('desktop:go-back', requestId)
    return { ok: true, mode: 'guarded', requestId }
  }

  function acknowledgeGoBack(requestId, senderWebContentsId) {
    if (typeof requestId !== 'string' || !pending.has(requestId)) return false
    const entry = pending.get(requestId)
    if (entry.webContentsId !== senderWebContentsId) return false
    clearTimeoutFn(entry.timer)
    pending.delete(requestId)
    return true
  }

  function cancelForWebContents(webContentsId) {
    let canceled = 0
    for (const [id, entry] of pending.entries()) {
      if (entry.webContentsId === webContentsId) {
        clearTimeoutFn(entry.timer)
        pending.delete(id)
        canceled += 1
      }
    }
    return canceled
  }

  return {
    requestGoBack,
    acknowledgeGoBack,
    cancelForWebContents,
    pendingCount: () => pending.size,
  }
}

module.exports = {
  WILL_PREVENT_UNLOAD_DIALOG,
  handleWillPreventUnload,
  decideWindowOpenAction,
  createSessionRestoreController,
  createGuardedGoBackController,
}
