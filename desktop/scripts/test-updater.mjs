// 桌面自动更新行为单测（#569）：不启动 Electron，完整覆盖启动定时、Windows 自动更新/去重/进度/重启/失败兜底、macOS 重启必提示与去重、开发模式保护与无缓存请求。
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const {
  createUpdater,
  FIRST_CHECK_DELAY,
  CHECK_INTERVAL,
  parseStrictSemver,
  isNewerRemoteVersion,
} = require('../src/updater.js')

function createFakeTimers() {
  let nextId = 1
  const timeouts = new Map()
  const intervals = new Map()
  const immediates = []

  return {
    timeouts,
    intervals,
    immediates,
    api: {
      setTimeout(fn, delay) {
        const id = nextId++
        timeouts.set(id, { fn, delay })
        return id
      },
      clearTimeout(id) {
        timeouts.delete(id)
      },
      setInterval(fn, delay) {
        const id = nextId++
        intervals.set(id, { fn, delay })
        return id
      },
      clearInterval(id) {
        intervals.delete(id)
      },
      setImmediate(fn) {
        immediates.push(fn)
        return immediates.length
      },
    },
    flushImmediates() {
      while (immediates.length) {
        const fn = immediates.shift()
        fn()
      }
    },
  }
}

function createMockWindow() {
  const progressValues = []
  return {
    progressValues,
    destroyed: false,
    isDestroyed() {
      return this.destroyed
    },
    setProgressBar(value) {
      progressValues.push(value)
    },
  }
}

function createMockAutoUpdater() {
  const emitter = new EventEmitter()
  emitter.autoDownload = false
  emitter.autoInstallOnAppQuit = false
  emitter.requestHeaders = null
  emitter.feedCalls = []
  emitter.checkCalls = 0
  emitter.quitAndInstallCalls = 0
  emitter.setFeedURL = (opts) => {
    emitter.feedCalls.push(opts)
  }
  emitter.checkForUpdates = async () => {
    emitter.checkCalls += 1
    return null
  }
  emitter.quitAndInstall = () => {
    emitter.quitAndInstallCalls += 1
  }
  return emitter
}

function createHarness({
  platform = 'win32',
  isPackaged = true,
  version = '1.5.3',
  feedUrl = 'https://fmkj.top/downloads/desktop',
  downloadPageUrl = 'https://fmkj.top/download',
  dialogResponses = [],
  fetchImpl,
  autoUpdater = createMockAutoUpdater(),
  nowValue = 1765612800000,
} = {}) {
  const win = createMockWindow()
  const dialogs = []
  const openedUrls = []
  const fetchCalls = []
  const warnings = []
  const fakeTimers = createFakeTimers()
  let responseIndex = 0
  let tick = nowValue

  const electron = {
    app: {
      name: 'Eevee',
      isPackaged,
      getVersion: () => version,
    },
    dialog: {
      showMessageBox: async (...args) => {
        const hasWin = args.length === 2
        const options = hasWin ? args[1] : args[0]
        dialogs.push({ window: hasWin ? args[0] : null, options })
        const response = responseIndex < dialogResponses.length ? dialogResponses[responseIndex++] : 0
        return { response }
      },
    },
    net: {
      fetch: async (url, init) => {
        fetchCalls.push({ url, init })
        if (fetchImpl) return fetchImpl(url, init)
        return {
          status: 200,
          ok: true,
          text: async () => `version: ${version}\n`,
        }
      },
    },
  }

  const updater = createUpdater({
    getFeedUrl: () => feedUrl,
    getDownloadPageUrl: () => downloadPageUrl,
    getWindow: () => win,
    openExternal: (url) => {
      openedUrls.push(url)
      return true
    },
    electron,
    loadAutoUpdater: () => autoUpdater,
    platform,
    timers: fakeTimers.api,
    now: () => tick++,
    logger: {
      warn: (...args) => warnings.push(args.join(' ')),
      error: (...args) => warnings.push(args.join(' ')),
    },
  })

  return { updater, win, dialogs, openedUrls, fetchCalls, warnings, fakeTimers, autoUpdater }
}

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0))

