/**
 * issue #296 / LYN-57 — 真实 Electron 启动自测。
 *
 * 用本机 Electron 启动 desktop/，连到本地 dev 服务，验证：
 *   - 主进程窗口确实走无边框壳（macOS hiddenInset / 无老式菜单栏）；
 *   - preload 暴露主题同步与客户端菜单动作；
 *   - 网页检测到桌面端后把顶栏收敛为 40px，并留出平台安全边距；
 *   - setTheme('dark') 能往返主进程，网页切深色后顶栏仍然 40px。
 *
 * 用法：
 *   BASE=http://127.0.0.1:30595 node e2e/issue296-electron.mjs
 * 产物：.artifacts/issue296/electron/*.png + report.json
 */
import { _electron as electron } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const BASE = process.env.BASE || 'http://127.0.0.1:30595'
const OUT = join(process.cwd(), '.artifacts', 'issue296', 'electron')
mkdirSync(OUT, { recursive: true })

// Electron 是 desktop/ 自己的 devDependency；Playwright 从本脚本位置解析不到它。
const desktopRequire = createRequire(join(process.cwd(), 'desktop', 'package.json'))
const executablePath = desktopRequire('electron')

// 本机环境里可能有 ELECTRON_RUN_AS_NODE=1（T3/Node 工具链会设），
// 那会让 Electron 以纯 Node 方式跑 main.js → app 为 undefined。启动前必须清掉。
const env = { ...process.env, FMKJ_SERVER_URL: BASE }
delete env.ELECTRON_RUN_AS_NODE

const app = await electron.launch({
  executablePath,
  args: ['.', `--server-url=${BASE}`],
  cwd: join(process.cwd(), 'desktop'),
  env,
})

const report = { base: BASE, platform: process.platform, windows: [], checks: [] }
const check = (name, ok, detail) => {
  report.checks.push({ name, ok: Boolean(ok), detail })
  if (!ok) console.error(`✗ ${name}: ${JSON.stringify(detail)}`)
  else console.log(`✓ ${name}`)
}

