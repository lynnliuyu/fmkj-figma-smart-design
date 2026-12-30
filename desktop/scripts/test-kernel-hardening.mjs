// Eevee 桌面客户端 v1.5.5 内核 5 项加固回归单测（Issue #849）：纯 Node 执行，无需启动 Electron。
import assert from 'node:assert/strict'
import Module from 'node:module'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const urls = require('../src/lib/urls.js')
const { shouldUseNativeTitleBarForChildUrl } = require('../src/window-chrome.js')
const {
  WILL_PREVENT_UNLOAD_DIALOG,
  createGuardedGoBackController,
  createSessionRestoreController,
  decideWindowOpenAction,
  handleWillPreventUnload,
} = require('../src/lib/window-guard.js')

const SERVER = 'https://fmkj.top'

// ---------------------------------------------------------------------------
// 1. P0 will-prevent-unload 原生中文确认框
// ---------------------------------------------------------------------------
test('1. will-prevent-unload：点「离开」放行关闭/刷新/重启更新，点「取消」保留未保存编辑', () => {
  const calls = []
  let nextChoice = 1
  const dialog = {
    showMessageBoxSync: (...args) => {
      calls.push(args)
      return nextChoice
    },
  }
  const win = { isDestroyed: () => false }

  // 取消（choice=1）：不调用 event.preventDefault()，留在当前页
  let prevented = false
  const stayRes = handleWillPreventUnload({ preventDefault: () => (prevented = true) }, { dialog, win })
  assert.equal(stayRes, false)
  assert.equal(prevented, false)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], win)
  assert.equal(calls[0][1].message, '当前页面有未保存修改，确定离开吗？')
  assert.deepEqual(calls[0][1].buttons, ['离开', '取消'])
  assert.equal(calls[0][1].defaultId, 1)
  assert.equal(calls[0][1].cancelId, 1)
  assert.deepEqual(calls[0][1], WILL_PREVENT_UNLOAD_DIALOG)

  // 离开（choice=0）：调用 event.preventDefault()，放行关闭/F5/quitAndInstall
  nextChoice = 0
  prevented = false
  const leaveRes = handleWillPreventUnload({ preventDefault: () => (prevented = true) }, { dialog, win })
  assert.equal(leaveRes, true)
  assert.equal(prevented, true)

  // 窗口已销毁时退回无父窗对话框，不抛错
  const destroyedWin = { isDestroyed: () => true }
  prevented = false
  handleWillPreventUnload({ preventDefault: () => (prevented = true) }, { dialog, win: destroyedWin })
  assert.equal(prevented, true)
  assert.equal(calls.at(-1).length, 1)

  // 弹窗异常时安全返回 false
  const brokenDialog = { showMessageBoxSync: () => { throw new Error('dialog failed') } }
  prevented = false
  assert.equal(handleWillPreventUnload({ preventDefault: () => (prevented = true) }, { dialog: brokenDialog, win }), false)
  assert.equal(prevented, false)
})

// ---------------------------------------------------------------------------
// 2. P0 启动恢复防循环白屏：黑名单 + 正常退出标记
// ---------------------------------------------------------------------------
test('2a. shouldRememberVisitPath：排除 /capabilities/cad、/capabilities/wiring、contract、/go 等高危/已下线路径', () => {
  for (const blocked of [
    '/',
    '/capabilities/cad',
    '/capabilities/cad/editor',
    '/capabilities/wiring',
    '/capabilities/wiring/1',
    '/contract',
    '/contracts/c1',
    '/projects/p1/contract',
    '/projects/p1/contracts',
    '/go/p/123',
    '/go/p/123/tb',
    '/api/projects',
    '/login',
    '/download',
    '/desktop-only',
    '/share/tok_123456',
    '/print/quotes/q1',
  ]) {
    assert.equal(urls.shouldRememberVisitPath(blocked), false, `不应记忆恢复路径 ${blocked}`)
  }

  for (const allowed of [
    '/home',
    '/projects/42',
    '/projects/42/point-map',
    '/demo/110',
    '/catalog',
    '/guide',
    '/install-hall',
    '/partners',
    '/capabilities',
    '/capabilities/tools',
  ]) {
    assert.equal(urls.shouldRememberVisitPath(allowed), true, `应允许记忆安全路径 ${allowed}`)
  }
})

