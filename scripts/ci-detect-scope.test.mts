import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import {
  classifyChangedFiles,
  classifyFilePath,
  detectCiScope,
  formatGithubOutputs,
} from './ci-detect-scope.mjs'

const SCRIPT_PATH = fileURLToPath(new URL('./ci-detect-scope.mjs', import.meta.url))
const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function writeAndCommit(repoDir: string, files: Record<string, string>, message: string): string {
  for (const [relPath, content] of Object.entries(files)) {
    const abs = path.join(repoDir, relPath)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content, 'utf8')
  }
  git(['add', '-A'], repoDir)
  git(['commit', '-m', message], repoDir)
  return git(['rev-parse', 'HEAD'], repoDir)
}

function initTempGitRepo(): string {
  const dir = makeTempDir('ci-detect-scope-repo-')
  git(['init', '-b', 'main'], dir)
  git(['config', 'user.email', 'ci-test@example.com'], dir)
  git(['config', 'user.name', 'CI Test'], dir)
  writeAndCommit(
    dir,
    {
      'README.md': '# Init\n',
      'src/app.ts': 'export const ok = true\n',
      'twin-3d/src/main.ts': 'export const scene = 1\n',
      'desktop/src/main.js': 'module.exports = {}\n',
    },
    'chore: initial commit',
  )
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('ci-detect-scope · 单路径分类（classifyFilePath）', () => {
  it('核心与 CI 关键文件一律归入 full', () => {
    const coreFiles = [
      '.github/workflows/ci-selfhosted.yml',
      '.github/workflows/ci.yml',
      'scripts/ci-detect-scope.mjs',
      'scripts/ci-detect-scope.test.mts',
      'scripts/check-stakes.mjs',
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'next.config.ts',
      'next.config.mjs',
      'payload.config.ts',
      'tsconfig.json',
      'tsconfig.build.json',
      'vitest.config.ts',
      'src/app/(frontend)/page.tsx',
      'src/payload.selfhost.config.ts',
      'src/README.md',
      'e2e/smoke.mjs',
      'public/fonts/harmonyos-sans-sc/Regular.woff2',
      'public/favicon.ico',
    ]

    for (const file of coreFiles) {
      expect(classifyFilePath(file), file).toBe('full')
    }
  })

  it('快车道白名单路径精准归类（含 public/twin-3d 豁免）', () => {
    expect(classifyFilePath('twin-3d/src/App.tsx')).toBe('twin3d')
    expect(classifyFilePath('twin-3d/public/models/bed_double.glb')).toBe('twin3d')
    expect(classifyFilePath('public/twin-3d/index.html')).toBe('twin3d')
    expect(classifyFilePath('desktop/src/main.js')).toBe('desktop')
    expect(classifyFilePath('desktop/CHANGELOG.md')).toBe('desktop')
    expect(classifyFilePath('docs/LOCAL-DEV.md')).toBe('docs')
    expect(classifyFilePath('docs/archive/README.md')).toBe('docs')
    expect(classifyFilePath('README.md')).toBe('docs')
    expect(classifyFilePath('AGENTS.md')).toBe('docs')
    expect(classifyFilePath('PROJECT-ARCHITECTURE.md')).toBe('docs')
  })

  it('未知路径、目录穿越、绝对路径与空字符串全部 fail-safe 归入 full', () => {
    for (const file of [
      'knowledge/devices.json',
      'miniprogram/app.js',
      'deploy/shadow-release.sh',
      'Dockerfile',
      'unknown/foo.txt',
      'docs/../src/app.ts',
      '/etc/passwd',
      '',
      '   ',
    ]) {
      expect(classifyFilePath(file), file).toBe('full')
    }
  })

  it('兼容 ./ 前缀与 Windows 反斜杠路径归一化', () => {
    expect(classifyFilePath('./twin-3d/src/App.tsx')).toBe('twin3d')
    expect(classifyFilePath('desktop\\src\\main.js')).toBe('desktop')
    expect(classifyFilePath('.\\src\\lib\\brand.ts')).toBe('full')
  })
})

describe('ci-detect-scope · 8 种路径组合判定（classifyChangedFiles）', () => {
  it('1) 纯 twin-3d/** → scope=twin3d', () => {
    const res = classifyChangedFiles([
      'twin-3d/src/viewer/HudOverlay.tsx',
      'twin-3d/tests/engine.test.ts',
      'twin-3d/public/models/sofa_3seat.glb',
    ])
    expect(res).toMatchObject({
      scope: 'twin3d',
      run_web_verify: false,
      run_twin3d: true,
      run_desktop: false,
      run_web_smoke: false,
      reason: 'twin3d_only',
      changed_count: 3,
    })
  })

  it('2) twin-3d/** + public/twin-3d/** → scope=twin3d（public/twin-3d 不触发全量）', () => {
    const res = classifyChangedFiles(['twin-3d/src/main.tsx', 'public/twin-3d/index.html'])
    expect(res).toMatchObject({
      scope: 'twin3d',
      run_web_verify: false,
      run_twin3d: true,
      run_desktop: false,
      run_web_smoke: false,
    })
  })

  it('3) 纯 desktop/** → scope=desktop', () => {
    const res = classifyChangedFiles([
      'desktop/src/main.js',
      'desktop/package.json',
      'desktop/package-lock.json',
      'desktop/CHANGELOG.md',
    ])
    expect(res).toMatchObject({
      scope: 'desktop',
      run_web_verify: false,
      run_twin3d: false,
      run_desktop: true,
      run_web_smoke: false,
      reason: 'desktop_only',
      changed_count: 4,
    })
  })

  it('4) 纯 docs/** 或根目录 *.md → scope=docs', () => {
    const res = classifyChangedFiles(['docs/LOCAL-DEV.md', 'README.md', 'AGENTS.md'])
    expect(res).toMatchObject({
      scope: 'docs',
      run_web_verify: false,
      run_twin3d: false,
      run_desktop: false,
      run_web_smoke: false,
      reason: 'docs_only',
      changed_count: 3,
    })
  })

  it('5) 触及 .github/workflows/** 或 scripts/ci-detect-scope.mjs → scope=full', () => {
    for (const coreFile of [
      '.github/workflows/ci-selfhosted.yml',
      'scripts/ci-detect-scope.mjs',
      'package.json',
      'pnpm-lock.yaml',
      'next.config.ts',
      'payload.config.ts',
      'tsconfig.json',
      'src/lib/brand.ts',
      'e2e/smoke.mjs',
      'public/logo.png',
    ]) {
      const res = classifyChangedFiles(['docs/LOCAL-DEV.md', coreFile])
      expect(res, coreFile).toMatchObject({
        scope: 'full',
        run_web_verify: true,
        run_twin3d: true,
        run_desktop: true,
        run_web_smoke: true,
      })
    }
  })

  it('6) 混合改动：twin-3d/** + desktop/** → 安全升级为 scope=full', () => {
    const res = classifyChangedFiles(['twin-3d/src/App.tsx', 'desktop/src/main.js'])
    expect(res).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
      reason: 'mixed_lanes:desktop+twin3d',
    })
  })

  it('7) 混合改动：twin-3d/** + docs/** 或 desktop/** + README.md → 安全升级为 scope=full', () => {
    const twinDocs = classifyChangedFiles(['twin-3d/src/App.tsx', 'docs/LOCAL-DEV.md'])
    expect(twinDocs).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
      reason: 'mixed_lanes:docs+twin3d',
    })

    const desktopDocs = classifyChangedFiles(['desktop/src/main.js', 'README.md'])
    expect(desktopDocs).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
      reason: 'mixed_lanes:desktop+docs',
    })
  })

  it('8) 空 diff / 非法输入 / 未知顶层目录 → fail-safe 回退为 scope=full', () => {
    expect(classifyChangedFiles([])).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
      reason: 'empty_diff_failsafe',
    })

    expect(classifyChangedFiles(['knowledge/devices.json'])).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
    })

    // @ts-expect-error 验证运行时防御非法输入
    expect(classifyChangedFiles(null)).toMatchObject({
      scope: 'full',
      reason: 'invalid_file_list',
    })
  })
})

