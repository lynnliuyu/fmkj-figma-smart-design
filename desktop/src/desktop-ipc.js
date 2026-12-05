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

function registerDesktopIpc({ ipcMain, fromTrusted, actions } = {}) {
  if (!ipcMain || typeof ipcMain.handle !== 'function') throw new Error('IPC_MAIN_REQUIRED')
  if (typeof fromTrusted !== 'function') throw new Error('GUARD_REQUIRED')
  if (!actions || typeof actions !== 'object') throw new Error('ACTIONS_REQUIRED')

  const guard = (handler) => (event, ...args) => {
    if (!fromTrusted(event)) throw new Error('FORBIDDEN')
    return handler(event, ...args)
  }

  ipcMain.handle('desktop:check-updates', guard(() => actions.checkForUpdates()))
  ipcMain.handle('desktop:open-settings', guard(() => actions.openSettings()))
  ipcMain.handle('desktop:open-external', guard((_event, url) => actions.openExternal(String(url))))
  ipcMain.handle('desktop:retry', guard((event) => actions.retry(event)))
  ipcMain.handle(
    'desktop:set-theme',
    guard((_event, theme, source) => actions.setTheme(normalizeTheme(theme), normalizeTheme(source) || 'system')),
  )
  ipcMain.handle('desktop:new-window', guard(() => actions.newWindow()))
  ipcMain.handle('desktop:clear-cache', guard(() => actions.clearCache()))
  ipcMain.handle('desktop:show-about', guard(() => actions.showAbout()))
  ipcMain.handle('desktop:open-in-browser', guard(() => actions.openInBrowser()))
  ipcMain.handle('desktop:copy-link', guard(() => actions.copyLink()))
}

module.exports = { registerDesktopIpc }