test('2b. SessionRestoreController：仅上次正常退出才恢复，异常崩溃/强杀/离线页关闭后均回安全首页', () => {
  let disk = { server: SERVER, lastPath: '/projects/42?tab=quote', cleanExit: true }
  const timers = new Map()
  let timerSeq = 0
  const makeController = () =>
    createSessionRestoreController({
      readJson: () => disk,
      writeJson: (_file, value) => {
        disk = value
      },
      getServerUrl: () => SERVER,
      shouldRememberVisitPath: urls.shouldRememberVisitPath,
      isSameOrigin: urls.isSameOrigin,
      setTimeoutFn: (fn) => {
        timerSeq += 1
        timers.set(timerSeq, fn)
        return timerSeq
      },
      clearTimeoutFn: (id) => timers.delete(id),
    })

  // 正常退出后的启动：恢复上次安全页面，同时立刻落盘 cleanExit: false 防启动白屏死循环
  const c1 = makeController()
  assert.equal(c1.consumeInitialRestoreUrl(), 'https://fmkj.top/projects/42?tab=quote')
  assert.equal(disk.cleanExit, false)

  // 模拟进程闪退/强杀（未执行 markCleanExit）→ 下次启动不恢复，返回 null 回安全首页
  const c2 = makeController()
  assert.equal(c2.consumeInitialRestoreUrl(), null)
  assert.equal(disk.cleanExit, false)

  // 旧版 session.json 无 cleanExit 字段 → 不恢复，防止旧版高危记录循环白屏
  disk = { server: SERVER, lastPath: '/projects/99' }
  assert.equal(makeController().consumeInitialRestoreUrl(), null)

  // 黑名单路径即便带 cleanExit: true 也一律不恢复
  for (const dangerous of ['/capabilities/cad', '/capabilities/wiring', '/projects/p1/contract']) {
    disk = { server: SERVER, lastPath: dangerous, cleanExit: true }
    assert.equal(makeController().consumeInitialRestoreUrl(), null, `黑名单路径 ${dangerous} 不得恢复`)
  }

  // 渲染进程崩溃后即使用户随后从离线页正常点关闭，也不得恢复崩溃页
  disk = { server: SERVER, lastPath: '/projects/77', cleanExit: true }
  const c3 = makeController()
  assert.equal(c3.consumeInitialRestoreUrl(), 'https://fmkj.top/projects/77')
  c3.recordVisit('https://fmkj.top/projects/88')
  c3.markRendererCrashed()
  assert.equal(disk.lastPath, null)
  assert.equal(disk.cleanExit, false)
  c3.markCleanExit({ currentUrl: 'file:///app/offline.html', isLocalPage: (u) => u.startsWith('file:') })
  assert.equal(disk.cleanExit, true)
  assert.equal(disk.lastPath, null)
  assert.equal(makeController().consumeInitialRestoreUrl(), null)

  // 主窗停留在离线兜底页（关闭后 currentUrl 已为空，依赖 forceClear）正常退出 → 清空 lastPath
  disk = { server: SERVER, lastPath: '/projects/55', cleanExit: true }
  const c4 = makeController()
  c4.consumeInitialRestoreUrl()
  c4.markCleanExit({ currentUrl: '', forceClear: true })
  assert.equal(disk.cleanExit, true)
  assert.equal(disk.lastPath, null)

  // 正常访问安全页并正常退出 → 下次正确恢复
  const c5 = makeController()
  c5.consumeInitialRestoreUrl()
  assert.equal(c5.recordVisit('https://fmkj.top/capabilities/cad'), false)
  assert.equal(c5.recordVisit('https://fmkj.top/home?from=/projects'), true)
  c5.markCleanExit({ currentUrl: 'https://fmkj.top/home?from=/projects', isLocalPage: () => false })
  assert.equal(disk.cleanExit, true)
  assert.equal(disk.lastPath, '/home?from=/projects')
  assert.equal(makeController().consumeInitialRestoreUrl(), 'https://fmkj.top/home?from=/projects')
})