try {
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  await win.waitForTimeout(3000)

  report.windows = await app.evaluate(async ({ BrowserWindow, Menu }) => {
    const appMenu = Menu.getApplicationMenu()
    return BrowserWindow.getAllWindows().map((w) => ({
      title: w.getTitle(),
      bounds: w.getBounds(),
      menuBarVisible: typeof w.isMenuBarVisible === 'function' ? w.isMenuBarVisible() : null,
      titleBarOverlaySupported: typeof w.setTitleBarOverlay === 'function',
      applicationMenu: appMenu ? appMenu.items.map((item) => item.label) : null,
      resizable: w.isResizable(),
    }))
  })

  // macOS：原生菜单栏必须保留；Windows/Linux：应用菜单为 null 且窗口菜单栏不可见。
  if (process.platform === 'darwin') {
    check(
      'macOS 保留原生菜单',
      Boolean(report.windows[0]?.applicationMenu?.length),
      report.windows[0]?.applicationMenu,
    )
  } else {
    check(
      '无应用菜单（老式菜单栏不会出现）',
      report.windows[0]?.applicationMenu === null,
      report.windows[0]?.applicationMenu,
    )
    check(
      '窗口菜单栏不可见',
      report.windows[0]?.menuBarVisible === false,
      report.windows[0]?.menuBarVisible,
    )
  }

  const bridge = await win.evaluate(() => {
    const api = window.fanmengDesktop || {}
    return {
      isDesktop: api.isDesktop,
      platform: api.platform,
      version: api.version,
      methods: [
        'checkForUpdates',
        'openSettings',
        'setTheme',
        'newWindow',
        'clearCache',
        'showAbout',
        'openInBrowser',
        'copyLink',
      ].filter((name) => typeof api[name] === 'function'),
    }
  })
  check(
    'preload 暴露主题同步与客户端菜单',
    bridge.isDesktop === true && bridge.methods.length === 8,
    bridge,
  )
  await win.waitForTimeout(1500)

  const pageInfo = async () =>
    win.evaluate(() => {
      const bar =
        document.querySelector('.desktop-topbar') ||
        document.querySelector('header.desktop-login-header')
      const rect = bar ? bar.getBoundingClientRect() : null
      const style = bar ? getComputedStyle(bar) : null
      return {
        url: location.pathname,
        platformAttr: document.documentElement.dataset.desktopPlatform || null,
        desktopMode: document.documentElement.dataset.desktopMode || null,
        barHeight: rect ? Math.round(rect.height) : null,
        paddingRight: style ? style.paddingRight : null,
        paddingLeft: style ? style.paddingLeft : null,
      }
    })

  let info = await pageInfo()
  await win.waitForTimeout(2000)
  info = await pageInfo()
  check(
    '网页识别桌面端并写入平台标记',
    info.desktopMode === 'true' && info.platformAttr === process.platform,
    info,
  )
  check('顶栏高度 40px（登录页 / 工作台）', info.barHeight === 40, info)

  // 登录（上次跑过的会话可能已经登录；失败不阻塞壳证据）。
  if (info.url === '/login') {
    await win.screenshot({ path: join(OUT, 'login-light.png') })
    try {
      const tab = win
        .locator('button.astryx-tab')
        .filter({ hasText: /邮箱/ })
        .first()
      if (await tab.count()) await tab.click()
      await win.locator('#email').waitFor({ state: 'visible', timeout: 10000 })
      await win.fill('#email', 'demo@fmkj.local')
      await win.fill('#password', 'demo12345')
      await win.click('button[type=submit]')
      await win.waitForTimeout(5000)
    } catch (error) {
      report.loginError = String(error)
      console.warn(`⚠ 登录自测未完成：${error}`)
    }
  }

  // 已登录的直接进工作台；登录没成功但本机已有会话时也再试一次。
  if ((await pageInfo()).url === '/login') {
    await win.goto(`${BASE}/projects`).catch(() => {})
    await win.waitForTimeout(4000)
  }
  info = await pageInfo()
  await win.screenshot({ path: join(OUT, 'workspace-light.png') })
  check('工作台顶栏高度 40px', info.barHeight === 40, info)
  if (process.platform === 'win32') {
    check('Windows 顶栏右侧预留 138px', info.paddingRight === '138px', info)
  }
  if (process.platform === 'darwin') {
    check('macOS 顶栏左侧预留 78px', info.paddingLeft === '78px', info)
  }

  // 主进程 setTheme 往返 + 网页深色下的顶栏。
  const result = await win.evaluate(async () => {
    const viaBridge = await window.fanmengDesktop.setTheme('dark', 'dark')
    return viaBridge
  })
  check('setTheme 往返主进程', result && result.ok === true && result.theme === 'dark', result)
  const themeSource = await app.evaluate(async ({ nativeTheme }) => nativeTheme.themeSource)
  check('显式深色时 nativeTheme 跟随', themeSource === 'dark', themeSource)
  // 恢复「跟随系统」，确保不会把系统主题锁死（web 端 preference=system 时就是这样发的）。
  await win.evaluate(() => window.fanmengDesktop.setTheme('dark', 'system'))
  const restored = await app.evaluate(async ({ nativeTheme }) => nativeTheme.themeSource)
  check('跟随系统时 nativeTheme 不锁死', restored === 'system', restored)
  await win.evaluate(() => document.documentElement.classList.add('dark'))
  await win.waitForTimeout(600)
  await win.screenshot({ path: join(OUT, 'workspace-dark.png') })
  info = await pageInfo()
  check('深色下顶栏仍为 40px', info.barHeight === 40, info)
} finally {
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  await app.close()
}

const failed = report.checks.filter((item) => !item.ok)
if (failed.length) {
  console.error(`\n✗ ${failed.length} 项未通过`)
  process.exit(1)
}
console.log('\n✓ Electron 启动自测全部通过（截图见 .artifacts/issue296/electron）')
