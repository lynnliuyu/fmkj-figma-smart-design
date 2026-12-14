/**
 * 页面冒烟测试 —— CI 里的最后一道门禁。
 *
 * 为什么需要它：六道门禁（oxfmt / eslint / tsc / knowledge:check / vitest / build）
 * 全都只看**代码**，看不到页面。2026-11-08 那批 bug 就是活例子：
 * 类型过了、84 个单测过了、生产构建过了 —— 但页面照样把内部枚举名
 * `智能switch-2设备` 印到客户合同上，侧边栏也看不出当前在哪一页。
 *
 * 这个脚本起真实浏览器，登录、逐个打开关键页面，断言**用户能感知的东西**：
 *   1. 没有 console 错误 / 页面异常
 *   2. 没有卡在骨架屏
 *   3. 页面真的渲染出了内容（不是空白）
 *   4. 没有横向滚动条（窄屏溢出）
 *   5. 没有加载失败的图片
 *   6. 业务红线：客户可见处不出现内部枚举名
 *
 * 用法：
 *   node e2e/smoke.mjs                    # 全部
 *   node e2e/smoke.mjs 项目 模板           # 只跑名字匹配的
 *   SMOKE_BASE=http://localhost:3000      # 换地址
 *   SMOKE_KEEP=1                           # 失败时保留截图目录
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.SMOKE_BASE || 'http://localhost:3000'
const EMAIL = process.env.SMOKE_EMAIL || 'demo@fmkj.local'
const PASS = process.env.SMOKE_PASS || 'demo12345'
const PID = process.env.SMOKE_PROJECT_ID || ''
const OUT = process.env.SMOKE_OUT || '/tmp/fmkj-smoke'
const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 FanmengSpaceDesktop/1.5.1'

// 桌面客户端 UA 下可登录访问的工作台页面
const GATED = [
  {
    name: '项目列表',
    path: '/projects',
    expect: ['项目工作台'],
    minText: 100,
    selectors: ['a[href="/projects/new"]'],
  },
  { name: '项目详情', path: PID ? `/projects/${PID}` : null },
  { name: '点位图', path: PID ? `/projects/${PID}/point-map` : null },
  {
    name: '3D 空间',
    path: PID ? `/projects/${PID}/twin-3d` : null,
    minText: 15,
  },
  { name: '报价单', path: PID ? `/projects/${PID}/quotes` : null },
  { name: '合同', path: PID ? `/projects/${PID}/contract` : null },
  { name: '归档分享', path: PID ? `/projects/${PID}/archive` : null },
  { name: '售后', path: PID ? `/projects/${PID}/after-sales` : null },
  { name: '能力中心', path: '/capabilities', expect: ['能力中心'] },
  { name: '模板中心', path: '/capabilities/templates', expect: ['模板中心', '文档风格'] },
  { name: '实用小工具', path: '/capabilities/tools' },
  // #301：名片页断言与具体按钮/标题文案解耦，改为结构化的 [data-card-*] 与 role 选择器。
  {
    name: '名片',
    path: '/capabilities/business-card',
  },
  {
    name: 'AI 能力',
    path: '/ai',
    minText: 60,
    selectors: ['[data-slot="ai-welcome-screen"]', '[data-slot="ai-composer"] textarea'],
  },
  { name: 'AI 生图', path: '/ai/image' },
  {
    name: '设置',
    path: '/settings',
    expect: ['设置'],
    minText: 80,
    selectors: ['[role="tablist"]', '[role="tab"]', '[role="tabpanel"]'],
  },
  { name: '产品库', path: '/products' },
  { name: 'HomeAssistant', path: '/smart-home', minText: 60 },
  {
    name: '报价中心',
    path: '/quotes',
    expect: ['项目工作台'],
    minText: 100,
    selectors: ['a[href="/projects/new"]'],
  },
]

// 普通网页浏览器拦截面（应返回 HTTP 200 + 桌面端引导页，绝不渲染侧栏/业务数据或跳转到 /login）
const WEB_BLOCKED = [
  { name: '网页拦截-项目', path: '/projects' },
  { name: '网页拦截-产品库', path: '/products' },
  { name: '网页拦截-设置', path: '/settings' },
  { name: '网页拦截-智能家居', path: '/smart-home' },
  { name: '网页拦截-能力中心', path: '/capabilities' },
  { name: '网页拦截-登录页', path: '/login', isLogin: true },
]

// 公开页，普通浏览器不必登录即可完整访问
const PUBLIC = [
  { name: '首页', path: '/', expect: ['繁梦空间'], minText: 80 },
  { name: '产品目录', path: '/catalog' },
  { name: '下载页', path: '/download' },
  ...(PID ? [{ name: '业主分享页', path: '/share/demo', minText: 120 }] : []),
]

// 3D 智控空间引擎（同源静态子应用，需校验 HTTP 200、安全头、静态资源零 404 与 Canvas 渲染）
const TWIN3D_PAGES = [
  { name: '3D 引擎(设计)', path: '/twin-3d/index.html?embed=design' },
  { name: '3D 引擎(分享)', path: '/twin-3d/index.html?embed=share' },
  { name: '3D 引擎(防展厅)', path: '/twin-3d/index.html?mode=catalog' },
]

/** 客户可见处不该出现的内部标识（2026-11-08 的真实事故） */
const LEAK_PATTERNS = [
  { re: /智能[a-z][a-z0-9-]*设备/i, why: '内部设备枚举名被拼进产品名' },
  { re: /DEMO-[A-Z]/, why: '内部演示型号泄漏到客户可见处' },
  { re: /\bswitch-\d\b/, why: '内部点位类型泄漏' },
  { re: /\bdownlight\b|\bmotion-sensor\b|\btouch-panel\b/, why: '内部点位类型泄漏' },
]

const only = process.argv.slice(2)
const picked = (list) =>
  only.length
    ? list.filter((p) => only.some((o) => p.name.includes(o) || (p.path || '').includes(o)))
    : list

