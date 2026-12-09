#!/usr/bin/env node
/**
 * 30 秒核心木桩快检（Issue #368 Phase A）。
 *
 * 运行前提与耗时口径：
 *   已安装依赖环境实测约 2–6 秒（远低于 30 秒预算）；全新裸检出前置 `pnpm install` 另计。
 *
 * 公开路径敏感信息护栏采用「三层默认拒绝 + 差分无干涉（零模块豁免）」架构：
 *   - Layer 1（静态 TypeScript AST 边界，0 条敏感字段模块豁免）：
 *     默认纳入 `src/app/**`（仅排除显式列明鉴权依据的 `PRIVATE_ONLY_PREFIXES`，并对其中 `mp/v1` 私有条目
 *     机械校验必含 `mpRoute(` 鉴权包裹）、`src/proxy.ts` 与 `src/components/landing/**`，沿 AST 解析 `@/` 与
 *     相对 `import`/`require` 递归追踪全部可达运行时模块（天然止步于 `src/lib/payload.ts` 的 `@payload-config`
 *     组装边界，并显式直检 `src/collections/Products.ts` 与 `src/payload-types.ts`）；
 *     仅跳过真正无运行时代价的纯类型 AST 节点，并对 `+` 拼接、模板字符串与局部常量中转做静态折叠；
 *     所有公开可达运行时模块与脱敏导出函数零豁免硬禁裸 `cost` 与返佣/成本字段（`Products.ts` 仅允许 Schema 字段定义；
 *     `AiMessages.ts` / `AiSettings.ts` 仅为独立数据库表 Schema，待后续兼容单 #379 处理，一旦任何公开路径引用 `.cost` 立即红灯）；
 *     仅顶部唯一 4 模块 `SERVER_SANITIZER_MODULES` 允许服务端内部读取并剥离京东域字段。
 *   - Layer 2（运行时默认拒绝键白名单 + 多组差分无干涉）：
 *     直接运行真实公开序列化函数单测（不 mock 序列化器），对输出键级 ALLOWLIST、值级真实敏感对与算术派生执行
 *     `toStrictEqual` 差分校验（说明：纯静态 AST 不识别未接线函数中的裸数字字面量，由已接线差分单测与人工评审共同覆盖）。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const ROOT = path.resolve(import.meta.dirname, '..')
const startedAt = performance.now()
const useColor = Boolean(process.stdout.isTTY)
const GREEN = useColor ? '\x1b[32m' : ''
const RED = useColor ? '\x1b[31m' : ''
const DIM = useColor ? '\x1b[2m' : ''
const RESET = useColor ? '\x1b[0m' : ''

const failures = []

/**
 * 显式私有路径排除表：每条必须具备明确且独立的后端认证/控制面鉴权边界。
 * 不在此表中的所有 `src/app/**` 路由（含 global-not-found、manifest、sitemap、robots、api/share、go 等）
 * 均默认作为公开入口进入 AST 可达依赖图追踪。
 */
const PRIVATE_ONLY_PREFIXES = [
  'src/app/(frontend)/(workspace)/', // 受 src/proxy.ts 与 (workspace)/layout.tsx 登录会话及桌面客户端门槛拦截
  'src/app/(frontend)/mp/v1/ai/', // 全部由 mpRoute( 强制校验小程序登录会话与积分权限
  'src/app/(frontend)/mp/v1/meta/route.ts', // 由 mpRoute( 强制校验小程序登录会话的字典与模型配置端点
  'src/app/(frontend)/mp/v1/projects/[id]/sheets/route.ts', // 由 mpRoute( 校验小程序登录会话与项目编辑权限的图纸上传端点
  'src/app/(payload)/', // 受 Payload Admin 独立 admins 集合鉴权保护的后台与控制面
  'src/app/api/admin/', // 仅限 admins 集合管理员调用的运营接口（入口显式校验 admins）
  'src/app/api/ai/', // 仅限已登录工作台成员调用（AST 机械校验全部 route.ts 的 GET/POST/PUT/DELETE/PATCH/HEAD/OPTIONS 均先纯判空鉴权并返回 401）
  'src/app/api/harness-mcp/', // 内部 Harness MCP 工具调试端点
  'src/app/api/projects/', // 仅限有权限项目成员调用的项目数据/3D 生成接口（免登录分享走 /api/share/）
]