describe('ci-detect-scope · 事件与 fail-safe 兜底（detectCiScope）', () => {
  it('push 到 main 一律回退 full，且不依赖 git diff', () => {
    let gitCalled = false
    const res = detectCiScope({
      eventName: 'push',
      runGit: () => {
        gitCalled = true
        return ''
      },
    })
    expect(gitCalled).toBe(false)
    expect(res).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
      reason: 'push_event',
    })
  })

  it('workflow_dispatch 一律回退 full', () => {
    const res = detectCiScope({ eventName: 'workflow_dispatch' })
    expect(res).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
      reason: 'workflow_dispatch',
    })
  })

  it('未知或缺失事件名一律回退 full', () => {
    expect(detectCiScope({ eventName: '' })).toMatchObject({
      scope: 'full',
      reason: 'missing_event_name',
    })
    expect(detectCiScope({ eventName: 'schedule' })).toMatchObject({
      scope: 'full',
      reason: 'unsupported_event:schedule',
    })
  })

  it('浅克隆无法计算 merge-base 时 fail-safe 回退 full', () => {
    const res = detectCiScope({
      eventName: 'pull_request',
      baseSha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      headSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      runGit: (args) => {
        if (args[0] === 'rev-parse' && args[1] === '--is-shallow-repository') return 'true\n'
        if (args[0] === 'merge-base') throw new Error('fatal: Not a valid object name')
        return ''
      },
    })
    expect(res).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
      reason: 'shallow_clone_no_merge_base',
    })
  })

  it('git diff 抛异常或返回空输出时 fail-safe 回退 full', () => {
    const diffError = detectCiScope({
      eventName: 'pull_request',
      baseSha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      headSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      runGit: (args) => {
        if (args[0] === 'rev-parse') return 'false\n'
        if (args[0] === 'merge-base') return '1111111111111111111111111111111111111111\n'
        if (args[0] === 'diff') throw new Error('fatal: bad revision')
        return ''
      },
    })
    expect(diffError).toMatchObject({
      scope: 'full',
      reason: 'git_diff_failed',
    })

    const emptyDiff = detectCiScope({
      eventName: 'pull_request',
      baseSha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      headSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      runGit: (args) => {
        if (args[0] === 'rev-parse') return 'false\n'
        if (args[0] === 'merge-base') return '1111111111111111111111111111111111111111\n'
        if (args[0] === 'diff') return ''
        return ''
      },
    })
    expect(emptyDiff).toMatchObject({
      scope: 'full',
      reason: 'empty_diff_failsafe',
    })
  })

  it('缺少 baseSha/baseRef 或 git 不可用时 fail-safe 回退 full', () => {
    const missingBase = detectCiScope({
      eventName: 'pull_request',
      baseSha: '',
      baseRef: '',
      runGit: () => 'false\n',
    })
    expect(missingBase).toMatchObject({
      scope: 'full',
      reason: 'missing_base_ref',
    })

    const gitBroken = detectCiScope({
      eventName: 'pull_request',
      baseRef: 'main',
      runGit: () => {
        throw new Error('git not found')
      },
    })
    expect(gitBroken).toMatchObject({
      scope: 'full',
      reason: 'git_unavailable',
    })
  })
})