const failures = []
const results = []
const fail = (page, kind, detail) => {
  failures.push({ page, kind, detail })
  console.error(`      ✗ [${kind}] ${detail}`)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Next.js 16.4.6 起，Node 运行时的 route handler 响应会在
// node_modules/next/dist/server/send-response.js 的 FORBIDDEN_HEADERS 里
// 主动删掉 content-length / content-encoding / transfer-encoding —— 所以
// 安装包响应即使 200 也不再带 content-length，不能再拿它判断文件是否为空。
// 这里用 1KB Range 探测：206 + content-range 会给出真实总大小；读完第一个
// chunk 立刻取消 body，120MB 的文件不会整个下进内存 / 占满出口带宽。
async function probeInstaller(path, headType) {
  const ctrl = new AbortController()
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers: { Range: 'bytes=0-1023' },
      redirect: 'follow',
      signal: ctrl.signal,
    })
    const type = res.headers.get('content-type') || headType || ''
    if (type.includes('text/html')) return `${path} 回跳到了网页，不是安装包`

    // 只读第一个 chunk（最多约 1KB），然后取消，剩下的字节永远不下载。
    const reader = res.body?.getReader()
    let first = null
    if (reader) {
      try {
        const { value } = await reader.read()
        first = value || null
      } catch (e) {
        return `${path} Range 探测读取失败（${e?.message || e}）`
      } finally {
        try {
          await reader.cancel()
        } catch {
          // 取消本身失败无所谓，finally 里的 abort 会关掉 socket
        }
      }
    }

    if (res.status === 206) {
      const range = res.headers.get('content-range') || ''
      const m = /^bytes 0-1023\/(\d+)$/.exec(range)
      if (!m) return `${path} Range 响应没有合法的 content-range（${range || '无'}）`
      const total = Number(m[1])
      if (!(total >= 50 * 1024 * 1024)) {
        return `${path} 安装包只有 ${total} 字节，可能是空文件`
      }
      if (!first?.byteLength) return `${path} Range 响应没有返回任何字节`
      return null
    }

    // 服务器不认 Range 时退回读 200 响应的第一个 chunk：只接受二进制、
    // 且至少收到 1KB，避免把回跳的网页或空响应当成安装包。
    if (res.status === 200) {
      if (first?.byteLength >= 1024) return null
      return `${path} 忽略 Range 后只读到 ${first?.byteLength || 0} 字节，无法确认安装包非空`
    }

    return `${path} Range 探测返回 ${res.status}，期望 206`
  } catch (e) {
    return `${path} Range 探测失败（${e?.message || e}）`
  } finally {
    ctrl.abort()
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({
    headless: true,
    args: ['--enable-webgl', '--ignore-gpu-blocklist'],
  })

  const attachErrorListeners = (targetPage, errs) => {
    targetPage.on('pageerror', (e) => errs.list.push(`PAGEERROR ${e.message.slice(0, 160)}`))
    targetPage.on('console', (m) => {
      const t = m.text()
      if (m.type() !== 'error') return
      if (/WebSocket|hmr|DevTools|Failed to load resource.*favicon/i.test(t)) return
      errs.list.push(t.slice(0, 160))
    })
    targetPage.on('response', (r) => {
      if (r.status() >= 500)
        errs.list.push(`HTTP ${r.status()} ${r.url().replace(BASE, '').slice(0, 80)}`)
    })
  }

  // ── 上下文 1：普通网页浏览器 UA（验证公开页 + 工作台/登录前置引导拦截）──────
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  })
  const page = await ctx.newPage()
  const errs = { list: [] }
  attachErrorListeners(page, errs)

  // ── 上下文 2：Eevee 桌面客户端 UA（完整登录并验证全部工作台页面）────────────
  const desktopCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    userAgent: DESKTOP_UA,
  })
  const desktopPage = await desktopCtx.newPage()
  const desktopErrs = { list: [] }
  attachErrorListeners(desktopPage, desktopErrs)

  // ── 桌面端登录与匿名登录页检查 ─────────────────────────
  console.log(`\n▶ 冒烟测试（双 UA：网页端门禁 + 桌面客户端工作台）  ${BASE}\n`)
  await desktopPage.goto(`${BASE}/login`, { waitUntil: 'load', timeout: 15000 })
  await sleep(2500)
  const tab = desktopPage
    .locator('button.astryx-tab')
    .filter({ hasText: /邮箱/ })
    .first()
  if (await tab.count()) {
    await tab.click()
    await sleep(800)
  }
  let loggedIn = false
  try {
    await desktopPage.waitForSelector('#email', { timeout: 15000 })
    await desktopPage.fill('#email', EMAIL)
    await desktopPage.fill('#password', PASS)
    await desktopPage.click('button[type=submit]')
    await sleep(5000)
    loggedIn = !desktopPage.url().includes('/login')
  } catch {
    const diag = await desktopPage
      .evaluate(() => ({
        url: location.pathname,
        skel: document.querySelectorAll('[data-slot=skeleton]').length,
        textLen: (document.body.innerText || '').trim().length,
      }))
      .catch(() => ({ url: '(取不到)', skel: -1, textLen: -1 }))
    console.error(`  ❌ 桌面端登录页无法完成登录：停在 ${diag.url}`)
    console.error(`     骨架块 ${diag.skel} 个 · 页面文字 ${diag.textLen} 字`)
    if (diag.skel > 0) console.error('     → 疑似页面卡在骨架屏（Suspense 未 resolve）')
    await desktopPage
      .screenshot({ path: join(OUT, '登录失败.png'), fullPage: false })
      .catch(() => {})
    await browser.close()
    process.exit(1)
  }
  if (loggedIn) console.log('  ✅ 桌面端登录成功')
  else console.log('  ⚠️  桌面端登录未成功（工作台页面会按「未登录」预期处理）')

  // ── 桌面端未登录上下文打开 /login：应渲染正常登录表单 ───
  if (!only.length || only.some((o) => '登录页'.includes(o) || '/login'.includes(o))) {
    const anonCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      userAgent: DESKTOP_UA,
    })
    const anon = await anonCtx.newPage()
    const anonErrs = []
    anon.on('pageerror', (e) => anonErrs.push(`PAGEERROR ${e.message.slice(0, 160)}`))
    await anon.goto(`${BASE}/login`, { waitUntil: 'load', timeout: 15000 }).catch(() => {})
    await sleep(2500)
    const m = await anon.evaluate(() => ({
      url: location.pathname,
      textLen: (document.body.innerText || '').trim().length,
      inner: document.body.innerText || '',
      skel: document.querySelectorAll('[data-slot=skeleton]').length,
      hasGate: Boolean(document.querySelector('[data-slot=desktop-only-gate]')),
    }))
    const problems = []
    if (anonErrs.length) problems.push(...anonErrs.slice(0, 3))
    if (m.hasGate) problems.push('桌面客户端 UA 访问 /login 不应出现 desktop-only-gate 拦截页')
    if (m.skel > 0) problems.push(`有 ${m.skel} 个骨架块未消失`)
    if (m.textLen < 110) problems.push(`页面文字只有 ${m.textLen} 字`)
    if (!m.url.startsWith('/login')) problems.push(`未登录访问 /login 却被跳到 ${m.url}`)
    const hasTabSwitcher = m.inner.includes('邮箱密码登录')
    if (hasTabSwitcher) {
      for (const e of ['微信扫码登录', '邮箱密码登录']) {
        if (!m.inner.includes(e)) problems.push(`有登录方式切换但缺少「${e}」`)
      }
    } else if (!m.inner.includes('邮箱') || !m.inner.includes('密码')) {
      problems.push('既没有扫码登录 tab，也没有邮箱密码表单')
    }
    results.push({ name: '桌面端登录页', path: '/login', url: m.url, problems })
    if (problems.length) {
      console.log(`  ❌ 桌面端登录页    ${problems.length} 个问题`)
      for (const p of problems) fail('桌面端登录页', '断言', p)
    } else {
      console.log(`  ✅ 桌面端登录页    文字 ${String(m.textLen).padStart(5)}（未登录桌面 UA）`)
    }
    await anon.close()
    await anonCtx.close()
  }

  // ── 旧 URL 与外部链路兼容（/plugins*、/knx、/quotes、下线营销路由 308、/templates/*/slides 预览、/admin、/mp/v1/meta）────────
  if (!only.length || only.some((o) => '旧URL'.includes(o) || 'plugins'.includes(o))) {
    const legacy = [
      ['/plugins', '/capabilities'],
      ['/plugins/templates', '/capabilities/templates'],
      ['/plugins/tools', '/capabilities/tools'],
      ['/knx', '/smart-home'],
      ['/quotes', '/projects?context=quotes'],
      // #362：下线旧营销页永久重定向契约（/catalog 保留）
      ['/templates', '/'],
      ['/templates/modern', '/'],
      ['/docs', '/'],
      ['/brand', '/'],
      ['/showcase', '/'],
      ['/demo', '/'],
    ]
    const problems = []
    for (const [from, to] of legacy) {
      const res = await ctx.request.get(`${BASE}${from}`, { maxRedirects: 0 }).catch(() => null)
      const status = res ? res.status() : 0
      const loc = res ? res.headers()['location'] || '' : ''
      const resolved = loc
        ? (() => {
            try {
              const u = new URL(loc, BASE)
              return u.pathname + u.search
            } catch {
              return loc
            }
          })()
        : ''
      const okStatus = status === 301 || status === 308
      const okTarget = resolved === to
      if (!okStatus || !okTarget) {
        problems.push(`${from} → 期望 301/308 到 ${to}，实际 ${status} ${loc || '(无 Location)'}`)
      }
    }
    // 后台与工作台模板卡片使用的 /templates/[slug]/slides 保持 200（不可被重定向回首页）
    const slidesRes = await ctx.request
      .get(`${BASE}/templates/qixu/slides`, { maxRedirects: 0 })
      .catch(() => null)
    if (!slidesRes || slidesRes.status() !== 200) {
      problems.push(
        `/templates/qixu/slides 期望 200（供后台与工作台样张预览），实际 ${slidesRes?.status() || 0}`,
      )
    }
    const adminRes = await ctx.request.get(`${BASE}/admin`, { maxRedirects: 5 }).catch(() => null)
    const adminHtml = adminRes ? await adminRes.text().catch(() => '') : ''
    if (!adminRes || adminRes.status() >= 400 || adminHtml.includes('desktop-only-gate')) {
      problems.push(`/admin 后台异常或被误拦截（status=${adminRes?.status() || 0}）`)
    }
    const mpRes = await ctx.request.get(`${BASE}/mp/v1/meta`).catch(() => null)
    if (!mpRes || mpRes.status() >= 500) {
      problems.push(`/mp/v1/meta 小程序接口异常（status=${mpRes?.status() || 0}）`)
    }
    if (problems.length) {
      console.log(`  ❌ 旧URL兼容       ${problems.length} 个问题`)
      for (const p of problems) fail('旧URL兼容', '断言', p)
    } else {
      console.log(`  ✅ 旧URL兼容       /plugins*、/knx、/quotes 跳转及 /admin、/mp 全部正常`)
    }
    results.push({ name: '旧URL兼容', path: '/plugins', problems })
  }

  // ── SEO 元信息：OG 图必须是绝对地址，且不能指向本机 ──────────
  // 2026-11-14 生产事故：metadataBase 没读 PUBLIC_URL，退回 http://localhost:3000，
  // 分享到微信/微博的卡片图全部指向本机。页面本身不报错，只能从这里发现。
  // SMOKE_BASE 是本机地址时（CI、SSH 隧道冒烟）这条不适用，跳过。
  if (!only.length || only.some((o) => '首页'.includes(o) || o === '/')) {
    const res = await ctx.request.get(`${BASE}/`, { timeout: 15000 }).catch(() => null)
    const html = res ? await res.text() : ''
    const og = (html.match(/<meta[^>]+property="og:image"[^>]*content="([^"]+)"/i) ||
      html.match(/<meta[^>]+content="([^"]+)"[^>]*property="og:image"/i) ||
      [])[1]
    const baseIsLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(new URL(BASE).hostname)
    const problems = []
    if (!og) {
      problems.push('首页没有 og:image')
    } else if (!/^https?:\/\//i.test(og)) {
      problems.push(`og:image 不是绝对地址：${og}`)
    } else if (!baseIsLocal && /(^|\/\/)(localhost|127\.0\.0\.1)/i.test(og)) {
      problems.push(`og:image 指向本机（metadataBase 没解析对）：${og}`)
    }
    if (problems.length) {
      console.log(`  ❌ SEO 元信息       ${problems.length} 个问题`)
      for (const p of problems) fail('SEO 元信息', '断言', p)
    } else if (baseIsLocal) {
      console.log(`  ✅ SEO 元信息       本机地址，跳过 OG 断言`)
    } else {
      console.log(`  ✅ SEO 元信息       og:image ${og}`)
    }
    results.push({ name: 'SEO 元信息', path: '/', problems })
  }

  // ── 首页的桌面客户端入口：按钮必须真的指向一个能下的安装包 ──────
  // 2026-11-14 上架首页时发现：客户端 1.1.0 早就打好包，但服务器 desktop-releases
  // 目录是空的，下载页三个平台全显示「即将上线」。页面本身不报错 ——
  // 只有顺着按钮点进去才知道是死链。
  //
  // 两种状态都要判对：有安装包时按钮必须直连安装包；没有安装包时退化成指向 /download
  // （本地开发没有 desktop-releases 目录，永远走这一支），绝不能指向已停用的网页版工作台或死链。
  // 注意 /latest/<target> 在没有包时会 302 回 /download，跟着跳也返回 200 ——
  // 所以只能看它最终落在哪，不能只看状态码。
  if (!only.length || only.some((o) => '首页'.includes(o) || o === '/')) {
    const problems = []
    const manifestRes = await ctx.request
      .get(`${BASE}/downloads/desktop/manifest`, { timeout: 15000 })
      .catch(() => null)
    const manifest = manifestRes?.ok() ? await manifestRes.json().catch(() => null) : null
    const released = Boolean(manifest?.windows || manifest?.mac)

    await page.goto(`${BASE}/`, { waitUntil: 'load', timeout: 25000 }).catch(() => {})
    await sleep(3000)
    const info = await page
      .evaluate(() => {
        const heroDownload = document.querySelector('a[href="/download"]')
        const section = document.querySelector('#desktop')
        if (!section) return { found: false }
        const links = [...section.querySelectorAll('a')].map((a) => ({
          text: (a.textContent || '').trim(),
          href: a.getAttribute('href') || '',
        }))
        return {
          found: true,
          hasDownloadCta: Boolean(heroDownload),
          hasHeroWorkbenchCta: [...document.querySelectorAll('section a[href="/projects"]')].some(
            (a) => (a.textContent || '').includes('进入工作台'),
          ),
          text: section.innerText || '',
          links,
        }
      })
      .catch(() => ({ found: false }))

    if (!info.found) {
      problems.push('首页没有桌面客户端分区（#desktop）')
    } else {
      if (!info.hasDownloadCta) problems.push('普通浏览器访问首页缺少指向 /download 的下载入口')
      if (info.hasHeroWorkbenchCta)
        problems.push('普通浏览器访问首页仍出现指向 /projects 的「进入工作台」')
      if (released) {
        const download = info.links.find((l) => l.href.includes('/downloads/desktop/'))
        if (!download) problems.push('已发布安装包，但首页按钮没指向 /downloads/desktop')
        if (/即将上线/.test(info.text)) problems.push('首页客户端分区显示「即将上线」')
      } else {
        if (!info.links.some((l) => l.href === '/download'))
          problems.push('没有安装包时首页客户端分区未指向 /download')
        if (info.links.some((l) => l.href.includes('/downloads/desktop/')))
          problems.push('没有安装包却给出了安装包直链')
      }
    }

    if (released) {
      // 有清单还不够：清单里的地址可能指向已删除的文件。逐个跟到底，必须是二进制而不是回跳的 HTML。
      // 必须用 HEAD：GET 会把 120MB 的安装包整个下进内存，生产冒烟直接卡死在这里。
      // HEAD 一样会 302 到安装包，所以「回跳网页」和「文件不存在」都还测得出来。
      for (const target of ['windows', 'mac-arm64', 'mac-x64']) {
        const path = `/downloads/desktop/latest/${target}`
        const res = await ctx.request
          .head(`${BASE}${path}`, { timeout: 20000, maxRedirects: 5 })
          .catch(() => null)
        if (!res) {
          problems.push(`${path} 请求失败`)
          continue
        }
        if (res.status() !== 200) {
          problems.push(`${path} 下载不到（${res.status()}）`)
          continue
        }
        const type = res.headers()['content-type'] || ''
        if (type.includes('text/html')) {
          problems.push(`${path} 回跳到了网页，不是安装包`)
          continue
        }
        const lenHeader = res.headers()['content-length']
        if (lenHeader !== undefined) {
          // 旧行为：有 content-length 就直接看它（0 / 非法值都算空文件）。
          if (!Number(lenHeader || 0)) {
            problems.push(`${path} 没有 content-length，安装包可能是空文件`)
          }
        } else {
          // Next 16.4.6 的 send-response.js 删掉了 content-length，改走 Range 探测。
          const problem = await probeInstaller(path, type)
          if (problem) problems.push(problem)
        }
      }
    }

    if (problems.length) {
      console.log(`  ❌ 首页客户端入口   ${problems.length} 个问题`)
      for (const p of problems) fail('首页客户端入口', '断言', p)
    } else if (released) {
      console.log('  ✅ 首页客户端入口   三个平台安装包都可下载（且主 CTA 导向客户端下载）')
    } else {
      console.log('  ✅ 首页客户端入口   未发布安装包，主 CTA 与 #desktop 均导向 /download')
    }
    results.push({ name: '首页客户端入口', path: '/', problems })
  }

  // ── 安装包不能被预取 ──────────────────────────────────
  // 2026-11-14 用户报「Windows 客户端切换侧边栏好卡」。本地怎么压都跑满 60fps，
  // 最后发现不是动画：下载按钮写成了 <Button as={Link} href={安装包地址}>，
  // next/link 把 /downloads/desktop/<文件> 当站内路由预取 —— 打开 /download 一次
  // 静默拉走 360 MB（三个安装包各一遍，URL 带 ?_rsc=）。服务器出口只有 ~1 Mbps，
  // 线路被占满后连点侧边栏切页面都要排队，看起来就是「卡」。
  //
  // 所以这里盯的不是页面长得对不对，而是**有没有?_rsc= 的安装包请求**。
  // 只在已发布时判：本地没有安装包，页面上压根没有下载按钮，测不出东西。
  if (
    !only.length ||
    only.some((o) => '首页'.includes(o) || '安装包预取'.includes(o) || o === '/')
  ) {
    const problems = []
    const manifestRes = await ctx.request
      .get(`${BASE}/downloads/desktop/manifest`, { timeout: 15000 })
      .catch(() => null)
    const manifest = manifestRes?.ok() ? await manifestRes.json().catch(() => null) : null
    if (manifest?.windows || manifest?.mac) {
      const prefetched = []
      const onRequest = (req) => {
        const url = req.url()
        if (!url.includes('/downloads/desktop/')) return
        // 预取请求带 ?_rsc=；用户真的点下载时没有这个参数
        if (url.includes('_rsc=')) prefetched.push(url.replace(BASE, '').slice(0, 100))
      }
      page.on('request', onRequest)
      // 三个入口都看：首页分区、下载页、以及首页上的推荐按钮
      for (const path of ['/download', '/']) {
        await page.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 30000 }).catch(() => {})
        await sleep(4000)
      }
      page.off('request', onRequest)

      if (prefetched.length) {
        for (const u of prefetched.slice(0, 3)) {
          problems.push(`进页面就预取了安装包：${u}`)
        }
        if (prefetched.length > 3) problems.push(`…共 ${prefetched.length} 个预取请求`)
      }
    }
    if (problems.length) {
      console.log(`  ❌ 安装包预取     ${problems.length} 个问题`)
      for (const p of problems) fail('安装包预取', '断言', p)
    } else {
      console.log('  ✅ 安装包预取     没有把安装包当路由预取')
    }
    results.push({ name: '安装包预取', path: '/download', problems })
  }

  // ── 公开页（普通浏览器 UA）────────────────────────────
  for (const p of picked(PUBLIC)) {
    await check(page, p, { gated: false, errs })
  }
  // ── 网页端工作台与登录门禁拦截（普通浏览器 UA）────────────
  for (const p of picked(WEB_BLOCKED)) {
    await checkWebGate(page, p, errs)
  }
  // ── 3D 智控空间引擎（/twin-3d/index.html）────────────
  for (const p of picked(TWIN3D_PAGES)) {
    await checkTwin3d(ctx, p)
  }
  // ── 桌面客户端首页（UA 保留直达工作台入口）──────────────
  if (!only.length || only.some((o) => '桌面端首页'.includes(o) || o === '/')) {
    desktopErrs.list = []
    await desktopPage.goto(`${BASE}/`, { waitUntil: 'load', timeout: 25000 }).catch(() => {})
    await sleep(1800)
    const hasDesktopWorkbenchCta = await desktopPage
      .evaluate(() =>
        [...document.querySelectorAll('a[href="/projects"]')].some((a) =>
          (a.textContent || '').includes('进入工作台'),
        ),
      )
      .catch(() => false)
    const problems = [...desktopErrs.list.slice(0, 3)]
    if (!hasDesktopWorkbenchCta) {
      problems.push('桌面客户端 UA 访问首页未看到指向 /projects 的「进入工作台」按钮')
    }
    results.push({ name: '桌面端首页入口', path: '/', problems })
    if (problems.length) {
      console.log(`  ❌ 桌面端首页入口 ${problems.length} 个问题`)
      for (const pr of problems) fail('桌面端首页入口', '断言', pr)
    } else {
      console.log('  ✅ 桌面端首页入口   桌面 UA 保留「进入工作台」(/projects)')
    }
  }
  // ── 桌面客户端 UA 访问全部工作台页面 ──────────────────
  for (const p of picked(GATED)) {
    if (!p.path) continue
    await check(desktopPage, p, { gated: true, loggedIn, errs: desktopErrs })
  }

  // ── 网页端写接口、同 Cookie 回放、畸形 UA 与后台放行校验 ──
  if (
    !only.length ||
    only.some((o) => '网页封堵'.includes(o) || o === '/projects' || o === '/login')
  ) {
    const problems = []
    const CHROME_UA =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
    const EXPECT_ERR = '工作台仅支持 Eevee 桌面客户端'

    const checkForbiddenJson = async (label, path, init = {}) => {
      const res = await fetch(`${BASE}${path}`, {
        method: 'POST',
        redirect: 'manual',
        ...init,
        headers: {
          'user-agent': CHROME_UA,
          ...(init.headers || {}),
        },
      }).catch(() => null)
      if (!res) {
        problems.push(`${label} 请求失败`)
        return
      }
      if (res.status !== 403) {
        problems.push(`${label} 返回 HTTP ${res.status}（期望 403）`)
      }
      if (res.headers.get('set-cookie')) {
        problems.push(`${label} 被拒绝时意外下发了 Set-Cookie`)
      }
      const data = await res.json().catch(() => null)
      if (!data || data.ok !== false || data.error !== EXPECT_ERR) {
        problems.push(`${label} 响应体不是预期的 403 JSON：${JSON.stringify(data)}`)
      }
    }

    await checkForbiddenJson('POST /auth/login (网页 UA)', '/auth/login', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, password: PASS }),
    })
    await checkForbiddenJson('POST /auth/register (网页 UA)', '/auth/register', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    await checkForbiddenJson('POST /auth/reset-password (网页 UA)', '/auth/reset-password', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })

    const cookies = loggedIn ? await desktopPage.context().cookies() : []
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ')
    const cookieHeaders = cookieHeader ? { cookie: cookieHeader } : {}

    if (loggedIn && !cookieHeader) {
      problems.push('桌面端已登录但未读到 session cookie，无法完成同 Cookie 回放测试')
    }

    for (const gatePath of ['/projects', '/login']) {
      const res = await fetch(`${BASE}${gatePath}`, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'user-agent': CHROME_UA, ...cookieHeaders },
      }).catch(() => null)
      if (!res || res.status !== 200) {
        problems.push(
          `携带桌面端 Cookie 的浏览器 GET ${gatePath} 返回 HTTP ${res?.status ?? 0}（期望 200）`,
        )
        continue
      }
      const html = await res.text()
      if (!html.includes('data-slot="desktop-only-gate"')) {
        problems.push(`携带 Cookie 访问 ${gatePath} 未命中 desktop-only-gate`)
      }
      if (gatePath === '/login' && html.includes('id="email"')) {
        problems.push('携带 Cookie 访问 /login 仍暴露登录表单')
      }
      if (/新建项目|退出登录/.test(html)) {
        problems.push(`携带 Cookie 访问 ${gatePath} 疑似泄漏工作台内容`)
      }
    }

    await checkForbiddenJson('POST /projects Server Action (携带 Cookie)', '/projects', {
      headers: {
        ...cookieHeaders,
        'content-type': 'text/plain;charset=UTF-8',
        'next-action': 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
      },
      body: '[]',
    })
    await checkForbiddenJson('POST /ai/chat (携带 Cookie)', '/ai/chat', {
      headers: { ...cookieHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    await checkForbiddenJson(
      `POST /projects/${PID || 'demo'}/point-map/ai (携带 Cookie)`,
      `/projects/${PID || 'demo'}/point-map/ai`,
      {
        headers: { ...cookieHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      },
    )

    const malformedUAs = [
      ['全小写 token', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) fanmengspacedesktop/1.5.1'],
      [
        '旧格式中间 token',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 FanmengSpaceDesktop/1.5.1 Safari/537.36',
      ],
      [
        '末尾夹带后缀',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) FanmengSpaceDesktop/1.5.1 Evil',
      ],
      ['不完整版本号', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) FanmengSpaceDesktop/1.5'],
    ]
    for (const [uaLabel, ua] of malformedUAs) {
      const getRes = await fetch(`${BASE}/projects`, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'user-agent': ua, ...cookieHeaders },
      }).catch(() => null)
      const getHtml = getRes ? await getRes.text() : ''
      if (!getRes || getRes.status !== 200 || !getHtml.includes('data-slot="desktop-only-gate"')) {
        problems.push(
          `畸形 UA（${uaLabel}）GET /projects 绕过了引导页（HTTP ${getRes?.status ?? 0}）`,
        )
      }
      const postRes = await fetch(`${BASE}/auth/login`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'user-agent': ua, 'content-type': 'application/json' },
        body: JSON.stringify({ email: EMAIL, password: PASS }),
      }).catch(() => null)
      if (!postRes || postRes.status !== 403) {
        problems.push(
          `畸形 UA（${uaLabel}）POST /auth/login 未返回 403（实际 ${postRes?.status ?? 0}）`,
        )
      }
    }

    const meRes = await fetch(`${BASE}/api/users/me`, {
      headers: { 'user-agent': CHROME_UA },
    }).catch(() => null)
    if (!meRes || meRes.status !== 200) {
      problems.push(`/api/users/me 被误拦（HTTP ${meRes?.status ?? 0}）`)
    }
    const adminRes = await fetch(`${BASE}/admin`, {
      redirect: 'manual',
      headers: { 'user-agent': CHROME_UA },
    }).catch(() => null)
    const adminBody = adminRes ? await adminRes.text() : ''
    if (
      !adminRes ||
      adminRes.status === 403 ||
      adminRes.status >= 400 ||
      adminBody.includes('data-slot="desktop-only-gate"')
    ) {
      problems.push(`/admin 被误拦或异常（HTTP ${adminRes?.status ?? 0}）`)
    }
    const dlRes = await fetch(`${BASE}/download`, {
      headers: { 'user-agent': CHROME_UA },
    }).catch(() => null)
    const dlHtml = dlRes ? await dlRes.text() : ''
    if (!dlRes || dlRes.status !== 200) {
      problems.push(`/download HTTP ${dlRes?.status ?? 0}`)
    } else if (/先用网页版|登录账号/.test(dlHtml)) {
      problems.push('/download 页面仍残留「先用网页版」或「登录账号」过时入口')
    }

    results.push({ name: '网页写接口与畸形UA封堵', path: '/auth/login', problems })
    if (problems.length) {
      console.log(`  ❌ 网页封堵校验   ${problems.length} 个问题`)
      for (const p of problems) fail('网页写接口与畸形UA封堵', '断言', p)
    } else {
      console.log('  ✅ 网页封堵校验   403 JSON · Cookie回放 · 畸形UA · /api与/admin放行全部通过')
    }
  }

  // ── 京东联盟权限隔离、零暴露与 /go/p/[id] 校验 ────────────
  if (
    !only.length ||
    only.some((o) => '京东隔离'.includes(o) || o === '/products' || o === '/go/p')
  ) {
    const problems = []
    const CHROME_UA =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
    const BANNED = [
      'union-click',
      'u.jd.com',
      'jingfen',
      'jdAffiliateUrl',
      'jdItemId',
      'tbItemId',
      'tbUrl',
      'tbTpwd',
      'tbSyncedAt',
      's.click.taobao.com',
      'uland.taobao.com',
      '返佣',
      '返利',
      '返现',
      '分销',
      '联盟',
      '佣金',
      '推广',
    ]

    // 1. /go/p/[id] 不受桌面端门禁拦截，且必带防引荐/禁缓存/禁收录响应头
    const goRes = await fetch(`${BASE}/go/p/nonexistent-jd-probe`, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'user-agent': CHROME_UA },
    }).catch(() => null)
    const goHtml = goRes ? await goRes.text() : ''
    if (!goRes || goRes.status !== 404 || goHtml.includes('data-slot="desktop-only-gate"')) {
      problems.push(`/go/p/[id] 异常或被桌面门禁误拦（HTTP ${goRes?.status ?? 0}）`)
    } else {
      if (goRes.headers.get('referrer-policy') !== 'no-referrer') {
        problems.push('/go/p/[id] 缺少 Referrer-Policy: no-referrer')
      }
      if (goRes.headers.get('cache-control') !== 'private, no-store') {
        problems.push('/go/p/[id] 缺少 Cache-Control: private, no-store')
      }
      if (goRes.headers.get('x-robots-tag') !== 'noindex, nofollow') {
        problems.push('/go/p/[id] 缺少 X-Robots-Tag: noindex, nofollow')
      }
    }

    // 1b. 按需淘口令接口不受桌面门禁拦截，且必带防引荐/禁缓存/禁收录响应头
    const tbTpwdRes = await fetch(`${BASE}/mp/v1/products/nonexistent-tb-probe/tb-tpwd`, {
      method: 'GET',
      headers: { 'user-agent': CHROME_UA },
    }).catch(() => null)
    const tbTpwdHtml = tbTpwdRes ? await tbTpwdRes.text() : ''
    if (
      !tbTpwdRes ||
      tbTpwdRes.status !== 404 ||
      tbTpwdHtml.includes('data-slot="desktop-only-gate"')
    ) {
      problems.push(
        `/mp/v1/products/[id]/tb-tpwd 异常或被桌面门禁误拦（HTTP ${tbTpwdRes?.status ?? 0}）`,
      )
    } else {
      if (tbTpwdRes.headers.get('referrer-policy') !== 'no-referrer') {
        problems.push('/mp/v1/products/[id]/tb-tpwd 缺少 Referrer-Policy: no-referrer')
      }
      if (tbTpwdRes.headers.get('cache-control') !== 'no-store') {
        problems.push('/mp/v1/products/[id]/tb-tpwd 缺少 Cache-Control: no-store')
      }
      if (tbTpwdRes.headers.get('x-robots-tag') !== 'noindex, nofollow') {
        problems.push('/mp/v1/products/[id]/tb-tpwd 缺少 X-Robots-Tag: noindex, nofollow')
      }
    }

    // 2. 管理员同步接口未登录必返 401；普通成员登录态必返 403
    const anonSync = await fetch(`${BASE}/api/admin/products/nonexistent-id/jd-sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: '100012345678' }),
    }).catch(() => null)
    if (!anonSync || anonSync.status !== 401) {
      problems.push(`未登录调 jd-sync 返回 HTTP ${anonSync?.status ?? 0}（期望 401）`)
    }

    const anonTbSync = await fetch(`${BASE}/api/admin/products/nonexistent-id/tb-sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: '765432109876' }),
    }).catch(() => null)
    if (!anonTbSync || anonTbSync.status !== 401) {
      problems.push(`未登录调 tb-sync 返回 HTTP ${anonTbSync?.status ?? 0}（期望 401）`)
    }

    const cookies = loggedIn ? await desktopPage.context().cookies() : []
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ')
    const appToken = cookies.find((c) => c.name === 'app-session')?.value ?? ''
    if (loggedIn && cookieHeader) {
      const memberSync = await fetch(`${BASE}/api/admin/products/nonexistent-id/jd-sync`, {
        method: 'POST',
        headers: { cookie: cookieHeader, 'content-type': 'application/json' },
        body: JSON.stringify({ input: '100012345678' }),
      }).catch(() => null)
      if (!memberSync || memberSync.status !== 403) {
        problems.push(`普通 member 调 jd-sync 返回 HTTP ${memberSync?.status ?? 0}（期望 403）`)
      }

      const memberTbSync = await fetch(`${BASE}/api/admin/products/nonexistent-id/tb-sync`, {
        method: 'POST',
        headers: { cookie: cookieHeader, 'content-type': 'application/json' },
        body: JSON.stringify({ input: '765432109876' }),
      }).catch(() => null)
      if (!memberTbSync || memberTbSync.status !== 403) {
        problems.push(`普通 member 调 tb-sync 返回 HTTP ${memberTbSync?.status ?? 0}（期望 403）`)
      }

      const memberProductsApi = await fetch(`${BASE}/api/products?limit=5`, {
        headers: {
          cookie: cookieHeader,
          ...(appToken ? { authorization: `JWT ${appToken}` } : {}),
        },
      }).catch(() => null)
      const memberApiText = memberProductsApi ? await memberProductsApi.text() : ''
      if (!memberProductsApi || memberProductsApi.status !== 200) {
        problems.push(`普通 member 请求 /api/products 返回 HTTP ${memberProductsApi?.status ?? 0}`)
      }
      for (const word of BANNED) {
        if (memberApiText.includes(word)) {
          problems.push(`普通 member 请求 /api/products 泄漏敏感字样：${word}`)
        }
      }

      // 3. 普通成员打开 /products 与详情抽屉：不得渲染管理员区，HTML/DOM 零敏感字
      await desktopPage
        .goto(`${BASE}/products`, { waitUntil: 'load', timeout: 20000 })
        .catch(() => {})
      await sleep(1500)
      const firstCard = desktopPage.locator('button[aria-label*="详情"]').first()
      if (await firstCard.count()) {
        await firstCard.click().catch(() => {})
        await sleep(800)
      }
      const drawerState = await desktopPage
        .evaluate((banned) => {
          const hasAdminSync = Boolean(
            document.querySelector('[data-slot="admin-jd-sync"], [data-slot="admin-tb-sync"]'),
          )
          const html = document.documentElement.innerHTML
          const hits = banned.filter((w) => html.includes(w))
          return { hasAdminSync, hits }
        }, BANNED)
        .catch(() => ({ hasAdminSync: false, hits: [] }))
      if (drawerState.hasAdminSync) {
        problems.push('普通 member 打开产品详情抽屉时不应渲染管理员同步区')
      }
      for (const hit of drawerState.hits) {
        problems.push(`普通 member 的 /products 页面 DOM 泄漏敏感字样：${hit}`)
      }
    }

    // 4. 匿名访问 /share/demo 与 /catalog：零敏感字
    for (const pubPath of ['/share/demo', '/catalog']) {
      const pubRes = await fetch(`${BASE}${pubPath}`, {
        headers: { 'user-agent': CHROME_UA },
      }).catch(() => null)
      const pubHtml = pubRes ? await pubRes.text() : ''
      if (!pubRes || pubRes.status !== 200) {
        problems.push(`${pubPath} 访问异常（HTTP ${pubRes?.status ?? 0}）`)
        continue
      }
      for (const word of BANNED) {
        if (pubHtml.includes(word)) {
          problems.push(`公开页 ${pubPath} HTML 泄漏敏感字样：${word}`)
        }
      }
    }

    results.push({ name: '京东权限隔离与隐蔽跳转', path: '/products', problems })
    if (problems.length) {
      console.log(`  ❌ 京东隔离校验   ${problems.length} 个问题`)
      for (const p of problems) fail('京东权限隔离与隐蔽跳转', '断言', p)
    } else {
      console.log('  ✅ 京东隔离校验   401/403鉴权 · 抽屉/分享零暴露 · /go/p 隐私响应头全通过')
    }
  }

  // ── 归档页的交付方案弹窗：几何与本地化 ──────────────────
  // 2026-11-14 用户报「归档页面显示有问题 / 更换方案的弹窗显示有问题」，
  // 三个缺陷都只在**看截图**时才暴露，页面不报错、文字也存在：
  //   1. 弹窗传了 padding={0}，标题被 endContent 的 -8px 补偿顶到弹窗外面；
  //   2. 色板放进了 Button 的 16×16 `icon` 插槽，溢出压住「栖序雅致」；
  //   3. 没套 InternationalizationProvider，日期控件是英文占位符。
  // 前两条靠几何断言，第三条直接读 placeholder。
  if (PID && (!only.length || only.some((o) => '归档弹窗'.includes(o) || 'archive'.includes(o)))) {
    const problems = []
    const dlg = { page: '归档弹窗', name: '归档弹窗', path: `/projects/${PID}/archive`, problems }
    await desktopPage
      .goto(`${BASE}/projects/${PID}/archive`, { waitUntil: 'load', timeout: 15000 })
      .catch(() => {})
    await sleep(2500)

    const trigger = desktopPage.locator('[aria-label*="交付方案模板"]').first()
    if (!(await trigger.count())) {
      problems.push('找不到「交付方案模板」按钮')
    } else {
      // 触发按钮：文字不能被色板盖住
      const overlap = await trigger.evaluate((el) => {
        const swatch = el.querySelector('.size-3')?.parentElement
        if (!swatch) return null
        // 只认**叶子**文字节点：外层包裹 span 也含中文，拿它会算出假重叠
        const label = [...el.querySelectorAll('span')].find(
          (s) => /[一-龥]/.test(s.textContent || '') && !s.contains(swatch),
        )
        if (!label) return null
        const a = label.getBoundingClientRect()
        const b = swatch.getBoundingClientRect()
        // 正常是色板在左、文字在右，留一个 gap；文字左边跑到色板右边之内就是被压住了
        return Math.round(a.left - b.right)
      })
      if (overlap !== null && overlap < 0) {
        problems.push(`色板盖住了按钮文字（重叠 ${-overlap}px）`)
      }

      await trigger.click()
      await sleep(1500)
      const geo = await desktopPage.evaluate(() => {
        const d = document.querySelector('dialog[open]')
        if (!d) return { found: false }
        const r = d.getBoundingClientRect()
        const h2 = d.querySelector('h2')?.getBoundingClientRect()
        return {
          found: true,
          dialog: [r.left, r.top, r.right, r.bottom],
          title: h2 ? [h2.left, h2.top, h2.right, h2.bottom] : null,
          placeholders: [...d.ownerDocument.querySelectorAll('input')]
            .map((i) => i.placeholder)
            .filter(Boolean),
        }
      })
      if (!geo.found) {
        problems.push('弹窗没有打开')
      } else if (!geo.title) {
        problems.push('弹窗缺少标题')
      } else {
        const [dl, dt, dr] = geo.dialog
        const [tl, tt, tr] = geo.title
        if (tt < dt - 0.5 || tl < dl - 0.5 || tr > dr + 0.5) {
          problems.push(
            `标题跑出弹窗（标题 ${tl.toFixed(0)},${tt.toFixed(0)}，弹窗 ${dl.toFixed(0)},${dt.toFixed(0)}）`,
          )
        }
      }
      // 英文占位符只在中文产品里算缺陷
      const english = (geo.placeholders || []).filter((p) => /Select a (date|time)/i.test(p))
      if (english.length) problems.push(`组件文案没有本地化：${english.join('、')}`)
      await desktopPage.keyboard.press('Escape').catch(() => {})
      await sleep(400)
    }

    if (problems.length) {
      console.log(`  ❌ 归档弹窗       ${problems.length} 个问题`)
      for (const p of problems) fail('归档弹窗', '断言', p)
    } else {
      console.log(`  ✅ 归档弹窗       标题在框内 · 无重叠 · 文案已中文化`)
    }
    results.push(dlg)
  }

  // ── 点位图侧边栏：设备卡片必须各画各的图标 ────────────────
  if (
    PID &&
    (!only.length || only.some((o) => '点位图图标'.includes(o) || 'point-map'.includes(o)))
  ) {
    const problems = []
    await desktopPage
      .goto(`${BASE}/projects/${PID}/point-map`, { waitUntil: 'load', timeout: 20000 })
      .catch(() => {})
    await sleep(5000)
    const info = await desktopPage
      .evaluate(() => {
        const aside = document.querySelector('.point-map-aside')
        if (!aside) return { found: false }
        const cards = [...aside.querySelectorAll('button[draggable="true"]')]
        const srcs = cards.map((c) => c.querySelector('img')?.getAttribute('src') ?? null)
        return {
          found: true,
          cards: cards.length,
          missing: srcs.filter((s) => !s).length,
          distinct: new Set(srcs.filter(Boolean)).size,
          overflow: cards.filter((c) => c.scrollWidth > c.clientWidth + 1).length,
        }
      })
      .catch(() => ({ found: false }))
    if (!info.found) {
      problems.push('找不到点位图右侧设备面板')
    } else if (info.cards < 5) {
      problems.push(`设备卡片只有 ${info.cards} 张，可能没渲染`)
    } else {
      if (info.missing) problems.push(`${info.missing} 张卡片没有图标`)
      if (info.distinct < info.cards / 2) {
        problems.push(`图标退化了：${info.cards} 张卡片只有 ${info.distinct} 种图`)
      }
      if (info.overflow) problems.push(`${info.overflow} 张卡片的文字溢出卡片`)
    }
    if (problems.length) {
      console.log(`  ❌ 点位图图标     ${problems.length} 个问题`)
      for (const p of problems) fail('点位图图标', '断言', p)
    } else {
      console.log(`  ✅ 点位图图标     ${info.cards} 张卡片 · ${info.distinct} 种图标 · 无溢出`)
    }
    results.push({ name: '点位图图标', path: `/projects/${PID}/point-map`, problems })

    // ── #314：窄屏（<768px）与桌面屏点位图底栏必须完整落在视口内、零双滚动条 ──
    const vpProblems = []
    try {
      for (const vp of [
        { width: 390, height: 844 },
        { width: 640, height: 900 },
        { width: 720, height: 900 },
        { width: 1280, height: 820 },
        { width: 1440, height: 900 },
      ]) {
        await desktopPage.setViewportSize(vp)
        await sleep(250)
        const m = await desktopPage.evaluate(() => {
          const footer = document.querySelector('[data-slot="point-map-statusbar"]')
          const header = document.querySelector('.project-header')
          const main = document.getElementById('astryx-app-shell-main')
          const fr = footer?.getBoundingClientRect()
          const hr = header?.getBoundingClientRect()
          return {
            innerW: window.innerWidth,
            innerH: window.innerHeight,
            docScrollH: document.documentElement.scrollHeight,
            docScrollW: document.documentElement.scrollWidth,
            mainScrollH: main ? main.scrollHeight : null,
            mainClientH: main ? main.clientHeight : null,
            footer: fr
              ? {
                  top: Math.round(fr.top),
                  bottom: Math.round(fr.bottom),
                  height: Math.round(fr.height),
                }
              : null,
            header: hr
              ? {
                  top: Math.round(hr.top),
                  left: Math.round(hr.left),
                  right: Math.round(hr.right),
                  display: getComputedStyle(header).display,
                }
              : null,
          }
        })
        const tag = `${vp.width}x${vp.height}`
        if (!m.footer || m.footer.height < 24) {
          vpProblems.push(`${tag} 缺少点位图底栏`)
        } else if (m.footer.top < 0 || m.footer.bottom > m.innerH) {
          vpProblems.push(
            `${tag} 点位图底栏超出视口（y=${m.footer.top}..${m.footer.bottom} > ${m.innerH}）`,
          )
        }
        if (m.docScrollH > m.innerH + 1 || m.docScrollW > m.innerW + 1) {
          vpProblems.push(
            `${tag} 出现文档级滚动条（${m.docScrollW}x${m.docScrollH} vs ${m.innerW}x${m.innerH}）`,
          )
        }
        if (m.mainScrollH !== null && m.mainClientH !== null && m.mainScrollH > m.mainClientH + 1) {
          vpProblems.push(
            `${tag} AppShell 主区内容溢出产生双滚动条（${m.mainScrollH} > ${m.mainClientH}）`,
          )
        }
        if (vp.width < 768 && m.header) {
          if (m.header.display === 'none') {
            vpProblems.push(`${tag} 窄屏二级项目头被意外隐藏`)
          } else if (m.header.left < 0 || m.header.right > m.innerW || m.header.top < 40) {
            vpProblems.push(
              `${tag} 窄屏二级项目头被负外边距裁切（left=${m.header.left}, right=${m.header.right}, top=${m.header.top}）`,
            )
          }
        }
      }
    } finally {
      await desktopPage.setViewportSize({ width: 1440, height: 900 }).catch(() => {})
    }
    if (vpProblems.length) {
      console.log(`  ❌ 点位图视口     ${vpProblems.length} 个问题`)
      for (const p of vpProblems) fail('点位图视口', '布局', p)
    } else {
      console.log('  ✅ 点位图视口     390/640/720/1280/1440 底栏均在视口内且无双滚动条')
    }
    results.push({
      name: '点位图视口',
      path: `/projects/${PID}/point-map`,
      problems: vpProblems,
    })
  }

  // ── 名片：素材必须是纯二维码 + 网址必须是正式域名 ──────
  if (
    loggedIn &&
    (!only.length || only.some((o) => '名片'.includes(o) || 'business-card'.includes(o)))
  ) {
    const problems = []
    await desktopPage
      .goto(`${BASE}/capabilities/business-card`, { waitUntil: 'load', timeout: 25000 })
      .catch(() => {})
    await sleep(6000)
    const info = await desktopPage
      .evaluate(() => {
        // 离屏导出画布是唯一「真正会被打印」的那份，检查它，同时断言工作室结构与导出入口在位
        const studio = document.querySelector('[data-card-studio]')
        const tabCount = studio ? studio.querySelectorAll('[role="tab"]').length : 0
        const exportActions = studio
          ? [...studio.querySelectorAll('[data-card-export-actions] button[data-card-export]')]
          : []
        const hasZipExport = exportActions.some(
          (b) => b.getAttribute('data-card-export') === 'zip' && !b.hasAttribute('disabled'),
        )
        const stage = document.querySelector('[data-card-export-stage]')
        if (!stage) return { found: false, studio: Boolean(studio), tabCount, hasZipExport }
        const faces = [...stage.children]
        const qrs = [...stage.querySelectorAll('[data-card-image=wechatQr]')]
        const qr = qrs[0]
        const text = stage.innerText || ''
        return {
          found: true,
          studio: Boolean(studio),
          tabCount,
          exportCount: exportActions.length,
          hasZipExport,
          faces: faces.length,
          qrs: qrs.length,
          qrRatio: qr && qr.naturalWidth ? qr.naturalWidth / qr.naturalHeight : 0,
          qrNatural: qr ? [qr.naturalWidth, qr.naturalHeight] : null,
          localHost: /(127\.0\.0\.1|localhost|0\.0\.0\.0)/.test(text),
        }
      })
      .catch(() => ({ found: false }))

    if (!info.found) {
      problems.push('找不到名片离屏导出画布')
    } else {
      if (!info.studio) problems.push('找不到名片工作室主容器 [data-card-studio]')
      if (info.tabCount < 3) problems.push(`编辑分区 Tab 数量不足：${info.tabCount}`)
      if (!info.hasZipExport || info.exportCount < 2)
        problems.push(`导出入口按钮缺失或不可用（count=${info.exportCount}）`)
      if (info.faces !== 2) problems.push(`当前版式应有两张导出卡面，实际为 ${info.faces}`)
      if (!info.qrs) problems.push('名片上没有微信二维码')
      // 二维码必须接近正方形；整张名片图是 0.79，方框里会被压扁
      if (info.qrs && Math.abs(info.qrRatio - 1) > 0.05) {
        problems.push(
          `二维码不是方的（${info.qrNatural?.join('×')}），印出来会变形 —— 应指向裁好的 /brand/wechat-qr.png`,
        )
      }
      if (info.localHost) problems.push('名片上印着本机地址（127.0.0.1 / localhost）')
    }
    if (problems.length) {
      console.log(`  ❌ 名片           ${problems.length} 个问题`)
      for (const p of problems) fail('名片', '断言', p)
    } else {
      console.log(`  ✅ 名片           ${info.faces} 张卡面 · 二维码方正 · 网址是正式域名`)
    }
    results.push({ name: '名片', path: '/capabilities/business-card', problems })
  }

  // ── 3D 空间真实生成门禁：不自动触发、移除假样板壳、80 积分确认入口 ──
  if (PID && (!only.length || only.some((o) => '3D'.includes(o) || 'twin-3d'.includes(o)))) {
    const problems = []
    let autoGenerateRequests = 0
    const trackGen = (req) => {
      if (req.url().includes(`/api/projects/${PID}/twin-3d/generate`)) autoGenerateRequests += 1
    }
    desktopPage.on('request', trackGen)
    try {
      await desktopPage
        .goto(`${BASE}/projects/${PID}/twin-3d`, { waitUntil: 'load', timeout: 20000 })
        .catch(() => {})
      await sleep(2000)

      const state = await desktopPage
        .evaluate(() => {
          const text = document.body.innerText || ''
          const genBtn = document.querySelector('[data-slot="twin3d-generate-button"]')
          const regenBtn = document.querySelector('[data-slot="twin3d-regenerate-button"]')
          const gotoStandardizeBtn = document.querySelector('[data-slot="twin3d-goto-point-map"]')
          const standardizeBtn = document.querySelector('[data-slot="twin3d-standardize-button"]')
          return {
            hasDemoBtn: text.includes('载入示范白模壳'),
            hasGenerateBtn: Boolean(genBtn),
            generateLabel: genBtn?.textContent || '',
            generateDisabled: Boolean(
              genBtn?.hasAttribute('disabled') || genBtn?.getAttribute('aria-disabled') === 'true',
            ),
            generateStandardized: genBtn?.getAttribute('data-standardized') || '',
            gotoStandardizeLabel: gotoStandardizeBtn?.textContent || '',
            standardizeLabel: standardizeBtn?.textContent || '',
            hasRegenBtn: Boolean(regenBtn),
          }
        })
        .catch(() => ({
          hasDemoBtn: false,
          hasGenerateBtn: false,
          generateLabel: '',
          generateDisabled: false,
          generateStandardized: '',
          gotoStandardizeLabel: '',
          standardizeLabel: '',
          hasRegenBtn: false,
        }))

      if (autoGenerateRequests > 0) {
        problems.push(`打开 /twin-3d 自动触发了 ${autoGenerateRequests} 次生成请求`)
      }
      if (state.hasDemoBtn) {
        problems.push('真实项目 /twin-3d 页面仍残留「载入示范白模壳」按钮')
      }
      if (!state.hasGenerateBtn && !state.hasRegenBtn) {
        problems.push('未找到 3D 空间生成入口按钮')
      } else if (state.hasGenerateBtn) {
        const isPreGateLocked =
          state.generateStandardized === 'false' && state.generateLabel.includes('需先完成规范复刻')
        if (isPreGateLocked) {
          if (!state.generateDisabled) {
            problems.push(`未规范复刻时 3D 生成按钮未禁用：${state.generateLabel}`)
          }
          if (
            !state.gotoStandardizeLabel.includes('去点位图完成规范复刻') ||
            !state.gotoStandardizeLabel.includes('2 积分')
          ) {
            problems.push(
              `未规范复刻门禁缺少「去点位图完成规范复刻（2 积分）」引导：${state.gotoStandardizeLabel}`,
            )
          }
        } else if (!state.generateLabel.includes('80 积分')) {
          problems.push(`生成按钮未明确标注 80 积分：${state.generateLabel}`)
        }
      }

      const unauthGen = await fetch(`${BASE}/api/projects/${PID}/twin-3d/generate`, {
        method: 'POST',
      }).catch(() => null)
      if (!unauthGen || unauthGen.status !== 401) {
        problems.push(`未登录 POST /twin-3d/generate 返回 ${unauthGen?.status ?? 0}（期望 401）`)
      }
    } finally {
      desktopPage.off('request', trackGen)
    }

    if (problems.length) {
      console.log(`  ❌ 3D空间门禁     ${problems.length} 个问题`)
      for (const p of problems) fail('3D空间门禁', '断言', p)
    } else {
      console.log('  ✅ 3D空间门禁     0 自动扣费生成 · 移除假样板壳 · 未登录 401')
    }
    results.push({ name: '3D空间门禁', path: `/projects/${PID}/twin-3d`, problems })
  }

  await browser.close()

  const bad = results.filter((r) => r.problems.length)
  console.log(`\n${'─'.repeat(60)}`)
  console.log(
    `共 ${results.length} 页 · 通过 ${results.length - bad.length} · 有问题 ${bad.length}`,
  )
  if (failures.length) {
    console.log(`\n失败明细：`)
    for (const f of failures) console.log(`  ${f.page} → [${f.kind}] ${f.detail}`)
    writeFileSync(join(OUT, 'failures.json'), JSON.stringify({ failures, results }, null, 2))
    console.log(`\n截图与明细：${OUT}`)
    process.exit(1)
  }
  console.log('全部通过 ✅\n')
}