/**
 * 唯一短表：纯服务端脱敏 / Schema / 重定向核心模块（硬上限 ≤ 5 个，严禁包含 src/app/ 或 src/components/ 或 'use client'）。
 * 这些模块仅在服务端读取内部字段并经 Layer 2 运行时白名单剥离后输出；其中除 Products.ts 定义字段外，全部严禁裸 cost。
 */
const SERVER_SANITIZER_MODULES = new Set([
  'src/collections/Products.ts',
  'src/lib/cached-data.ts',
  'src/lib/jd-redirect.ts',
  'src/lib/product-jd.ts',
  'src/lib/product-tb.ts',
])

function rel(filePath) {
  return path.relative(ROOT, filePath).split(path.sep).join('/')
}

function isPrivateOnlyPath(relPath) {
  return PRIVATE_ONLY_PREFIXES.some((prefix) => relPath.startsWith(prefix))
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

/** 解码源码里的 \uXXXX / \u{XXXX} / \xXX 转义并移除简单字面量拼接，防止编码绕过。 */
function decodeEscapesAndConcats(source) {
  return source
    .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/(['"`])\s*\+\s*\1/g, '')
}

function resolveImportTarget(fromFile, specifier) {
  let base
  if (specifier.startsWith('@/')) {
    base = path.join(ROOT, 'src', specifier.slice(2))
  } else if (specifier.startsWith('.')) {
    base = path.resolve(path.dirname(fromFile), specifier)
  } else {
    return null
  }
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.mjs`,
    `${base}.js`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
    path.join(base, 'index.js'),
  ]
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return cand
    }
  }
  return null
}

/**
 * 仅跳过真正的无运行时代价纯类型 AST 节点。
 * `as` 断言左侧的 `.expression`、`enum` 成员、函数参数默认值 `.initializer`、赋值/导出等仍会保留扫描。
 */
function isPureTypeAstNode(node) {
  return (
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isTypeParameterDeclaration(node) ||
    ts.isTypeNode(node) ||
    (ts.isImportDeclaration(node) && Boolean(node.importClause?.isTypeOnly)) ||
    (ts.isImportSpecifier(node) && node.isTypeOnly) ||
    (ts.isExportDeclaration(node) && node.isTypeOnly) ||
    (ts.isExportSpecifier(node) && node.isTypeOnly) ||
    (ts.isImportEqualsDeclaration(node) && node.isTypeOnly)
  )
}

function extractRuntimeImports(filePath, sourceFile) {
  const imports = []
  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      if (!node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
        imports.push(node.moduleSpecifier.text)
      }
      return
    }
    if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        imports.push(node.moduleSpecifier.text)
      }
      return
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require')) &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      imports.push(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return imports
    .map((spec) => resolveImportTarget(filePath, spec))
    .filter((resolved) => resolved && !/\.test\.(ts|tsx)$/.test(resolved))
}

function unwrapExpr(node) {
  let cur = node
  while (
    cur &&
    (ts.isParenthesizedExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isTypeAssertionExpression(cur) ||
      ts.isSatisfiesExpression(cur) ||
      ts.isNonNullExpression(cur))
  ) {
    cur = cur.expression
  }
  return cur
}

/** 静态折叠字面量拼接（+）、模板字符串（`${'a'}${'b'}`）、已知局部常量及 `.join()`。 */
function evalStaticString(node, constEnv) {
  const cur = unwrapExpr(node)
  if (!cur) return null
  if (ts.isStringLiteralLike(cur)) return cur.text
  if (ts.isIdentifier(cur)) return constEnv.get(cur.text) ?? null
  if (ts.isBinaryExpression(cur) && cur.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = evalStaticString(cur.left, constEnv)
    const right = evalStaticString(cur.right, constEnv)
    return left !== null && right !== null ? left + right : null
  }
  if (ts.isTemplateExpression(cur)) {
    let out = cur.head.text
    for (const span of cur.templateSpans) {
      const part = evalStaticString(span.expression, constEnv)
      if (part === null) return null
      out += part + span.literal.text
    }
    return out
  }
  if (
    ts.isCallExpression(cur) &&
    ts.isPropertyAccessExpression(cur.expression) &&
    cur.expression.name.text === 'join' &&
    ts.isArrayLiteralExpression(cur.expression.expression) &&
    cur.arguments.length <= 1
  ) {
    const sep = cur.arguments[0] ? evalStaticString(cur.arguments[0], constEnv) : ','
    if (sep === null) return null
    const parts = []
    for (const el of cur.expression.expression.elements) {
      const val = evalStaticString(el, constEnv)
      if (val === null) return null
      parts.push(val)
    }
    return parts.join(sep)
  }
  return null
}

function getPropertyKeyName(nameNode, constEnv) {
  if (!nameNode) return null
  if (
    ts.isIdentifier(nameNode) ||
    ts.isStringLiteralLike(nameNode) ||
    ts.isPrivateIdentifier(nameNode)
  ) {
    return nameNode.text
  }
  if (ts.isComputedPropertyName(nameNode)) {
    return evalStaticString(nameNode.expression, constEnv)
  }
  return null
}

function findRuntimeForbiddenHit(filePath, sourceFile, forbiddenTokens) {
  const substringTokens = forbiddenTokens.filter((t) => t !== 'cost')
  const checkExactCost = forbiddenTokens.includes('cost')
  let hit = null

  function setHit(token, node) {
    if (hit) return
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
    hit = { token, line: line + 1 }
  }

  function visit(node, constEnv) {
    if (hit || isPureTypeAstNode(node)) return

    if (
      ts.isIdentifier(node) ||
      ts.isStringLiteralLike(node) ||
      ts.isPrivateIdentifier(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const text = node.text
      for (const token of substringTokens) {
        if (text.includes(token)) {
          setHit(token, node)
          return
        }
      }
    }

    // 静态折叠表达式：+ 拼接、含插值纯静态模板、局部常量与 `.join()` 拼接
    if (
      (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) ||
      ts.isTemplateExpression(node) ||
      ts.isCallExpression(node)
    ) {
      const folded = evalStaticString(node, constEnv)
      if (folded !== null) {
        for (const token of substringTokens) {
          if (folded.includes(token)) {
            setHit(token, node)
            return
          }
        }
        if (checkExactCost && folded === 'cost') {
          setHit('cost', node)
          return
        }
      }
    }

    if (checkExactCost) {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'cost') {
        setHit('cost', node)
        return
      }
      if (ts.isElementAccessExpression(node) && node.argumentExpression) {
        if (evalStaticString(node.argumentExpression, constEnv) === 'cost') {
          setHit('cost', node)
          return
        }
      }
      if (ts.isBindingElement(node)) {
        const keyName = node.propertyName
          ? getPropertyKeyName(node.propertyName, constEnv)
          : ts.isIdentifier(node.name)
            ? node.name.text
            : null
        if (keyName === 'cost') {
          setHit('cost', node)
          return
        }
      }
      if (ts.isPropertyAssignment(node) && getPropertyKeyName(node.name, constEnv) === 'cost') {
        setHit('cost', node)
        return
      }
      if (ts.isShorthandPropertyAssignment(node) && node.name.text === 'cost') {
        setHit('cost', node)
        return
      }
      if (ts.isEnumMember(node)) {
        const memberName = getPropertyKeyName(node.name, constEnv)
        const memberVal = node.initializer ? evalStaticString(node.initializer, constEnv) : null
        if (memberName === 'cost' || memberVal === 'cost') {
          setHit('cost', node)
          return
        }
      }
      if (ts.isCallExpression(node)) {
        for (const arg of node.arguments) {
          if (evalStaticString(arg, constEnv) === 'cost') {
            setHit('cost', node)
            return
          }
        }
      }
    }

    // 追踪局部常量/变量中转（如 const k = 'co' + 'st'; p[k]）并继续检查解构绑定（const { cost } = p）
    if (ts.isVariableDeclaration(node)) {
      if (node.initializer) {
        visit(node.initializer, constEnv)
        if (hit) return
        if (ts.isIdentifier(node.name)) {
          const val = evalStaticString(node.initializer, constEnv)
          if (val !== null) constEnv.set(node.name.text, val)
          else constEnv.delete(node.name.text)
        }
      }
      if (!ts.isIdentifier(node.name)) {
        visit(node.name, constEnv)
      }
      return
    }

    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      visit(node.right, constEnv)
      if (hit) return
      if (ts.isIdentifier(node.left)) {
        const val = evalStaticString(node.right, constEnv)
        if (val !== null) constEnv.set(node.left.text, val)
        else constEnv.delete(node.left.text)
      }
      visit(node.left, constEnv)
      return
    }

    const nextEnv =
      ts.isBlock(node) ||
      ts.isFunctionLike(node) ||
      ts.isCaseClause(node) ||
      ts.isDefaultClause(node)
        ? new Map(constEnv)
        : constEnv

    ts.forEachChild(node, (child) => visit(child, nextEnv))
  }

  visit(sourceFile, new Map())
  return hit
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
  '=== check:stakes · 核心木桩快检（已安装依赖环境实测约 2–6s，远低于 30s 预算；冷检出前置 pnpm install 另计） ===',
)

const vitestBin = path.join(ROOT, 'node_modules', '.bin', 'vitest')
if (!fs.existsSync(vitestBin)) {
  console.error(
    `${RED}[FAIL] 缺少本地依赖 node_modules/.bin/vitest。已安装依赖环境约 2–6s；冷检出需先执行 pnpm install。${RESET}`,
  )
  process.exit(1)
}

// Stake 1: 路由结构、根目录活文档数量、全仓活文档断链巡检（0 白名单）与资产预算
runStake('Stake-1', '公开核心路由、退役壳、全仓活文档断链与资产预算', () => {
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

  const liveFiles = [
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
    ...walkFiles(
      path.join(ROOT, 'src'),
      (f) => /\.(ts|tsx|css|mjs)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f),
    ).map(rel),
    ...walkFiles(
      path.join(ROOT, 'desktop'),
      (f) => /\.(js|ts|tsx|css|md)$/.test(f),
      (_dir, name) => name === 'node_modules' || name === 'dist' || name === 'out',
    ).map(rel),
  ]

  for (const relPath of liveFiles) {
    const abs = path.join(ROOT, relPath)
    if (!fs.existsSync(abs)) continue
    const lines = fs.readFileSync(abs, 'utf8').split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(staleLinkRe)
      assert(
        !m,
        `活文档/源码/脚本出现指向已归档根目录旧文件的断链 "${m?.[1]}"：${relPath}:${i + 1}`,
      )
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

  return `rootMd=${rootMd.length}/5, liveFiles=${liveFiles.length} clean (0 broken links, 0 allowlist), public=${publicMb.toFixed(1)}MiB, ${twin3dStatus}`
})

// Stake 2: Layer 1 静态 AST 默认拒绝边界（默认包含全部 src/app 排除明确私有前缀 + proxy + landing，仅许可顶部唯一服务端短表）
runStake('Stake-2', 'AST 默认拒绝公开出站边界 + /go/p/[id] 隐私头护栏', () => {
  // 自检 SERVER_SANITIZER_MODULES 短表合规边界：上限 <=5、严禁含页面或前端组件或 'use client'
  assert(
    SERVER_SANITIZER_MODULES.size <= 5,
    `SERVER_SANITIZER_MODULES 超出 5 个模块上限：${SERVER_SANITIZER_MODULES.size}`,
  )
  for (const modPath of SERVER_SANITIZER_MODULES) {
    assert(
      !modPath.startsWith('src/app/') && !modPath.startsWith('src/components/'),
      `SERVER_SANITIZER_MODULES 禁止列入页面或前端组件：${modPath}`,
    )
    const modAbs = path.join(ROOT, modPath)
    assert(fs.existsSync(modAbs), `SERVER_SANITIZER_MODULES 模块不存在：${modPath}`)
    const head = fs.readFileSync(modAbs, 'utf8').slice(0, 200)
    assert(
      !/['"]use client['"]/.test(head),
      `SERVER_SANITIZER_MODULES 禁止列入客户端组件：${modPath}`,
    )
  }

  const entrySeeds = [
    ...walkFiles(
      path.join(ROOT, 'src/app'),
      (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f) && !isPrivateOnlyPath(rel(f)),
    ),
    path.join(ROOT, 'src/proxy.ts'),
    ...walkFiles(
      path.join(ROOT, 'src/components/landing'),
      (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f),
    ),
  ].filter((f) => fs.existsSync(f))

  const reachable = new Set(entrySeeds)
  const queue = [...entrySeeds]
  const parsedAst = new Map()

  function getAst(filePath) {
    if (!parsedAst.has(filePath)) {
      const src = fs.readFileSync(filePath, 'utf8')
      parsedAst.set(filePath, ts.createSourceFile(filePath, src, ts.ScriptTarget.Latest, true))
    }
    return parsedAst.get(filePath)
  }

  while (queue.length > 0) {
    const file = queue.shift()
    const sf = getAst(file)
    for (const target of extractRuntimeImports(file, sf)) {
      if (!reachable.has(target)) {
        reachable.add(target)
        queue.push(target)
      }
    }
  }

  // 确认关键根入口与载荷装配模块全部在默认 AST 追踪视野内
  for (const mustTrace of [
    'src/app/global-not-found.tsx',
    'src/app/manifest.ts',
    'src/app/sitemap.ts',
    'src/app/robots.ts',
    'src/proxy.ts',
    'src/lib/twin3d-server.ts',
    'src/lib/twin3d-payload.ts',
    'src/lib/express-plan.ts',
  ]) {
    assert(
      reachable.has(path.join(ROOT, mustTrace)),
      `默认公开 AST 图未能覆盖关键公开模块：${mustTrace}`,
    )
  }

  const HTTP_METHODS_RE = /^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)$/

  // 机械校验纳入 PRIVATE_ONLY_PREFIXES 的全部 mp/v1 私有端点均真实由 mpRoute( 鉴权包裹（非免登录公开接口）
  const mpPrivateFiles = walkFiles(
    path.join(ROOT, 'src/app/(frontend)/mp/v1'),
    (f) => f.endsWith('/route.ts') && isPrivateOnlyPath(rel(f)),
  )
  assert(
    mpPrivateFiles.length >= 6,
    `PRIVATE_ONLY_PREFIXES 下 mp/v1 私有路由数异常：${mpPrivateFiles.length}`,
  )
  for (const mpFile of mpPrivateFiles) {
    const sf = getAst(mpFile)
    const exportedHandlers = []
    for (const stmt of sf.statements) {
      if (
        ts.isVariableStatement(stmt) &&
        stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        for (const decl of stmt.declarationList.declarations) {
          if (
            ts.isIdentifier(decl.name) &&
            HTTP_METHODS_RE.test(decl.name.text) &&
            decl.initializer
          ) {
            exportedHandlers.push({ method: decl.name.text, init: decl.initializer })
          }
        }
      }
      assert(
        !(
          ts.isFunctionDeclaration(stmt) &&
          stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
          stmt.name &&
          HTTP_METHODS_RE.test(stmt.name.text)
        ),
        `mp/v1 私有路由禁止导出未套 mpRoute( 的裸函数 handler：${rel(mpFile)}`,
      )
    }
    assert(exportedHandlers.length > 0, `mp/v1 私有路由未导出任何 HTTP handler：${rel(mpFile)}`)
    for (const { method, init } of exportedHandlers) {
      const unwrapped = unwrapExpr(init)
      assert(
        ts.isCallExpression(unwrapped) &&
          ts.isIdentifier(unwrapped.expression) &&
          unwrapped.expression.text === 'mpRoute',
        `mp/v1 私有路由 ${rel(mpFile)} 的 ${method} 未由 mpRoute( 鉴权包裹`,
      )
    }
  }

  // 机械校验纳入 PRIVATE_ONLY_PREFIXES 的全部 src/app/api/ai/**/route.ts 导出 HTTP handler
  // （覆盖 GET/POST/PUT/DELETE/PATCH/HEAD/OPTIONS）：
  // 1) 必须导入 '@/lib/app-auth' 并绑定 appAuth.getCurrentUser() 返回变量；
  // 2) 必须紧跟单一纯粹判空哨兵 `if (!user)`（或等价 `user === null` / `user == null`，严禁 `&&` / `||` 等复合假门条件）；
  // 3) 守卫 then 分支必须无条件 `return` 含 `status: 401` 的 JSON 响应，且排在任何业务/数据库/非 401 JSON 响应之前。
  // 注：静态 AST 守卫仅保证接口导出面与 `401` 拦截分支结构严谨，实际运行时 401 响应由对应单测（images/channels route.test.ts）实证兜底。
  const apiAiRoutes = walkFiles(
    path.join(ROOT, 'src/app/api/ai'),
    (f) => f.endsWith('/route.ts') || path.basename(f) === 'route.ts',
  )
  assert(apiAiRoutes.length >= 5, `src/app/api/ai 路由数量异常：${apiAiRoutes.length}`)
  const isAuthCallExpr = (expr, extraHelperNames = new Set()) => {
    const inner = unwrapExpr(expr)
    if (!inner || !ts.isCallExpression(inner)) return false
    const callee = inner.expression
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === 'appAuth' &&
      callee.name.text === 'getCurrentUser'
    ) {
      return true
    }
    return ts.isIdentifier(callee) && extraHelperNames.has(callee.text)
  }
  const unwrapAwaitAndParens = (node) => {
    let cur = node
    while (cur && (ts.isParenthesizedExpression(cur) || ts.isAwaitExpression(cur))) {
      cur = cur.expression
    }
    return cur
  }
  const hasAppAuthCallInAst = (node, extraHelperNames = new Set()) => {
    let found = false
    const visit = (cur) => {
      if (!cur || found) return
      if (ts.isCallExpression(cur) && isAuthCallExpr(cur, extraHelperNames)) {
        found = true
        return
      }
      ts.forEachChild(cur, visit)
    }
    visit(node)
    return found
  }
  const isStrictNullishGuardCond = (expr, varName) => {
    const cond = unwrapExpr(expr)
    if (!cond) return false
    if (ts.isPrefixUnaryExpression(cond) && cond.operator === ts.SyntaxKind.ExclamationToken) {
      const inner = unwrapExpr(cond.operand)
      return ts.isIdentifier(inner) && inner.text === varName
    }
    if (
      ts.isBinaryExpression(cond) &&
      (cond.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        cond.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken)
    ) {
      const l = unwrapExpr(cond.left)
      const r = unwrapExpr(cond.right)
      const isUserIdent = (n) => ts.isIdentifier(n) && n.text === varName
      const isNullishLit = (n) =>
        n.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(n) && n.text === 'undefined')
      return (isUserIdent(l) && isNullishLit(r)) || (isNullishLit(l) && isUserIdent(r))
    }
    return false
  }
  const extract401ReturnFromThen = (thenStmt) => {
    let ret = null
    if (ts.isReturnStatement(thenStmt)) {
      ret = thenStmt
    } else if (ts.isBlock(thenStmt) && thenStmt.statements.length === 1) {
      if (ts.isReturnStatement(thenStmt.statements[0])) ret = thenStmt.statements[0]
    }
    if (!ret || !ret.expression) return null
    let has401Status = false
    const scanLit = (x) => {
      if (!x || has401Status) return
      if (
        ts.isPropertyAssignment(x) &&
        ts.isIdentifier(x.name) &&
        x.name.text === 'status' &&
        ts.isNumericLiteral(x.initializer) &&
        x.initializer.text === '401'
      ) {
        has401Status = true
        return
      }
      ts.forEachChild(x, scanLit)
    }
    scanLit(ret.expression)
    return has401Status ? ret : null
  }
  const findStrictAuthGuard401 = (fnBody, authHelpers) => {
    if (!fnBody || !ts.isBlock(fnBody)) return null
    let sessionVar = null
    let authAssignPos = -1
    for (const stmt of fnBody.statements) {
      if (sessionVar === null) {
        if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (
              ts.isIdentifier(decl.name) &&
              decl.initializer &&
              isAuthCallExpr(unwrapAwaitAndParens(decl.initializer), authHelpers)
            ) {
              sessionVar = decl.name.text
              authAssignPos = decl.getStart()
              break
            }
          }
        }
        continue
      }
      if (
        ts.isIfStatement(stmt) &&
        stmt.getStart() > authAssignPos &&
        isStrictNullishGuardCond(stmt.expression, sessionVar)
      ) {
        const ret401 = extract401ReturnFromThen(stmt.thenStatement)
        if (ret401) {
          return {
            authAssignPos,
            guardStart: stmt.getStart(),
            guardEnd: stmt.getEnd(),
            return401Start: ret401.getStart(),
          }
        }
      }
    }
    return null
  }
  const findFirstPre401JsonPos = (node, first401Start) => {
    let minPos = Number.POSITIVE_INFINITY
    const visit = (cur) => {
      if (!cur) return
      if (
        ts.isCallExpression(cur) &&
        ts.isPropertyAccessExpression(cur.expression) &&
        ts.isIdentifier(cur.expression.expression) &&
        (cur.expression.expression.text === 'Response' ||
          cur.expression.expression.text === 'NextResponse') &&
        cur.expression.name.text === 'json'
      ) {
        if (cur.getStart() < first401Start) {
          minPos = Math.min(minPos, cur.getStart())
        }
      }
      ts.forEachChild(cur, visit)
    }
    visit(node)
    return minPos
  }
  const findFirstSideEffectPos = (node) => {
    let minPos = Number.POSITIVE_INFINITY
    const visit = (cur) => {
      if (!cur) return
      if (ts.isCallExpression(cur) && ts.isIdentifier(cur.expression)) {
        const name = cur.expression.text
        if (
          name === 'getPayloadClient' ||
          name === 'generateImage' ||
          name === 'generateStyledFloorPlan' ||
          name.startsWith('handle')
        ) {
          minPos = Math.min(minPos, cur.getStart())
        }
      }
      ts.forEachChild(cur, visit)
    }
    visit(node)
    return minPos
  }
  for (const aiRouteFile of apiAiRoutes) {
    const sf = getAst(aiRouteFile)
    const relAi = rel(aiRouteFile)
    const importsAppAuth = sf.statements.some(
      (st) =>
        ts.isImportDeclaration(st) &&
        ts.isStringLiteral(st.moduleSpecifier) &&
        st.moduleSpecifier.text === '@/lib/app-auth' &&
        !st.importClause?.isTypeOnly,
    )
    assert(importsAppAuth, `api/ai 私有路由必须从 @/lib/app-auth 导入运行时鉴权：${relAi}`)

    // 收集当前文件内直接调用 appAuth.getCurrentUser() 的局部鉴权函数（如 requireUser）
    const authHelpers = new Set()
    for (const stmt of sf.statements) {
      if (
        ts.isFunctionDeclaration(stmt) &&
        stmt.name &&
        stmt.body &&
        hasAppAuthCallInAst(stmt.body)
      ) {
        authHelpers.add(stmt.name.text)
      }
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (
            ts.isIdentifier(decl.name) &&
            decl.initializer &&
            (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) &&
            hasAppAuthCallInAst(decl.initializer.body)
          ) {
            authHelpers.add(decl.name.text)
          }
        }
      }
    }

    const aiHandlers = []
    for (const stmt of sf.statements) {
      if (
        ts.isExportDeclaration(stmt) &&
        stmt.exportClause &&
        ts.isNamedExports(stmt.exportClause) &&
        stmt.exportClause.elements.some((el) =>
          HTTP_METHODS_RE.test((el.name ?? el.propertyName).text),
        )
      ) {
        assert(false, `api/ai 私有路由禁止 re-export HTTP handler（必须显式本地鉴权）：${relAi}`)
      }
      const isExported = Boolean(
        stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
      )
      if (!isExported) continue
      if (ts.isFunctionDeclaration(stmt) && stmt.name && HTTP_METHODS_RE.test(stmt.name.text)) {
        aiHandlers.push({ method: stmt.name.text, body: stmt.body })
      } else if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (
            ts.isIdentifier(decl.name) &&
            HTTP_METHODS_RE.test(decl.name.text) &&
            decl.initializer
          ) {
            const unwrapped = unwrapExpr(decl.initializer)
            if (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) {
              aiHandlers.push({ method: decl.name.text, body: unwrapped.body })
            } else {
              assert(
                false,
                `api/ai 路由 ${relAi} 的 ${decl.name.text} 必须导出显式含鉴权逻辑的函数`,
              )
            }
          }
        }
      }
    }
    assert(aiHandlers.length > 0, `api/ai 私有路由未导出任何 HTTP handler：${relAi}`)
    for (const { method, body } of aiHandlers) {
      assert(body, `api/ai 私有路由 ${relAi} 的 ${method} 缺少函数体`)
      const guard = findStrictAuthGuard401(body, authHelpers)
      assert(
        guard,
        `api/ai 私有路由 ${relAi} 的 ${method} 必须绑定 appAuth.getCurrentUser() 并紧跟单一纯净判空守卫（如 if (!user) return ...401，禁止复合假门条件）`,
      )
      const pre401JsonPos = findFirstPre401JsonPos(body, guard.return401Start)
      assert(
        !Number.isFinite(pre401JsonPos),
        `api/ai 私有路由 ${relAi} 的 ${method} 禁止在 401 鉴权前构造 JSON 响应`,
      )
      const sideEffectPos = findFirstSideEffectPos(body)
      assert(
        guard.guardEnd < sideEffectPos,
        `api/ai 私有路由 ${relAi} 的 ${method} 禁止在 401 鉴权拦截前调用业务/数据库函数`,
      )
    }
  }

  const forbiddenPublicTokens = [
    'jdSkuId',
    'jdItemId',
    'jdAffiliateUrl',
    'jdUrl',
    'u.jd.com',
    'union-click.jd.com',
    'jingfen.jd.com',
    'search.jd.com',
    'tbItemId',
    'tbUrl',
    'tbTpwd',
    'tbSyncedAt',
    's.click.taobao.com',
    'uland.taobao.com',
    'costSettings',
    'grossMargin',
    'cost',
  ]
  const sanitizerCostTokens = ['cost', 'costSettings', 'grossMargin']
  const schemaCostTokens = ['costSettings', 'grossMargin']

  const astCheckedFiles = [
    ...new Set([
      ...reachable,
      path.join(ROOT, 'src/collections/Products.ts'),
      path.join(ROOT, 'src/payload-types.ts'),
    ]),
  ]
    .filter((f) => fs.existsSync(f))
    .sort()

  for (const file of astCheckedFiles) {
    const relPath = rel(file)
    const sf = getAst(file)
    if (SERVER_SANITIZER_MODULES.has(relPath)) {
      const tokens =
        relPath === 'src/collections/Products.ts' ? schemaCostTokens : sanitizerCostTokens
      const costHit = findRuntimeForbiddenHit(file, sf, tokens)
      assert(
        !costHit,
        `服务端脱敏模块出现未预期成本敏感标识 "${costHit?.token}"：${relPath}:${costHit?.line}`,
      )
      continue
    }
    const hit = findRuntimeForbiddenHit(file, sf, forbiddenPublicTokens)
    assert(
      !hit,
      `AST 默认拒绝拦截：公开可达运行时节点出现敏感标识 "${hit?.token}"：${relPath}:${hit?.line}`,
    )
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

  const productTb = fs.readFileSync(path.join(ROOT, 'src/lib/product-tb.ts'), 'utf8')
  for (const header of [
    "'Cache-Control': 'no-store'",
    "'X-Robots-Tag': 'noindex, nofollow'",
    "'Referrer-Policy': 'no-referrer'",
  ]) {
    assert(productTb.includes(header), `product-tb 按需口令接口缺少隐私响应头 ${header}`)
  }

  const nextCfg = fs.readFileSync(path.join(ROOT, 'next.config.ts'), 'utf8')
  assert(
    nextCfg.includes("source: '/mp/v1/products/:id/tb-tpwd'") &&
      nextCfg.includes("{ key: 'Referrer-Policy', value: 'no-referrer' }"),
    'next.config.ts 缺少 /mp/v1/products/:id/tb-tpwd 防引荐与禁缓存响应头覆盖规则',
  )

  for (const mpRel of [
    'miniprogram/pages/need-result/index.js',
    'miniprogram/pages/need-result/index.wxml',
    'miniprogram/pages/owner-quote/index.js',
    'miniprogram/pages/owner-quote/index.wxml',
  ]) {
    const mpSrc = fs.readFileSync(path.join(ROOT, mpRel), 'utf8')
    for (const bannedWord of [
      '返利',
      '返现',
      '佣金',
      '分销',
      'tbItemId',
      'tbUrl',
      'tbTpwd',
      'tbSyncedAt',
    ]) {
      assert(
        !mpSrc.includes(bannedWord),
        `小程序业主侧页面 ${mpRel} 含违禁或私密字样：${bannedWord}`,
      )
    }
  }

  return `AST default-deny: seeds=${entrySeeds.length}, traced=${reachable.size} runtime modules, sanitizerTable=${SERVER_SANITIZER_MODULES.size}`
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

// Stake 4: Layer 2 运行时默认拒绝键白名单 + 金丝雀零泄露单测 + 公开页布局防溢出门禁
runStake('Stake-4', '运行时默认拒绝键白名单 + 金丝雀零泄露 + 布局与下载行为门禁', () => {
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
    'src/lib/public-projection-guard.test.ts',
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

  return `runtime default-deny + canary guard & targeted=${stakeTests.length} suites passed`
})

const totalSeconds = ((performance.now() - startedAt) / 1000).toFixed(2)
console.log(
  `=== check:stakes 完成：${4 - failures.length}/4 通过，耗时 ${totalSeconds}s（已安装依赖环境） ===`,
)
if (failures.length > 0) {
  process.exit(1)
}
