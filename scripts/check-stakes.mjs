#!/usr/bin/env node
/**
 * 30 秒核心木桩快检（Issue #368 Phase A）。
 *
 * 一次跑完 4 道核心底线护栏，不依赖本地 dev server 或完整 next build：
 *   1. 公开核心路由存在性、废弃重定向壳体上限、public 资产与根目录文档体量预算；
 *   2. 公开/分享链路零内部敏感字段与返佣原链泄露 + `/go/p/[id]` 隐私头核验；
 *   3. ICP 备案信息（`湘ICP备2026019710号-1` + 工信部链接）公开页脚覆盖与打印/3D 页零污染；
 *   4. 关键公开页防横向溢出护栏 + 核心快速单测门禁。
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

function walkFiles(dirPath, predicate = () => true) {
  const results = []
  if (!fs.existsSync(dirPath)) return results
  const stack = [dirPath]
  while (stack.length > 0) {
    const cur = stack.pop()
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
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

console.log('=== check:stakes · 30s 核心木桩快检 ===')

// Stake 1: 路由结构、根目录活文档数量与资产体积预算
runStake('Stake-1', '公开核心路由、退役重定向壳、文档与资产预算', () => {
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

  const publicMb = dirSizeBytes(path.join(ROOT, 'public')) / (1024 * 1024)
  const twin3dMb = dirSizeBytes(path.join(ROOT, 'public/twin-3d')) / (1024 * 1024)
  assert(publicMb <= 40, `public/ 资产总体积超 40 MiB 预算：${publicMb.toFixed(2)} MiB`)
  assert(twin3dMb <= 8, `public/twin-3d/ 体积超 8 MiB 预算：${twin3dMb.toFixed(2)} MiB`)

  return `rootMd=${rootMd.length}/5, public=${publicMb.toFixed(1)}MiB, twin3d=${twin3dMb.toFixed(2)}MiB`
})

// Stake 2: 公开/分享页零敏感字段与京东原链泄露 + /go/p/[id] 隐私响应头
runStake('Stake-2', '零敏感字段/返佣原链泄露与 /go/p/[id] 隐私头护栏', () => {
  const publicDirs = [
    'src/app/(frontend)/catalog',
    'src/app/(frontend)/download',
    'src/app/(frontend)/share',
    'src/app/(frontend)/express',
    'src/app/(frontend)/demo',
    'src/components/landing',
    'src/components/download',
    'src/components/jd-link-button.tsx',
  ]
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

  let scannedFiles = 0
  for (const target of publicDirs) {
    const abs = path.join(ROOT, target)
    const files = fs.existsSync(abs)
      ? fs.statSync(abs).isDirectory()
        ? walkFiles(abs, (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f))
        : [abs]
      : []

    for (const file of files) {
      scannedFiles += 1
      const clean = stripComments(fs.readFileSync(file, 'utf8'))
      for (const token of forbiddenTokens) {
        assert(!clean.includes(token), `公开路径源码出现禁止外泄敏感字段 "${token}"：${rel(file)}`)
      }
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

  return `scanned=${scannedFiles} public files, /go/p privacy headers intact`
})

// Stake 3: ICP 备案号与工信部链接全覆盖，打印与 3D 沙箱零污染
runStake('Stake-3', 'ICP 备案合规（公开页脚齐全，打印与 3D 沙箱零污染）', () => {
  const brandSrc = fs.readFileSync(path.join(ROOT, 'src/lib/brand.ts'), 'utf8')
  assert(
    brandSrc.includes("ICP_FILING = '湘ICP备2026019710号-1'"),
    'brand.ts 缺少正确 ICP_FILING 常量',
  )
  assert(
    brandSrc.includes("ICP_FILING_URL = 'https://beian.miit.gov.cn/'"),
    'brand.ts 缺少工信部 ICP_FILING_URL 常量',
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
  for (const dir of isolatedDirs) {
    for (const file of walkFiles(path.join(ROOT, dir), (f) => /\.(ts|tsx)$/.test(f))) {
      const content = fs.readFileSync(file, 'utf8')
      assert(
        !content.includes('湘ICP备') &&
          !content.includes('ICP_FILING') &&
          !content.includes('beian.miit.gov.cn') &&
          !content.includes('LandingFooter'),
        `打印/3D 沙箱区域出现禁止注入的 ICP/页脚符号：${rel(file)}`,
      )
    }
  }

  return 'ICP_FILING=湘ICP备2026019710号-1 verified; print & twin-3d clean'
})

// Stake 4: 公开页横向溢出防护 + 核心单测快跑
runStake('Stake-4', '关键页面布局防溢出与核心快速单测', () => {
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
console.log(`=== check:stakes 完成：${4 - failures.length}/4 通过，耗时 ${totalSeconds}s ===`)
if (failures.length > 0) {
  process.exit(1)
}
