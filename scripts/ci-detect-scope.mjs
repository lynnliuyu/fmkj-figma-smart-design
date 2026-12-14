#!/usr/bin/env node
/**
 * CI 变更路径分流检测脚本（Issue #612）。
 *
 * 零外部依赖（纯 Node 内置模块），供 `.github/workflows/ci-selfhosted.yml` 在
 * `verify` 与 `smoke` job 中复用，在严守分支保护 Required Checks 与 100% fail-safe
 * 兜底的前提下，将纯 `twin-3d/`、`desktop/`、`docs/` 变更的 PR CI 压至 ~2 分钟。
 *
 * 输出键（stdout + 可选 GITHUB_OUTPUT）：
 *   scope          = full | twin3d | desktop | docs
 *   run_web_verify = true | false
 *   run_twin3d     = true | false
 *   run_desktop    = true | false
 *   run_web_smoke  = true | false
 *   reason         = 单行判定原因（便于 CI 日志审计）
 *   changed_count  = 变更文件数
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const VALID_SCOPES = new Set(['full', 'twin3d', 'desktop', 'docs'])
const HEX_SHA_RE = /^[0-9a-f]{7,64}$/i

const CORE_EXACT_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'vitest.config.ts',
  'eslint.config.mjs',
  'oxfmt.config.ts',
  'postcss.config.mjs',
  'figma-image-loader.ts',
  'Dockerfile',
  'docker-compose.yml',
  '.mise.toml',
])

const CORE_PATTERNS = [
  /^\.github\//,
  /^scripts\//,
  /^next\.config\./,
  /^payload\.config\./,
  /^tsconfig/i,
  /^src\//,
  /^e2e\//,
]

/**
 * 将单个仓库相对路径归入对应快车道桶或 full（默认 fail-safe 回退为 full）。
 * @param {string} rawPath
 * @returns {'full' | 'twin3d' | 'desktop' | 'docs'}
 */
export function classifyFilePath(rawPath) {
  if (typeof rawPath !== 'string') return 'full'
  const normalized = rawPath.trim().replace(/\\/g, '/').replace(/^\.\//, '')
  if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) {
    return 'full'
  }

  if (CORE_EXACT_FILES.has(normalized) || CORE_PATTERNS.some((re) => re.test(normalized))) {
    return 'full'
  }

  if (normalized.startsWith('public/')) {
    return normalized.startsWith('public/twin-3d/') ? 'twin3d' : 'full'
  }

  if (normalized.startsWith('twin-3d/')) {
    return 'twin3d'
  }

  if (normalized.startsWith('desktop/')) {
    return 'desktop'
  }

  if (normalized.startsWith('docs/') || /^[^/]+\.md$/i.test(normalized)) {
    return 'docs'
  }

  // 未列入快车道白名单的任意文件（如 knowledge/**、miniprogram/**、deploy/**、新顶层配置）一律 fail-safe 走 full
  return 'full'
}

/**
 * 构造标准化的 scope + 布尔标记结果对象。
 * @param {'full' | 'twin3d' | 'desktop' | 'docs'} scope
 * @param {{ reason?: string, changedCount?: number, changedFiles?: string[] }} [meta]
 */
export function buildScopeResult(scope, meta = {}) {
  const normalizedScope = VALID_SCOPES.has(scope) ? scope : 'full'
  const isFull = normalizedScope === 'full'
  const changedFiles = Array.isArray(meta.changedFiles) ? meta.changedFiles : []
  const changedCount =
    typeof meta.changedCount === 'number' ? meta.changedCount : changedFiles.length

  return {
    scope: normalizedScope,
    run_web_verify: isFull,
    run_twin3d: isFull || normalizedScope === 'twin3d',
    run_desktop: isFull || normalizedScope === 'desktop',
    run_web_smoke: isFull,
    reason: sanitizeSingleLine(
      meta.reason ?? (isFull ? 'failsafe_full' : `${normalizedScope}_only`),
    ),
    changed_count: changedCount,
    changed_files: changedFiles,
  }
}

/**
 * 根据变更文件列表判定最终 CI 分流 scope。
 * - 空列表 / 非法输入 → fail-safe full
 * - 任一核心/未知文件 → full
 * - 跨快车道混合改动（如 twin-3d + desktop、twin-3d + docs） → full
 * - 纯单一快车道 → twin3d / desktop / docs
 * @param {string[]} files
 */
