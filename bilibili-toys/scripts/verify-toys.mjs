/* global console, document */
/**
 * Bilibili Toy 双首发一键构建、打包与离线子路径预检脚本（Issue #672）。
 *
 * 功能：
 * 1. 使用相对路径 `base: './'` 构建两款离线静态 Toy（绝不改动 src/** 或 twin-3d/src/**）：
 *    - Toy 1: bilibili-toys/wiring-simulator -> dist/bilibili-toys/wiring-simulator
 *    - Toy 2: twin-3d(engine) + bilibili-toys/smart-home-3d -> dist/bilibili-toys/smart-home-3d
 * 2. 打包可直接上传 B 站 Toy 后台的 .zip 至 `.artifacts/2026-12-15/issue-672/dist-zips/`；
 * 3. 静态红线审计：包体 < 50MB（Toy1 < 2MB / Toy2 < 12MB）、零绝对根路径、零站外引流与 /api/；
 * 4. 启动本地临时子路径 HTTP 服务（模拟 /toy/<slug>/，越界即 404），Chromium 2× 实拍 4 张截图并验证
 *    0 白屏、0 404、0 外链请求、0 consoleErrors、0 pageErrors。
 *
 * 用法：
 *   node bilibili-toys/scripts/verify-toys.mjs
 *   ARTIFACT_DIR=/custom/dir node bilibili-toys/scripts/verify-toys.mjs
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '../..')
const TWIN3D_ROOT = path.join(REPO_ROOT, 'twin-3d')
const TOYS_ROOT = path.join(REPO_ROOT, 'bilibili-toys')
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'bilibili-toys')
const DEFAULT_ARTIFACT_DIR =
  '/Users/noonebook/Desktop/noone/你的伙伴-eevee/.artifacts/2026-12-15/issue-672'
const ARTIFACT_DIR = process.env.ARTIFACT_DIR
  ? path.resolve(process.env.ARTIFACT_DIR)
  : fs.existsSync('/Users/noonebook/Desktop/noone/你的伙伴-eevee')
    ? DEFAULT_ARTIFACT_DIR
    : path.join(REPO_ROOT, '.artifacts', '2026-12-15', 'issue-672')
const ZIP_DIR = path.join(ARTIFACT_DIR, 'dist-zips')

const MAX_BYTES_HARD = 50 * 1024 * 1024
const TOY_TARGETS = [
  { slug: 'wiring-simulator', title: '水电活线布管避坑模拟器', maxBytes: 2 * 1024 * 1024 },
  { slug: 'smart-home-3d', title: '全屋智能 3D 样板间模拟器', maxBytes: 12 * 1024 * 1024 },
]

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
}

function walkFiles(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = fs.statSync(full)
    if (st.isDirectory()) walkFiles(full, out)
    else out.push(full)
  }
  return out
}

function dirSizeBytes(dir) {
  return walkFiles(dir).reduce((sum, f) => sum + fs.statSync(f).size, 0)
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function loadViteAndReact() {
  const viteEntry = path.join(TWIN3D_ROOT, 'node_modules/vite/dist/node/index.js')
  const reactPluginEntry = path.join(TWIN3D_ROOT, 'node_modules/@vitejs/plugin-react/dist/index.js')
  const viteMod = await import(pathToFileURL(viteEntry).href)
  const reactMod = await import(pathToFileURL(reactPluginEntry).href)
  return { viteBuild: viteMod.build, reactPlugin: reactMod.default }
}

/**
 * 构建期无侵入剥离 twin-3d 对主站 `/fonts/harmonyos-sans-sc/*.woff2` 绝对路径的依赖，
 * 以及源码中面向 HA 实机的 `/api/websocket` 常量串，确保 B 站 Toy 100% 离线相对路径且零 `/api/`。
 */
function createOfflineSanitizePlugin() {
  return {
    name: 'bilibili-toy-offline-sanitize',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('harmonyos-sans.css')) {
        return `/* Bilibili Toy 离线系统字体回退（零外部/绝对字体路径） */\n`
      }
      return null
    },
    transform(code, id) {
      if (id.includes('homeAssistantAdapter') && code.includes('/api/websocket')) {
        return {
          code: code.replaceAll('/api/websocket', '/offline-disabled-ws'),
          map: null,
        }
      }
      return null
    },
  }
}