async function checkWebGate(page, spec, errs) {
  const { name, path, isLogin } = spec
  errs.list = []
  const problems = []

  const res = await page
    .goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 20000 })
    .catch(() => null)
  await sleep(1000)

  const status = res ? res.status() : 0
  if (status !== 200) problems.push(`HTTP ${status}（期望 200 引导页，不得返回 3xx/4xx/5xx）`)

  const m = await page
    .evaluate(() => ({
      url: location.pathname,
      skel: document.querySelectorAll('[data-slot=skeleton]').length,
      hasGate: Boolean(document.querySelector('[data-slot=desktop-only-gate]')),
      hasDownloadLink: Boolean(document.querySelector('a[href="/download"]')),
      hasSidebar: Boolean(
        document.querySelector('aside, nav[aria-label="主导航"], [data-slot="app-shell"]'),
      ),
      hasLoginEmail: Boolean(document.querySelector('#email')),
      textLen: (document.body.innerText || '').trim().length,
      innerText: document.body.innerText || '',
      hScroll: document.documentElement.scrollWidth > window.innerWidth + 4,
    }))
    .catch(() => ({
      url: path,
      skel: 0,
      hasGate: false,
      hasDownloadLink: false,
      hasSidebar: false,
      hasLoginEmail: false,
      textLen: 0,
      innerText: '',
      hScroll: false,
    }))

  const shot = join(OUT, `${name.replace(/[/\\]/g, '_')}.png`)
  await page.screenshot({ path: shot, fullPage: false }).catch(() => {})

  if (errs.list.length) problems.push(...errs.list.slice(0, 3))
  if (m.url !== path) problems.push(`地址跳转到 ${m.url}，应停留在 ${path} 并展示桌面端引导页`)
  if (!m.hasGate) problems.push('缺少 [data-slot=desktop-only-gate] 引导组件')
  if (!m.hasDownloadLink) problems.push('引导页缺少指向 /download 的下载入口')
  if (m.hasSidebar) problems.push('普通浏览器命中拦截时不应渲染工作台侧栏或 AppShell')
  if (m.hasLoginEmail) problems.push('普通浏览器拦截页不应暴露账号登录表单')
  if (m.skel > 0) problems.push(`有 ${m.skel} 个骨架块未消失`)
  if (m.hScroll) problems.push('出现横向滚动条')
  if (m.textLen < 80) problems.push(`引导页文案过少（${m.textLen} 字）`)
  if (isLogin && !m.innerText.includes('工作台仅支持桌面客户端')) {
    problems.push('普通浏览器访问 /login 缺少桌面端登录引导提示')
  }
  if (/项目工作台|新建项目|我的 AI 配置/.test(m.innerText)) {
    problems.push('引导页疑似泄漏工作台内部入口或业务文案')
  }

  results.push({ name, path, url: m.url, problems })
  if (problems.length) {
    console.log(`  ❌ ${name.padEnd(14)} ${problems.length} 个问题`)
    for (const p of problems) fail(name, '断言', p)
  } else {
    console.log(`  ✅ ${name.padEnd(14)} HTTP 200 · 桌面端引导拦截 · 无侧栏无跳转`)
  }
}