// ---------------------------------------------------------------------------
// 3. P1 「去京东买 / 去淘宝买」同源 /go/* 直走系统浏览器，不再弹空白子窗
// ---------------------------------------------------------------------------
test('3. setWindowOpenHandler 策略：同源 /go/* 直接外链打开并 deny，不残留空白 Eevee 子窗口', () => {
  assert.equal(urls.isExternalRedirectPath('https://fmkj.top/go/p/123', SERVER), true)
  assert.equal(urls.isExternalRedirectPath('https://fmkj.top/go/p/123/tb', SERVER), true)
  assert.equal(urls.isExternalRedirectPath('https://fmkj.top/go', SERVER), true)
  assert.equal(urls.isExternalRedirectPath('https://fmkj.top/guide', SERVER), false)
  assert.equal(urls.isExternalRedirectPath('https://fmkj.top/projects/go/1', SERVER), false)
  assert.equal(urls.isExternalRedirectPath('https://evil.com/go/p/123', SERVER), false)

  const decide = (url) =>
    decideWindowOpenAction(url, {
      serverOrigin: SERVER,
      isSameOrigin: urls.isSameOrigin,
      isExternalRedirectPath: urls.isExternalRedirectPath,
      shouldUseNativeTitleBarForChildUrl,
    })

  assert.deepEqual(decide('https://fmkj.top/go/p/prod_1'), { action: 'external', reason: 'same-origin-go-redirect' })
  assert.deepEqual(decide('https://fmkj.top/go/p/prod_1/tb'), { action: 'external', reason: 'same-origin-go-redirect' })
  assert.deepEqual(decide('https://item.jd.com/10001234.html'), { action: 'external', reason: 'cross-origin' })
  assert.deepEqual(decide('https://fmkj.top/print/quotes/q1'), { action: 'allow', nativeTitleBar: false })
  assert.deepEqual(decide('https://fmkj.top/print/export-file?id=1'), { action: 'allow', nativeTitleBar: true })
})

// ---------------------------------------------------------------------------
// 4. P1 鼠标侧键与 Alt+← 后退走 desktop:go-back + ACK + 无回执安全降级
// ---------------------------------------------------------------------------
test('4a. GuardedGoBackController：同源工作台发 desktop:go-back 守卫，收到 ACK 取消降级；无 ACK 或非 SPA 自动降级原生后退', () => {
  const scheduled = new Map()
  let timerSeq = 0
  const ctrl = createGuardedGoBackController({
    getServerUrl: () => SERVER,
    isSameOrigin: urls.isSameOrigin,
    shouldUseNativeTitleBarForChildUrl,
    fallbackDelayMs: 250,
    setTimeoutFn: (fn) => {
      timerSeq += 1
      scheduled.set(timerSeq, fn)
      return timerSeq
    },
    clearTimeoutFn: (id) => scheduled.delete(id),
  })

  function makeWin({ url, canGoBack = true, id = 10 } = {}) {
    let nativeBackCalls = 0
    const sent = []
    return {
      isDestroyed: () => false,
      webContents: {
        id,
        isDestroyed: () => false,
        getURL: () => url,
        send: (channel, payload) => sent.push([channel, payload]),
        navigationHistory: {
          canGoBack: () => canGoBack,
          goBack: () => {
            nativeBackCalls += 1
          },
        },
      },
      get nativeBackCalls() {
        return nativeBackCalls
      },
      sent,
    }
  }

  // 无历史可退 → noop
  const noHistWin = makeWin({ url: 'https://fmkj.top/projects/1/point-map', canGoBack: false })
  assert.deepEqual(ctrl.requestGoBack(noHistWin), { ok: false, mode: 'noop' })
  assert.equal(noHistWin.sent.length, 0)

  // 非同源/本地离线页/PDF 子窗 → 立即原生后退
  const offlineWin = makeWin({ url: 'file:///app/offline.html', canGoBack: true })
  assert.deepEqual(ctrl.requestGoBack(offlineWin), { ok: true, mode: 'native' })
  assert.equal(offlineWin.nativeBackCalls, 1)

  const pdfWin = makeWin({ url: 'https://fmkj.top/print/export-file?id=1', canGoBack: true })
  assert.deepEqual(ctrl.requestGoBack(pdfWin), { ok: true, mode: 'native' })
  assert.equal(pdfWin.nativeBackCalls, 1)

  // 同源工作台 SPA → 发 desktop:go-back；收到同窗口 ACK 后取消降级定时器，不执行原生 goBack
  const spaWin = makeWin({ url: 'https://fmkj.top/projects/1/point-map', canGoBack: true, id: 42 })
  const res1 = ctrl.requestGoBack(spaWin)
  assert.equal(res1.ok, true)
  assert.equal(res1.mode, 'guarded')
  assert.deepEqual(spaWin.sent[0], ['desktop:go-back', res1.requestId])
  assert.equal(ctrl.pendingCount(), 1)
  // 跨窗口伪造 ACK 被忽略
  assert.equal(ctrl.acknowledgeGoBack(res1.requestId, 999), false)
  assert.equal(ctrl.pendingCount(), 1)
  // 同窗口 ACK 生效
  assert.equal(ctrl.acknowledgeGoBack(res1.requestId, 42), true)
  assert.equal(ctrl.pendingCount(), 0)
  assert.equal(scheduled.size, 0)
  assert.equal(spaWin.nativeBackCalls, 0)

  // 同源但未挂载 onGoBack 的页面（如 /admin 或旧服务端）→ 250ms 超时自动降级原生后退
  const adminWin = makeWin({ url: 'https://fmkj.top/admin/collections', canGoBack: true, id: 77 })
  const res2 = ctrl.requestGoBack(adminWin)
  assert.equal(res2.mode, 'guarded')
  assert.equal(scheduled.size, 1)
  for (const fn of [...scheduled.values()]) fn()
  assert.equal(adminWin.nativeBackCalls, 1)
  assert.equal(ctrl.pendingCount(), 0)

  // 窗口销毁时清理待定定时器，无泄漏
  const dyingWin = makeWin({ url: 'https://fmkj.top/projects/2', canGoBack: true, id: 88 })
  ctrl.requestGoBack(dyingWin)
  assert.equal(ctrl.cancelForWebContents(88), 1)
  assert.equal(ctrl.pendingCount(), 0)
})

