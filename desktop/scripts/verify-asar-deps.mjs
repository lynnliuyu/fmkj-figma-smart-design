// 校验打包产物 app.asar 中的 electron-updater 及其完整传递依赖。
// 历史教训（#302）：1.2.0 安装包曾漏打 fs-extra 等 14 个传递依赖，导致自动更新启动报错；
// 1.3.0 / 1.4.0 已确认包含完整 16 个包。本脚本既供 electron-builder afterPack 钩子调用，
// 也可作为独立 CLI 在打包后解包 release/**/app.asar 校验。
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)

const SCRIPTS_DIR = path.dirname(fileURLToPath(import.meta.url))
export const DEFAULT_DESKTOP_DIR = path.resolve(SCRIPTS_DIR, '..')

/**
 * electron-updater@6.8.11 运行所需的完整包闭包（16 个，已在 1.3.0 / 1.4.0 实包验证）。
 */
export const ELECTRON_UPDATER_REQUIRED_PACKAGES = Object.freeze([
  'electron-updater',
  'argparse',
  'builder-util-runtime',
  'debug',
  'fs-extra',
  'graceful-fs',
  'js-yaml',
  'jsonfile',
  'lazy-val',
  'lodash.escaperegexp',
  'lodash.isequal',
  'ms',
  'sax',
  'semver',
  'tiny-typed-emitter',
  'universalify',
])

export const CONFIRMED_RELEASE_140_BASELINE = Object.freeze({
  version: '1.4.0',
  previousBrokenVersion: '1.2.0',
  previousBrokenIncludedCount: 2,
  previousBrokenMissingCount: 14,
  requiredPackages: ELECTRON_UPDATER_REQUIRED_PACKAGES,
})

