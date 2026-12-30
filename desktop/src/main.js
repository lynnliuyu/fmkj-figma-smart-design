'use strict'

// 繁梦空间桌面客户端主进程：用原生窗口加载繁梦空间服务器上的工作台。

const path = require('node:path')
const { fileURLToPath, pathToFileURL } = require('node:url')
const { app, BrowserWindow, Menu, Notification, clipboard, dialog, ipcMain, nativeTheme, net, safeStorage, screen, session, shell } = require('electron')

// 客户端显示名从「繁梦空间」改成 Eevee 后，Electron 的默认 userData 目录也会跟着变。
// 必须在 app.whenReady() 之前、任何 config/store 读写之前迁移，否则新版会先在新目录
// 写入空设置，老用户会掉登录、重置窗口位置，私有部署地址也会丢。
// 注意：这里不能调 app.getPath('userData')，它会把新目录连同 GPUCache 直接建出来；
// 用 appData + app.getName() 算出目标路径，迁移完再让 store 走正常的 userData。
const { migrateLegacyUserData } = require('./migrate-user-data')
migrateLegacyUserData({
  appDataPath: app.getPath('appData'),
  userDataPath: path.join(app.getPath('appData'), app.getName()),
})

const config = require('./config')
const { readJson, writeJson } = require('./store')
const { MIN_SIZE, defaultWindowBounds, loadWindowState, trackWindowState } = require('./window-state')
const { buildAppMenu } = require('./menu')
const {
  chromeOptionsFor,
  normalizeTheme,
  resolveInitialTheme,
  shouldUseNativeTitleBarForChildUrl,
  titleBarOverlayFor,
  windowBackgroundFor,
} = require('./window-chrome')
const { isCanvasZoomRoute, matchShortcut } = require('./shortcuts')
const { registerDesktopIpc } = require('./desktop-ipc')
const {
  ensurePdfFileName,
  isSameTrustedPrintDocument,
  writeBatchToDirectory,
  writeFileSafely,
} = require('./export-files')
const { attachContextMenu } = require('./context-menu')
const { setupDownloads } = require('./downloads')
const { createUpdater } = require('./updater')
const { configureDomesticDirectProxy } = require('./proxy')
const { hardenSession, openExternal } = require('./security')
const {
  deepLinkToUrl,
  findDeepLinkArg,
  isExternalRedirectPath,
  isSameOrigin,
  normalizeServerUrl,
  sanitizeCopyableLink,
  sanitizeDesktopRoute,
  shouldRememberVisitPath,
  urlToDeepLink,
} = require('./lib/urls')
const { createGuardedGoBackController, createSessionRestoreController, decideWindowOpenAction, handleWillPreventUnload } = require('./lib/window-guard')
const { createHaBridge } = require('./ha/bridge')
const { createTokenStore } = require('./ha/token-store')

const PROTOCOL = config.appConfig.protocol
const RENDERER_DIR = path.join(__dirname, 'renderer')
const PRELOAD = path.join(__dirname, 'preload.js')
const START_PATH = '/projects'
const SESSION_FILE = 'session.json'
const THEME_FILE = 'theme.json'
const ALLOWED_PDF_PAGE_SIZES = new Set(['A3', 'A4', 'A5', 'Legal', 'Letter', 'Tabloid'])
const isMac = process.platform === 'darwin'
const isDev = !app.isPackaged
/**
 * 网页最近一次同步并持久化的主题（#296 / #528）：
 * 冷启动前从 theme.json 与系统深浅色初始化，让 BrowserWindow 首帧 backgroundColor 与
 * Windows titleBarOverlay 直接命中暗色底，消除暗色冷启动白屏。
 */
let currentTheme = 'light'
let currentThemeSource = 'system'

/** 工作台窗口（不含设置窗口和网页里 window.open 打开的子窗口） */
const appWindows = new Set()
/** 使用原生系统标题栏的子窗口（PDF 预览 / 原图），不得写入 titleBarOverlay */
const nativeTitleBarWindows = new WeakSet()
let mainWindow = null
let mainWindowOnLocalFallback = false
let settingsWindow = null
let pendingUrl = null
let ready = false
/** webContents → 加载失败的地址 / 连续失败次数，用于离线页重试 */
const failedUrls = new WeakMap()
const retryCounts = new WeakMap()

const sessionRestore = createSessionRestoreController({
  readJson, writeJson, sessionFile: SESSION_FILE, getServerUrl: () => config.getServerUrl(), shouldRememberVisitPath, isSameOrigin,
})
const goBackGuard = createGuardedGoBackController({
  getServerUrl: () => config.getServerUrl(), isSameOrigin, shouldUseNativeTitleBarForChildUrl,
})

const updater = createUpdater({
  getFeedUrl: () => config.getUpdateFeedUrl(),
  getDownloadPageUrl: () => new URL('/download', config.getServerUrl()).href,
  getWindow: () => focusedAppWindow(),
})