test('定时常量：重启 3 秒内首次检查 + 运行期每 2 小时复检', () => {
  assert.equal(FIRST_CHECK_DELAY, 3 * 1000)
  assert.equal(CHECK_INTERVAL, 2 * 60 * 60 * 1000)
})

test('Windows 打包版：启动 3 秒自动检查，命中 update-available 立即提示 + 2 小时复检同版本去重 + 任务栏进度 + 下载完成弹窗重启', async () => {
  const autoUpdater = createMockAutoUpdater()
  autoUpdater.checkForUpdates = async () => {
    autoUpdater.checkCalls += 1
    autoUpdater.emit('update-available', { version: '1.5.4' })
    return { isUpdateAvailable: true, updateInfo: { version: '1.5.4' } }
  }

  const h = createHarness({
    platform: 'win32',
    isPackaged: true,
    version: '1.5.3',
    dialogResponses: [0, 0], // 第 1 次「我知道了」，第 2 次「立即重启」
    autoUpdater,
  })

  h.updater.start()
  assert.equal(h.fakeTimers.timeouts.size, 1)
  assert.equal(h.fakeTimers.intervals.size, 1)
  const [firstTimer] = h.fakeTimers.timeouts.values()
  const [periodicTimer] = h.fakeTimers.intervals.values()
  assert.equal(firstTimer.delay, 3000)
  assert.equal(periodicTimer.delay, 2 * 60 * 60 * 1000)

  // 触发 3 秒启动首次自动检查
  firstTimer.fn()
  await flushMicrotasks()

  assert.equal(autoUpdater.checkCalls, 1)
  assert.equal(autoUpdater.autoDownload, true)
  assert.equal(autoUpdater.autoInstallOnAppQuit, true)
  assert.match(autoUpdater.requestHeaders['Cache-Control'], /no-store/)
  assert.match(autoUpdater.requestHeaders['Cache-Control'], /no-cache/)
  assert.equal(autoUpdater.requestHeaders.Pragma, 'no-cache')
  assert.equal(autoUpdater.requestHeaders.authorization, undefined)
  assert.deepEqual(autoUpdater.feedCalls[0], {
    provider: 'generic',
    url: 'https://fmkj.top/downloads/desktop',
  })

  // 自动检查命中 update-available 不再静默，立即明确弹窗提示
  assert.equal(h.dialogs.length, 1)
  assert.match(h.dialogs[0].options.message, /发现新版本 v1\.5\.4/)
  assert.match(h.dialogs[0].options.message, /正在后台自动下载更新/)

  // 2 小时定时复检再次命中同一版本 1.5.4，不得重复弹窗打扰
  periodicTimer.fn()
  await flushMicrotasks()
  assert.equal(autoUpdater.checkCalls, 2)
  assert.equal(h.dialogs.length, 1)

  // 下载进度同步到窗口任务栏进度条
  autoUpdater.emit('download-progress', { percent: 42 })
  autoUpdater.emit('download-progress', { percent: 120 })
  assert.deepEqual(h.win.progressValues, [0.42, 1])

  // 下载完成清除任务栏进度条并立即弹窗提示重启安装，点击「立即重启」调用 quitAndInstall
  autoUpdater.emit('update-downloaded', { version: '1.5.4' })
  await flushMicrotasks()
  assert.equal(h.win.progressValues.at(-1), -1)
  assert.equal(h.dialogs.length, 2)
  assert.match(h.dialogs[1].options.message, /新版本 v1\.5\.4 已下载完成/)
  assert.deepEqual(h.dialogs[1].options.buttons, ['立即重启', '稍后'])

  h.fakeTimers.flushImmediates()
  assert.equal(autoUpdater.quitAndInstallCalls, 1)

  h.updater.stop()
  assert.equal(h.fakeTimers.intervals.size, 0)
})