async function buildToys() {
  const { viteBuild, reactPlugin } = await loadViteAndReact()

  fs.rmSync(DIST_ROOT, { recursive: true, force: true })
  fs.mkdirSync(DIST_ROOT, { recursive: true })

  // 1) 构建 Toy 1：水电活线布管避坑模拟器
  console.log('\n[1/4] 构建 Toy 1: wiring-simulator ...')
  const toy1Out = path.join(DIST_ROOT, 'wiring-simulator')
  await viteBuild({
    configFile: false,
    root: path.join(TOYS_ROOT, 'wiring-simulator'),
    base: './',
    plugins: [reactPlugin()],
    logLevel: 'warn',
    build: {
      outDir: toy1Out,
      emptyOutDir: true,
      target: 'es2020',
      sourcemap: false,
    },
  })

  // 2A) 只读复用 twin-3d 源码构建离线 3D 引擎子包（零改动 twin-3d/src/**）
  console.log('[2/4] 构建 Toy 2 (引擎层): twin-3d -> smart-home-3d/engine ...')
  const toy2Out = path.join(DIST_ROOT, 'smart-home-3d')
  const toy2EngineOut = path.join(toy2Out, 'engine')
  await viteBuild({
    configFile: false,
    root: TWIN3D_ROOT,
    base: './',
    plugins: [createOfflineSanitizePlugin(), reactPlugin()],
    logLevel: 'warn',
    build: {
      outDir: toy2EngineOut,
      emptyOutDir: true,
      target: 'es2020',
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three')) return 'vendor-three'
            if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
              return 'vendor-react'
            }
            if (id.includes('node_modules/lucide-react')) return 'vendor-icons'
            return undefined
          },
        },
      },
    },
  })

  // 清理非运行必需占位文件（.gitkeep / CREDITS.md 保留在仓库源码即可，不打进 B 站运行包）
  for (const redundant of [
    path.join(toy2EngineOut, 'models', '.gitkeep'),
    path.join(toy2EngineOut, 'models', 'CREDITS.md'),
  ]) {
    if (fs.existsSync(redundant)) fs.unlinkSync(redundant)
  }

  // 2B) 构建 Toy 2：B 站 Toy 专属互动壳层（相对路径引用 ./engine/index.html）
  console.log('[2/4] 构建 Toy 2 (互动壳): smart-home-3d ...')
  await viteBuild({
    configFile: false,
    root: path.join(TOYS_ROOT, 'smart-home-3d'),
    base: './',
    plugins: [reactPlugin()],
    logLevel: 'warn',
    build: {
      outDir: toy2Out,
      emptyOutDir: false,
      target: 'es2020',
      sourcemap: false,
    },
  })
}

function packZips() {
  fs.mkdirSync(ZIP_DIR, { recursive: true })
  const zipMeta = {}
  for (const toy of TOY_TARGETS) {
    const srcDir = path.join(DIST_ROOT, toy.slug)
    const zipPath = path.join(ZIP_DIR, `${toy.slug}.zip`)
    if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath)
    execFileSync('/usr/bin/zip', ['-r', '-q', zipPath, '.'], { cwd: srcDir })
    const rawBytes = dirSizeBytes(srcDir)
    const zipBytes = fs.statSync(zipPath).size
    zipMeta[toy.slug] = { rawBytes, zipBytes, zipPath }
    console.log(
      `  ✓ 打包 ${toy.slug}.zip：解压 ${formatMb(rawBytes)} / Zip ${formatMb(zipBytes)} -> ${zipPath}`,
    )
  }
  return zipMeta
}