// ---------------------------------------------------------------------------
// 地址与页面
// ---------------------------------------------------------------------------

function startUrl() {
  return new URL(START_PATH, config.getServerUrl()).href
}

function normalizeForCompare(filePath) {
  const normalized = path.normalize(filePath)
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}
const RENDERER_ROOT = normalizeForCompare(RENDERER_DIR + path.sep)

/** 是否为客户端自带的本地页面（离线页、服务器设置） */
function isLocalPage(url) {
  if (typeof url !== 'string' || !url.startsWith('file:')) return false
  try {
    return normalizeForCompare(fileURLToPath(url)).startsWith(RENDERER_ROOT)
  } catch {
    return false
  }
}

function isAllowedNavigation(url) {
  return isSameOrigin(url, config.getServerUrl()) || isLocalPage(url) || url === 'about:blank'
}

function rememberVisit(win, url) {
  const contents = win.webContents
  if (!isSameOrigin(url, config.getServerUrl())) return
  retryCounts.delete(contents)
  failedUrls.delete(contents)
  if (win !== mainWindow) return
  mainWindowOnLocalFallback = false
  sessionRestore.recordVisit(url)
}

// ---------------------------------------------------------------------------
// 窗口
// ---------------------------------------------------------------------------

function webPreferences() {
  return {
    preload: PRELOAD,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    spellcheck: false,
    navigateOnDragDrop: false,
    safeDialogs: true,
    additionalArguments: [`--fmkj-version=${app.getVersion()}`],
  }
}

function focusedAppWindow() {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && focused !== settingsWindow && !focused.isDestroyed()) return focused
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

function windowFromEvent(event) {
  const win = event && event.sender ? BrowserWindow.fromWebContents(event.sender) : null
  return win && !win.isDestroyed() ? win : focusedAppWindow()
}

function showMessage(win, options) {
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)
}

/** 从本地 theme.json 与系统外观初始化冷启动主题，避免深色冷启动白屏。 */
function initPersistedTheme() {
  const saved = readJson(THEME_FILE, {})
  currentThemeSource = normalizeTheme(saved.source) || 'system'
  nativeTheme.themeSource = currentThemeSource
  currentTheme = resolveInitialTheme({
    savedTheme: saved.theme,
    savedSource: currentThemeSource,
    systemShouldUseDarkColors: nativeTheme.shouldUseDarkColors,
  })
}

/**
 * 无边框窗口的菜单栏与覆盖层收敛（#296 / LYN-57）。
 * Windows / Linux 不再挂应用菜单（见 refreshMenu），这里再显式隐藏一次，
 * 保证「文件/编辑/视图…」不会露出来；macOS 保留系统原生菜单栏。
 */
function applyWindowChrome(win, { nativeTitleBar = false } = {}) {
  if (!win || win.isDestroyed()) return
  if (nativeTitleBar) nativeTitleBarWindows.add(win)
  if (!isMac) {
    if (typeof win.setMenuBarVisibility === 'function') win.setMenuBarVisibility(false)
    if (typeof win.setAutoHideMenuBar === 'function') win.setAutoHideMenuBar(true)
    if (typeof win.setMenu === 'function') win.setMenu(null)
  }
  applyTitleBarTheme(win)
}

/** Windows / 窗口背景：让覆盖层按钮与窗口背景跟随网页浅色、深色主题。 */
function applyTitleBarTheme(win) {
  if (!win || win.isDestroyed()) return
  if (typeof win.setBackgroundColor === 'function') {
    win.setBackgroundColor(windowBackgroundFor(currentTheme))
  }
  if (nativeTitleBarWindows.has(win)) return
  if (process.platform !== 'win32' || typeof win.setTitleBarOverlay !== 'function') return
  const overlay = titleBarOverlayFor(currentTheme)
  if (overlay) win.setTitleBarOverlay(overlay)
}

/** 网页通过受信任 IPC 同步主题并持久化；返回给网页当前实际生效的主题。 */
function applyTheme(theme, source = 'system') {
  const next = normalizeTheme(theme)
  if (!next) return { ok: false, theme: currentTheme }
  currentTheme = next
  currentThemeSource = normalizeTheme(source) || 'system'
  // source 是网页的偏好：只有显式 light / dark 时才固定 nativeTheme；
  // 「跟随系统」必须把 themeSource 还给 'system'，否则 OS 切主题后网页不再跟随。
  nativeTheme.themeSource = currentThemeSource
  writeJson(THEME_FILE, { theme: currentTheme, source: currentThemeSource })
  for (const win of BrowserWindow.getAllWindows()) applyTitleBarTheme(win)
  return { ok: true, theme: next }
}