test('Windows 打包版：下载完成点「稍后」保留 autoInstallOnAppQuit=true，2 小时复检不再打扰，手动检查重新弹窗', async () => {
  const autoUpdater = createMockAutoUpdater()
  autoUpdater.checkForUpdates = async () => {
    autoUpdater.checkCalls += 1
    autoUpdater.emit('update-available', { version: '1.5.4' })
    return { isUpdateAvailable: true, updateInfo: { version: '1.5.4' } }
  }

  const h = createHarness({
    platform: 'win32',
    isPackaged: true,
    version: '1.5.3',
    dialogResponses: [0, 1, 0], // 发现提示、下载完点「稍后」、手动检查点「立即重启」
    autoUpdater,
  })

  await h.updater.check({ manual: false })
  autoUpdater.emit('update-downloaded', { version: '1.5.4' })
  await flushMicrotasks()
  h.fakeTimers.flushImmediates()

  assert.equal(autoUpdater.autoInstallOnAppQuit, true)
  assert.equal(autoUpdater.quitAndInstallCalls, 0)
  assert.equal(h.dialogs.length, 2)

  // 已下载完成后的定时自动检查静默跳过
  await h.updater.check({ manual: false })
  assert.equal(autoUpdater.checkCalls, 1)
  assert.equal(h.dialogs.length, 2)

  // 手动点菜单检查更新，直接重新提示重启安装
  await h.updater.check({ manual: true })
  h.fakeTimers.flushImmediates()
  assert.equal(h.dialogs.length, 3)
  assert.equal(autoUpdater.quitAndInstallCalls, 1)
})

test('Windows 打包版：发现新版本后自动下载触发 error 弹出「前往下载页」兜底，同版本自动失败仅提示一次', async () => {
  const autoUpdater = createMockAutoUpdater()
  autoUpdater.checkForUpdates = async () => {
    autoUpdater.checkCalls += 1
    autoUpdater.emit('update-available', { version: '1.5.4' })
    const downloadPromise = Promise.reject(new Error('ERR_INTERNET_DISCONNECTED'))
    setTimeout(() => {
      autoUpdater.emit('error', new Error('ERR_INTERNET_DISCONNECTED'))
    }, 0)
    return { isUpdateAvailable: true, updateInfo: { version: '1.5.4' }, downloadPromise }
  }

  const h = createHarness({
    platform: 'win32',
    isPackaged: true,
    version: '1.5.3',
    dialogResponses: [0, 0], // 发现提示、下载失败点「前往下载页」
    autoUpdater,
  })

  await h.updater.check({ manual: false })
  await flushMicrotasks()
  await flushMicrotasks()

  assert.equal(h.dialogs.length, 2)
  assert.match(h.dialogs[1].options.message, /新版本 v1\.5\.4 自动下载失败/)
  assert.deepEqual(h.dialogs[1].options.buttons, ['前往下载页', '稍后'])
  assert.deepEqual(h.openedUrls, ['https://fmkj.top/download'])
  assert.equal(h.win.progressValues.at(-1), -1)

  // 2 小时复检同一版本 1.5.4 再次下载失败，不得重复弹窗骚扰
  await h.updater.check({ manual: false })
  await flushMicrotasks()
  await flushMicrotasks()
  assert.equal(h.dialogs.length, 2)

  // 若服务端发布了更新的 1.5.5 且自动下载也失败，应为新版本重新提示发现与兜底
  autoUpdater.checkForUpdates = async () => {
    autoUpdater.checkCalls += 1
    autoUpdater.emit('update-available', { version: '1.5.5' })
    setTimeout(() => {
      autoUpdater.emit('error', new Error('signature verification failed'))
    }, 0)
    return { isUpdateAvailable: true, updateInfo: { version: '1.5.5' } }
  }
  await h.updater.check({ manual: false })
  await flushMicrotasks()
  await flushMicrotasks()
  assert.equal(h.dialogs.length, 4)
  assert.match(h.dialogs[2].options.message, /发现新版本 v1\.5\.5/)
  assert.match(h.dialogs[3].options.message, /新版本 v1\.5\.5 自动下载失败/)

  // 模拟客户端重启（全新 updater 实例）：对同一版本 1.5.5 再次在 3 秒内触发提示与兜底
  const restartedAutoUpdater = createMockAutoUpdater()
  restartedAutoUpdater.checkForUpdates = async () => {
    restartedAutoUpdater.checkCalls += 1
    restartedAutoUpdater.emit('update-available', { version: '1.5.5' })
    return { isUpdateAvailable: true, updateInfo: { version: '1.5.5' } }
  }
  const hRestart = createHarness({
    platform: 'win32',
    isPackaged: true,
    version: '1.5.3',
    dialogResponses: [0],
    autoUpdater: restartedAutoUpdater,
  })
  hRestart.updater.start()
  const [restartTimer] = hRestart.fakeTimers.timeouts.values()
  assert.equal(restartTimer.delay, 3000)
  restartTimer.fn()
  await flushMicrotasks()
  assert.equal(hRestart.dialogs.length, 1)
  assert.match(hRestart.dialogs[0].options.message, /发现新版本 v1\.5\.5/)
  hRestart.updater.stop()
})