export function classifyChangedFiles(files) {
  if (!Array.isArray(files)) {
    return buildScopeResult('full', { reason: 'invalid_file_list' })
  }

  const cleaned = files
    .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
    .filter(Boolean)

  if (cleaned.length === 0) {
    return buildScopeResult('full', {
      reason: 'empty_diff_failsafe',
      changedCount: 0,
      changedFiles: [],
    })
  }

  const buckets = new Set()
  for (const file of cleaned) {
    buckets.add(classifyFilePath(file))
  }

  if (buckets.has('full')) {
    return buildScopeResult('full', {
      reason: 'core_or_unclassified_files_changed',
      changedCount: cleaned.length,
      changedFiles: cleaned,
    })
  }

  if (buckets.size === 1) {
    const [only] = buckets
    return buildScopeResult(only, {
      reason: `${only}_only`,
      changedCount: cleaned.length,
      changedFiles: cleaned,
    })
  }

  return buildScopeResult('full', {
    reason: `mixed_lanes:${[...buckets].sort().join('+')}`,
    changedCount: cleaned.length,
    changedFiles: cleaned,
  })
}

function sanitizeSingleLine(value) {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
}

function defaultRunGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  })
}

function resolveBaseTarget({ baseSha, baseRef, cwd, runGit }) {
  if (baseSha) {
    return baseSha
  }
  if (!baseRef) {
    return ''
  }

  for (const candidate of [`origin/${baseRef}`, baseRef]) {
    try {
      const resolved = runGit(
        ['rev-parse', '--verify', '--quiet', `${candidate}^{commit}`],
        cwd,
      ).trim()
      if (resolved) return resolved
    } catch {
      // 尝试下一个候选引用
    }
  }
  return ''
}

function parseGitDiffOutput(diffRaw) {
  if (typeof diffRaw !== 'string' || !diffRaw) return []
  const entries = diffRaw.includes('\0') ? diffRaw.split('\0') : diffRaw.split(/\r?\n/)
  return entries.map((entry) => entry.trim()).filter(Boolean)
}

/**
 * 综合事件类型、Git merge-base / diff 与路径规则计算 CI scope。
 * 任何非 pull_request 事件、浅克隆无法计算 merge-base 或 git diff 异常均 100% fail-safe 回退为 full。
 *
 * @param {object} [options]
 * @param {string} [options.eventName]
 * @param {string} [options.baseRef]
 * @param {string} [options.baseSha]
 * @param {string} [options.headSha]
 * @param {string} [options.cwd]
 * @param {string[]} [options.changedFiles]
 * @param {(args: string[], cwd: string) => string} [options.runGit]
 */
export function detectCiScope(options = {}) {
  const eventName = (options.eventName ?? process.env.GITHUB_EVENT_NAME ?? '').trim()

  if (eventName === 'push') {
    return buildScopeResult('full', { reason: 'push_event' })
  }
  if (eventName === 'workflow_dispatch') {
    return buildScopeResult('full', { reason: 'workflow_dispatch' })
  }
  if (eventName !== 'pull_request') {
    return buildScopeResult('full', {
      reason: eventName ? `unsupported_event:${eventName}` : 'missing_event_name',
    })
  }

  if (Array.isArray(options.changedFiles)) {
    return classifyChangedFiles(options.changedFiles)
  }

  const cwd = options.cwd ?? process.cwd()
  const runGit = options.runGit ?? defaultRunGit
  const baseSha = (
    options.baseSha ??
    process.env.PR_BASE_SHA ??
    process.env.GITHUB_BASE_SHA ??
    ''
  ).trim()
  const headSha = (
    options.headSha ??
    process.env.PR_HEAD_SHA ??
    process.env.GITHUB_HEAD_SHA ??
    ''
  ).trim()
  const baseRef = (options.baseRef ?? process.env.GITHUB_BASE_REF ?? '').trim()

  let isShallow = false
  try {
    isShallow = runGit(['rev-parse', '--is-shallow-repository'], cwd).trim() === 'true'
  } catch {
    return buildScopeResult('full', { reason: 'git_unavailable' })
  }

  const baseTarget = resolveBaseTarget({ baseSha, baseRef, cwd, runGit })
  if (!baseTarget) {
    return buildScopeResult('full', {
      reason: isShallow ? 'shallow_clone_missing_base' : 'missing_base_ref',
    })
  }

  const headTarget = headSha || 'HEAD'

  let mergeBase = ''
  try {
    mergeBase = runGit(['merge-base', baseTarget, headTarget], cwd).trim()
  } catch {
    return buildScopeResult('full', {
      reason: isShallow ? 'shallow_clone_no_merge_base' : 'merge_base_unavailable',
    })
  }

  if (!HEX_SHA_RE.test(mergeBase)) {
    return buildScopeResult('full', {
      reason: isShallow ? 'shallow_clone_invalid_merge_base' : 'invalid_merge_base',
    })
  }

  let diffRaw = ''
  try {
    // --no-renames 确保重命名（如 git mv src/a.ts docs/a.md）同时暴露原路径与新路径，杜绝绕过
    diffRaw = runGit(['diff', '--name-only', '--no-renames', '-z', mergeBase, headTarget], cwd)
  } catch {
    return buildScopeResult('full', { reason: 'git_diff_failed' })
  }

  const files = parseGitDiffOutput(diffRaw)
  return classifyChangedFiles(files)
}