function createAppWindow(url = startUrl(), { restoreState = false } = {}) {
  const state = restoreState ? loadWindowState() : null
  const primary = screen.getPrimaryDisplay()
  const fallbackBounds = defaultWindowBounds(primary.workArea || { x: 0, y: 0, ...primary.workAreaSize })
  const win = new BrowserWindow({
    ...chromeOptionsFor(process.platform, currentTheme),
    ...(state ? state.bounds : fallbackBounds),
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    title: app.name,
    show: false,
    backgroundColor: windowBackgroundFor(currentTheme),
    webPreferences: webPreferences(),
  })
  appWindows.add(win)
  applyWindowChrome(win)
  if (state) trackWindowState(win)

  let shown = false
  const show = () => {
    if (shown || win.isDestroyed()) return
    shown = true
    if (state && state.isMaximized) win.maximize()
    win.show()
  }
  win.once('ready-to-show', show)
  // 网络较慢时先显示深色窗口，避免用户以为没有打开
  setTimeout(show, 2000)

  wireAppWindow(win)
  win.on('closed', () => {
    appWindows.delete(win)
    if (mainWindow === win) mainWindow = appWindows.values().next().value || null
  })
  win.loadURL(url).catch(() => {}) // 失败由 did-fail-load 统一处理
  return win
}

function wireAppWindow(win) {
  const contents = win.webContents
  const contentsId = contents.id

  contents.on('will-prevent-unload', (event) => handleWillPreventUnload(event, { dialog, win }))
  contents.on('destroyed', () => goBackGuard.cancelForWebContents(contentsId))

  contents.on('did-fail-load', (_event, errorCode, _description, validatedURL, isMainFrame) => {
    // -3 = ERR_ABORTED：页面自己跳转或用户取消，不算失败
    if (!isMainFrame || errorCode === -3) return
    showOfflinePage(win, validatedURL, errorCode)
  })
  contents.on('did-navigate', (_event, url, httpResponseCode) => {
    if ([502, 503, 504].includes(httpResponseCode) && isSameOrigin(url, config.getServerUrl())) {
      showOfflinePage(win, url, httpResponseCode)
      return
    }
    rememberVisit(win, url)
  })
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame) rememberVisit(win, url)
  })
  contents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || win.isDestroyed()) return
    if (win === mainWindow) sessionRestore.markRendererCrashed()
    showOfflinePage(win, failedUrls.get(contents) || contents.getURL(), 'crashed')
  })
  // Windows / Linux 没有应用菜单，快捷键由主进程接管；
  // macOS 整窗缩放已改为 Cmd+Shift+0/=/−，非画布页仍支持 Cmd+0/=/− 缩放，/point-map 与 /twin-3d 放行给画布。
  if (!isMac) {
    contents.on('before-input-event', (event, input) => {
      const action = matchShortcut(input, process.platform, { url: contents.getURL() })
      if (!action) return
      event.preventDefault()
      runShortcut(action, win)
    })
  } else {
    contents.on('before-input-event', (event, input) => {
      if (!input || input.type !== 'keyDown' || input.isAutoRepeat || !input.meta || input.shift || input.alt || input.control) {
        return
      }
      if (isCanvasZoomRoute(contents.getURL())) return
      const key = typeof input.key === 'string' ? input.key : ''
      const code = typeof input.code === 'string' ? input.code : ''
      if (key === '=' || key === '+' || code === 'Equal' || code === 'NumpadAdd') {
        event.preventDefault()
        menuContext.zoom(0.1, win)
      } else if (key === '-' || code === 'Minus' || code === 'NumpadSubtract') {
        event.preventDefault()
        menuContext.zoom(-0.1, win)
      } else if (key === '0' || code === 'Digit0' || code === 'Numpad0') {
        event.preventDefault()
        menuContext.zoom(0, win)
      }
    })
  }

  win.on('app-command', (_event, cmd) => {
    if (cmd === 'browser-backward') menuContext.goBack(win)
    else if (cmd === 'browser-forward') menuContext.goForward(win)
  })

  let askingUnresponsive = false
  win.on('unresponsive', async () => {
    if (askingUnresponsive || win.isDestroyed()) return
    askingUnresponsive = true
    const { response } = await showMessage(win, {
      type: 'warning',
      title: '页面无响应',
      message: '页面长时间没有响应',
      detail: '可以继续等待，或重新加载页面（未保存的修改可能丢失）。',
      buttons: ['继续等待', '重新加载'],
      defaultId: 0,
      cancelId: 0,
    })
    askingUnresponsive = false
    if (response === 1 && !win.isDestroyed()) contents.reloadIgnoringCache()
  })
}