test('Windows 打包版：已是最新版本或未发现新版本时自动检查静默不打扰', async () => {
  const autoUpdater = createMockAutoUpdater()
  autoUpdater.checkForUpdates = async () => {
    autoUpdater.checkCalls += 1
    autoUpdater.emit('update-not-available', { version: '1.5.3' })
    return { isUpdateAvailable: false, updateInfo: { version: '1.5.3' } }
  }

  const h = createHarness({
    platform: 'win32',
    isPackaged: true,
    version: '1.5.3',
    autoUpdater,
  })

  await h.updater.check({ manual: false })
  assert.equal(h.dialogs.length, 0)

  // 仅在网络检查失败且未命中 update-available 时，自动检查同样保持静默
  autoUpdater.checkForUpdates = async () => {
    const err = new Error('ENOTFOUND fmkj.top')
    autoUpdater.emit('error', err)
    throw err
  }
  await h.updater.check({ manual: false })
  assert.equal(h.dialogs.length, 0)
  assert.ok(h.warnings.length > 0)
})

test('macOS 打包版：每次重启 3 秒内无缓存拉取 latest-mac.yml，有新版本立即弹窗；同次运行同版本去重；重启后再次提示', async () => {
  const remoteYaml = 'version: 1.5.4\npath: FanmengSpace-1.5.4-mac-arm64.zip\n'
  const fetchImpl = async () => ({ status: 200, ok: true, text: async () => remoteYaml })

  const run1 = createHarness({
    platform: 'darwin',
    isPackaged: true,
    version: '1.5.3',
    dialogResponses: [0], // 点「前往下载页」
    fetchImpl,
  })

  run1.updater.start()
  const [firstTimer] = run1.fakeTimers.timeouts.values()
  const [periodicTimer] = run1.fakeTimers.intervals.values()
  assert.equal(firstTimer.delay, 3000)
  assert.equal(periodicTimer.delay, 2 * 60 * 60 * 1000)

  // 首次重启 3 秒触发
  firstTimer.fn()
  await flushMicrotasks()

  assert.equal(run1.fetchCalls.length, 1)
  assert.match(run1.fetchCalls[0].url, /^https:\/\/fmkj\.top\/downloads\/desktop\/latest-mac\.yml\?noCache=/)
  assert.equal(run1.fetchCalls[0].init.cache, 'no-store')
  assert.match(run1.fetchCalls[0].init.headers['Cache-Control'], /no-store/)
  assert.equal(run1.dialogs.length, 1)
  assert.match(run1.dialogs[0].options.message, /发现新版本 v1\.5\.4，前往下载更新/)
  assert.deepEqual(run1.openedUrls, ['https://fmkj.top/download'])

  // 同一次运行 2 小时定时复检仍是 1.5.4：不重复弹窗
  periodicTimer.fn()
  await flushMicrotasks()
  assert.equal(run1.fetchCalls.length, 2)
  assert.equal(run1.dialogs.length, 1)

  // 手动检查仍然会提示
  await run1.updater.check({ manual: true })
  assert.equal(run1.dialogs.length, 2)
  run1.updater.stop()

  // 模拟客户端重启（全新 updater 实例）：3 秒后再次提示同一新版本 v1.5.4
  const run2 = createHarness({
    platform: 'darwin',
    isPackaged: true,
    version: '1.5.3',
    dialogResponses: [1], // 点「稍后」
    fetchImpl,
  })
  run2.updater.start()
  const [run2FirstTimer] = run2.fakeTimers.timeouts.values()
  run2FirstTimer.fn()
  await flushMicrotasks()
  assert.equal(run2.dialogs.length, 1)
  assert.match(run2.dialogs[0].options.message, /发现新版本 v1\.5\.4，前往下载更新/)
  assert.deepEqual(run2.openedUrls, [])
  run2.updater.stop()
})