function loadAsar() {
  return require('@electron/asar')
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function packageSegmentPath(baseNodeModulesDir, pkgName) {
  return path.join(baseNodeModulesDir, ...pkgName.split('/'))
}

function resolvePackageUpwards(startDir, pkgName, boundaryDir) {
  let current = path.resolve(startDir)
  const boundary = path.resolve(boundaryDir)

  while (true) {
    const candidate = packageSegmentPath(path.join(current, 'node_modules'), pkgName)
    const pkgJsonPath = path.join(candidate, 'package.json')
    if (fs.existsSync(pkgJsonPath)) {
      return candidate
    }
    if (current === boundary) break
    const parent = path.dirname(current)
    if (parent === current || !parent.startsWith(boundary)) break
    current = parent
  }
  return null
}

/**
 * 从 node_modules 读取指定根包的完整 dependencies 传递闭包。
 */
export function collectTransitiveDependencies(nodeModulesDir, rootPackage = 'electron-updater') {
  const rootDir = path.resolve(nodeModulesDir)
  const visited = new Map()
  const queue = [{ name: rootPackage, fromDir: path.dirname(rootDir) }]

  while (queue.length > 0) {
    const { name, fromDir } = queue.shift()
    const pkgDir = resolvePackageUpwards(fromDir, name, path.dirname(rootDir))
    if (!pkgDir) {
      throw new Error(
        `Unable to resolve dependency "${name}" starting from ${fromDir} inside ${rootDir}`,
      )
    }

    const pkgJson = readJson(path.join(pkgDir, 'package.json'))
    if (visited.has(name)) continue
    visited.set(name, pkgJson.version || 'unknown')

    for (const depName of Object.keys(pkgJson.dependencies || {})) {
      if (!visited.has(depName)) {
        queue.push({ name: depName, fromDir: pkgDir })
      }
    }
  }

  return Array.from(visited.keys()).sort()
}

/**
 * 汇总必需校验的包列表：始终包含基线 16 个包，并合并当前 node_modules 的实时依赖闭包。
 */
export function buildExpectedPackageList({
  desktopDir = DEFAULT_DESKTOP_DIR,
  requiredPackages,
} = {}) {
  if (Array.isArray(requiredPackages)) {
    return Array.from(new Set(requiredPackages))
  }

  const combined = new Set(ELECTRON_UPDATER_REQUIRED_PACKAGES)
  const nmDir = path.join(desktopDir, 'node_modules')
  if (fs.existsSync(path.join(nmDir, 'electron-updater', 'package.json'))) {
    for (const dep of collectTransitiveDependencies(nmDir, 'electron-updater')) {
      combined.add(dep)
    }
  }
  return Array.from(combined).sort()
}

function isValidUnpackedPackageDir(pkgDir, expectedName) {
  const pkgJsonPath = path.join(pkgDir, 'package.json')
  if (!fs.existsSync(pkgJsonPath)) return false

  let pkgJson
  try {
    pkgJson = readJson(pkgJsonPath)
  } catch {
    return false
  }
  if (pkgJson?.name !== expectedName) return false

  if (typeof pkgJson.main === 'string' && pkgJson.main.trim()) {
    const mainRel = pkgJson.main.trim()
    const candidates = [
      path.resolve(pkgDir, mainRel),
      path.resolve(pkgDir, `${mainRel}.js`),
      path.resolve(pkgDir, `${mainRel}.cjs`),
      path.resolve(pkgDir, mainRel, 'index.js'),
    ]
    if (candidates.some((p) => fs.existsSync(p) && fs.statSync(p).isFile())) {
      return true
    }
  }

  return fs.readdirSync(pkgDir).some((entry) => /\.(cjs|mjs|js|json|node)$/i.test(entry) && entry !== 'package.json')
}

function findPackageInUnpackedRoot(unpackedRoot, pkgName) {
  const hoisted = packageSegmentPath(path.join(unpackedRoot, 'node_modules'), pkgName)
  if (isValidUnpackedPackageDir(hoisted, pkgName)) return hoisted

  // 回退扫描嵌套 node_modules（限 unpackedRoot 内，避免越界读宿主机）
  const stack = [path.join(unpackedRoot, 'node_modules')]
  while (stack.length > 0) {
    const nmDir = stack.pop()
    if (!fs.existsSync(nmDir)) continue
    const direct = packageSegmentPath(nmDir, pkgName)
    if (isValidUnpackedPackageDir(direct, pkgName)) return direct

    for (const entry of fs.readdirSync(nmDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith('@')) {
        const scopeDir = path.join(nmDir, entry.name)
        for (const scoped of fs.readdirSync(scopeDir, { withFileTypes: true })) {
          if (scoped.isDirectory()) {
            const nestedNm = path.join(scopeDir, scoped.name, 'node_modules')
            if (fs.existsSync(nestedNm)) stack.push(nestedNm)
          }
        }
      } else {
        const nestedNm = path.join(nmDir, entry.name, 'node_modules')
        if (fs.existsSync(nestedNm)) stack.push(nestedNm)
      }
    }
  }
  return null
}

/**
 * 校验已解包目录的 node_modules 中是否包含全部必需依赖。
 */
export function verifyUnpackedDir(unpackedRoot, expectedPackages, sourceLabel = unpackedRoot) {
  const present = []
  const missing = []

  for (const pkgName of expectedPackages) {
    if (findPackageInUnpackedRoot(unpackedRoot, pkgName)) {
      present.push(pkgName)
    } else {
      missing.push(pkgName)
    }
  }

  if (missing.length > 0) {
    const err = new Error(
      `app.asar 缺少 electron-updater 必需依赖 (${missing.length}/${expectedPackages.length}) [${sourceLabel}]: ${missing.join(', ')}`,
    )
    err.missingPackages = missing
    err.presentPackages = present
    err.sourceLabel = sourceLabel
    throw err
  }

  return {
    sourceLabel,
    expectedPackages,
    presentPackages: present,
    verifiedCount: present.length,
  }
}

/**
 * 解包 app.asar 到临时目录并验证全部 electron-updater 传递依赖。
 */
export function verifyAsarArchive(
  asarPath,
  { desktopDir = DEFAULT_DESKTOP_DIR, requiredPackages } = {},
) {
  const resolvedAsar = path.resolve(asarPath)
  if (!fs.existsSync(resolvedAsar)) {
    throw new Error(`未找到 app.asar 打包产物：${resolvedAsar}`)
  }

  const expectedPackages = buildExpectedPackageList({ desktopDir, requiredPackages })
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eevee-asar-verify-'))
  const asar = loadAsar()

  try {
    try {
      asar.uncache(resolvedAsar)
    } catch {
      // ignore if not cached
    }
    asar.extractAll(resolvedAsar, tempDir)
    const result = verifyUnpackedDir(tempDir, expectedPackages, resolvedAsar)
    return {
      ...result,
      asarPath: resolvedAsar,
    }
  } finally {
    try {
      asar.uncache(resolvedAsar)
    } catch {
      // ignore
    }
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

/**
 * 在 afterPack 的 appOutDir 或 release 输出目录中收集全部 app.asar 路径。
 */
export function findAsarFiles(targetPath) {
  const resolved = path.resolve(targetPath)
  if (!fs.existsSync(resolved)) return []

  const stat = fs.statSync(resolved)
  if (stat.isFile()) {
    return resolved.endsWith('.asar') ? [resolved] : []
  }

  const found = []
  const stack = [resolved]
  while (stack.length > 0) {
    const current = stack.pop()
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(fullPath)
      } else if (entry.isFile() && entry.name === 'app.asar') {
        found.push(fullPath)
      }
    }
  }

  return found.sort()
}

/**
 * electron-builder afterPack 上下文校验入口。
 */
export function verifyAfterPackContext(context, options = {}) {
  const appOutDir = context?.appOutDir
  if (!appOutDir) {
    throw new Error('afterPack 缺少 appOutDir，无法校验 app.asar 依赖完整性')
  }

  const isAsarDisabled = context?.packager?.config?.asar === false
  if (isAsarDisabled) {
    throw new Error('electron-builder 配置了 asar: false，不符合桌面包校验预期')
  }

  const asarFiles = findAsarFiles(appOutDir)
  if (asarFiles.length === 0) {
    throw new Error(`afterPack 未在 ${appOutDir} 中找到 app.asar 产物`)
  }

  return asarFiles.map((asarPath) => verifyAsarArchive(asarPath, options))
}

/**
 * 校验一个或多个输出目录/app.asar 文件。
 */
export function verifyBuildTargets(targets, options = {}) {
  const inputTargets = targets && targets.length > 0 ? targets : [path.join(DEFAULT_DESKTOP_DIR, 'release')]
  const asarFiles = Array.from(new Set(inputTargets.flatMap((target) => findAsarFiles(target))))

  if (asarFiles.length === 0) {
    throw new Error(
      `未在目标路径中找到任何 app.asar 产物：${inputTargets.map((t) => path.resolve(t)).join(', ')}`,
    )
  }

  return asarFiles.map((asarPath) => verifyAsarArchive(asarPath, options))
}

function runCli() {
  const args = process.argv.slice(2)
  const results = verifyBuildTargets(args)
  for (const res of results) {
    console.log(
      `[verify-asar-deps] PASS ${res.asarPath} (${res.verifiedCount}/${res.expectedPackages.length}: ${res.presentPackages.join(', ')})`,
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    runCli()
  } catch (err) {
    console.error(`[verify-asar-deps] FAIL ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
}