function showOfflinePage(win, failedUrl, code) {
  if (win.isDestroyed()) return
  if (win === mainWindow) mainWindowOnLocalFallback = true
  const server = config.getServerUrl()
  const contents = win.webContents
  failedUrls.set(contents, failedUrl && isSameOrigin(failedUrl, server) ? failedUrl : startUrl())
  const attempt = (retryCounts.get(contents) || 0) + 1
  retryCounts.set(contents, attempt)

  const page = pathToFileURL(path.join(RENDERER_DIR, 'offline.html'))
  page.searchParams.set('code', String(code))
  page.searchParams.set('host', new URL(server).host)
  // 连续失败时逐步拉长自动重试间隔：15s → 30s → 60s → 120s
  page.searchParams.set('retryIn', String(Math.min(15 * 2 ** (attempt - 1), 120)))
  contents.loadURL(page.href).catch(() => {})
  if (!win.isVisible()) win.show()
}

async function retryContents(contents) {
  if (!contents || contents.isDestroyed()) return { ok: false }
  try {
    await contents.loadURL(failedUrls.get(contents) || startUrl())
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

function reloadWindow(win, force) {
  const contents = win.webContents
  if (isLocalPage(contents.getURL())) retryContents(contents)
  else if (force) contents.reloadIgnoringCache()
  else contents.reload()
}

function focusMainWindow() {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  if (!win) {
    if (ready) mainWindow = createAppWindow()
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function openDeepLink(link) {
  const target = deepLinkToUrl(link, PROTOCOL, config.getServerUrl())
  if (!target) return
  if (!ready) {
    pendingUrl = target
    return
  }
  focusMainWindow()
  if (mainWindow) mainWindow.loadURL(target).catch(() => {})
}

function openSettingsWindow(callerWindow = null) {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus()
    return
  }
  const parent = (callerWindow && !callerWindow.isDestroyed() ? callerWindow : focusedAppWindow()) || undefined
  settingsWindow = new BrowserWindow({
    ...chromeOptionsFor(process.platform, currentTheme),
    parent,
    modal: Boolean(parent),
    width: 560,
    height: 720,
    minWidth: 480,
    minHeight: 560,
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: '服务器设置',
    show: false,
    backgroundColor: windowBackgroundFor(currentTheme),
    autoHideMenuBar: true,
    webPreferences: webPreferences(),
  })
  settingsWindow.setMenu(null)
  applyWindowChrome(settingsWindow)
  settingsWindow.once('ready-to-show', () => settingsWindow && settingsWindow.show())
  settingsWindow.on('closed', () => {
    settingsWindow = null
  })
  settingsWindow.loadFile(path.join(RENDERER_DIR, 'settings.html')).catch(() => {})
}

// ---------------------------------------------------------------------------
// 所有网页内容的安全限制
// ---------------------------------------------------------------------------

function hardenWebContents(contents) {
  contents.on('will-attach-webview', (event) => event.preventDefault())

  // 只允许在当前服务器和客户端本地页面之间跳转，其余链接及 /go/* 外链中转交给系统浏览器
  contents.on('will-navigate', (event, legacyUrl) => {
    const url = (event && event.url) || legacyUrl
    if (isExternalRedirectPath(url, config.getServerUrl())) {
      event.preventDefault()
      openExternal(url)
      return
    }
    if (isAllowedNavigation(url)) return
    event.preventDefault()
    openExternal(url)
  })
  contents.on('will-redirect', (event, legacyUrl) => {
    const url = (event && event.url) || legacyUrl
    if (event && event.isMainFrame === false) return
    if (isAllowedNavigation(url)) return
    event.preventDefault()
    openExternal(url)
  })

  // 同源 /go/*（京东/淘宝外链中转）与跨域链接直接交系统浏览器并 deny，不先弹空白 Eevee 子窗（#849）；
  // 其余同源新窗口（如打印预览）用客户端窗口打开；无应用顶栏的 PDF/原图/blob 降级原生系统标题栏。
  contents.setWindowOpenHandler(({ url }) => {
    const decision = decideWindowOpenAction(url, {
      serverOrigin: config.getServerUrl(),
      isSameOrigin,
      isExternalRedirectPath,
      shouldUseNativeTitleBarForChildUrl,
    })
    if (decision.action === 'allow') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...(decision.nativeTitleBar ? { autoHideMenuBar: true } : chromeOptionsFor(process.platform, currentTheme)),
          width: 1200,
          height: 860,
          minWidth: 800,
          minHeight: 600,
          backgroundColor: windowBackgroundFor(currentTheme),
          webPreferences: webPreferences(),
        },
      }
    }
    openExternal(url)
    return { action: 'deny' }
  })

  // 同源子窗口按 URL 类型区分无边框壳 vs 原生系统标题栏。
  contents.on('did-create-window', (child, details) => {
    const nativeTitleBar = shouldUseNativeTitleBarForChildUrl(details && details.url)
    applyWindowChrome(child, { nativeTitleBar })
  })

  attachContextMenu(contents, { openExternal, isDev })
}

// ---------------------------------------------------------------------------
// 服务器设置
// ---------------------------------------------------------------------------