describe('ci-detect-scope · 真实 Git 仓库集成与 CLI 输出校验', () => {
  it('真实多提交 PR 分支（main 并发改了 src/，PR 仅改 twin-3d/）精准命中 twin3d', () => {
    const repo = initTempGitRepo()
    git(['checkout', '-b', 'feat/twin3d-only'], repo)
    writeAndCommit(repo, { 'twin-3d/src/main.ts': 'export const scene = 2\n' }, 'feat: step 1')
    const headSha = writeAndCommit(
      repo,
      { 'twin-3d/src/new-fx.ts': 'export const fx = true\n' },
      'feat: step 2',
    )

    // 模拟 main 同时前进并修改核心 src/
    git(['checkout', 'main'], repo)
    const baseSha = writeAndCommit(
      repo,
      { 'src/app.ts': 'export const ok = "main-updated"\n' },
      'feat: concurrent main commit',
    )

    const res = detectCiScope({
      eventName: 'pull_request',
      baseSha,
      headSha,
      cwd: repo,
    })

    expect(res).toMatchObject({
      scope: 'twin3d',
      run_web_verify: false,
      run_twin3d: true,
      run_desktop: false,
      run_web_smoke: false,
      changed_count: 2,
    })
  })

  it('真实浅克隆（git clone --depth=1）自动 fail-safe 回退为 full', () => {
    const originRepo = initTempGitRepo()
    git(['checkout', '-b', 'feat/docs-only'], originRepo)
    writeAndCommit(originRepo, { 'docs/guide.md': '# step 1\n' }, 'docs: step 1')
    const headSha = writeAndCommit(originRepo, { 'docs/guide.md': '# step 2\n' }, 'docs: step 2')
    const baseSha = git(['rev-parse', 'main'], originRepo)

    const shallowDir = makeTempDir('ci-detect-scope-shallow-')
    git(
      ['clone', '--depth=1', '--branch', 'feat/docs-only', `file://${originRepo}`, shallowDir],
      os.tmpdir(),
    )

    const res = detectCiScope({
      eventName: 'pull_request',
      baseSha,
      headSha,
      cwd: shallowDir,
    })

    expect(res).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
      reason: 'shallow_clone_no_merge_base',
    })
  })

  it('防绕过：git mv src/app.ts docs/moved.md 通过 --no-renames 捕获并升级为 full', () => {
    const repo = initTempGitRepo()
    const baseSha = git(['rev-parse', 'main'], repo)
    git(['checkout', '-b', 'chore/rename-attack'], repo)
    fs.mkdirSync(path.join(repo, 'docs'), { recursive: true })
    git(['mv', 'src/app.ts', 'docs/moved.md'], repo)
    git(['commit', '-m', 'chore: move src file into docs'], repo)
    const headSha = git(['rev-parse', 'HEAD'], repo)

    const res = detectCiScope({
      eventName: 'pull_request',
      baseSha,
      headSha,
      cwd: repo,
    })

    expect(res).toMatchObject({
      scope: 'full',
      run_web_verify: true,
      run_twin3d: true,
      run_desktop: true,
      run_web_smoke: true,
    })
    expect(res.changed_files).toContain('src/app.ts')
    expect(res.changed_files).toContain('docs/moved.md')
  })

  it('真实中文/空格文档文件名通过 -z 正常解析并命中 docs', () => {
    const repo = initTempGitRepo()
    const baseSha = git(['rev-parse', 'main'], repo)
    git(['checkout', '-b', 'docs/unicode-name'], repo)
    const headSha = writeAndCommit(
      repo,
      { 'docs/中文 指南.md': '# 指南\n' },
      'docs: add unicode filename',
    )

    const res = detectCiScope({
      eventName: 'pull_request',
      baseSha,
      headSha,
      cwd: repo,
    })

    expect(res).toMatchObject({
      scope: 'docs',
      run_web_verify: false,
      run_twin3d: false,
      run_desktop: false,
      run_web_smoke: false,
      changed_files: ['docs/中文 指南.md'],
    })
  })

  it('CLI 模式正确写入 GITHUB_OUTPUT 全部键值', () => {
    const tmpDir = makeTempDir('ci-detect-scope-out-')
    const outFile = path.join(tmpDir, 'github_output.txt')
    fs.writeFileSync(outFile, '', 'utf8')

    execFileSync(
      process.execPath,
      [
        SCRIPT_PATH,
        '--event',
        'pull_request',
        '--files',
        'desktop/src/main.js,desktop/package.json',
        '--github-output',
        outFile,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    )

    const written = fs.readFileSync(outFile, 'utf8')
    expect(written).toBe(
      formatGithubOutputs(classifyChangedFiles(['desktop/src/main.js', 'desktop/package.json'])),
    )
    expect(written).toContain('scope=desktop\n')
    expect(written).toContain('run_web_verify=false\n')
    expect(written).toContain('run_twin3d=false\n')
    expect(written).toContain('run_desktop=true\n')
    expect(written).toContain('run_web_smoke=false\n')
  })

  it('模拟 GitHub Actions PR 合并提交环境变量端到端运行 CLI（修改 workflow 时自动回退 full）', () => {
    const repo = initTempGitRepo()
    git(['checkout', '-b', 'chore/ci-fastlane'], repo)
    const headSha = writeAndCommit(
      repo,
      {
        '.github/workflows/ci-selfhosted.yml': 'name: CI (self-hosted)\n',
        'scripts/ci-detect-scope.mjs': '// updated\n',
      },
      'chore(ci): update workflow',
    )
    git(['checkout', 'main'], repo)
    const baseSha = git(['rev-parse', 'main'], repo)
    git(['checkout', '--detach', baseSha], repo)
    git(['merge', '--no-ff', '-m', 'Merge pull request', headSha], repo)

    const outFile = path.join(makeTempDir('ci-detect-scope-gh-'), 'out.txt')
    fs.writeFileSync(outFile, '', 'utf8')

    execFileSync(process.execPath, [SCRIPT_PATH], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_BASE_REF: 'main',
        PR_BASE_SHA: baseSha,
        PR_HEAD_SHA: headSha,
        GITHUB_OUTPUT: outFile,
      },
    })

    const written = fs.readFileSync(outFile, 'utf8')
    expect(written).toContain('scope=full\n')
    expect(written).toContain('run_web_verify=true\n')
    expect(written).toContain('run_twin3d=true\n')
    expect(written).toContain('run_desktop=true\n')
    expect(written).toContain('run_web_smoke=true\n')
  })

  it('ci-selfhosted.yml 严守分支保护 Required Checks（verify/smoke）与 fail-safe 接线', () => {
    const workflowPath = fileURLToPath(
      new URL('../.github/workflows/ci-selfhosted.yml', import.meta.url),
    )
    const yml = fs.readFileSync(workflowPath, 'utf8')
    expect(yml).toMatch(/^name:\s*CI \(self-hosted\)$/m)
    expect(yml).toMatch(/^  verify:$/m)
    expect(yml).toMatch(/^  smoke:$/m)
    expect(yml.match(/^\s+fetch-depth:\s*0$/gm)?.length).toBe(2)
    expect(yml.match(/^\s+run:\s*node scripts\/ci-detect-scope\.mjs$/gm)?.length).toBe(2)
    expect(yml).toContain("steps.scope.outputs.run_web_verify != 'false'")
    expect(yml).toContain("steps.scope.outputs.run_twin3d != 'false'")
    expect(yml).toContain("steps.scope.outputs.run_desktop != 'false'")
    expect(yml).toContain("steps.scope.outputs.run_web_smoke != 'false'")
    expect(yml).toContain("steps.scope.outputs.scope == 'twin3d'")
    expect(yml).toContain("steps.scope.outputs.scope == 'desktop'")
    expect(yml).toContain("steps.scope.outputs.scope == 'docs'")
  })
})
