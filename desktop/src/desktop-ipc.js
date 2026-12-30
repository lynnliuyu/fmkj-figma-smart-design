'use strict'

// 网页端可调用的桌面动作（#296 / LYN-57）。
//
// 依赖注入是为了让脚本测试不启动 Electron 也能跑（与 ha/bridge.js 同一模式）：
// ipcMain、来源校验、动作实现都由 main.js 传入。
//
// 安全边界：
//   - 每个通道都必须通过 fromTrusted（顶层框架是工作台服务器或客户端本地页）；
//   - set-theme 只接受 light / dark，主进程再归一化一次；
//   - open-external 只走已有的 openExternal（内置协议白名单），不在这里放开新能力。

const { normalizeTheme } = require('./window-chrome')
const { normalizeRelativeRoute } = require('./lib/urls')

function registerDesktopIpc({ ipcMain, fromTrusted, actions } = {}) {
  if (!ipcMain || typeof ipcMain.handle !== 'function') throw new Error('IPC_MAIN_REQUIRED')
  if (typeof fromTrusted !== 'function') throw new Error('GUARD_REQUIRED')
  if (!actions || typeof actions !== 'object') throw new Error('ACTIONS_REQUIRED')

  const guard = (handler) => (event, ...args) => {
    if (!fromTrusted(event)) throw new Error('FORBIDDEN')
    return handler(event, ...args)
  }

  ipcMain.handle('desktop:check-updates', guard((event) => actions.checkForUpdates(event)))
  ipcMain.handle('desktop:open-settings', guard((event) => actions.openSettings(event)))
  ipcMain.handle('desktop:open-external', guard((event, url) => actions.openExternal(String(url), event)))
  ipcMain.handle('desktop:retry', guard((event) => actions.retry(event)))
  ipcMain.handle(
    'desktop:set-theme',
    guard((event, theme, source) => actions.setTheme(normalizeTheme(theme), normalizeTheme(source) || 'system', event)),
  )
  ipcMain.handle('desktop:new-window', guard((event) => actions.newWindow(event)))
  ipcMain.handle('desktop:clear-cache', guard((event) => actions.clearCache(event)))
  ipcMain.handle('desktop:show-about', guard((event) => actions.showAbout(event)))
  ipcMain.handle('desktop:open-in-browser', guard((event) => actions.openInBrowser(event)))
  ipcMain.handle('desktop:copy-link', guard((event) => actions.copyLink(event)))
  ipcMain.handle('desktop:copy-deep-link', guard((event) => actions.copyDeepLink(event)))
  ipcMain.handle(
    'desktop:navigate',
    guard((event, pathname) => {
      const route = normalizeRelativeRoute(pathname)
      if (!route) return { ok: false, error: 'INVALID_ROUTE' }
      return actions.navigate(route, event)
    }),
  )
  ipcMain.handle(
    'desktop:print-to-pdf',
    guard((event, options) => actions.printToPdf(options && typeof options === 'object' ? options : {}, event)),
  )
  ipcMain.handle(
    'desktop:save-batch-directory',
    guard((event, payload) => actions.saveBatchDirectory(payload && typeof payload === 'object' ? payload : {}, event)),
  )
  // 渲染层收到主进程 desktop:go-back 后立即回执，告知主进程取消降级定时器并交由前端 runLeaveGuard 处理（#849）。
  if (typeof ipcMain.on === 'function' && typeof actions.ackGoBack === 'function') {
    ipcMain.on('desktop:go-back-ack', (event, requestId) => {
      if (!fromTrusted(event)) return
      if (typeof requestId !== 'string' || !requestId || requestId.length > 64) return
      actions.ackGoBack(requestId, event)
    })
  }
}

module.exports = { registerDesktopIpc }