async function testServer(input) {
  const origin = normalizeServerUrl(input)
  if (!origin) return { ok: false, message: '请输入有效的服务器地址，例如 https://fmkj.top' }
  try {
    const manifest = await net.fetch(`${origin}/downloads/desktop/manifest`, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (manifest.ok) {
      const data = await manifest.json().catch(() => null)
      if (data && data.app === 'fanmeng-space') return { ok: true, origin, message: '连接成功，已确认是繁梦空间服务器' }
    }
    const login = await net.fetch(`${origin}/login`, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (login.ok) return { ok: true, origin, message: '连接成功' }
    return { ok: false, origin, message: `服务器返回 ${login.status}，请确认地址是否正确` }
  } catch (error) {
    const timeout = error && error.name === 'TimeoutError'
    return { ok: false, origin, message: timeout ? '连接超时，请检查地址和网络' : '无法连接到该地址，请检查地址和网络' }
  }
}

function applyServerUrl(input) {
  if (config.isServerOverridden()) return { ok: false, message: '当前服务器由启动参数指定，无法在这里修改' }
  let serverUrl
  try {
    serverUrl = config.setServerUrl(input)
  } catch {
    return { ok: false, message: '请输入有效的服务器地址，例如 https://fmkj.top' }
  }
  sessionRestore.resetForServerChange()
  void configureDomesticDirectProxy(session.defaultSession, { serverUrl, resetFirst: true })
  for (const win of appWindows) {
    failedUrls.delete(win.webContents)
    retryCounts.delete(win.webContents)
    win.loadURL(startUrl()).catch(() => {})
  }
  if (appWindows.size === 0) mainWindow = createAppWindow()
  refreshMenu()
  return { ok: true, serverUrl }
}

// ---------------------------------------------------------------------------
// IPC：只响应当前服务器页面和客户端本地页面的顶层框架
// ---------------------------------------------------------------------------

function topFrameUrl(event) {
  const frame = event.senderFrame
  if (!frame || frame.parent) return null
  return frame.url
}

function registerIpc() {
  const fromTrusted = (event) => {
    const url = topFrameUrl(event)
    return Boolean(url) && (isLocalPage(url) || isSameOrigin(url, config.getServerUrl()))
  }
  const fromLocal = (event) => isLocalPage(topFrameUrl(event))
  const guard = (check, handler) => (event, ...args) => {
    if (!check(event)) throw new Error('FORBIDDEN')
    return handler(event, ...args)
  }

  // 网页可见的桌面动作统一在 desktop-ipc.js 注册：每个通道都过 fromTrusted，
  // 且窗口相关动作一律绑定 BrowserWindow.fromWebContents(event.sender)，避免多窗口串窗。
  registerDesktopIpc({
    ipcMain,
    fromTrusted,
    actions: {
      checkForUpdates: (event) => updater.check({ manual: true, window: windowFromEvent(event) }),
      openSettings: (event) => openSettingsWindow(windowFromEvent(event)),
      openExternal: (url) => openExternal(url),
      retry: (event) => retryContents(event.sender),
      setTheme: applyTheme,
      newWindow: () => createAppWindow(),
      clearCache: () => menuContext.clearCache(),
      showAbout: (event) => menuContext.showAbout(windowFromEvent(event)),
      openInBrowser: (event) => openExternal(pageUrlFor(windowFromEvent(event))),
      copyLink: (event) => {
        const url = sanitizeCopyableLink(pageUrlFor(windowFromEvent(event)), config.getServerUrl())
        clipboard.writeText(url)
        return { ok: true, url }
      },
      copyDeepLink: (event) => {
        const deepLink = urlToDeepLink(pageUrlFor(windowFromEvent(event)), PROTOCOL, config.getServerUrl())
        clipboard.writeText(deepLink)
        return { ok: true, url: deepLink }
      },
      navigate: (pathname, event) => menuContext.navigate(pathname, windowFromEvent(event)),
      ackGoBack: (requestId, event) => goBackGuard.acknowledgeGoBack(requestId, event && event.sender && event.sender.id),
      printToPdf: (options, event) => handlePrintToPdf(options, event),
      saveBatchDirectory: (payload, event) => handleSaveBatchDirectory(payload, event),
    },
  })

  ipcMain.handle(
    'settings:get',
    guard(fromLocal, () => ({
      serverUrl: config.getServerUrl(),
      defaultServerUrl: config.DEFAULT_SERVER_URL,
      overridden: config.isServerOverridden(),
      version: app.getVersion(),
    })),
  )
  ipcMain.handle('settings:test', guard(fromLocal, (_event, url) => testServer(String(url))))
  ipcMain.handle('settings:save', guard(fromLocal, (_event, url) => applyServerUrl(String(url))))
  ipcMain.handle('settings:reset', guard(fromLocal, () => applyServerUrl(null)))
  ipcMain.handle(
    'settings:close',
    guard(fromLocal, (event) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (win) win.close()
    }),
  )

  // 智能家居直连桥：数据类只给受信任工作台页面，设置类只给本地设置页。
  createHaBridge({
    ipcMain,
    fromTrusted,
    fromLocal,
    tokenStore: createTokenStore({ userDataPath: app.getPath('userData'), safeStorage }),
  })
}

// ---------------------------------------------------------------------------
// 原生导出（矢量 PDF 与批量目录保存）
// ---------------------------------------------------------------------------

async function handlePrintToPdf(options, event) {
  const sender = event && event.sender
  const win = sender ? BrowserWindow.fromWebContents(sender) : null
  if (!sender || sender.isDestroyed() || !win || win.isDestroyed()) {
    return { ok: false, error: '当前窗口不可用' }
  }
  const initialUrl = topFrameUrl(event)
  if (!initialUrl || !isSameOrigin(initialUrl, config.getServerUrl())) {
    return { ok: false, error: '当前页面不支持导出 PDF' }
  }
  const senderFrame = event && event.senderFrame
  const expectedDoc = {
    url: initialUrl,
    routingId: senderFrame && typeof senderFrame.routingId === 'number' ? senderFrame.routingId : null,
    processId: senderFrame && typeof senderFrame.processId === 'number' ? senderFrame.processId : null,
  }

  const fileName = ensurePdfFileName(options && options.fileName, '繁梦空间文档')
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: '保存矢量 PDF',
    defaultPath: path.join(app.getPath('downloads'), fileName),
    filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
  })
  if (canceled || !filePath) return { ok: false, canceled: true }

  const trustCtx = { serverOrigin: config.getServerUrl(), isSameOrigin }
  // 保存对话框返回后、调用 printToPDF 前二次校验仍为发起调用的原受信任同源文档（防 TOCTOU）。
  if (win.isDestroyed() || !isSameTrustedPrintDocument(sender, expectedDoc, trustCtx)) {
    return { ok: false, error: '页面已切换，请重新导出 PDF' }
  }

  const pageSize =
    options && typeof options.pageSize === 'string' && ALLOWED_PDF_PAGE_SIZES.has(options.pageSize)
      ? options.pageSize
      : 'A4'
  try {
    const buffer = await sender.printToPDF({
      printBackground: !(options && options.printBackground === false),
      preferCSSPageSize: true,
      landscape: Boolean(options && options.landscape),
      pageSize,
    })
    // 渲染完成后写入前再次核对窗口文档未切换，并以无符号链接原子提交写盘。
    if (!isSameTrustedPrintDocument(sender, expectedDoc, trustCtx)) {
      return { ok: false, error: '页面已切换，已取消写入 PDF' }
    }
    const committedPath = writeFileSafely(filePath, buffer)
    if (Notification.isSupported()) {
      const notice = new Notification({
        title: 'PDF 已保存',
        body: `${path.basename(committedPath)}（点击打开所在文件夹）`,
      })
      notice.on('click', () => shell.showItemInFolder(committedPath))
      notice.show()
    }
    return { ok: true, filePath: committedPath, size: buffer.length }
  } catch (error) {
    if (error && error.message === 'SYMLINK_NOT_ALLOWED') {
      return { ok: false, error: '目标路径包含符号链接，已拒绝写入' }
    }
    return { ok: false, error: '生成矢量 PDF 失败' }
  }
}