test('4b. preload.js 暴露 onGoBack：收到主进程 desktop:go-back 时立即回传 desktop:go-back-ack 并触发回调', () => {
  const preloadPath = require.resolve('../src/preload.js')
  const exposed = []
  const listeners = new Map()
  const sent = []
  const originalLoad = Module._load

  Module._load = function mockLoad(request, ...args) {
    if (request === 'electron') {
      return {
        contextBridge: { exposeInMainWorld: (name, value) => exposed.push({ name, value }) },
        ipcRenderer: {
          invoke: () => Promise.resolve(),
          send: (channel, payload) => sent.push([channel, payload]),
          on: (channel, fn) => listeners.set(channel, fn),
          removeListener: (channel, fn) => {
            if (listeners.get(channel) === fn) listeners.delete(channel)
          },
        },
      }
    }
    return originalLoad.call(this, request, ...args)
  }

  const prevLocation = globalThis.location
  globalThis.location = { protocol: 'https:' }
  try {
    delete require.cache[preloadPath]
    require(preloadPath)
  } finally {
    Module._load = originalLoad
    globalThis.location = prevLocation
  }

  const api = exposed[0].value
  assert.equal(typeof api.onGoBack, 'function')
  let triggered = 0
  const unsub = api.onGoBack(() => {
    triggered += 1
  })
  assert.ok(listeners.has('desktop:go-back'))
  listeners.get('desktop:go-back')({}, 'gb-12')
  assert.deepEqual(sent, [['desktop:go-back-ack', 'gb-12']])
  assert.equal(triggered, 1)
  unsub()
  assert.equal(listeners.has('desktop:go-back'), false)
})

