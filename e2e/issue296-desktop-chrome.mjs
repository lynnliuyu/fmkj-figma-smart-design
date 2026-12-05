/**
 * issue #296 / LYN-57 — 桌面客户端一体式顶栏取证。
 *
 * 在真实无头 Chromium 里模拟 Eevee 桌面端（win32 / darwin × 浅色 / 深色）：
 *   - 顶栏高度 ≈ 40px；
 *   - macOS 左上角红黄绿预留区（78px）内没有任何可点元素；
 *   - Windows 右上角窗口按钮预留区（138px）内没有任何可点元素；
 *   - 逐页截图：/projects、/projects/[id]、/projects/[id]/point-map、
 *     /capabilities/business-card、/settings、/login；
 *   - 桌面客户端菜单能打开、动作能到达 preload 桥。
 *
 * 同时拍一组「改前」对照：不带桌面桥的普通浏览器模式（旧顶栏 + 硬边框）。
 *
 * 用法：
 *   BASE=http://127.0.0.1:30595 node e2e/issue296-desktop-chrome.mjs
 * 产物：.artifacts/issue296/<before|after>/…png + report.json
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.BASE || 'http://127.0.0.1:30595'
const OUT = join(process.cwd(), '.artifacts', 'issue296')
const AFTER = join(OUT, 'after')
const BEFORE = join(OUT, 'before')
mkdirSync(AFTER, { recursive: true })
mkdirSync(BEFORE, { recursive: true })

const MAC_SAFE_LEFT = 78
const WIN_SAFE_RIGHT = 138
const BAR_HEIGHT = 40
const ROUTES = [
  ['projects', '/projects'],
  ['project-detail', null],
  ['point-map', null],
  ['business-card', '/capabilities/business-card'],
  ['settings', '/settings'],
]

const bridgeScript = ({ platform }) => {
  const actions = []
  window.__issue296Actions = actions
  const record = (name) => () => {
    actions.push(name)
    return Promise.resolve({ ok: true, action: name })
  }
  window.fanmengDesktop = Object.freeze({
    isDesktop: true,
    version: '1.3.0',
    platform,
    checkForUpdates: record('checkForUpdates'),
    openSettings: record('openSettings'),
    openExternal: record('openExternal'),
    retry: record('retry'),
    setTheme: record('setTheme'),
    newWindow: record('newWindow'),
    clearCache: record('clearCache'),
    showAbout: record('showAbout'),
    openInBrowser: record('openInBrowser'),
    copyLink: record('copyLink'),
  })
}

async function login(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    colorScheme: 'light',
  })
  const page = await context.newPage()
  await page.goto(`${BASE}/login`, { waitUntil: 'load', timeout: 60000 })
  await page.waitForTimeout(1200)
  const emailTab = page
    .locator('button.astryx-tab')
    .filter({ hasText: /邮箱/ })
    .first()
  if (await emailTab.count()) await emailTab.click()
  await page.waitForSelector('#email', { timeout: 20000 })
  await page.fill('#email', 'demo@fmkj.local')
  await page.fill('#password', 'demo12345')
  await page.click('button[type=submit]')
  await page.waitForTimeout(4500)
  if (!page.url().includes('/projects')) throw new Error(`登录失败，停在 ${page.url()}`)
  const state = await context.storageState()
  await context.close()
  return state
}

async function projectId(page) {
  await page.goto(`${BASE}/projects`, { waitUntil: 'load' })
  await page.waitForTimeout(2500)
  const href = await page
    .locator('a[href^="/projects/"]:not([href="/projects/new"])')
    .first()
    .getAttribute('href', { timeout: 15000 })
  const match = href && href.match(/\/projects\/([0-9a-f-]{20,})/i)
  if (!match) throw new Error(`找不到示例项目链接：${href}`)
  return match[1]
}

const measure = (args) => {
  const { platform, barHeight, safeLeft, safeRight } = args
  const root =
    document.querySelector('.desktop-topbar') ||
    document.querySelector('header.desktop-login-header')
  const zone =
    platform === 'darwin'
      ? { left: 0, right: safeLeft }
      : { left: window.innerWidth - safeRight, right: window.innerWidth }
  const zoneName = platform === 'darwin' ? 'mac-traffic-lights' : 'win-window-controls'
  if (!root) return { found: false, zone, zoneName }
  const barRect = root.getBoundingClientRect()
  const selector =
    'a, button, input, select, textarea, [role="button"], [role="menuitem"], [role="tab"]'
  const interactive = [...root.querySelectorAll(selector)]
  const overlaps = []
  for (const el of interactive) {
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) continue
    const hit =
      rect.left < zone.right && rect.right > zone.left && rect.top < barHeight && rect.bottom > 0
    if (hit) {
      overlaps.push({
        tag: el.tagName.toLowerCase(),
        label:
          el.getAttribute('aria-label') ||
          el.getAttribute('title') ||
          (el.textContent || '').trim().slice(0, 24),
        rect: {
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          top: Math.round(rect.top),
          bottom: Math.round(rect.bottom),
        },
      })
    }
  }
  return {
    found: true,
    zoneName,
    zone,
    barHeight: Math.round(barRect.height),
    barWidth: Math.round(barRect.width),
    interactiveCount: interactive.length,
    overlaps,
    platformAttr: document.documentElement.dataset.desktopPlatform || null,
    desktopMode: document.documentElement.dataset.desktopMode || null,
  }
}

async function shot(page, name) {
  await page.screenshot({ path: join(AFTER, `${name}.png`), fullPage: false })
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const state = await login(browser)
  const report = { base: BASE, generatedAt: new Date().toISOString(), cases: [], before: [] }

  // 先拿项目 id（用普通浏览器上下文，不影响下面的桌面模拟）。
  const idContext = await browser.newContext({
    storageState: state,
    viewport: { width: 1440, height: 900 },
  })
  const idPage = await idContext.newPage()
  const id = await projectId(idPage)
  await idContext.close()
  report.projectId = id
  ROUTES[1][1] = `/projects/${id}`
  ROUTES[2][1] = `/projects/${id}/point-map`

  for (const theme of ['light', 'dark']) {
    for (const platform of ['win32', 'darwin']) {
      for (const [name, route] of ROUTES) {
        const context = await browser.newContext({
          storageState: state,
          viewport: { width: 1440, height: 900 },
          locale: 'zh-CN',
          colorScheme: theme,
        })
        await context.addInitScript(bridgeScript, { platform })
        await context.addInitScript((value) => {
          try {
            localStorage.setItem('theme', value)
          } catch {
            /* localStorage 不可用时保持系统主题 */
          }
        }, theme)
        const page = await context.newPage()
        const errors = []
        page.on('pageerror', (error) => errors.push(String(error)))
        await page.goto(`${BASE}${route}`, { waitUntil: 'load', timeout: 90000 })
        await page.waitForFunction(
          (value) => document.documentElement.classList.contains('dark') === (value === 'dark'),
          theme,
          { timeout: 20000 },
        )
        await page.waitForTimeout(name === 'point-map' ? 5000 : 1800)
        const result = await page.evaluate(measure, {
          platform,
          barHeight: BAR_HEIGHT,
          safeLeft: MAC_SAFE_LEFT,
          safeRight: WIN_SAFE_RIGHT,
        })
        const file = `${platform}-${theme}-${name}`
        await shot(page, file)
        report.cases.push({
          platform,
          theme,
          route: name,
          path: route,
          file: `after/${file}.png`,
          errors,
          ...result,
        })
        await context.close()
      }
    }
  }

  // 登录页没有工作台外壳：匿名上下文单独拍。
  for (const theme of ['light', 'dark']) {
    for (const platform of ['win32', 'darwin']) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'zh-CN',
        colorScheme: theme,
      })
      await context.addInitScript(bridgeScript, { platform })
      await context.addInitScript((value) => {
        try {
          localStorage.setItem('theme', value)
        } catch {
          /* localStorage 不可用时保持系统主题 */
        }
      }, theme)
      const page = await context.newPage()
      await page.goto(`${BASE}/login`, { waitUntil: 'load', timeout: 60000 })
      await page.waitForTimeout(1500)
      const result = await page.evaluate(measure, {
        platform,
        barHeight: BAR_HEIGHT,
        safeLeft: MAC_SAFE_LEFT,
        safeRight: WIN_SAFE_RIGHT,
      })
      await shot(page, `${platform}-${theme}-login`)
      report.cases.push({
        platform,
        theme,
        route: 'login',
        path: '/login',
        file: `after/${platform}-${theme}-login.png`,
        ...result,
      })
      await context.close()
    }
  }

  // 桌面客户端菜单（win32 浅色）：能打开、动作能到达 preload 桥。
  {
    const context = await browser.newContext({
      storageState: state,
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      colorScheme: 'light',
    })
    await context.addInitScript(bridgeScript, { platform: 'win32' })
    const page = await context.newPage()
    await page.goto(`${BASE}/projects`, { waitUntil: 'load' })
    await page.waitForTimeout(2000)
    const trigger = page.getByTestId('desktop-client-menu')
    await trigger.waitFor({ state: 'visible', timeout: 15000 })
    await trigger.click()
    await page.waitForTimeout(400)
    const labels = await page
      .locator('[role="menuitem"]')
      .evaluateAll((items) => items.map((item) => (item.textContent || '').trim()))
    await shot(page, 'win32-light-desktop-menu')
    await page.getByRole('menuitem', { name: '检查更新' }).click()
    await page.waitForTimeout(300)
    const actions = await page.evaluate(() => window.__issue296Actions || [])
    report.desktopMenu = { labels, actions }
    await context.close()
  }

  // 「改前」对照：不带桌面桥的普通浏览器模式。
  for (const [name, route] of ROUTES.slice(0, 1)) {
    const context = await browser.newContext({
      storageState: state,
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      colorScheme: 'light',
    })
    const page = await context.newPage()
    await page.goto(`${BASE}${route}`, { waitUntil: 'load' })
    await page.waitForTimeout(2000)
    const before = await page.evaluate(() => ({
      desktopMode: document.documentElement.dataset.desktopMode || null,
      topbarHeight: Math.round(
        (document.querySelector('[role="banner"]') || document.body).getBoundingClientRect().height,
      ),
    }))
    await page.screenshot({ path: join(BEFORE, `browser-${name}.png`), fullPage: false })
    report.before.push({ route: name, file: `before/browser-${name}.png`, ...before })
    await context.close()
  }

  const failures = []
  for (const item of report.cases) {
    if (!item.found) failures.push(`${item.platform}-${item.theme}-${item.route}: 找不到顶栏`)
    if (item.barHeight > BAR_HEIGHT + 2) {
      failures.push(
        `${item.platform}-${item.theme}-${item.route}: 顶栏 ${item.barHeight}px 超过 ${BAR_HEIGHT}px`,
      )
    }
    for (const overlap of item.overlaps || []) {
      failures.push(
        `${item.platform}-${item.theme}-${item.route}: ${overlap.tag}「${overlap.label}」侵入 ${item.zoneName} ${JSON.stringify(overlap.rect)}`,
      )
    }
    for (const error of item.errors || [])
      failures.push(`${item.platform}-${item.theme}-${item.route}: 页面错误 ${error}`)
  }
  if (!report.desktopMenu?.labels?.length) failures.push('桌面客户端菜单没有菜单项')
  if (!report.desktopMenu?.actions?.includes('checkForUpdates'))
    failures.push('桌面客户端菜单动作没有到达桥')

  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  await browser.close()

  const summary = report.cases.map(
    (item) =>
      `${item.platform}/${item.theme}/${item.route}: bar=${item.barHeight}px interactive=${item.interactiveCount} overlaps=${(item.overlaps || []).length}`,
  )
  console.log(summary.join('\n'))
  if (failures.length) {
    console.error(`\n✗ ${failures.length} 项未通过`)
    for (const failure of failures) console.error(`  - ${failure}`)
    process.exit(1)
  }
  console.log('\n✓ 桌面顶栏与安全边距全部通过（截图见 .artifacts/issue296）')
}

await main()
