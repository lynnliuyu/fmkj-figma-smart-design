'use strict'

const { screen } = require('electron')
const { readJson, writeJson } = require('./store')

const STATE_FILE = 'window-state.json'
const DEFAULT_BOUNDS_MIN = { width: 1280, height: 820 }
const DEFAULT_BOUNDS_MAX = { width: 1680, height: 1040 }
const MIN_SIZE = { width: 1024, height: 680 }

/** 首次启动（无已保存窗口尺寸时）按主屏可用工作区的约 90% 居中打开（限幅 1280×820 ~ 1680×1040） */
function defaultWindowBounds(workArea) {
  const rawW = Number(workArea?.width)
  const rawH = Number(workArea?.height)
  const areaWidth = Math.max(Number.isFinite(rawW) && rawW > 0 ? rawW : 1440, MIN_SIZE.width)
  const areaHeight = Math.max(Number.isFinite(rawH) && rawH > 0 ? rawH : 900, MIN_SIZE.height)
  const clampedW = Math.min(
    DEFAULT_BOUNDS_MAX.width,
    Math.max(DEFAULT_BOUNDS_MIN.width, Math.round(areaWidth * 0.9)),
  )
  const clampedH = Math.min(
    DEFAULT_BOUNDS_MAX.height,
    Math.max(DEFAULT_BOUNDS_MIN.height, Math.round(areaHeight * 0.9)),
  )
  const width = Math.min(clampedW, areaWidth)
  const height = Math.min(clampedH, areaHeight)
  const baseX = Number.isFinite(Number(workArea?.x)) ? Number(workArea.x) : 0
  const baseY = Number.isFinite(Number(workArea?.y)) ? Number(workArea.y) : 0
  return {
    width,
    height,
    x: baseX + Math.max(0, Math.round((areaWidth - width) / 2)),
    y: baseY + Math.max(0, Math.round((areaHeight - height) / 2)),
  }
}

function workAreaOf(display) {
  if (!display) return { x: 0, y: 0, width: 1440, height: 900 }
  if (display.workArea && Number.isFinite(Number(display.workArea.width)) && Number.isFinite(Number(display.workArea.height))) {
    return {
      x: Number.isFinite(Number(display.workArea.x)) ? Number(display.workArea.x) : 0,
      y: Number.isFinite(Number(display.workArea.y)) ? Number(display.workArea.y) : 0,
      width: Number(display.workArea.width),
      height: Number(display.workArea.height),
    }
  }
  const size = display.workAreaSize || { width: 1440, height: 900 }
  return { x: 0, y: 0, width: Number(size.width) || 1440, height: Number(size.height) || 900 }
}

function overlapArea(a, b) {
  const left = Math.max(a.x, b.x)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const top = Math.max(a.y, b.y)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  if (right <= left || bottom <= top) return 0
  return (right - left) * (bottom - top)
}

/** 找到已保存窗口所属的显示器（按与 workArea 相交面积最大，且至少有可见区域留在屏内）。 */
function findOwningDisplay(bounds, displays) {
  let best = null
  let bestArea = 0
  for (const display of displays || []) {
    const area = workAreaOf(display)
    const visible =
      bounds.x < area.x + area.width - 64 &&
      bounds.x + bounds.width > area.x + 64 &&
      bounds.y >= area.y - 8 &&
      bounds.y < area.y + area.height - 64
    if (!visible) continue
    const intersection = overlapArea(bounds, area)
    if (intersection > bestArea) {
      bestArea = intersection
      best = display
    }
  }
  return best
}

/**
 * 纯函数：按所属显示器 workArea 约束已保存窗口尺寸与坐标（无 Electron 依赖，单测可直跑）。
 * 外接屏拔掉或窗口越界时退回主屏 workArea 居中；在副屏上保留副屏完整可用空间。
 */
function resolveWindowBounds(saved, displays, primaryDisplay) {
  const primaryArea = workAreaOf(primaryDisplay)
  const defaults = defaultWindowBounds(primaryArea)
  const savedW = Number(saved?.width)
  const savedH = Number(saved?.height)
  const hasSavedSize = Number.isFinite(savedW) && savedW > 0 && Number.isFinite(savedH) && savedH > 0
  if (!hasSavedSize) {
    return { bounds: defaults, isMaximized: Boolean(saved?.isMaximized) }
  }

  const hasSavedPos = Number.isFinite(Number(saved?.x)) && Number.isFinite(Number(saved?.y))
  const owning = hasSavedPos
    ? findOwningDisplay(
        { x: Number(saved.x), y: Number(saved.y), width: savedW, height: savedH },
        Array.isArray(displays) && displays.length > 0 ? displays : primaryDisplay ? [primaryDisplay] : [],
      )
    : null

  const targetArea = owning ? workAreaOf(owning) : primaryArea
  const width = Math.min(Math.max(Math.round(savedW), Math.min(MIN_SIZE.width, targetArea.width)), targetArea.width)
  const height = Math.min(Math.max(Math.round(savedH), Math.min(MIN_SIZE.height, targetArea.height)), targetArea.height)

  if (owning && hasSavedPos) {
    const maxX = targetArea.x + Math.max(0, targetArea.width - width)
    const maxY = targetArea.y + Math.max(0, targetArea.height - height)
    return {
      bounds: {
        width,
        height,
        x: Math.min(Math.max(Math.round(Number(saved.x)), targetArea.x), maxX),
        y: Math.min(Math.max(Math.round(Number(saved.y)), targetArea.y), maxY),
      },
      isMaximized: Boolean(saved?.isMaximized),
    }
  }

  return {
    bounds: {
      width,
      height,
      x: targetArea.x + Math.max(0, Math.round((targetArea.width - width) / 2)),
      y: targetArea.y + Math.max(0, Math.round((targetArea.height - height) / 2)),
    },
    isMaximized: Boolean(saved?.isMaximized),
  }
}

function loadWindowState() {
  const saved = readJson(STATE_FILE, {})
  const primary = screen.getPrimaryDisplay()
  const displays = screen.getAllDisplays()
  return resolveWindowBounds(saved, displays, primary)
}

function trackWindowState(win) {
  let timer = null
  const save = () => {
    if (win.isDestroyed()) return
    writeJson(STATE_FILE, { ...win.getNormalBounds(), isMaximized: win.isMaximized() || win.isFullScreen() })
  }
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(save, 500)
  }
  win.on('resize', schedule)
  win.on('move', schedule)
  win.on('close', () => {
    clearTimeout(timer)
    save()
  })
}

module.exports = {
  DEFAULT_BOUNDS_MIN,
  DEFAULT_BOUNDS_MAX,
  MIN_SIZE,
  defaultWindowBounds,
  findOwningDisplay,
  loadWindowState,
  resolveWindowBounds,
  trackWindowState,
}
