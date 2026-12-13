'use strict'

// Windows / Linux 不再挂可见菜单栏后，原本由菜单 accelerator 提供的快捷键
// 全部改由主进程的 before-input-event 处理。这里只做「按键 → 动作名」的映射，
// 纯函数，脚本测试可以直接跑（#296 / LYN-57）。
//
// 放行范围（#296 / #528）：
//   Ctrl+R / Ctrl+Shift+R / F5      重新加载 / 强制重新加载
//   Ctrl+1..7                       项目 / 产品库 / 能力中心 / 积分 / 设置 / AI 助手 / HomeAssistant
//   Ctrl+, / Ctrl+P / Ctrl+N        服务器设置 / 打印 / 新建窗口
//   Ctrl+Shift+= / - / 0            整窗 UI 缩放（所有页面生效）
//   Ctrl+= / - / 0                  普通页面缩放；在 /point-map 或 /twin-3d 放行给画布缩放
//   F12 / Ctrl+Shift+I              开发者工具
//   Ctrl+Shift+O / Ctrl+Shift+C     复制客户端深链 / 复制分享链接
//   Alt+Left / Alt+Right            后退 / 前进

const NAV_PATHS = Object.freeze({
  1: '/projects',
  2: '/products',
  3: '/capabilities',
  4: '/membership',
  5: '/settings',
  6: '/ai',
  7: '/smart-home',
})

function isMod(input, platform) {
  return platform === 'darwin' ? input.meta === true : input.control === true
}

/** 当前路由是否处于交互画布（2D 点位图 / 3D 智控空间），此时放行 Cmd/Ctrl+0/=/− 给画布缩放。 */
function isCanvasZoomRoute(urlOrPath) {
  if (typeof urlOrPath !== 'string' || !urlOrPath) return false
  let pathname = urlOrPath
  try {
    if (/^[a-z][a-z0-9+.-]*:/i.test(urlOrPath)) {
      pathname = new URL(urlOrPath).pathname
    }
  } catch {
    // 忽略解析异常，按原串匹配
  }
  return /\/(point-map|twin-3d)(?:\/|$)/i.test(pathname)
}

/**
 * @param {{type?: string, key?: string, code?: string, control?: boolean, meta?: boolean, shift?: boolean, alt?: boolean, isAutoRepeat?: boolean}} input
 * @param {string} platform
 * @param {{url?: string}} [options]
 * @returns {string|null} 动作名，未命中返回 null
 */
function matchShortcut(input, platform = process.platform, options = {}) {
  if (!input || input.type !== 'keyDown' || input.isAutoRepeat) return null
  const key = typeof input.key === 'string' ? input.key : ''
  const code = typeof input.code === 'string' ? input.code : ''
  const mod = isMod(input, platform)
  const shift = input.shift === true
  const alt = input.alt === true

  // Alt+Left / Alt+Right（macOS 习惯用 Cmd+[ / ]，由原生菜单负责）
  if (alt && !mod && platform !== 'darwin') {
    if (key === 'ArrowLeft') return 'back'
    if (key === 'ArrowRight') return 'forward'
  }

  if (!mod) {
    if (key === 'F5') return shift ? 'forceReload' : 'reload'
    if (key === 'F12') return 'toggleDevTools'
    return null
  }

  if (shift) {
    if (key === 'R' || key === 'r') return 'forceReload'
    if (key === 'I' || key === 'i') return 'toggleDevTools'
    if (key === 'O' || key === 'o') return 'copyDeepLink'
    if (key === 'C' || key === 'c') return 'copyLink'
    // 整窗 UI 缩放：Cmd/Ctrl+Shift+=/−/0（兼容美式键盘 Shift+=→'+'、Shift+-→'_'、Shift+0→')' 及物理 code）
    if (key === '+' || key === '=' || code === 'Equal' || code === 'NumpadAdd') return 'zoomIn'
    if (key === '_' || key === '-' || code === 'Minus' || code === 'NumpadSubtract') return 'zoomOut'
    if (key === ')' || key === '0' || code === 'Digit0' || code === 'Numpad0') return 'zoomReset'
    return null
  }

  if (key === 'r' || key === 'R') return 'reload'
  if (key === ',') return 'openSettings'
  if (key === 'p' || key === 'P') return 'print'
  if (key === 'n' || key === 'N') return 'newWindow'

  const canvasRoute = isCanvasZoomRoute(options && options.url)
  if (!canvasRoute) {
    if (key === '=' || key === '+' || code === 'Equal' || code === 'NumpadAdd') return 'zoomIn'
    if (key === '-' || code === 'Minus' || code === 'NumpadSubtract') return 'zoomOut'
    if (key === '0' || code === 'Digit0' || code === 'Numpad0') return 'zoomReset'
  }

  const nav = NAV_PATHS[key]
  return nav ? `navigate:${nav}` : null
}

module.exports = { matchShortcut, isCanvasZoomRoute, NAV_PATHS }