async function checkTwin3d(ctx, spec) {
  const { name, path } = spec
  const twinPage = await ctx.newPage()
  const problems = []
  const badResponses = []
  const failedReqs = []
  const pageErrs = []

  const onConsole = (m) => {
    if (m.type() !== 'error') return
    const t = m.text()
    if (/Failed to load resource.*favicon/i.test(t)) return
    pageErrs.push(t.slice(0, 160))
  }
  const onPageError = (e) => pageErrs.push(`PAGEERROR ${e.message.slice(0, 160)}`)
  const onRequestFailed = (req) =>
    failedReqs.push(`${req.method()} ${req.url().replace(BASE, '').slice(0, 80)}`)
  const onResponse = (r) => {
    if (r.status() >= 400) badResponses.push(`HTTP ${r.status()} ${r.url().replace(BASE, '')}`)
  }

  twinPage.on('console', onConsole)
  twinPage.on('pageerror', onPageError)
  twinPage.on('requestfailed', onRequestFailed)
  twinPage.on('response', onResponse)

  try {
    const res = await twinPage
      .goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 25000 })
      .catch(() => null)
    if (!res) {
      problems.push('请求无响应')
    } else {
      if (res.status() !== 200) problems.push(`HTTP ${res.status()}（期望 200）`)
      const headers = res.headers()
      const xfo = (headers['x-frame-options'] || '').toUpperCase()
      const csp = headers['content-security-policy'] || ''
      if (xfo !== 'SAMEORIGIN')
        problems.push(`X-Frame-Options 期望 SAMEORIGIN，实际「${xfo || '无'}」`)
      if (!csp.includes("frame-ancestors 'self'")) problems.push(`CSP 缺少 frame-ancestors 'self'`)
    }

    await twinPage.waitForSelector('canvas', { timeout: 15000 }).catch(() => {})
    await sleep(1500)

    const m = await twinPage
      .evaluate(() => {
        const canvas = document.querySelector('canvas')
        const rect = canvas ? canvas.getBoundingClientRect() : null
        const brokenImgs = [...document.images]
          .filter((i) => i.complete && i.naturalWidth === 0)
          .map((i) => i.src.split('/').pop())
        const text = document.body.innerText || ''
        return {
          url: location.pathname,
          hasCanvas: Boolean(canvas),
          width: Math.round(rect?.width || 0),
          height: Math.round(rect?.height || 0),
          textLen: text.trim().length,
          hasCatalogUi: /资产展厅|资产库/.test(text),
          brokenImgs,
        }
      })
      .catch(() => ({
        url: path,
        hasCanvas: false,
        width: 0,
        height: 0,
        textLen: 0,
        hasCatalogUi: false,
        brokenImgs: [],
      }))

    const shot = join(OUT, `${name.replace(/[/\\]/g, '_')}.png`)
    await twinPage.screenshot({ path: shot, fullPage: false }).catch(() => {})

    if (pageErrs.length) problems.push(...pageErrs.slice(0, 3))
    if (badResponses.length) problems.push(...badResponses.slice(0, 3))
    if (failedReqs.length) problems.push(`请求失败：${failedReqs.slice(0, 3).join(', ')}`)
    if (!m.hasCanvas || m.width < 200 || m.height < 200) {
      problems.push(`3D Canvas 未正常渲染（${m.width}×${m.height}）`)
    }
    if (m.hasCatalogUi) problems.push('twin-3d 暴露了内部资产展厅/资产库入口')
    if (m.textLen < 10) problems.push(`HUD 文案过少（${m.textLen} 字）`)
    if (m.brokenImgs.length) problems.push(`图片加载失败：${m.brokenImgs.slice(0, 3).join(', ')}`)

    results.push({ name, path, url: m.url, problems })
    if (problems.length) {
      console.log(`  ❌ ${name.padEnd(12)} ${problems.length} 个问题`)
      for (const p of problems) fail(name, '断言', p)
    } else {
      console.log(
        `  ✅ ${name.padEnd(12)} HTTP 200 · SAMEORIGIN · Canvas ${m.width}×${m.height} · 无错误`,
      )
    }
  } finally {
    twinPage.off('console', onConsole)
    twinPage.off('pageerror', onPageError)
    twinPage.off('requestfailed', onRequestFailed)
    twinPage.off('response', onResponse)
    await twinPage.close().catch(() => {})
  }
}