/**
 * 格式化为 GitHub Actions `$GITHUB_OUTPUT` 键值对块。
 * @param {ReturnType<typeof buildScopeResult>} result
 */
export function formatGithubOutputs(result) {
  const lines = [
    `scope=${sanitizeSingleLine(result.scope)}`,
    `run_web_verify=${result.run_web_verify ? 'true' : 'false'}`,
    `run_twin3d=${result.run_twin3d ? 'true' : 'false'}`,
    `run_desktop=${result.run_desktop ? 'true' : 'false'}`,
    `run_web_smoke=${result.run_web_smoke ? 'true' : 'false'}`,
    `reason=${sanitizeSingleLine(result.reason)}`,
    `changed_count=${Number.isFinite(result.changed_count) ? result.changed_count : 0}`,
  ]
  return `${lines.join('\n')}\n`
}

function parseCliArgs(argv) {
  const opts = {
    json: false,
    githubOutput: process.env.GITHUB_OUTPUT ?? '',
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') {
      opts.json = true
    } else if (arg === '--event' && argv[i + 1]) {
      opts.eventName = argv[++i]
    } else if (arg === '--base-ref' && argv[i + 1]) {
      opts.baseRef = argv[++i]
    } else if (arg === '--base-sha' && argv[i + 1]) {
      opts.baseSha = argv[++i]
    } else if (arg === '--head-sha' && argv[i + 1]) {
      opts.headSha = argv[++i]
    } else if (arg === '--cwd' && argv[i + 1]) {
      opts.cwd = path.resolve(argv[++i])
    } else if (arg === '--github-output' && argv[i + 1]) {
      opts.githubOutput = argv[++i]
    } else if (arg === '--files' && argv[i + 1]) {
      opts.changedFiles = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }
  }

  return opts
}

function main() {
  const cli = parseCliArgs(process.argv.slice(2))
  const result = detectCiScope(cli)

  if (cli.githubOutput) {
    fs.appendFileSync(cli.githubOutput, formatGithubOutputs(result), 'utf8')
  }

  if (cli.json) {
    console.log(JSON.stringify(result, null, 2))
    return
  }

  console.log(
    `[ci-detect-scope] scope=${result.scope} reason=${result.reason} changed=${result.changed_count}`,
  )
  console.log(`  run_web_verify=${result.run_web_verify}`)
  console.log(`  run_twin3d=${result.run_twin3d}`)
  console.log(`  run_desktop=${result.run_desktop}`)
  console.log(`  run_web_smoke=${result.run_web_smoke}`)
  if (result.changed_files.length > 0) {
    const preview = result.changed_files.slice(0, 20)
    console.log(`  changed_files (${preview.length}/${result.changed_files.length}):`)
    for (const file of preview) {
      console.log(`    - ${file}`)
    }
    if (result.changed_files.length > preview.length) {
      console.log(`    ... (+${result.changed_files.length - preview.length} more)`)
    }
  }
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectEntry) {
  main()
}
