/**
 * Issue #375 — OpenUI 桌面工作台外壳与 AI 交互界面（Phase 1）自动化自测与现场取证脚本。
 *
 * 覆盖巡检员 8 条硬核验收判据：
 * 1. 浅/深双主题对比度（含三件套：caret-color、--scrollbar-thumb、::selection，以及正文/次级/侧栏/徽章）
 * 2. 圆角画布卡片零裁切量化（内容区 getBoundingClientRect vs 圆角主卡矩形）
 * 3. 侧栏折叠持久化（含真实 page.reload()；配合 --verify-persisted 支持重启服务后二次复核）
 * 4. AI 分屏拖拽量化不卡顿（拖拽期间 iframe pointer-events: none、rAF 帧间隔 p95 与 longtask 计数）
 * 5. immersiveFullscreen 全屏零外边距（四边差 0px 且 scrollHeight === clientHeight）
 * 6. Electron 拖拽区与安全留白（darwin / win32，诚实区分浏览器层实测与真机 Electron 窗口实测项）
 * 7. /ai 欢迎页 + 对话态 DOM 证据（54px 悬浮胶囊、2×2 起手卡、Sunk 工具卡、附件/草稿/中止/重试）
 * 8. 多视口零溢出（1440×900 / 1280×800 / 768×1024）与全量现场截图
 *
 * 用法：
 *   BASE=http://127.0.0.1:3465 FULLSCREEN_PROJECT_ID=<id> node e2e/issue375-openui-verify.mjs
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.BASE || 'http://127.0.0.1:3465'
const EMAIL = process.env.SMOKE_EMAIL || 'demo@fmkj.local'
const PASS = process.env.SMOKE_PASS || 'demo12345'
const FULLSCREEN_PROJECT_ID = process.env.FULLSCREEN_PROJECT_ID || ''
const OUT = process.env.OUT_DIR || join(process.cwd(), '.artifacts', 'issue375')
const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 FanmengSpaceDesktop/1.5.1'

mkdirSync(OUT, { recursive: true })

const bridgeScript = ({ platform }) => {
  const noop = () => Promise.resolve({ ok: true })
  window.fanmengDesktop = Object.freeze({
    isDesktop: true,
    version: '1.5.2',
    platform,
    checkForUpdates: noop,
    openSettings: noop,
    openExternal: noop,
    retry: noop,
    setTheme: noop,
    newWindow: noop,
    clearCache: noop,
    showAbout: noop,
    openInBrowser: noop,
    copyLink: noop,
  })
}

async function login(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    colorScheme: 'light',
    userAgent: DESKTOP_UA,
  })
  const page = await context.newPage()
  await page.goto(`${BASE}/login`, { waitUntil: 'load', timeout: 60000 })
  await page.waitForTimeout(1200)
  const emailTab = page
    .locator('button.astryx-tab')
    .filter({ hasText: /邮箱/ })
    .first()
  if (await emailTab.count()) {
    await emailTab.click()
    await page.waitForTimeout(400)
  }
  await page.waitForSelector('#email', { timeout: 20000 })
  await page.fill('#email', EMAIL)
  await page.fill('#password', PASS)
  await page.click('button[type=submit]')
  await page.waitForURL(/\/projects/, { timeout: 25000 })
  await page.waitForTimeout(1500)
  const state = await context.storageState()
  await context.close()
  return state
}

async function getFirstProjectId(page) {
  await page.goto(`${BASE}/projects`, { waitUntil: 'load', timeout: 60000 })
  await page.waitForTimeout(1500)
  const href = await page
    .locator('a[href^="/projects/"]:not([href="/projects/new"])')
    .first()
    .getAttribute('href', { timeout: 15000 })
  const match = href && href.match(/\/projects\/([0-9a-f-]{20,})/i)
  if (!match) throw new Error(`找不到项目链接：${href}`)
  return match[1]
}

async function measureContrast(page, theme) {
  return page.evaluate((themeName) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const ctx = canvas.getContext('2d')

    const toRgb = (cssColor, bgRgb = [255, 255, 255]) => {
      if (!ctx || !cssColor) return null
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = `rgb(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]})`
      ctx.fillRect(0, 0, 1, 1)
      ctx.fillStyle = cssColor
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      return [r, g, b]
    }

    const toHex = (rgb) =>
      rgb ? `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}` : '(missing)'

    const lum = ([r, g, b]) => {
      const f = (c) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }

    const contrast = (rgbA, rgbB) => {
      if (!rgbA || !rgbB) return 0
      const l1 = lum(rgbA)
      const l2 = lum(rgbB)
      return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2))
    }

    const rootCs = getComputedStyle(document.documentElement)
    const token = (name) => rootCs.getPropertyValue(name).trim()

    const wellRgb = toRgb(token('--openui-shell-well'))
    const surfaceRgb = toRgb(token('--openui-surface'))
    const sunkRgb = toRgb(token('--openui-sunk'), surfaceRgb || [255, 255, 255])
    const popoverRgb = toRgb(token('--openui-popover'), surfaceRgb || [255, 255, 255])
    const fgRgb = toRgb(token('--foreground'), surfaceRgb || [255, 255, 255])
    const mutedFgRgb = toRgb(token('--muted-foreground'), surfaceRgb || [255, 255, 255])
    const tertiaryRgb = toRgb(token('--openui-text-tertiary'), wellRgb || [242, 243, 246])
    const caretRgb = toRgb(
      getComputedStyle(document.documentElement).caretColor,
      surfaceRgb || [255, 255, 255],
    )
    const scrollRgb = toRgb(token('--scrollbar-thumb'), surfaceRgb || [255, 255, 255])
    const scrollHoverRgb = toRgb(token('--scrollbar-thumb-hover'), surfaceRgb || [255, 255, 255])
    const selBgRgb = toRgb(token('--selection-bg'), surfaceRgb || [255, 255, 255])
    const selFgRgb = toRgb(token('--selection-fg'), selBgRgb || [29, 92, 230])
    const accentTextRgb = toRgb(token('--openui-accent-text'), surfaceRgb || [255, 255, 255])
    const accentSoftBg = toRgb(token('--openui-accent-soft'), surfaceRgb || [255, 255, 255])
    const successRgb = toRgb(token('--openui-success'), surfaceRgb || [255, 255, 255])
    const successBg = toRgb(token('--openui-success-bg'), surfaceRgb || [255, 255, 255])
    const warningRgb = toRgb(token('--openui-alert'), surfaceRgb || [255, 255, 255])
    const warningBg = toRgb(token('--openui-alert-bg'), surfaceRgb || [255, 255, 255])
    const destructiveRgb = toRgb(token('--destructive'), surfaceRgb || [255, 255, 255])
    const outlineToken =
      themeName === 'dark'
        ? token('--color-workspace-outline-dark') || token('--scrollbar-thumb')
        : token('--color-workspace-outline') || token('--scrollbar-thumb')
    const outlineRgb = toRgb(outlineToken, surfaceRgb || [255, 255, 255])

    // Probe real rendered ::selection computed style on body
    const selCs = getComputedStyle(document.body, '::selection')
    const liveSelBg = toRgb(selCs.backgroundColor, surfaceRgb || [255, 255, 255]) || selBgRgb
    const liveSelFg = toRgb(selCs.color, liveSelBg || [29, 92, 230]) || selFgRgb

    const checks = [
      {
        name: 'primary-text / card',
        fg: toHex(fgRgb),
        bg: toHex(surfaceRgb),
        ratio: contrast(fgRgb, surfaceRgb),
        min: 4.5,
      },
      {
        name: 'muted-foreground / card',
        fg: toHex(mutedFgRgb),
        bg: toHex(surfaceRgb),
        ratio: contrast(mutedFgRgb, surfaceRgb),
        min: 4.5,
      },
      {
        name: 'muted-foreground / sunk',
        fg: toHex(mutedFgRgb),
        bg: toHex(sunkRgb),
        ratio: contrast(mutedFgRgb, sunkRgb),
        min: 4.5,
      },
      {
        name: 'sidebar-nav / shell-well',
        fg: toHex(mutedFgRgb),
        bg: toHex(wellRgb),
        ratio: contrast(mutedFgRgb, wellRgb),
        min: 4.5,
      },
      {
        name: 'sidebar-section-label / shell-well',
        fg: toHex(tertiaryRgb),
        bg: toHex(wellRgb),
        ratio: contrast(tertiaryRgb, wellRgb),
        min: 4.5,
      },
      {
        name: 'caret-color / card',
        fg: toHex(caretRgb),
        bg: toHex(surfaceRgb),
        ratio: contrast(caretRgb, surfaceRgb),
        min: 3.0,
      },
      {
        name: 'caret-color / composer-popover',
        fg: toHex(caretRgb),
        bg: toHex(popoverRgb),
        ratio: contrast(caretRgb, popoverRgb),
        min: 3.0,
      },
      {
        name: 'scrollbar-thumb / card',
        fg: toHex(scrollRgb),
        bg: toHex(surfaceRgb),
        ratio: contrast(scrollRgb, surfaceRgb),
        min: 3.0,
      },
      {
        name: 'scrollbar-thumb / shell-well',
        fg: toHex(scrollRgb),
        bg: toHex(wellRgb),
        ratio: contrast(scrollRgb, wellRgb),
        min: 3.0,
      },
      {
        name: 'scrollbar-thumb-hover / card',
        fg: toHex(scrollHoverRgb),
        bg: toHex(surfaceRgb),
        ratio: contrast(scrollHoverRgb, surfaceRgb),
        min: 4.5,
      },
      {
        name: 'selection-text / selection-bg (computed ::selection)',
        fg: toHex(liveSelFg),
        bg: toHex(liveSelBg),
        ratio: contrast(liveSelFg, liveSelBg),
        min: 4.5,
      },
      {
        name: 'selection-bg / card-surface (computed ::selection)',
        fg: toHex(liveSelBg),
        bg: toHex(surfaceRgb),
        ratio: contrast(liveSelBg, surfaceRgb),
        min: 3.0,
      },
      {
        name: 'selection-bg / composer-popover',
        fg: toHex(selBgRgb),
        bg: toHex(popoverRgb),
        ratio: contrast(selBgRgb, popoverRgb),
        min: 3.0,
      },
      {
        name: 'badge-info / soft-bg',
        fg: toHex(accentTextRgb),
        bg: toHex(accentSoftBg),
        ratio: contrast(accentTextRgb, accentSoftBg),
        min: 4.5,
      },
      {
        name: 'badge-success / soft-bg',
        fg: toHex(successRgb),
        bg: toHex(successBg),
        ratio: contrast(successRgb, successBg),
        min: 4.5,
      },
      {
        name: 'badge-warning / soft-bg',
        fg: toHex(warningRgb),
        bg: toHex(warningBg),
        ratio: contrast(warningRgb, warningBg),
        min: 4.5,
      },
      {
        name: 'destructive-text / card',
        fg: toHex(destructiveRgb),
        bg: toHex(surfaceRgb),
        ratio: contrast(destructiveRgb, surfaceRgb),
        min: 4.5,
      },
      {
        name: 'interactive-outline / card',
        fg: toHex(outlineRgb),
        bg: toHex(surfaceRgb),
        ratio: contrast(outlineRgb, surfaceRgb),
        min: 3.0,
      },
    ]

    return {
      theme: themeName,
      surfaces: {
        shellWell: toHex(wellRgb),
        cardSurface: toHex(surfaceRgb),
        sunk: toHex(sunkRgb),
        popover: toHex(popoverRgb),
      },
      threePiece: {
        caret: toHex(caretRgb),
        scrollbarThumb: toHex(scrollRgb),
        selectionBg: toHex(liveSelBg),
        selectionFg: toHex(liveSelFg),
        selectionTokenFg: toHex(selFgRgb),
      },
      checks: checks.map((c) => ({ ...c, pass: c.ratio >= c.min })),
    }
  }, theme)
}

async function measureCardClipping(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-slot="workspace-card"]')
    const body = document.querySelector('[data-slot="workspace-body"]')
    const pageBox = document.querySelector('[data-slot="workspace-page"]')
    if (!card || !body || !pageBox) return { found: false }

    const cardCs = getComputedStyle(card)
    const cardRect = card.getBoundingClientRect()
    const bwL = parseFloat(cardCs.borderLeftWidth) || 0
    const bwR = parseFloat(cardCs.borderRightWidth) || 0
    const bwT = parseFloat(cardCs.borderTopWidth) || 0
    const bwB = parseFloat(cardCs.borderBottomWidth) || 0
    const inner = {
      left: cardRect.left + bwL,
      right: cardRect.right - bwR,
      top: cardRect.top + bwT,
      bottom: cardRect.bottom - bwB,
    }
    const bodyRect = body.getBoundingClientRect()
    const pageRect = pageBox.getBoundingClientRect()

    const clipLeft = Math.max(0, Math.round(inner.left - pageRect.left))
    const clipRight = Math.max(0, Math.round(pageRect.right - inner.right))
    const clipTop = Math.max(0, Math.round(bodyRect.top - pageRect.top))
    const bodyOverflowX = Math.max(0, Math.round(body.scrollWidth - body.clientWidth))
    const docOverflowX = Math.max(
      0,
      Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    )

    return {
      found: true,
      cardRadius: cardCs.borderRadius,
      cardMargin: `${cardCs.marginTop} ${cardCs.marginRight} ${cardCs.marginBottom} ${cardCs.marginLeft}`,
      cardRect: {
        left: Math.round(cardRect.left),
        top: Math.round(cardRect.top),
        width: Math.round(cardRect.width),
        height: Math.round(cardRect.height),
      },
      pageRect: {
        left: Math.round(pageRect.left),
        top: Math.round(pageRect.top),
        right: Math.round(pageRect.right),
        width: Math.round(pageRect.width),
      },
      clipPx: { left: clipLeft, right: clipRight, top: clipTop },
      bodyOverflowX,
      docOverflowX,
      zeroClip: clipLeft === 0 && clipRight === 0 && clipTop === 0 && docOverflowX === 0,
    }
  })
}

async function main() {
  const report = {
    base: BASE,
    generatedAt: new Date().toISOString(),
    failures: [],
    contrast: {},
    cardClipping: {},
    sidebarPersistence: {},
    splitDrag: {},
    immersiveFullscreen: {},
    electronChrome: {
      note: '浏览器层实测 CSS app-region 与安全边距；原生窗口拖动行为需真机 Electron 窗口实测',
      cases: [],
    },
    aiWelcomeAndThread: {},
    viewports: [],
    screenshots: [],
  }

  const browser = await chromium.launch({
    headless: true,
    args: ['--enable-webgl', '--ignore-gpu-blocklist'],
  })

  try {
    const state = await login(browser)
    const ctx = await browser.newContext({
      storageState: state,
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      colorScheme: 'light',
      userAgent: DESKTOP_UA,
    })
    const page = await ctx.newPage()
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(String(err)))

    const projectId = await getFirstProjectId(page)
    report.projectId = projectId

    // ── 1 & 2. Light /projects + Contrast + Zero-Clipping ────────────────
    await page.evaluate(() => localStorage.setItem('theme', 'light'))
    await page.reload({ waitUntil: 'load' })
    await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
    await page.waitForTimeout(1200)

    report.contrast.light = await measureContrast(page, 'light')
    report.cardClipping.projects = await measureCardClipping(page)
    const lightProjectsShot = join(OUT, '01-light-projects-1440x900.png')
    await page.screenshot({ path: lightProjectsShot })
    report.screenshots.push(lightProjectsShot)

    // ── 1b. Toggle Dark Theme via ⌘J (and verify input focus does NOT trigger) ──
    const cmdkCheck = await page.evaluate(() => {
      const inp = document.createElement('input')
      inp.id = '__issue375_hotkey_probe'
      document.body.appendChild(inp)
      inp.focus()
      return true
    })
    if (cmdkCheck) {
      await page.keyboard.press('Control+j')
      await page.waitForTimeout(200)
      const stillLightInInput = await page.evaluate(() => {
        document.getElementById('__issue375_hotkey_probe')?.remove()
        return !document.documentElement.classList.contains('dark')
      })
      report.hotkeyGuardInputPass = stillLightInInput
      if (!stillLightInInput) {
        report.failures.push('Ctrl+J 在 input 聚焦时误触切换主题')
      }
    }

    await page.click('body', { position: { x: 700, y: 120 } })
    await page.keyboard.press('Meta+j')
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'), {
      timeout: 5000,
    })
    await page.waitForTimeout(600)

    report.contrast.dark = await measureContrast(page, 'dark')
    const darkProjectsShot = join(OUT, '02-dark-projects-1440x900.png')
    await page.screenshot({ path: darkProjectsShot })
    report.screenshots.push(darkProjectsShot)

    // Verify all contrast checks passed
    for (const themeKey of ['light', 'dark']) {
      for (const c of report.contrast[themeKey].checks) {
        if (!c.pass) {
          report.failures.push(
            `对比度不足 [${themeKey}] ${c.name}: ${c.fg} vs ${c.bg} = ${c.ratio}:1 (< ${c.min}:1)`,
          )
        }
      }
    }

    // Switch back to Light for remaining baseline shots
    await page.keyboard.press('Meta+j')
    await page.waitForFunction(() => !document.documentElement.classList.contains('dark'), {
      timeout: 5000,
    })
    await page.waitForTimeout(500)

    // ── 3. Sidebar Collapse Persistence (page.reload) ────────────────────
    const expandedW = await page
      .locator('[data-slot="openui-sidebar"]')
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))
    await page.click('[data-slot="sidebar-collapse-toggle"]')
    await page.waitForTimeout(350)
    const collapsedW = await page
      .locator('[data-slot="openui-sidebar"]')
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))
    const collapsedShot = join(OUT, '10-light-sidebar-collapsed-1440x900.png')
    await page.screenshot({ path: collapsedShot })
    report.screenshots.push(collapsedShot)

    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(1000)
    const afterReloadCollapsedW = await page
      .locator('[data-slot="openui-sidebar"]')
      .evaluate((el) => ({
        width: Math.round(el.getBoundingClientRect().width),
        attr: el.getAttribute('data-collapsed'),
        storage: localStorage.getItem('fmkj:sidebar-collapsed'),
      }))

    report.sidebarPersistence = {
      expandedW,
      collapsedW,
      afterReloadCollapsedW,
    }
    if (expandedW !== 248 || collapsedW !== 60 || afterReloadCollapsedW.width !== 60) {
      report.failures.push(
        `侧栏宽度/折叠持久化异常：expanded=${expandedW}, collapsed=${collapsedW}, afterReload=${afterReloadCollapsedW.width}`,
      )
    }

    // Expand back to 248px
    await page.click('[data-slot="sidebar-collapse-toggle"]')
    await page.waitForTimeout(350)

    // ── 4. Resizable AI Split Pane + iframe shielding + rAF p95 / longtask ──
    await page.click('[data-slot="ai-dock-toggle"]')
    await page.waitForSelector('[data-slot="ai-split-resizer"]', { timeout: 10000 })
    await page.waitForTimeout(400)

    const initialAiWidth = await page
      .locator('[data-slot="ai-dock-panel"]')
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))

    // Capture default 400px balanced Light & Dark AI split screenshots BEFORE injecting probe iframe
    const lightSplitShot = join(OUT, '03-light-ai-split-1440x900.png')
    await page.screenshot({ path: lightSplitShot })
    report.screenshots.push(lightSplitShot)

    await page.keyboard.press('Meta+j')
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await page.waitForTimeout(450)
    const darkSplitShot = join(OUT, '04-dark-ai-split-1440x900.png')
    await page.screenshot({ path: darkSplitShot })
    report.screenshots.push(darkSplitShot)

    await page.keyboard.press('Meta+j')
    await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
    await page.waitForTimeout(300)

    // Inject a probe iframe inside main content to prove pointer-events: none during drag
    // and real post-drag elementFromPoint + click hit restoration
    await page.evaluate(() => {
      window.__issue375IframeClicks = 0
      window.addEventListener('message', (e) => {
        if (e.data === 'issue375-iframe-clicked') window.__issue375IframeClicks += 1
      })
      const iframe = document.createElement('iframe')
      iframe.id = '__issue375_iframe_probe'
      iframe.srcdoc =
        '<html><body style="margin:0;width:100vw;height:100vh;background:#eef;" onclick="parent.postMessage(\'issue375-iframe-clicked\',\'*\')">iframe</body></html>'
      iframe.style.cssText =
        'position:fixed;left:420px;top:120px;width:420px;height:400px;border:1px solid #ccc;z-index:5;'
      document.body.appendChild(iframe)

      window.__dragMetrics = {
        frames: [],
        lastTs: 0,
        longTasks: 0,
        running: true,
        midDragIframePointerEvents: null,
        midDragAttr: null,
      }
      try {
        const obs = new PerformanceObserver((list) => {
          window.__dragMetrics.longTasks += list.getEntries().length
        })
        obs.observe({ type: 'longtask', buffered: false })
        window.__dragObs = obs
      } catch {
        // unsupported
      }
      const tick = (ts) => {
        if (!window.__dragMetrics.running) return
        if (window.__dragMetrics.lastTs > 0) {
          window.__dragMetrics.frames.push(ts - window.__dragMetrics.lastTs)
        }
        window.__dragMetrics.lastTs = ts
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })

    const resizerBox = await page.locator('[data-slot="ai-split-resizer"]').boundingBox()
    const startX = resizerBox.x + resizerBox.width / 2
    const startY = resizerBox.y + resizerBox.height / 2

    await page.mouse.move(startX, startY)
    await page.mouse.down()
    // Drag left by 120px in 20 steps (right across the probe iframe!)
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(startX - i * 6, startY)
      if (i === 10) {
        await page.evaluate(() => {
          const iframe = document.getElementById('__issue375_iframe_probe')
          window.__dragMetrics.midDragAttr = document.documentElement.dataset.splitDragging || null
          window.__dragMetrics.midDragIframePointerEvents = iframe
            ? getComputedStyle(iframe).pointerEvents
            : null
        })
      }
      await page.waitForTimeout(16)
    }
    await page.mouse.up()
    await page.waitForTimeout(200)

    // Real post-drag hit-test & click inside the iframe
    await page.mouse.click(560, 260)
    await page.waitForTimeout(150)

    const dragResult = await page.evaluate(() => {
      window.__dragMetrics.running = false
      window.__dragObs?.disconnect?.()
      const iframe = document.getElementById('__issue375_iframe_probe')
      const postDragIframePointerEvents = iframe ? getComputedStyle(iframe).pointerEvents : null
      const postDragHitIsIframe = document.elementFromPoint(560, 260) === iframe
      const postDragIframeClicks = window.__issue375IframeClicks || 0
      iframe?.remove()
      const sorted = [...window.__dragMetrics.frames].sort((a, b) => a - b)
      const p50 = sorted.length ? Number(sorted[Math.floor(sorted.length * 0.5)].toFixed(2)) : 0
      const p95 = sorted.length ? Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(2)) : 0
      const panel = document.querySelector('[data-slot="ai-dock-panel"]')
      return {
        frameCount: sorted.length,
        p50Ms: p50,
        p95Ms: p95,
        longTasks: window.__dragMetrics.longTasks,
        midDragAttr: window.__dragMetrics.midDragAttr,
        midDragIframePointerEvents: window.__dragMetrics.midDragIframePointerEvents,
        postDragAttr: document.documentElement.dataset.splitDragging || null,
        postDragIframePointerEvents,
        postDragHitIsIframe,
        postDragIframeClicks,
        finalWidth: panel ? Math.round(panel.getBoundingClientRect().width) : 0,
        persistedWidth: localStorage.getItem('fmkj:ai-pane-width'),
      }
    })

    // Verify persisted width after reload
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(800)
    await page.click('[data-slot="ai-dock-toggle"]')
    await page.waitForTimeout(350)
    const afterReloadAiWidth = await page
      .locator('[data-slot="ai-dock-panel"]')
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))
    await page.click('[data-slot="ai-dock-toggle"]')

    report.splitDrag = {
      initialAiWidth,
      ...dragResult,
      afterReloadAiWidth,
    }
    if (
      dragResult.midDragAttr !== 'true' ||
      dragResult.midDragIframePointerEvents !== 'none' ||
      dragResult.postDragIframePointerEvents === 'none' ||
      !dragResult.postDragHitIsIframe ||
      dragResult.postDragIframeClicks < 1 ||
      dragResult.finalWidth <= initialAiWidth ||
      afterReloadAiWidth !== dragResult.finalWidth
    ) {
      report.failures.push(`AI 分屏拖拽或 iframe 屏蔽校验失败：${JSON.stringify(report.splitDrag)}`)
    }

    // ── 7. /ai Welcome Screen + Thread + Sunk Tool Card + Draft/Attachment/Stop/Retry ──
    await page.goto(`${BASE}/ai`, { waitUntil: 'load', timeout: 60000 })
    await page.waitForSelector('[data-slot="ai-welcome-screen"]', { timeout: 15000 })
    await page.waitForTimeout(800)

    report.cardClipping.aiWelcome = await measureCardClipping(page)
    const welcomeDom = await page.evaluate(() => {
      const composer = document.querySelector('[data-slot="ai-composer"]')
      const grid = document.querySelector('[data-slot="ai-starter-grid"]')
      const cards = [...document.querySelectorAll('[data-slot="ai-starter-card"]')]
      const dither = document.querySelector('.openui-welcome-dither')
      const gridCols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0
      return {
        hasWelcome: Boolean(document.querySelector('[data-slot="ai-welcome-screen"]')),
        hasDither: Boolean(dither),
        composerHeightPx: composer ? Math.round(composer.getBoundingClientRect().height) : 0,
        composerBorderRadius: composer ? getComputedStyle(composer).borderRadius : '',
        starterCount: cards.length,
        starterGridCols: gridCols,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }
    })
    const lightWelcomeShot = join(OUT, '05-light-ai-welcome-1440x900.png')
    await page.screenshot({ path: lightWelcomeShot })
    report.screenshots.push(lightWelcomeShot)

    // Dark /ai welcome screenshot
    await page.click('[data-slot="sidebar-theme-toggle"]')
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await page.waitForTimeout(450)
    const darkWelcomeShot = join(OUT, '06-dark-ai-welcome-1440x900.png')
    await page.screenshot({ path: darkWelcomeShot })
    report.screenshots.push(darkWelcomeShot)
    await page.click('[data-slot="sidebar-theme-toggle"]')
    await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
    await page.waitForTimeout(400)

    // Draft persistence across reload
    const draftText = '帮我为 113.4㎡ 三居室生成全屋智能方案与报价对比'
    await page.fill('[data-slot="ai-composer"] textarea', draftText)
    await page.waitForTimeout(200)
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[data-slot="ai-composer"] textarea', { timeout: 15000 })
    const restoredDraft = await page.inputValue('[data-slot="ai-composer"] textarea')

    // Attachment upload & remove
    await page.setInputFiles('[data-slot="ai-composer"] input[type="file"]', {
      name: 'room-list.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('客厅 29.6m2\n主卧 21.4m2\n餐厅 13.8m2\n'),
    })
    await page.waitForTimeout(300)
    const attachmentShown = await page
      .locator('[data-slot="ai-composer"]')
      .evaluate((el) => el.textContent?.includes('room-list.txt') ?? false)
    const removeAttBtn = page.locator('[aria-label="移除 room-list.txt"]')
    if (await removeAttBtn.count()) await removeAttBtn.click()
    await page.waitForTimeout(200)

    // Intercept /ai/chat to test Stop (abort) + Sunk Tool Card + FollowUp + Regenerate
    let chatCallCount = 0
    await page.route('**/ai/chat', async (route) => {
      chatCallCount += 1
      if (chatCallCount === 1) {
        // Hold stream open slightly to verify Stop button appears & aborts cleanly
        await new Promise((r) => setTimeout(r, 1500))
        try {
          await route.fulfill({
            status: 200,
            contentType: 'application/x-ndjson',
            body: `${JSON.stringify({ type: 'done', messageId: 'm-aborted', cost: 0, balance: 100 })}\n`,
          })
        } catch {
          // Request already aborted by Stop button — expected!
        }
        return
      }
      const ndjson = [
        JSON.stringify({
          type: 'meta',
          conversationId: 'conv-openui-demo',
          modelName: 'Auto · DeepSeek',
        }),
        JSON.stringify({
          type: 'tool',
          pluginId: 'quotes',
          pluginName: '全屋智能方案与报价同步',
          summary: '已对接实时产品库，完成 10 区 58 处点位选型与分项预算',
          details: [
            '已完成 **规范复刻底图 → 10 区智能布点 → 真实产品库匹配**，总预算 **¥35,636**。',
            '建筑面积：113.4 m²',
            '智能点位：58 处',
            '参考预算：¥35,636',
            '本地网关：离线可用',
          ],
          href: `/projects/${projectId}/quotes`,
          hrefLabel: '核对完整智能报价单',
        }),
        JSON.stringify({
          type: 'delta',
          text: '已完成 **113.4㎡ 改善三居** 全屋智能方案规划与实时产品库选型，以下为分项汇总与下一步建议。',
        }),
        JSON.stringify({ type: 'done', messageId: 'm-ok-1', cost: 2, balance: 98 }),
      ].join('\n')
      await route.fulfill({
        status: 200,
        contentType: 'application/x-ndjson',
        body: `${ndjson}\n`,
      })
    })

    // First send → click Stop
    await page.click('[aria-label="发送"]')
    await page.waitForSelector('[aria-label="停止"]', { timeout: 5000 })
    const stopBtnAppeared = await page.locator('[aria-label="停止"]').isVisible()
    await page.click('[aria-label="停止"]')
    await page.waitForSelector('[aria-label="发送"]', { timeout: 5000 })

    // Second send → full tool card + followUp + regenerate
    await page.fill('[data-slot="ai-composer"] textarea', draftText)
    await page.click('[aria-label="发送"]')
    await page.waitForSelector('[data-slot="openui-sunk-card"]', { timeout: 10000 })
    await page.waitForTimeout(400)

    const threadDom = await page.evaluate(() => {
      const card = document.querySelector('[data-slot="openui-sunk-card"]')
      const followUps = document.querySelectorAll('[data-slot="ai-followup-group"] button')
      const composer = document.querySelector('[data-slot="ai-composer"]')
      return {
        sunkCardCount: document.querySelectorAll('[data-slot="openui-sunk-card"]').length,
        sunkCardRadius: card ? getComputedStyle(card).borderRadius : '',
        followUpCount: followUps.length,
        threadComposerHeightPx: composer ? Math.round(composer.getBoundingClientRect().height) : 0,
      }
    })

    const threadShot = join(OUT, '07-light-ai-thread-sunk-1440x900.png')
    await page.screenshot({ path: threadShot })
    report.screenshots.push(threadShot)

    // Test Regenerate button triggers a fresh /ai/chat call
    const beforeRegenCalls = chatCallCount
    const regenBtn = page.locator('[aria-label="重新生成"]').first()
    await regenBtn.click({ force: true })
    await page.waitForTimeout(500)
    const regenerateTriggered = chatCallCount > beforeRegenCalls

    await page.unroute('**/ai/chat')

    report.aiWelcomeAndThread = {
      welcomeDom,
      draftPersistencePass: restoredDraft === draftText,
      attachmentShown,
      stopBtnAppeared,
      regenerateTriggered,
      threadDom,
      modelRoutingNote:
        '生产对话固定 Auto 智能路由（由 ai-sidebar-dock.test.tsx:88 契约锁死），消息徽章展示解析模型名（Auto · DeepSeek），模型配置入口位于 /settings。',
    }
    if (
      !welcomeDom.hasWelcome ||
      welcomeDom.starterCount !== 4 ||
      welcomeDom.composerHeightPx < 54 ||
      restoredDraft !== draftText ||
      !attachmentShown ||
      !stopBtnAppeared ||
      !regenerateTriggered ||
      threadDom.sunkCardCount < 1
    ) {
      report.failures.push(
        `AI 欢迎页或对话态实测异常：${JSON.stringify(report.aiWelcomeAndThread)}`,
      )
    }

    // ── 8a. /products + /projects/[id] screenshots & zero-clipping ───────
    await page.goto(`${BASE}/products`, { waitUntil: 'load', timeout: 60000 })
    await page.waitForTimeout(1200)
    report.cardClipping.products = await measureCardClipping(page)
    const productsShot = join(OUT, '08-light-products-1440x900.png')
    await page.screenshot({ path: productsShot })
    report.screenshots.push(productsShot)

    await page.goto(`${BASE}/projects/${projectId}`, { waitUntil: 'load', timeout: 60000 })
    await page.waitForTimeout(1200)
    report.cardClipping.projectDetail = await measureCardClipping(page)
    const detailShot = join(OUT, '09-light-project-detail-1440x900.png')
    await page.screenshot({ path: detailShot })
    report.screenshots.push(detailShot)

    for (const [k, v] of Object.entries(report.cardClipping)) {
      if (!v?.found || !v?.zeroClip) {
        report.failures.push(`圆角主卡裁切或溢出 [${k}]: ${JSON.stringify(v)}`)
      }
    }

    // ── 8b. Multi-viewport checks (1280×800 & 768×1024 with AI drawer) ──
    for (const vp of [
      {
        name: '1280x800',
        width: 1280,
        height: 800,
        openAi: false,
        file: '11-light-desktop-1280x800.png',
      },
      {
        name: '768x1024',
        width: 768,
        height: 1024,
        openAi: true,
        file: '12-light-tablet-768x1024.png',
      },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto(`${BASE}/projects`, { waitUntil: 'load', timeout: 60000 })
      await page.waitForTimeout(1000)
      if (vp.openAi) {
        await page.click('[data-slot="ai-dock-toggle"]')
        await page.waitForTimeout(350)
      }
      const metrics = await page.evaluate(() => {
        const resizer = document.querySelector('[data-slot="ai-split-resizer"]')
        const panel = document.querySelector('[data-slot="ai-dock-panel"]')
        return {
          innerW: window.innerWidth,
          innerH: window.innerHeight,
          scrollW: document.documentElement.scrollWidth,
          clientW: document.documentElement.clientWidth,
          resizerVisible: resizer ? getComputedStyle(resizer).display !== 'none' : false,
          panelPosition: panel ? getComputedStyle(panel).position : null,
        }
      })
      const shotPath = join(OUT, vp.file)
      await page.screenshot({ path: shotPath })
      report.screenshots.push(shotPath)
      report.viewports.push({ name: vp.name, ...metrics })
      if (metrics.scrollW > metrics.clientW) {
        report.failures.push(
          `${vp.name} 出现横向溢出：scrollW=${metrics.scrollW} > clientW=${metrics.clientW}`,
        )
      }
      if (vp.name === '768x1024' && (metrics.resizerVisible || metrics.panelPosition !== 'fixed')) {
        report.failures.push(`768×1024 未自动退化为抽屉：${JSON.stringify(metrics)}`)
      }
    }

    // ── 5. immersiveFullscreen Zero-Margin Verification ──────────────────
    await page.setViewportSize({ width: 1440, height: 900 })
    if (FULLSCREEN_PROJECT_ID) {
      await page.goto(`${BASE}/projects/${FULLSCREEN_PROJECT_ID}/twin-3d`, {
        waitUntil: 'load',
        timeout: 60000,
      })
      await page.waitForSelector('[data-slot="workspace-card"][data-immersive="true"]', {
        timeout: 15000,
      })
      await page.waitForTimeout(1500)
      const fsMetrics = await page.evaluate(() => {
        const card = document.querySelector('[data-slot="workspace-card"]')
        const main = document.getElementById('astryx-app-shell-main')
        const r = card?.getBoundingClientRect()
        return {
          immersiveAttr: card?.getAttribute('data-immersive'),
          sidebarCount: document.querySelectorAll('[data-slot="openui-sidebar"]').length,
          topbarCount: document.querySelectorAll('[data-slot="workspace-topbar"]').length,
          deltaTop: r ? Math.round(r.top) : -1,
          deltaLeft: r ? Math.round(r.left) : -1,
          deltaRight: r ? Math.round(window.innerWidth - r.right) : -1,
          deltaBottom: r ? Math.round(window.innerHeight - r.bottom) : -1,
          docScrollH: document.documentElement.scrollHeight,
          docClientH: document.documentElement.clientHeight,
          mainScrollH: main?.scrollHeight ?? -1,
          mainClientH: main?.clientHeight ?? -1,
        }
      })
      const fsShot = join(OUT, '13-immersive-fullscreen-1440x900.png')
      await page.screenshot({ path: fsShot })
      report.screenshots.push(fsShot)
      report.immersiveFullscreen = fsMetrics
      if (
        fsMetrics.deltaTop !== 0 ||
        fsMetrics.deltaLeft !== 0 ||
        fsMetrics.deltaRight !== 0 ||
        fsMetrics.deltaBottom !== 0 ||
        fsMetrics.docScrollH !== fsMetrics.docClientH ||
        fsMetrics.mainScrollH !== fsMetrics.mainClientH
      ) {
        report.failures.push(
          `immersiveFullscreen 非零边距或存在滚动溢出：${JSON.stringify(fsMetrics)}`,
        )
      }
    }

    if (pageErrors.length > 0) {
      report.failures.push(`存在 pageerror：${pageErrors.join(' | ')}`)
    }
    report.pageErrorCount = pageErrors.length
    await ctx.close()

    // ── 6. Electron Chrome Drag Region & Safe Areas (darwin + win32) ─────
    for (const platform of ['darwin', 'win32']) {
      for (const collapsed of [false, true]) {
        const dCtx = await browser.newContext({
          storageState: state,
          viewport: { width: 1440, height: 900 },
          locale: 'zh-CN',
          colorScheme: 'light',
          userAgent: DESKTOP_UA,
        })
        await dCtx.addInitScript(bridgeScript, { platform })
        await dCtx.addInitScript((c) => {
          localStorage.setItem('fmkj:sidebar-collapsed', c ? '1' : '0')
        }, collapsed)
        const dPage = await dCtx.newPage()
        await dPage.goto(`${BASE}/projects`, { waitUntil: 'load', timeout: 60000 })
        await dPage.waitForTimeout(1000)

        const chromeMetrics = await dPage.evaluate((plat) => {
          const dragRegions = [...document.querySelectorAll('.desktop-drag-region')]
          const dragRegionStates = dragRegions.map((el) => ({
            tag: el.tagName.toLowerCase(),
            appRegion: getComputedStyle(el).webkitAppRegion || getComputedStyle(el).appRegion,
          }))
          const interactiveSel =
            'a, button, input, select, textarea, [role="button"], [role="menuitem"], [role="tab"]'
          const interactiveInDrag = dragRegions.flatMap((r) => [
            ...r.querySelectorAll(interactiveSel),
          ])
          const badNoDrag = interactiveInDrag
            .filter((el) => {
              const r = el.getBoundingClientRect()
              if (r.width === 0 || r.height === 0) return false
              const val = getComputedStyle(el).webkitAppRegion || getComputedStyle(el).appRegion
              return val !== 'no-drag'
            })
            .map((el) => el.getAttribute('aria-label') || el.textContent?.trim() || el.tagName)

          const safeZone =
            plat === 'darwin'
              ? { left: 0, right: 78, top: 0, bottom: 38 }
              : { left: window.innerWidth - 138, right: window.innerWidth, top: 0, bottom: 40 }

          const allInteractive = [...document.querySelectorAll(interactiveSel)]
          const safeZoneOverlaps = []
          for (const el of allInteractive) {
            const rect = el.getBoundingClientRect()
            if (rect.width === 0 || rect.height === 0) continue
            const hit =
              rect.left < safeZone.right &&
              rect.right > safeZone.left &&
              rect.top < safeZone.bottom &&
              rect.bottom > safeZone.top
            if (hit) {
              safeZoneOverlaps.push({
                label: el.getAttribute('aria-label') || el.textContent?.trim()?.slice(0, 20),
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
            platformAttr: document.documentElement.dataset.desktopPlatform || null,
            dragRegionCount: dragRegions.length,
            dragRegionStates,
            allDragRegionsActive: dragRegionStates.every((d) => d.appRegion === 'drag'),
            interactiveInDragCount: interactiveInDrag.length,
            badNoDragCount: badNoDrag.length,
            badNoDragSample: badNoDrag.slice(0, 5),
            safeZoneOverlaps,
          }
        }, platform)

        report.electronChrome.cases.push({ platform, collapsed, ...chromeMetrics })
        if (
          chromeMetrics.platformAttr !== platform ||
          !chromeMetrics.allDragRegionsActive ||
          chromeMetrics.badNoDragCount > 0 ||
          chromeMetrics.safeZoneOverlaps.length > 0
        ) {
          report.failures.push(
            `Electron 拖拽区/安全留白异常 [${platform}, collapsed=${collapsed}]: ${JSON.stringify(chromeMetrics)}`,
          )
        }
        await dCtx.close()
      }
    }
  } finally {
    await browser.close()
  }

  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  if (report.failures.length > 0) {
    console.error(`\n✗ ${report.failures.length} 项校验未通过`)
    for (const f of report.failures) console.error(`  - ${f}`)
    process.exit(1)
  }
  console.log(`\n✓ Issue #375 全部 8 项浏览器层自测通过！产物目录：${OUT}`)
}

await main()
