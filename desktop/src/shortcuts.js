'use strict'

// Windows / Linux 不再挂可见菜单栏后，原本由菜单 accelerator 提供的快捷键
// 全部改由主进程的 before-input-event 处理。这里只做「按键 → 动作名」的映射，
// 纯函数，脚本测试可以直接跑（#296 / LYN-57）。
//
// 放行范围刻意保持与旧菜单一致：
//   Ctrl+R / Ctrl+Shift+R / F5      重新加载 / 强制重新加载
//   Ctrl+1..5                       项目 / 产品库 / 能力中心 / 积分 / 设置
//   Ctrl+, / Ctrl+P / Ctrl+N        服务器设置 / 打印 / 新建窗口
//   Ctrl+= / Ctrl+- / Ctrl+0        缩放
//   F12 / Ctrl+Shift+I              开发者工具
//   Ctrl+Shift+O / Ctrl+Shift+C     浏览器打开当前页 / 复制链接
//   Alt+Left / Alt+Right            后退 / 前进

const NAV_PATHS = Object.freeze({
  1: '/projects',
  2: '/products',
  3: '/capabilities',
  4: '/membership',
  5: '/settings',
})

function isMod(input, platform) {
  return platform === 'darwin' ? input.meta === true : input.control === true
}

/**
 * @param {{type?: string, key?: string, control?: boolean, meta?: boolean, shift?: boolean, alt?: boolean, isAutoRepeat?: boolean}} input
 * @param {string} platform
 * @returns {string|null} 动作名，未命中返回 null
 */
function matchShortcut(input, platform = process.platform) {
  if (!input || input.type !== 'keyDown' || input.isAutoRepeat) return null
  const key = typeof input.key === 'string' ? input.key : ''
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
    if (key === 'O' || key === 'o') return 'openInBrowser'
    if (key === 'C' || key === 'c') return 'copyLink'
    return null
  }

  if (key === 'r' || key === 'R') return 'reload'
  if (key === ',') return 'openSettings'
  if (key === 'p' || key === 'P') return 'print'
  if (key === 'n' || key === 'N') return 'newWindow'
  if (key === '=' || key === '+') return 'zoomIn'
  if (key === '-') return 'zoomOut'
  if (key === '0') return 'zoomReset'

  const nav = NAV_PATHS[key]
  return nav ? `navigate:${nav}` : null
}

module.exports = { matchShortcut, NAV_PATHS }