async function check(page, spec, { gated, loggedIn, errs }) {
  const { name, path, expect: expects = [], minText = 150, selectors = [] } = spec
  errs.list = []
  const problems = []

  await page.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 15000 }).catch(() => {})
  await sleep(2200)
  // 整页滚一遍触发 lazy-load（图片密集页面的内容否则拿不到）
  await page
    .evaluate(async () => {
      const step = Math.round(window.innerHeight * 0.8)
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        window.scrollTo(0, y)
        await new Promise((r) => setTimeout(r, 90))
      }
      window.scrollTo(0, 0)
    })
    .catch(() => {})
  await sleep(1200)

  const m = await page.evaluate((sels) => {
    const visibleImgs = [...document.images].filter((i) => {
      const cs = getComputedStyle(i)
      return cs.display !== 'none' && cs.visibility !== 'hidden'
    })
    return {
      url: location.pathname,
      title: document.title,
      skel: document.querySelectorAll('[data-slot=skeleton]').length,
      textLen: (document.body.innerText || '').trim().length,
      innerText: document.body.innerText || '',
      hScroll: document.documentElement.scrollWidth > window.innerWidth + 4,
      brokenImgs: visibleImgs
        .filter((i) => i.complete && i.naturalWidth === 0)
        .map((i) => i.src.split('/').pop()),
      missingSelectors: sels.filter((sel) => !document.querySelector(sel)),
    }
  }, selectors)

  const shot = join(OUT, `${name.replace(/[/\\]/g, '_')}.png`)
  await page.screenshot({ path: shot, fullPage: false }).catch(() => {})

  // 未登录时被重定向到 /login 是**正确行为**，不算失败
  if (gated && !loggedIn && m.url.startsWith('/login')) {
    results.push({ name, path, url: m.url, problems: [], note: '未登录，按预期重定向' })
    console.log(`  ✅ ${name.padEnd(12)} （未登录 → 重定向到 /login，符合预期）`)
    return
  }

  // 1. 错误
  if (errs.list.length) problems.push(...errs.list.slice(0, 3))
  // 2. 骨架屏卡住
  if (m.skel > 0) problems.push(`有 ${m.skel} 个骨架块未消失`)
  // 3. 内容为空
  if (m.textLen < minText) problems.push(`页面文字只有 ${m.textLen} 字，可能没渲染`)
  // 4. 结构元素缺失
  for (const sel of m.missingSelectors) {
    problems.push(`缺少结构元素「${sel}」`)
  }
  // 5. 横向溢出
  if (m.hScroll) problems.push('出现横向滚动条')
  // 6. 坏图
  if (m.brokenImgs.length) problems.push(`图片加载失败：${m.brokenImgs.slice(0, 3).join(', ')}`)
  // 7. 关键文案
  for (const e of expects) {
    if (!m.innerText.includes(e)) problems.push(`缺少预期内容「${e}」`)
  }
  // 8. 内部标识泄漏（客户可见处）
  for (const { re, why } of LEAK_PATTERNS) {
    const hit = re.exec(m.innerText)
    if (hit) problems.push(`内部标识泄漏：${why}（命中「${hit[0]}」）`)
  }

  results.push({ name, path, url: m.url, problems })
  if (problems.length) {
    console.log(`  ❌ ${name.padEnd(12)} ${problems.length} 个问题`)
    for (const p of problems) fail(name, '断言', p)
  } else {
    console.log(`  ✅ ${name.padEnd(12)} 文字 ${String(m.textLen).padStart(5)} · 骨架 0 · 无错误`)
  }
}

main().catch((e) => {
  console.error('冒烟测试自身异常：', e)
  process.exit(1)
})