async function handleSaveBatchDirectory(payload, event) {
  const sender = event && event.sender
  const win = sender ? BrowserWindow.fromWebContents(sender) : null
  if (!win || win.isDestroyed()) {
    return { ok: false, error: '当前窗口不可用' }
  }
  const files = payload && Array.isArray(payload.files) ? payload.files : []
  if (!files.length) return { ok: false, error: '没有可导出的文件' }

  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: (payload && typeof payload.title === 'string' && payload.title.trim()) || '选择导出文件夹',
    defaultPath: app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory'],
  })
  if (canceled || !filePaths || !filePaths[0]) return { ok: false, canceled: true }

  try {
    const result = writeBatchToDirectory(filePaths[0], files)
    if (Notification.isSupported()) {
      const notice = new Notification({
        title: '批量导出完成',
        body: `已保存 ${result.count} 个文件（点击打开文件夹）`,
      })
      notice.on('click', () => shell.openPath(result.directory).catch(() => {}))
      notice.show()
    }
    return { ok: true, directory: result.directory, count: result.count, files: result.files }
  } catch (error) {
    return { ok: false, error: (error && error.message) || '批量保存失败' }
  }
}

// ---------------------------------------------------------------------------
// 菜单
// ---------------------------------------------------------------------------

function pageUrlFor(win) {
  const url = win && !win.isDestroyed() ? win.webContents.getURL() : ''
  return isSameOrigin(url, config.getServerUrl()) ? url : config.getServerUrl()
}

function currentPageUrl() {
  return pageUrlFor(focusedAppWindow())
}

function forEachAppWindow(callback) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win !== settingsWindow && !win.isDestroyed()) callback(win)
  }
}