test('macOS 打包版：远程版本等于或低于当前版本时，自动检查静默不弹窗', async () => {
  const h = createHarness({
    platform: 'darwin',
    isPackaged: true,
    version: '1.5.3',
    fetchImpl: async () => ({ status: 200, ok: true, text: async () => 'version: 1.5.3\n' }),
  })

  await h.updater.check({ manual: false })
  assert.equal(h.dialogs.length, 0)

  await h.updater.check({ manual: true })
  assert.equal(h.dialogs.length, 1)
  assert.equal(h.dialogs[0].options.message, '已是最新版本')
})

test('开发未打包模式（!app.isPackaged）：启动时不自动检查也不弹窗，手动菜单检查仍全链路可用', async () => {
  for (const platform of ['win32', 'darwin']) {
    const h = createHarness({
      platform,
      isPackaged: false,
      version: '1.5.3',
      dialogResponses: [0],
      fetchImpl: async () => ({ status: 200, ok: true, text: async () => 'version: 1.5.4\n' }),
    })

    h.updater.start()
    assert.equal(h.fakeTimers.timeouts.size, 0, `${platform} 开发模式不应注册首次检查定时器`)
    assert.equal(h.fakeTimers.intervals.size, 0, `${platform} 开发模式不应注册轮询定时器`)
    assert.equal(h.dialogs.length, 0)
    assert.equal(h.fetchCalls.length, 0)

    await h.updater.check({ manual: true })
    assert.equal(h.fetchCalls.length, 1)
    assert.equal(h.dialogs.length, 1)
    assert.match(h.dialogs[0].options.message, /发现新版本 v1\.5\.4/)
    assert.deepEqual(h.openedUrls, ['https://fmkj.top/download'])
  }
})

