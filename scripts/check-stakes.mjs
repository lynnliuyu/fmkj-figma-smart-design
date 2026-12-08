#!/usr/bin/env node
/**
 * 30 秒核心木桩快检（Issue #368 Phase A）。
 *
 * 运行前提：已执行 `pnpm install`（`node_modules` 就绪的本地开发 / CI 环境实测耗时约 2–4 秒，远低于 30s 预算；
 * 全新裸检出需先运行前置 `pnpm install`）。
 *
 * 一次跑完 4 道核心底线护栏：
 *   1. 核心路由、退役重定向壳、文档体积与活链接（无指向已归档根目录旧文件断链）、public 资产预算；
 *   2. 递归扫描全部公开路由与组件目录（零盲区）防内部/返佣敏感字段泄露 + `/go/p/[id]` 隐私响应头；
 *   3. ICP 备案常量字面值与公开页脚接线 + 解码 unicode/concat 绕过检查隔离打印与 3D 沙箱；
 *   4. 公开页面防横向溢出护栏 + 核心快速行为单测门禁。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const startedAt = performance.now()
const useColor = Boolean(process.stdout.isTTY)
const GREEN = useColor ? '\x1b[32m' : ''
const RED = useColor ? '\x1b[31m' : ''
const DIM = useColor ? '\x1b[2m' : ''
const RESET = useColor ? '\x1b[0m' : ''

const failures = []

function rel(filePath) {
  return path.relative(ROOT, filePath).split(path.sep).join('/')
}

function walkFiles(dirPath, predicate = () => true, skipDir = () => false) {
  const results = []
  if (!fs.existsSync(dirPath)) return results
  const stack = [dirPath]
  while (stack.length > 0) {
    const cur = stack.pop()
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name)
      if (entry.isDirectory()) {
        if (!skipDir(full, entry.name)) stack.push(full)
      } else if (entry.isFile() && predicate(full)) {
        results.push(full)
      }
    }
  }
  return results.sort()
}

function dirSizeBytes(dirPath) {
  let total = 0
  for (const file of walkFiles(dirPath)) {
    total += fs.statSync(file).size
  }
  return total
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** 解码源码里的 \uXXXX / \u{XXXX} / \xXX 转义并移除简单字面量拼接，防止编码绕过。 */
function decodeEscapesAndConcats(source) {
  return source
    .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/(['"`])\s*\+\s*\1/g, '')
}

function runStake(id, label, fn) {
  const t0 = performance.now()
  try {
    const detail = fn()
    const elapsed = ((performance.now() - t0) / 1000).toFixed(2)
    console.log(`${GREEN}[PASS]${RESET} ${id} ${label} ${DIM}(${elapsed}s)${RESET}`)
    if (detail) console.log(`       ${DIM}${detail}${RESET}`)
  } catch (err) {
    const elapsed = ((performance.now() - t0) / 1000).toFixed(2)
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`${RED}[FAIL]${RESET} ${id} ${label} ${DIM}(${elapsed}s)${RESET}`)
    console.error(`       ${RED}${msg}${RESET}`)
    failures.push(`${id}: ${msg}`)
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

console.log(
  '=== check:stakes · 核心木桩快检（已装依赖环境预期 ~2–4s，冷检出需先 pnpm install） ===',
)

const vitestBin = path.join(ROOT, 'node_modules', '.bin', 'vitest')
if (!fs.existsSync(vitestBin)) {
  console.error(
    `${RED}[FAIL] 缺少本地依赖 node_modules/.bin/vitest。请先执行 pnpm install 再运行 pnpm run check:stakes。${RESET}`,
  )
  process.exit(1)
}

// Stake 1: 路由结构、根目录活文档数量、活指令断链校验与资产体积预算
runStake('Stake-1', '公开核心路由、退役壳、活文档断链与资产预算', () => {
  const requiredRoutes = [
    'src/app/(frontend)/page.tsx',
    'src/app/(frontend)/demo/page.tsx',
    'src/app/(frontend)/express/page.tsx',
    'src/app/(frontend)/catalog/page.tsx',
    'src/app/(frontend)/download/page.tsx',
    'src/app/(frontend)/share/[token]/page.tsx',
    'src/app/(frontend)/go/p/[id]/route.ts',
  ]
  for (const route of requiredRoutes) {
    assert(fs.existsSync(path.join(ROOT, route)), `缺少关键公开路由文件：${route}`)
  }

  const retiredRoutes = [
    'src/app/(frontend)/templates/page.tsx',
    'src/app/(frontend)/templates/[slug]/page.tsx',
    'src/app/(frontend)/docs/page.tsx',
    'src/app/(frontend)/showcase/page.tsx',
    'src/app/(frontend)/brand/page.tsx',
  ]
  for (const route of retiredRoutes) {
    const abs = path.join(ROOT, route)
    assert(fs.existsSync(abs), `退役路由重定向壳丢失：${route}`)
    const src = fs.readFileSync(abs, 'utf8')
    const lineCount = src.trim().split('\n').length
    assert(lineCount <= 40, `退役路由壳体膨胀超限（${lineCount} > 40 行）：${route}`)
    assert(/permanentRedirect|redirect/.test(src), `退役路由未执行重定向：${route}`)
  }

  const rootMd = fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
  assert(
    rootMd.length <= 5,
    `根目录活文档超出上限（${rootMd.length} > 5）：${rootMd.map((d) => d.name).join(', ')}`,
  )

  // 活文档 / 技能指令 / 脚本绝不能残留未带 docs/ 前缀的已归档根目录旧文件名断链
  const archivedNames = [
    'ARCHITECTURE-MAP.md',
    'ASTRYX-MIGRATION.md',
    'ASTRYX-P4-NOTES.md',
    'AUTOMATION-TEAM.md',
    'B-PLAN-HANDOFF.md',
    'DESIGN.md',
    'HEARTBEAT.md',
    'INFRA-MAP.md',
    'LOCAL-DEV.md',
    'P4-HANDOFF.md',
    'PHASES.md',
    'PLAN-CANVAS.md',
    'PLAN-GRAPH.md',
    'PLAN-MAP.md',
    'PLAN.md',
    'PRODUCT.md',
    'WORKLOG.md',
  ]
  const escapedNames = archivedNames.map((n) => n.replace('.', '\\.')).join('|')
  const staleLinkRe = new RegExp(
    `(?<!docs/archive/)(?<!docs/)(?:^|[^\\w/.-])(${escapedNames})(?![\\w-])`,
  )

  const liveDocFiles = [
    'AGENTS.md',
    'CLAUDE.md',
    'GEMINI.md',
    'README.md',
    'PROJECT-ARCHITECTURE.md',
    'docs/LOCAL-DEV.md',
    ...walkFiles(path.join(ROOT, '.claude'), (f) => f.endsWith('.md')).map(rel),
    ...walkFiles(
      path.join(ROOT, 'scripts'),
      (f) => /\.(sh|mjs|ts|py)$/.test(f) && rel(f) !== 'scripts/check-stakes.mjs',
    ).map(rel),
  ]

  for (const relPath of liveDocFiles) {
    const abs = path.join(ROOT, relPath)
    if (!fs.existsSync(abs)) continue
    const lines = fs.readFileSync(abs, 'utf8').split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(staleLinkRe)
      assert(!m, `活文档/技能指令出现指向已归档根目录旧文件的断链 "${m?.[1]}"：${relPath}:${i + 1}`)
    }
  }

  const publicMb = dirSizeBytes(path.join(ROOT, 'public')) / (1024 * 1024)
  assert(publicMb <= 40, `public/ 资产总体积超 40 MiB 预算：${publicMb.toFixed(2)} MiB`)

  const twin3dPublicDir = path.join(ROOT, 'public/twin-3d')
  const twin3dFiles = walkFiles(twin3dPublicDir)
  let twin3dStatus = 'twin3d=unbuilt(gitignored)'
  if (twin3dFiles.length > 0) {
    const twin3dMb = dirSizeBytes(twin3dPublicDir) / (1024 * 1024)
    assert(twin3dMb <= 8, `public/twin-3d/ 体积超 8 MiB 预算：${twin3dMb.toFixed(2)} MiB`)
    twin3dStatus = `twin3d=${twin3dMb.toFixed(2)}MiB`
  }

  return `rootMd=${rootMd.length}/5, liveDocs=${liveDocFiles.length} clean, public=${publicMb.toFixed(1)}MiB, ${twin3dStatus}`
})

// Stake 2: 递归扫描全部公开/分享出站路径零敏感字段与京东原链泄露 + /go/p/[id] 隐私响应头
runStake('Stake-2', '全域公开/出站源码零敏感字段泄露与 /go/p/[id] 隐私头护栏', () => {
  const publicFrontendFiles = walkFiles(
    path.join(ROOT, 'src/app/(frontend)'),
    (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f),
    (_dir, name) => name === '(workspace)',
  )
  const publicComponentFiles = walkFiles(
    path.join(ROOT, 'src/components'),
    (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f),
    (_dir, name) => name === 'admin' || name === '__tests__',
  )
  const publicApiFiles = walkFiles(
    path.join(ROOT, 'src/app/api/share'),
    (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f),
  )

  const allScanned = [...publicFrontendFiles, ...publicComponentFiles, ...publicApiFiles]
  const forbiddenTokens = [
    'jdSkuId',
    'jdItemId',
    'jdAffiliateUrl',
    'jdUrl',
    'u.jd.com',
    'union-click.jd.com',
    'jingfen.jd.com',
    'search.jd.com',
    'costSettings',
    'grossMargin',
  ]

  for (const file of allScanned) {
    const clean = stripComments(fs.readFileSync(file, 'utf8'))
    for (const token of forbiddenTokens) {
      assert(!clean.includes(token), `公开/出站源码出现禁止外泄敏感字段 "${token}"：${rel(file)}`)
    }
  }

  const jdBtn = fs.readFileSync(path.join(ROOT, 'src/components/jd-link-button.tsx'), 'utf8')
  assert(
    jdBtn.includes('href={`/go/p/${productId}`}'),
    'JdLinkButton 必须走站内 /go/p/[id] 隐蔽跳转',
  )

  const jdRedirect = fs.readFileSync(path.join(ROOT, 'src/lib/jd-redirect.ts'), 'utf8')
  for (const header of [
    "'Referrer-Policy': 'no-referrer'",
    "'Cache-Control': 'private, no-store'",
    "'X-Robots-Tag': 'noindex, nofollow'",
  ]) {
    assert(jdRedirect.includes(header), `jd-redirect 缺少隐私响应头 ${header}`)
  }

  return `recursive scanned=${allScanned.length} files (app/(frontend) excl. (workspace) + components excl. admin + api/share)`
})

// Stake 3: ICP 备案常量字面值与公开页脚接线，打印与 3D 沙箱（含转义解码）零污染
runStake('Stake-3', 'ICP 备案合规（字面精确校验 + 打印/3D 沙箱零污染）', () => {
  const brandSrc = fs.readFileSync(path.join(ROOT, 'src/lib/brand.ts'), 'utf8')
  assert(
    /export const ICP_FILING\s*=\s*['"]湘ICP备2026019710号-1['"]/.test(brandSrc),
    'brand.ts 的 ICP_FILING 字面值与湘ICP备2026019710号-1 不一致',
  )
  assert(
    /export const ICP_FILING_URL\s*=\s*['"]https:\/\/beian\.miit\.gov\.cn\/['"]/.test(brandSrc),
    'brand.ts 的 ICP_FILING_URL 字面值与 https://beian.miit.gov.cn/ 不一致',
  )

  const chromeSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/landing/landing-chrome.tsx'),
    'utf8',
  )
  assert(
    chromeSrc.includes('href={ICP_FILING_URL}') && chromeSrc.includes('{ICP_FILING}'),
    'LandingFooter 未渲染 ICP_FILING 与工信部链接',
  )

  const shareSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(frontend)/share/[token]/page.tsx'),
    'utf8',
  )
  assert(
    shareSrc.includes('href={ICP_FILING_URL}') && shareSrc.includes('{ICP_FILING}'),
    '/share/[token] 页脚缺少 ICP 备案链接',
  )

  const isolatedDirs = ['src/app/(frontend)/print', 'src/documents', 'twin-3d/src']
  let isolatedCount = 0
  for (const dir of isolatedDirs) {
    for (const file of walkFiles(path.join(ROOT, dir), (f) => /\.(ts|tsx)$/.test(f))) {
      isolatedCount += 1
      const raw = fs.readFileSync(file, 'utf8')
      const normalized = decodeEscapesAndConcats(raw)
      assert(
        !normalized.includes('湘ICP备') &&
          !normalized.includes('2026019710') &&
          !normalized.includes('ICP_FILING') &&
          !normalized.includes('beian.miit.gov.cn') &&
          !normalized.includes('LandingFooter'),
        `打印/3D 沙箱区域出现禁止注入的 ICP/页脚符号：${rel(file)}`,
      )
    }
  }

  return `brand literals exact; print & twin-3d (${isolatedCount} files, unicode-decoded) clean`
})

// Stake 4: 公开页横向溢出防护 + 核心行为单测门禁（含真实渲染桌面端下载行为与字面 ICP 断言）
runStake('Stake-4', '关键页面防溢出与核心快速行为单测', () => {
  for (const pagePath of [
    'src/app/(frontend)/catalog/page.tsx',
    'src/app/(frontend)/download/page.tsx',
    'src/app/(frontend)/share/[token]/page.tsx',
  ]) {
    const content = fs.readFileSync(path.join(ROOT, pagePath), 'utf8')
    assert(
      /overflow-x-(clip|hidden)/.test(content),
      `公开页面缺少横向溢出保护（overflow-x-clip/hidden）：${pagePath}`,
    )
  }

  const stakeTests = [
    'src/components/landing/landing-chrome.test.tsx',
    'src/components/download/desktop-downloads.test.tsx',
    'src/lib/jd-redirect.test.ts',
    'src/collections/Products.access.test.ts',
    'src/lib/desktop-downloads-guard.test.ts',
    'src/lib/remove-cost-margin.test.ts',
    'src/app/(frontend)/(workspace)/products/product-catalog.test.tsx',
  ]

  execFileSync('pnpm', ['exec', 'vitest', 'run', ...stakeTests], {
    cwd: ROOT,
    stdio: 'pipe',
    encoding: 'utf8',
  })

  return `vitest targeted=${stakeTests.length} suites passed`
})

const totalSeconds = ((performance.now() - startedAt) / 1000).toFixed(2)
console.log(
  `=== check:stakes 完成：${4 - failures.length}/4 通过，耗时 ${totalSeconds}s（已安装依赖环境） ===`,
)
if (failures.length > 0) {
  process.exit(1)
}