function runStaticAudit(zipMeta) {
  console.log('\n[3/4] 执行 B 站 Toy 静态审核红线扫描...')
  const violations = []

  const forbiddenPatterns = [
    { name: '绝对路径 /assets/', re: /["'(]\/assets\//g },
    { name: '绝对路径 /fonts/', re: /["'(]\/fonts\//g },
    { name: '绝对路径 /api/', re: /["'(]\/api\//g },
    { name: '绝对路径 /twin-3d/', re: /["'(]\/twin-3d\//g },
    { name: '站外官网域名 fmkj.top', re: /fmkj\.top/gi },
    { name: 'ICP 备案字样', re: /(beian\.miit\.gov\.cn|ICP备|公网安备)/gi },
    { name: '微信/二维码引流字样', re: /(微信号|加微信|扫码关注|微信客服|联系微信)/g },
  ]

  for (const toy of TOY_TARGETS) {
    const dir = path.join(DIST_ROOT, toy.slug)
    const meta = zipMeta[toy.slug]
    if (!fs.existsSync(path.join(dir, 'index.html'))) {
      violations.push(`${toy.slug}: 根目录缺少 index.html`)
    }
    if (meta.rawBytes >= MAX_BYTES_HARD || meta.zipBytes >= MAX_BYTES_HARD) {
      violations.push(
        `${toy.slug}: 体积超过 50MB 硬上限（raw=${formatMb(meta.rawBytes)}, zip=${formatMb(meta.zipBytes)}）`,
      )
    }
    if (meta.rawBytes > toy.maxBytes) {
      violations.push(
        `${toy.slug}: 解压体积 ${formatMb(meta.rawBytes)} 超出目标预算 ${formatMb(toy.maxBytes)}`,
      )
    }

    const files = walkFiles(dir)
    for (const f of files) {
      const ext = path.extname(f).toLowerCase()
      if (!['.html', '.js', '.mjs', '.css', '.json'].includes(ext)) continue
      const rel = path.relative(DIST_ROOT, f)
      const content = fs.readFileSync(f, 'utf8')
      for (const rule of forbiddenPatterns) {
        rule.re.lastIndex = 0
        const m = rule.re.exec(content)
        if (m) {
          const snippet = content
            .slice(Math.max(0, m.index - 24), Math.min(content.length, m.index + 48))
            .replace(/\s+/g, ' ')
          violations.push(`${rel}: 命中红线「${rule.name}」 -> ...${snippet}...`)
        }
      }
    }
  }

  if (violations.length > 0) {
    throw new Error(`静态红线审计失败（${violations.length} 项）：\n- ${violations.join('\n- ')}`)
  }
  console.log('  ✓ 静态红线全绿：体积达标、0 绝对根路径、0 fmkj.top / 微信 / 二维码 / ICP / /api/')
}

function startSubpathServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0]
      let matchedSlug = null
      let subPath = ''
      for (const toy of TOY_TARGETS) {
        const prefix = `/toy/${toy.slug}`
        if (rawUrl === prefix) {
          res.writeHead(302, { Location: `${prefix}/` })
          res.end()
          return
        }
        if (rawUrl.startsWith(`${prefix}/`)) {
          matchedSlug = toy.slug
          subPath = rawUrl.slice(prefix.length + 1)
          break
        }
      }
      if (!matchedSlug) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(`404 outside /toy/<slug>/: ${rawUrl}`)
        return
      }
      const cleanSub = decodeURIComponent(subPath || 'index.html')
      const baseDir = path.join(DIST_ROOT, matchedSlug)
      let target = path.resolve(baseDir, cleanSub)
      if (!target.startsWith(baseDir)) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        target = path.join(target, 'index.html')
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(`404 Not Found: ${rawUrl}`)
        return
      }
      const ext = path.extname(target).toLowerCase()
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' })
      fs.createReadStream(target).pipe(res)
    })

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: addr.port })
    })
  })
}

