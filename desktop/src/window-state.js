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

/** 窗口至少有一部分落在某个显示器内（拔掉外接屏后不会跑到屏幕外） */
function isVisibleOnSomeDisplay(bounds) {
  return screen.getAllDisplays().some(({ workArea: area }) => {
    return (
      bounds.x < area.x + area.width - 64 &&
      bounds.x + bounds.width > area.x + 64 &&
      bounds.y >= area.y - 8 &&
      bounds.y < area.y + area.height - 64
    )
  })
}

function loadWindowState() {
  const saved = readJson(STATE_FILE, {})
  const display = screen.getPrimaryDisplay()
  const workArea = display.workArea || { x: 0, y: 0, ...display.workAreaSize }
  const defaults = defaultWindowBounds(workArea)
  const hasSavedSize = Number.isFinite(Number(saved.width)) && Number(saved.width) > 0 && Number.isFinite(Number(saved.height)) && Number(saved.height) > 0
  if (!hasSavedSize) {
    return { bounds: defaults, isMaximized: Boolean(saved.isMaximized) }
  }
  const width = Math.min(Math.max(Number(saved.width), MIN_SIZE.width), workArea.width)
  const height = Math.min(Math.max(Number(saved.height), MIN_SIZE.height), workArea.height)
  const bounds = { width, height }
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y) && isVisibleOnSomeDisplay({ x: saved.x, y: saved.y, width, height })) {
    bounds.x = saved.x
    bounds.y = saved.y
  } else {
    bounds.x = defaults.x
    bounds.y = defaults.y
  }
  return { bounds, isMaximized: Boolean(saved.isMaximized) }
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

module.exports = { DEFAULT_BOUNDS_MIN, DEFAULT_BOUNDS_MAX, MIN_SIZE, defaultWindowBounds, loadWindowState, trackWindowState }
