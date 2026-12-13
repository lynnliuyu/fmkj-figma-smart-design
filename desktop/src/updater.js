'use strict'

const { compareVersions, parseUpdateFeed } = require('./lib/urls')

const FIRST_CHECK_DELAY = 3 * 1000
const CHECK_INTERVAL = 2 * 60 * 60 * 1000
const FEED_TIMEOUT_MS = 15 * 1000
const NO_CACHE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  Pragma: 'no-cache',
})

function loadElectron() {
  return require('electron')
}

function loadSecurityOpenExternal() {
  return require('./security').openExternal
}

function loadElectronUpdater() {
  return require('electron-updater').autoUpdater
}

function normalizeVersion(version) {
  const text = String(version ?? '')
    .trim()
    .replace(/^v/i, '')
  return text || null
}

function formatVersion(version) {
  const text = normalizeVersion(version)
  return text ? `v${text}` : ''
}

function buildFeedUrl(baseUrl, feedFile, timestamp) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '')
  const url = new URL(`${cleanBase}/${feedFile}`)
  url.searchParams.set('noCache', Number(timestamp).toString(32))
  return url.href
}

/**
 * 更新策略：
 * - Windows 打包版：重启 3 秒后自动检查（运行期每 2 小时复检），发现新版本立即提示并后台下载，
 *   同步更新任务栏进度条，下载完立即提示重启安装；下载遇阻时提供下载页兜底。
 * - macOS 打包版：未使用 Apple 开发者证书签名时系统不允许自动替换应用，
 *   每次重启 3 秒内无缓存检查 latest-mac.yml，发现新版本立即提示前往下载页。
 * - 开发未打包模式：启动不自动弹窗，菜单手动「检查更新」仍全链路可用。
 * 更新文件来自「服务器地址 + /downloads/desktop」。
 */