const menuContext = {
  isMac,
  isDev,
  newWindow: () => createAppWindow(),
  openSettings: (win = null) => openSettingsWindow(win),
  checkForUpdates: (win = null) => updater.check({ manual: true, window: win }),
  navigate: (pathname, callerWindow = null) => {
    const serverOrigin = config.getServerUrl()
    const route = sanitizeDesktopRoute(pathname)
    if (!route) return { ok: false, error: 'INVALID_ROUTE' }
    let resolved
    try {
      resolved = new URL(route, serverOrigin)
    } catch {
      return { ok: false, error: 'INVALID_ROUTE' }
    }
    // 解析最终地址后二次校验同源与允许路由白名单，杜绝相对路径/编码绕过。
    const verifiedRoute = sanitizeDesktopRoute(`${resolved.pathname}${resolved.search}`)
    if (!isSameOrigin(resolved.href, serverOrigin) || !verifiedRoute || verifiedRoute !== route) {
      return { ok: false, error: 'INVALID_ROUTE' }
    }
    const url = resolved.href
    const win = (callerWindow && !callerWindow.isDestroyed() ? callerWindow : null) || focusedAppWindow()
    if (win) {
      const current = win.webContents.getURL()
      // 处于同源工作台 SPA 时优先走 desktop:navigate 事件，尊重前端未保存离开守卫；
      // 离线页或原生 PDF/图片子窗则直接整页加载目标路由。
      if (isSameOrigin(current, serverOrigin) && !shouldUseNativeTitleBarForChildUrl(current)) {
        win.webContents.send('desktop:navigate', verifiedRoute)
        return { ok: true, mode: 'spa', pathname: verifiedRoute }
      }
      win.loadURL(url).catch(() => {})
      return { ok: true, mode: 'load', pathname: verifiedRoute }
    }
    mainWindow = createAppWindow(url)
    return { ok: true, mode: 'new-window', pathname: verifiedRoute }
  },
  goBack: (win = null) => {
    const target = win || focusedAppWindow()
    return goBackGuard.requestGoBack(target)
  },
  goForward: (win = null) => {
    const target = win || focusedAppWindow()
    const history = target?.webContents.navigationHistory
    if (history && history.canGoForward()) history.goForward()
  },
  reload: (win = null) => {
    const target = win || focusedAppWindow()
    if (target) reloadWindow(target, false)
  },
  forceReload: (win = null) => {
    const target = win || focusedAppWindow()
    if (target) reloadWindow(target, true)
  },
  print: (win = null) => (win || focusedAppWindow())?.webContents.print({ printBackground: true }),
  zoom: (delta, win = null) => {
    const contents = (win || focusedAppWindow())?.webContents
    if (!contents) return
    const next = delta === 0 ? 1 : Math.min(3, Math.max(0.5, contents.getZoomFactor() + delta))
    contents.setZoomFactor(next)
  },
  toggleDevTools: (win = null) => (win || focusedAppWindow())?.webContents.toggleDevTools(),
  openInBrowser: (win = null) => openExternal(pageUrlFor(win || focusedAppWindow())),
  copyDeepLink: (win = null) =>
    clipboard.writeText(urlToDeepLink(pageUrlFor(win || focusedAppWindow()), PROTOCOL, config.getServerUrl())),
  copyLink: (win = null) =>
    clipboard.writeText(sanitizeCopyableLink(pageUrlFor(win || focusedAppWindow()), config.getServerUrl())),
  openWebsite: () => openExternal(config.getServerUrl()),
  openDownloadPage: () => openExternal(new URL('/download', config.getServerUrl()).href),
  clearCache: async () => {
    await session.defaultSession.clearCache()
    forEachAppWindow((win) => win.webContents.reloadIgnoringCache())
  },
  signOut: async () => {
    const { response } = await showMessage(focusedAppWindow(), {
      type: 'warning',
      title: '退出登录',
      message: '退出登录并清除本地数据？',
      detail: '会清除这台电脑上的登录状态、缓存和页面数据，不会删除服务器上的任何内容。',
      buttons: ['退出登录', '取消'],
      defaultId: 1,
      cancelId: 1,
    })
    if (response !== 0) return
    sessionRestore.resetForServerChange()
    await session.defaultSession.clearStorageData()
    await session.defaultSession.clearCache()
    forEachAppWindow((win) => win.loadURL(startUrl()).catch(() => {}))
  },
  showAbout: (win = null) =>
    showMessage(win || focusedAppWindow(), {
      type: 'info',
      title: `关于${app.name}`,
      message: `${app.name} ${app.getVersion()}`,
      detail: [
        `服务器：${config.getServerUrl()}`,
        `Electron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
        config.appConfig.copyright,
        '字体署名声明：本产品使用华为鸿蒙黑体 HarmonyOS Sans 字体（Copyright © 2021-2025 Huawei Device Co., Ltd.）。',
        '开源与第三方许可声明：见工作台「设置 → 关于与声明」或访问服务端 /NOTICE 页面。',
      ].join('\n'),
      buttons: ['好的'],
    }),
}

function refreshMenu() {
  // macOS：保留系统顶部原生菜单（符合平台习惯）。
  // Windows / Linux：不挂应用菜单，老式「文件/编辑/视图…」连按 Alt 都弹不出来；
  // 快捷键改由 shortcuts.js + before-input-event 接管。
  Menu.setApplicationMenu(isMac ? buildAppMenu(menuContext) : null)
}

/** 把 shortcuts.js 的动作名映射到具体实现（与旧菜单 accelerator 的行为一致）。 */
function runShortcut(action, win = null) {
  if (action.startsWith('navigate:')) {
    menuContext.navigate(action.slice('navigate:'.length), win)
    return
  }
  switch (action) {
    case 'reload':
      menuContext.reload(win)
      break
    case 'forceReload':
      menuContext.forceReload(win)
      break
    case 'back':
      menuContext.goBack(win)
      break
    case 'forward':
      menuContext.goForward(win)
      break
    case 'newWindow':
      menuContext.newWindow()
      break
    case 'print':
      menuContext.print(win)
      break
    case 'openSettings':
      menuContext.openSettings(win)
      break
    case 'copyDeepLink':
      menuContext.copyDeepLink(win)
      break
    case 'openInBrowser':
      menuContext.openInBrowser(win)
      break
    case 'copyLink':
      menuContext.copyLink(win)
      break
    case 'zoomIn':
      menuContext.zoom(0.1, win)
      break
    case 'zoomOut':
      menuContext.zoom(-0.1, win)
      break
    case 'zoomReset':
      menuContext.zoom(0, win)
      break
    case 'toggleDevTools':
      menuContext.toggleDevTools(win)
      break
    default:
      break
  }
}

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

function registerProtocol() {
  if (process.defaultApp && process.argv.length >= 2) {
    // 开发模式（electron .）需要带上项目路径
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])])
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL)
  }
}

async function onReady() {
  if (process.platform === 'win32') app.setAppUserModelId(config.appConfig.appId)
  // 让网站能识别桌面客户端（例如下载页显示当前版本）
  app.userAgentFallback = `${app.userAgentFallback} FanmengSpaceDesktop/${app.getVersion()}`
  if (isMac) {
    app.setAboutPanelOptions({
      applicationName: app.name,
      applicationVersion: app.getVersion(),
      version: '',
      copyright: config.appConfig.copyright,
      credits:
        '本产品使用华为鸿蒙黑体 HarmonyOS Sans 字体（Copyright © 2021-2025 Huawei Device Co., Ltd.）。\n完整开源与第三方字体许可声明见工作台「设置 → 关于与声明」或服务端 /NOTICE 页面。',
    })
    if (app.dock) app.dock.setMenu(Menu.buildFromTemplate([{ label: '新建窗口', click: () => createAppWindow() }]))
  }

  initPersistedTheme()
  nativeTheme.on('updated', () => {
    if (currentThemeSource !== 'system') return
    currentTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
    for (const win of BrowserWindow.getAllWindows()) applyTitleBarTheme(win)
  })

  hardenSession(session.defaultSession, () => config.getServerUrl())
  await configureDomesticDirectProxy(session.defaultSession, { serverUrl: config.getServerUrl() })
  setupDownloads(session.defaultSession, () => focusedAppWindow())
  registerIpc()
  refreshMenu()

  const argvLink = findDeepLinkArg(process.argv, PROTOCOL)
  const restoredUrl = sessionRestore.consumeInitialRestoreUrl()
  const initialUrl = (argvLink && deepLinkToUrl(argvLink, PROTOCOL, config.getServerUrl())) || pendingUrl || restoredUrl || startUrl()
  pendingUrl = null
  ready = true
  mainWindow = createAppWindow(initialUrl, { restoreState: true })
  updater.start()
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.enableSandbox()
  registerProtocol()

  app.on('second-instance', (_event, argv) => {
    const link = findDeepLinkArg(argv, PROTOCOL)
    if (link) openDeepLink(link)
    else focusMainWindow()
  })
  // macOS 通过 fanmeng:// 链接唤起（可能早于 ready）
  app.on('open-url', (event, url) => {
    event.preventDefault()
    openDeepLink(url)
  })
  app.on('web-contents-created', (_event, contents) => hardenWebContents(contents))
  app.on('will-quit', () => {
    if (!ready) return
    const currentUrl = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.getURL() : ''
    sessionRestore.markCleanExit({ currentUrl, isLocalPage, forceClear: mainWindowOnLocalFallback })
  })
  app.on('window-all-closed', () => {
    if (!isMac) app.quit()
  })
  app.on('activate', () => {
    if (ready && appWindows.size === 0) mainWindow = createAppWindow()
  })
  app.whenReady().then(onReady)
}