test('macOS 严格语义化版本校验：预发布升正式/高 RC 正常提示，非法版本号不误报', async () => {
  assert.equal(parseStrictSemver('1.5.4junk'), null)
  assert.equal(parseStrictSemver('01.5.4'), null)
  assert.equal(parseStrictSemver('1.5.4-rc.01'), null)
  assert.equal(isNewerRemoteVersion('1.5.4', '1.5.4-rc.1'), true)
  assert.equal(isNewerRemoteVersion('1.5.4-rc.2', '1.5.4-rc.1'), true)
  assert.equal(isNewerRemoteVersion('1.5.4-rc.10', '1.5.4-rc.2'), true)
  assert.equal(isNewerRemoteVersion('1.5.4-rc.1', '1.5.4'), false)
  assert.equal(isNewerRemoteVersion('1.5.4junk', '1.5.3'), false)

  const cases = [
    { current: '1.5.4-rc.1', remote: '1.5.4', expectedDialogs: 1 },
    { current: '1.5.4-rc.1', remote: '1.5.4-rc.2', expectedDialogs: 1 },
    { current: '1.5.4', remote: '1.5.4-rc.1', expectedDialogs: 0 },
    { current: '1.5.3', remote: '1.5.4junk', expectedDialogs: 0 },
    { current: '1.5.3', remote: '', expectedDialogs: 0 },
    { current: '1.5.3', remote: '1.5.3', expectedDialogs: 0 },
    { current: '1.5.3', remote: '1.5.2', expectedDialogs: 0 },
  ]

  for (const c of cases) {
    const h = createHarness({
      platform: 'darwin',
      isPackaged: true,
      version: c.current,
      dialogResponses: [1],
      fetchImpl: async () => ({
        status: 200,
        ok: true,
        text: async () => (c.remote ? `version: ${c.remote}\n` : ''),
      }),
    })
    await h.updater.check({ manual: false })
    assert.equal(
      h.dialogs.length,
      c.expectedDialogs,
      `current=${c.current} remote=${c.remote} 期望弹窗 ${c.expectedDialogs} 次`,
    )
  }
})

test('同次运行版本回退序列 1.5.4 → 1.5.5 → 1.5.4 → 1.5.4：Windows 与 macOS 均对每个版本最多自动提示一次', async () => {
  // 1. Windows 自动更新与下载失败兜底均按 Set 去重
  let winRemote = '1.5.4'
  const autoUpdater = createMockAutoUpdater()
  autoUpdater.checkForUpdates = async () => {
    autoUpdater.checkCalls += 1
    autoUpdater.emit('update-available', { version: winRemote })
    setTimeout(() => {
      autoUpdater.emit('error', new Error('ERR_INTERNET_DISCONNECTED'))
    }, 0)
    return { isUpdateAvailable: true, updateInfo: { version: winRemote } }
  }
  const winH = createHarness({
    platform: 'win32',
    isPackaged: true,
    version: '1.5.3',
    dialogResponses: [0, 1, 0, 1],
    autoUpdater,
  })
  for (const v of ['1.5.4', '1.5.5', '1.5.4', '1.5.4']) {
    winRemote = v
    await winH.updater.check({ manual: false })
    await flushMicrotasks()
    await flushMicrotasks()
  }
  const winAvailableMsgs = winH.dialogs
    .map((d) => d.options.message)
    .filter((m) => m.includes('发现新版本'))
  const winErrorMsgs = winH.dialogs
    .map((d) => d.options.message)
    .filter((m) => m.includes('自动下载失败'))
  assert.equal(winAvailableMsgs.length, 2)
  assert.match(winAvailableMsgs[0], /v1\.5\.4/)
  assert.match(winAvailableMsgs[1], /v1\.5\.5/)
  assert.equal(winErrorMsgs.length, 2)
  assert.match(winErrorMsgs[0], /v1\.5\.4/)
  assert.match(winErrorMsgs[1], /v1\.5\.5/)

  // 2. macOS 清单回退序列 1.5.4 → 1.5.5 → 1.5.4 → 1.5.4 同样每个版本只自动弹一次
  let macRemote = '1.5.4'
  const macH = createHarness({
    platform: 'darwin',
    isPackaged: true,
    version: '1.5.3',
    dialogResponses: [1, 1],
    fetchImpl: async () => ({
      status: 200,
      ok: true,
      text: async () => `version: ${macRemote}\n`,
    }),
  })
  for (const v of ['1.5.4', '1.5.5', '1.5.4', '1.5.4']) {
    macRemote = v
    await macH.updater.check({ manual: false })
  }
  assert.equal(macH.dialogs.length, 2)
  assert.match(macH.dialogs[0].options.message, /v1\.5\.4/)
  assert.match(macH.dialogs[1].options.message, /v1\.5\.5/)
})