async function runLiveSubpathVerification() {
  console.log('\n[4/4] 启动临时子路径服务（/toy/<slug>/）并用 2× Chromium 实拍验收...')
  const require = createRequire(path.join(REPO_ROOT, 'package.json'))
  const { chromium } = require('playwright')

  const { server, port } = await startSubpathServer()
  const baseUrl = `http://127.0.0.1:${port}`
  const screenshots = []

  const isMac = process.platform === 'darwin'
  const browser = await chromium.launch({
    headless: true,
    args: isMac
      ? ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist']
      : [
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--ignore-gpu-blocklist',
        ],
  })

  try {
    const runPageCheck = async (name, url, actions) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      })
      const page = await context.newPage()
      const consoleErrors = []
      const pageErrors = []
      const badResponses = []
      const externalRequests = []

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text())
      })
      page.on('pageerror', (err) => pageErrors.push(String(err)))
      page.on('response', (res) => {
        if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url()}`)
      })
      page.on('request', (req) => {
        const u = req.url()
        if (u.startsWith('http://') || u.startsWith('https://')) {
          if (!u.startsWith(baseUrl)) externalRequests.push(u)
        }
      })

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await actions(page)
      } catch (err) {
        await context.close()
        throw new Error(
          `${name} 执行异常：${err instanceof Error ? err.message : String(err)}\n` +
            `  consoleErrors=${JSON.stringify(consoleErrors)}\n` +
            `  pageErrors=${JSON.stringify(pageErrors)}\n` +
            `  badResponses=${JSON.stringify(badResponses)}\n` +
            `  externalRequests=${JSON.stringify(externalRequests)}`,
          { cause: err },
        )
      }

      const bodyTextLen = await page.evaluate(() => (document.body.innerText || '').trim().length)
      await context.close()

      if (bodyTextLen < 10) {
        throw new Error(`${name}: 页面疑似白屏（bodyTextLen=${bodyTextLen}）`)
      }
      if (
        consoleErrors.length ||
        pageErrors.length ||
        badResponses.length ||
        externalRequests.length
      ) {
        throw new Error(
          `${name} 运行期异常：\n` +
            `  consoleErrors=${JSON.stringify(consoleErrors)}\n` +
            `  pageErrors=${JSON.stringify(pageErrors)}\n` +
            `  badResponses=${JSON.stringify(badResponses)}\n` +
            `  externalRequests=${JSON.stringify(externalRequests)}`,
        )
      }
      console.log(`  ✓ ${name}: 0 consoleErrors · 0 pageErrors · 0 404 · 0 外链请求`)
    }

    // Toy 1: /toy/wiring-simulator/
    await runPageCheck(
      'Toy 1 (水电活线布管避坑模拟器)',
      `${baseUrl}/toy/wiring-simulator/`,
      async (page) => {
        await page.waitForSelector('[data-testid="wiring-toy-root"]', { timeout: 15000 })
        await delay(300)
        const shot1 = path.join(ARTIFACT_DIR, '01-toy1-wiring-default.png')
        await page.screenshot({ path: shot1 })
        screenshots.push(shot1)

        // 切换「横平竖直」对比 + 点放一个新强电红盒 + 打开避坑成绩卡
        await page.click('[data-testid="mode-orthogonal"]')
        await delay(200)
        await page.click('[data-testid="tool-add-strong"]')
        const svgBox = await page.locator('svg.wiring-svg').boundingBox()
        if (svgBox) {
          await page.mouse.click(svgBox.x + svgBox.width * 0.56, svgBox.y + svgBox.height * 0.62)
        }
        await delay(200)
        await page.click('[data-testid="mode-sweep"]')
        await delay(200)
        await page.click('[data-testid="open-score-card"]')
        await page.waitForSelector('[data-testid="score-card-modal"]', { timeout: 5000 })
        await delay(250)
        const shot2 = path.join(ARTIFACT_DIR, '02-toy1-wiring-interactive.png')
        await page.screenshot({ path: shot2 })
        screenshots.push(shot2)
      },
    )

    // Toy 2: /toy/smart-home-3d/
    await runPageCheck(
      'Toy 2 (全屋智能 3D 样板间模拟器)',
      `${baseUrl}/toy/smart-home-3d/`,
      async (page) => {
        await page.waitForSelector('[data-testid="smart-home-3d-toy-root"]', { timeout: 15000 })
        // 等待内嵌 3D 引擎完成 WebGL 首帧渲染
        const frame = page.frameLocator('iframe.engine-frame')
        await frame.locator('canvas').first().waitFor({ state: 'visible', timeout: 25000 })
        await delay(2800)

        const shot3 = path.join(ARTIFACT_DIR, '03-toy2-smart-home-3d-110.png')
        await page.screenshot({ path: shot3 })
        screenshots.push(shot3)

        // 切换 180㎡ 独栋别墅 + Apple Home 生态 + 完成全部 4 项打卡任务弹出称号卡
        await page.click('[data-testid="plan-villa_garage_180"]')
        await frame.locator('canvas').first().waitFor({ state: 'visible', timeout: 25000 })
        await delay(2600)
        await page.click('[data-testid="eco-applehome"]')
        await delay(300)
        await page.click('[data-testid="quest-home"]')
        await delay(260)
        await page.click('[data-testid="quest-cinema"]')
        await delay(260)
        await page.click('[data-testid="quest-corridor"]')
        await delay(260)
        await page.click('[data-testid="quest-sleep"]')
        await page.waitForSelector('[data-testid="trophy-modal"]', { timeout: 5000 })
        await delay(400)

        const shot4 = path.join(ARTIFACT_DIR, '04-toy2-smart-home-3d-interactive.png')
        await page.screenshot({ path: shot4 })
        screenshots.push(shot4)
      },
    )
  } finally {
    await browser.close()
    server.close()
  }

  return screenshots
}

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true })
  await buildToys()
  const zipMeta = packZips()
  runStaticAudit(zipMeta)
  const screenshots = await runLiveSubpathVerification()

  const summary = {
    verifiedAt: new Date().toISOString(),
    artifactDir: ARTIFACT_DIR,
    zips: Object.fromEntries(
      Object.entries(zipMeta).map(([slug, m]) => [
        slug,
        {
          rawBytes: m.rawBytes,
          rawMb: formatMb(m.rawBytes),
          zipBytes: m.zipBytes,
          zipMb: formatMb(m.zipBytes),
          zipPath: m.zipPath,
        },
      ]),
    ),
    screenshots,
    redlines: {
      maxSizeUnder50Mb: true,
      relativePathsOnly: true,
      zeroOffsiteLinks: true,
      zeroApiCalls: true,
      zeroConsoleErrors: true,
      zeroPageErrors: true,
      zero404s: true,
    },
  }
  const summaryPath = path.join(ARTIFACT_DIR, 'verify-summary.json')
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n')
  console.log(`\n🎉 Bilibili Toy 双首发预检全部 PASS！摘要已写入：${summaryPath}`)
}

main().catch((err) => {
  console.error('\n❌ Bilibili Toy 预检失败：', err)
  process.exit(1)
})