// ---------------------------------------------------------------------------
// 5. P1 DESKTOP_ROUTE_RULES 补齐 B2C 新路由 + ?from= 安全校验
// ---------------------------------------------------------------------------
test('5. DESKTOP_ROUTE_RULES 覆盖全部 B2C 新路由且严格校验 ?from= 与路径穿越', () => {
  const b2cRoutes = [
    ['/', 'fanmeng://open/', 'https://fmkj.top/'],
    ['/home', 'fanmeng://open/home', 'https://fmkj.top/home'],
    ['/demo', 'fanmeng://open/demo', 'https://fmkj.top/demo'],
    ['/demo/110', 'fanmeng://open/demo/110', 'https://fmkj.top/demo/110'],
    ['/demo/180?eco=mijia&from=%2Fhome', 'fanmeng://open/demo/180?eco=mijia&from=%2Fhome', 'https://fmkj.top/demo/180?eco=mijia&from=%2Fhome'],
    ['/demo/print/proposal?house=110&eco=mijia&from=%2Fdemo%2F110', 'fanmeng://open/demo/print/proposal?house=110&eco=mijia&from=%2Fdemo%2F110', 'https://fmkj.top/demo/print/proposal?house=110&eco=mijia&from=%2Fdemo%2F110'],
    ['/guide?from=%2Fhome', 'fanmeng://open/guide?from=%2Fhome', 'https://fmkj.top/guide?from=%2Fhome'],
    ['/catalog?q=aqara&category=light&from=%2Fhome', 'fanmeng://open/catalog?q=aqara&category=light&from=%2Fhome', 'https://fmkj.top/catalog?q=aqara&category=light&from=%2Fhome'],
    ['/install-hall', 'fanmeng://open/install-hall', 'https://fmkj.top/install-hall'],
    ['/install-hall/ord-42?from=%2Fhome', 'fanmeng://open/install-hall/ord-42?from=%2Fhome', 'https://fmkj.top/install-hall/ord-42?from=%2Fhome'],
    ['/partners?from=%2Fhome', 'fanmeng://open/partners?from=%2Fhome', 'https://fmkj.top/partners?from=%2Fhome'],
    ['/download?from=%2Fhome', 'fanmeng://open/download?from=%2Fhome', 'https://fmkj.top/download?from=%2Fhome'],
    ['/express?from=%2Fhome', 'fanmeng://open/express?from=%2Fhome', 'https://fmkj.top/express?from=%2Fhome'],
    ['/express/p1?from=%2Fhome', 'fanmeng://open/express/p1?from=%2Fhome', 'https://fmkj.top/express/p1?from=%2Fhome'],
  ]

  for (const [route, expectedDeepLink, expectedUrl] of b2cRoutes) {
    assert.equal(urls.sanitizeDesktopRoute(route), route, `sanitizeDesktopRoute 失败: ${route}`)
    assert.equal(urls.urlToDeepLink(expectedUrl, 'fanmeng', SERVER), expectedDeepLink, `urlToDeepLink 失败: ${route}`)
    assert.equal(urls.deepLinkToUrl(expectedDeepLink, 'fanmeng', SERVER), expectedUrl, `deepLinkToUrl 失败: ${route}`)
    assert.equal(urls.sanitizeCopyableLink(expectedUrl, SERVER), expectedUrl, `sanitizeCopyableLink 失败: ${route}`)
  }

  // ?from= 安全校验：拦截外链、双斜杠、协议注入、敏感后台路由、路径穿越与嵌套 from
  for (const evilFrom of [
    'https://evil.com/phish',
    '//evil.com/x',
    'javascript:alert(1)',
    '/%2f/evil.com',
    '/admin/users',
    '/api/projects',
    '/auth/logout',
    '/login',
    '/go/p/123',
    '/downloads/desktop/latest',
    '/projects/../admin',
    '\\evil.com',
  ]) {
    const cleaned = urls.sanitizeDesktopRoute(`/guide?from=${encodeURIComponent(evilFrom)}`)
    assert.equal(cleaned, '/guide', `未剔除危险 ?from=${evilFrom}`)
  }

  // ?from= 内部携带敏感参数与嵌套 from 时会被自动净化
  assert.equal(
    urls.sanitizeDesktopRoute(`/guide?from=${encodeURIComponent('/projects/p1?tab=quote&token=leak&from=/home#hash')}`),
    '/guide?from=%2Fprojects%2Fp1%3Ftab%3Dquote',
  )

  // 新增 / 根路由后仍严格阻断 .. 路径穿越与 /downloads/* /go/* /admin/* /api/*
  for (const blocked of ['/..', '/projects/..', '/%2e%2e', '/downloads/desktop/Eevee.exe', '/go/p/123', '/admin', '/api/health']) {
    assert.equal(urls.sanitizeDesktopRoute(blocked), null, `应拒绝路径 ${blocked}`)
  }
  assert.equal(urls.deepLinkToUrl('fanmeng://open/..', 'fanmeng', SERVER), null)
  assert.equal(urls.deepLinkToUrl('fanmeng://open/%2e%2e', 'fanmeng', SERVER), null)
})
