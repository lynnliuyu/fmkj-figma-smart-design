'use strict'

// 无边框窗口壳的配置（#296 / LYN-57 + #303 Linear 双主题同步）。
//
// 纯函数、不 require('electron')，脚本测试可以直接跑：
//   - Windows：隐藏老式标题栏（titleBarStyle: 'hidden'）+ 原生窗口按钮覆盖层
//     （titleBarOverlay），高度 40px，配色跟随 Linear 浅/深双主题；
//   - macOS：hiddenInset + trafficLightPosition，红黄绿三点落在 40px 顶栏里；
//   - 其它平台：只隐藏菜单栏，保留系统默认标题栏。

/** 顶栏 / 覆盖层高度（Windows 窗口按钮与网页拖动条同高） */
const TITLE_BAR_HEIGHT = 40

/**
 * Linear 浅色与深色两套原生覆盖层配色（与根 DESIGN.md / styles.css 严格一致）。
 * Light: topbar/sidebar #f5f6f6 + ink #111318
 * Dark:  topbar/sidebar #0f1011 + ink #f7f8f8
 */
const TITLE_BAR_THEMES = Object.freeze({
  light: Object.freeze({ color: '#f5f6f6', symbolColor: '#111318' }),
  dark: Object.freeze({ color: '#0f1011', symbolColor: '#f7f8f8' }),
})

/** 窗口启动/创建底色（与 Light --canvas / Dark --canvas 一致，消除切屏闪黑/闪白）。 */
const WINDOW_BACKGROUNDS = Object.freeze({
  light: '#f6f7f7',
  dark: '#08090a',
})

/** 只接受 light / dark，其它一律 null（IPC 边界不信任网页传值）。 */
function normalizeTheme(theme) {
  return theme === 'light' || theme === 'dark' ? theme : null
}

/** Windows 覆盖层配色；theme 非法时返回 null。 */
function titleBarOverlayFor(theme) {
  const key = normalizeTheme(theme)
  if (!key) return null
  return { ...TITLE_BAR_THEMES[key], height: TITLE_BAR_HEIGHT }
}

/** BrowserWindow 背景底色；默认跟随 light。 */
function windowBackgroundFor(theme) {
  const key = normalizeTheme(theme) ?? 'light'
  return WINDOW_BACKGROUNDS[key]
}

/** 各平台的 BrowserWindow 无边框选项。 */
function chromeOptionsFor(platform) {
  if (platform === 'darwin') {
    return {
      titleBarStyle: 'hiddenInset',
      // 三点中心落在 40px 顶栏的垂直中线上，左侧留出的拖动区在 CSS 里是 78px（>=76px）。
      trafficLightPosition: { x: 14, y: 12 },
    }
  }
  if (platform === 'win32') {
    return {
      titleBarStyle: 'hidden',
      titleBarOverlay: titleBarOverlayFor('light'),
      autoHideMenuBar: true,
    }
  }
  // Linux 等平台：没有 titleBarOverlay，仍然不显示老式菜单栏。
  return { autoHideMenuBar: true }
}

module.exports = {
  TITLE_BAR_HEIGHT,
  TITLE_BAR_THEMES,
  WINDOW_BACKGROUNDS,
  chromeOptionsFor,
  normalizeTheme,
  titleBarOverlayFor,
  windowBackgroundFor,
}