function createUpdater({
  getFeedUrl,
  getDownloadPageUrl,
  getWindow,
  openExternal,
  electron,
  loadAutoUpdater = loadElectronUpdater,
  platform = process.platform,
  timers = globalThis,
  now = () => Date.now(),
  logger = console,
}) {
  const { app, dialog, net } = electron || loadElectron()
  const openExternalLink = openExternal || loadSecurityOpenExternal()
  const autoInstall = platform === 'win32' && Boolean(app.isPackaged)
  let autoUpdater = null
  let checking = false
  let manual = false
  let downloadedVersion = null
  let downloadingVersion = null
  let downloadingManual = false
  let downloadErrorHandled = false
  let promptedAvailableVersion = null
  let promptedErrorVersion = null
  let activeWindow = null
  let firstCheckTimer = null
  let intervalTimer = null

  function targetWindow() {
    if (activeWindow && !activeWindow.isDestroyed()) return activeWindow
    const win = getWindow()
    return win && !win.isDestroyed() ? win : null
  }

  function message(options) {
    const win = targetWindow()
    return Promise.resolve(win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
  }

  function safePrompt(promise) {
    return Promise.resolve(promise).catch((error) => {
      logger.warn('[updater]', friendlyError(error))
    })
  }

  function setProgress(value) {
    const win = targetWindow()
    if (win && typeof win.setProgressBar === 'function') win.setProgressBar(value)
  }

  function friendlyError(error) {
    const text = String((error && error.message) || error || '')
    if (/404/.test(text)) return '服务器上还没有发布新的安装包。'
    if (/ENOTFOUND|ECONN|ETIMEDOUT|ERR_INTERNET|ERR_NAME|net::/i.test(text)) return '网络连接失败，请稍后再试。'
    return text.slice(0, 200) || '未知错误'
  }

  async function promptRestart(version) {
    const { response } = await message({
      type: 'info',
      title: '更新已就绪',
      message: `新版本 ${formatVersion(version)} 已下载完成，立即重启完成更新`,
      detail: '请先保存正在编辑的内容。选择「稍后」将在下次退出客户端时自动安装更新。',
      buttons: ['立即重启', '稍后'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response === 0) {
      const scheduleImmediate = timers.setImmediate || setImmediate
      scheduleImmediate(() => autoUpdater.quitAndInstall())
    }
  }

  async function promptDownloadFallback(version, error) {
    const { response } = await message({
      type: 'warning',
      title: '自动更新下载遇阻',
      message: `新版本 ${formatVersion(version)} 自动下载失败`,
      detail: `${friendlyError(error)} 可前往下载页手动下载安装包完成更新。`,
      buttons: ['前往下载页', '稍后'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response === 0) openExternalLink(getDownloadPageUrl())
  }

  function getAutoUpdater() {
    if (autoUpdater) return autoUpdater
    autoUpdater = loadAutoUpdater()
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.requestHeaders = { ...NO_CACHE_HEADERS }
    autoUpdater.logger = {
      info() {},
      debug() {},
      warn: (...args) => logger.warn(...args),
      error: (...args) => logger.error(...args),
    }

    autoUpdater.on('update-available', (info) => {
      const version = normalizeVersion(info && info.version)
      downloadingVersion = version
      downloadingManual = manual
      if (!version) return
      if (!manual && promptedAvailableVersion === version) return
      promptedAvailableVersion = version
      safePrompt(
        message({
          type: 'info',
          title: '发现新版本',
          message: `发现新版本 ${formatVersion(version)}，正在后台自动下载更新，完成后将提示重启安装`,
          detail: `当前版本 ${formatVersion(app.getVersion())}。你可以继续使用，任务栏会同步显示下载进度。`,
          buttons: ['我知道了'],
        }),
      )
    })

    autoUpdater.on('update-not-available', () => {
      downloadingVersion = null
      downloadingManual = false
      if (!manual) return
      safePrompt(
        message({
          type: 'info',
          title: '检查更新',
          message: '已是最新版本',
          detail: `当前版本 ${formatVersion(app.getVersion())}`,
          buttons: ['好的'],
        }),
      )
    })

    autoUpdater.on('download-progress', (progress) => {
      const percent = Number(progress && progress.percent)
      if (!Number.isFinite(percent)) return
      setProgress(Math.max(0, Math.min(1, percent / 100)))
    })

    autoUpdater.on('update-downloaded', (info) => {
      setProgress(-1)
      const version = normalizeVersion(info && info.version) || downloadingVersion
      downloadingVersion = null
      downloadingManual = false
      if (!version) return
      downloadedVersion = version
      safePrompt(promptRestart(version))
    })

    autoUpdater.on('error', (error) => {
      setProgress(-1)
      logger.warn('[updater]', friendlyError(error))
      const failedVersion = downloadingVersion
      const wasManualDownload = downloadingManual
      downloadingVersion = null
      downloadingManual = false
      if (!failedVersion) return
      downloadErrorHandled = true
      if (!wasManualDownload && promptedErrorVersion === failedVersion) return
      promptedErrorVersion = failedVersion
      safePrompt(promptDownloadFallback(failedVersion, error))
    })

    return autoUpdater
  }

  async function readFeed() {
    const feedFile = platform === 'darwin' ? 'latest-mac.yml' : 'latest.yml'
    const feedUrl = buildFeedUrl(getFeedUrl(), feedFile, now())
    const response = await net.fetch(feedUrl, {
      cache: 'no-store',
      headers: { ...NO_CACHE_HEADERS },
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    })
    if (response.status === 404) return { version: null }
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return parseUpdateFeed(await response.text())
  }

  async function check({ manual: isManual = false, window: callerWindow = null } = {}) {
    activeWindow = callerWindow && !callerWindow.isDestroyed() ? callerWindow : null
    if (downloadedVersion && autoUpdater) {
      if (isManual) await promptRestart(downloadedVersion)
      activeWindow = null
      return
    }
    if (checking) {
      if (isManual) {
        await message({ type: 'info', title: '检查更新', message: '正在检查更新，请稍候', buttons: ['好的'] })
      }
      activeWindow = null
      return
    }
    checking = true
    manual = isManual
    downloadErrorHandled = false
    try {
      if (autoInstall) {
        const updater = getAutoUpdater()
        updater.requestHeaders = { ...NO_CACHE_HEADERS }
        updater.setFeedURL({ provider: 'generic', url: getFeedUrl() })
        const result = await updater.checkForUpdates()
        if (result && result.downloadPromise && typeof result.downloadPromise.catch === 'function') {
          result.downloadPromise.catch(() => {})
        }
        return
      }
      const feed = await readFeed()
      const remoteVersion = normalizeVersion(feed && feed.version)
      if (remoteVersion && compareVersions(remoteVersion, app.getVersion()) > 0) {
        if (isManual || promptedAvailableVersion !== remoteVersion) {
          promptedAvailableVersion = remoteVersion
          const { response } = await message({
            type: 'info',
            title: '发现新版本',
            message: `发现新版本 ${formatVersion(remoteVersion)}，前往下载更新`,
            detail: `当前版本 ${formatVersion(app.getVersion())}。前往下载页获取新安装包，覆盖安装后登录状态和设置都会保留。`,
            buttons: ['前往下载页', '稍后'],
            defaultId: 0,
            cancelId: 1,
          })
          if (response === 0) openExternalLink(getDownloadPageUrl())
        }
      } else if (isManual) {
        await message({
          type: 'info',
          title: '检查更新',
          message: remoteVersion ? '已是最新版本' : '暂未发布新版本',
          detail: `当前版本 ${formatVersion(app.getVersion())}`,
          buttons: ['好的'],
        })
      }
    } catch (error) {
      if (isManual && !downloadErrorHandled) {
        await message({
          type: 'warning',
          title: '检查更新失败',
          message: '暂时无法检查更新',
          detail: friendlyError(error),
          buttons: ['好的'],
        })
      } else if (!downloadErrorHandled) {
        logger.warn('[updater]', friendlyError(error))
      }
    } finally {
      checking = false
      manual = false
      activeWindow = null
    }
  }

  function stop() {
    if (firstCheckTimer != null) {
      timers.clearTimeout(firstCheckTimer)
      firstCheckTimer = null
    }
    if (intervalTimer != null) {
      timers.clearInterval(intervalTimer)
      intervalTimer = null
    }
  }

  function start() {
    if (!app.isPackaged) return // 开发模式不自动检查，菜单里仍可手动检查
    stop()
    firstCheckTimer = timers.setTimeout(() => {
      firstCheckTimer = null
      void check()
    }, FIRST_CHECK_DELAY)
    intervalTimer = timers.setInterval(() => {
      void check()
    }, CHECK_INTERVAL)
  }

  return { check, start, stop }
}

module.exports = {
  createUpdater,
  FIRST_CHECK_DELAY,
  CHECK_INTERVAL,
}
