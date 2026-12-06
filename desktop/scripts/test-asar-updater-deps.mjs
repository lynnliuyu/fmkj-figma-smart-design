// electron-updater 传递依赖与 app.asar 解包校验测试（#302）。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  buildExpectedPackageList,
  collectTransitiveDependencies,
  CONFIRMED_RELEASE_140_BASELINE,
  DEFAULT_DESKTOP_DIR,
  ELECTRON_UPDATER_REQUIRED_PACKAGES,
  verifyAfterPackContext,
  verifyAsarArchive,
  verifyBuildTargets,
} from './verify-asar-deps.mjs'

const require = createRequire(import.meta.url)
const asar = require('@electron/asar')

function stageSyntheticApp(destRoot, includedPackages) {
  fs.mkdirSync(path.join(destRoot, 'src'), { recursive: true })
  fs.writeFileSync(
    path.join(destRoot, 'package.json'),
    JSON.stringify({ name: 'fanmeng-space-desktop', version: '1.5.0', main: 'src/main.js' }),
  )
  fs.writeFileSync(path.join(destRoot, 'src', 'main.js'), '// stub\n')

  const srcNm = path.join(DEFAULT_DESKTOP_DIR, 'node_modules')
  for (const pkgName of includedPackages) {
    const srcPkgDir = path.join(srcNm, ...pkgName.split('/'))
    const dstPkgDir = path.join(destRoot, 'node_modules', ...pkgName.split('/'))
    fs.cpSync(srcPkgDir, dstPkgDir, { recursive: true, dereference: true })
  }
}

test('1.4.0 基线断言：electron-updater 传递依赖完整闭合为 16 个包', () => {
  const desktopNm = path.join(DEFAULT_DESKTOP_DIR, 'node_modules')
  const liveClosure = collectTransitiveDependencies(desktopNm, 'electron-updater')
  const expected = buildExpectedPackageList({ desktopDir: DEFAULT_DESKTOP_DIR })

  assert.equal(CONFIRMED_RELEASE_140_BASELINE.version, '1.4.0')
  assert.equal(CONFIRMED_RELEASE_140_BASELINE.requiredPackages.length, 16)
  assert.deepEqual(
    [...ELECTRON_UPDATER_REQUIRED_PACKAGES].sort(),
    CONFIRMED_RELEASE_140_BASELINE.requiredPackages.slice().sort(),
  )
  for (const critical of ['electron-updater', 'fs-extra', 'js-yaml', 'builder-util-runtime', 'lazy-val']) {
    assert.ok(liveClosure.includes(critical), `缺少核心依赖 ${critical}`)
    assert.ok(expected.includes(critical), `期望列表缺少 ${critical}`)
  }
  assert.equal(liveClosure.length, 16)
  assert.deepEqual(liveClosure, [...ELECTRON_UPDATER_REQUIRED_PACKAGES].sort())
})

test('解包 app.asar 校验：完整 16 个包通过；删 1 个包失败并报包名；恢复后通过', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eevee-asar-test-'))
  try {
    const stageFull = path.join(tmpDir, 'stage-full')
    const asarFull = path.join(tmpDir, 'full-app.asar')
    stageSyntheticApp(stageFull, ELECTRON_UPDATER_REQUIRED_PACKAGES)
    await asar.createPackage(stageFull, asarFull)

    const passRes = verifyAsarArchive(asarFull, { desktopDir: DEFAULT_DESKTOP_DIR })
    assert.equal(passRes.verifiedCount, 16)

    // 反向对照 1：移除 fs-extra，构建校验必须失败并明确打印 fs-extra
    const stageMissingOne = path.join(tmpDir, 'stage-missing-one')
    const asarMissingOne = path.join(tmpDir, 'missing-one-app.asar')
    stageSyntheticApp(
      stageMissingOne,
      ELECTRON_UPDATER_REQUIRED_PACKAGES.filter((p) => p !== 'fs-extra'),
    )
    await asar.createPackage(stageMissingOne, asarMissingOne)

    assert.throws(
      () => verifyAsarArchive(asarMissingOne, { desktopDir: DEFAULT_DESKTOP_DIR }),
      (err) => {
        assert.match(err.message, /fs-extra/)
        assert.deepEqual(err.missingPackages, ['fs-extra'])
        return true
      },
    )

    // 恢复 fs-extra 重新打包后应通过
    fs.cpSync(
      path.join(DEFAULT_DESKTOP_DIR, 'node_modules', 'fs-extra'),
      path.join(stageMissingOne, 'node_modules', 'fs-extra'),
      { recursive: true, dereference: true },
    )
    await asar.createPackage(stageMissingOne, asarMissingOne)
    const restoredRes = verifyAsarArchive(asarMissingOne, { desktopDir: DEFAULT_DESKTOP_DIR })
    assert.equal(restoredRes.verifiedCount, 16)

    // 反向对照 2：模拟 1.2.0 仅含 2 个包（漏 14 个），必须全部报出缺失
    const stage120 = path.join(tmpDir, 'stage-120')
    const asar120 = path.join(tmpDir, 'v120-app.asar')
    stageSyntheticApp(stage120, ['electron-updater', 'semver'])
    await asar.createPackage(stage120, asar120)

    assert.throws(
      () => verifyAsarArchive(asar120, { desktopDir: DEFAULT_DESKTOP_DIR }),
      (err) => {
        assert.equal(err.missingPackages.length, 14)
        for (const dep of ['fs-extra', 'js-yaml', 'builder-util-runtime', 'lazy-val']) {
          assert.ok(err.missingPackages.includes(dep), `漏报缺失包 ${dep}`)
          assert.match(err.message, new RegExp(dep))
        }
        return true
      },
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('afterPack 与 release 目录扫描：同时兼容 macOS (.app/Contents/Resources) 与 Windows (resources)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eevee-asar-layout-'))
  try {
    const stageFull = path.join(tmpDir, 'stage-full')
    stageSyntheticApp(stageFull, ELECTRON_UPDATER_REQUIRED_PACKAGES)

    // macOS 布局
    const macAppOut = path.join(tmpDir, 'release', 'mac-arm64')
    const macAsar = path.join(macAppOut, 'Eevee.app', 'Contents', 'Resources', 'app.asar')
    fs.mkdirSync(path.dirname(macAsar), { recursive: true })
    await asar.createPackage(stageFull, macAsar)

    const macPackRes = verifyAfterPackContext(
      { appOutDir: macAppOut, packager: { config: { asar: true } } },
      { desktopDir: DEFAULT_DESKTOP_DIR },
    )
    assert.equal(macPackRes.length, 1)
    assert.equal(macPackRes[0].verifiedCount, 16)

    // Windows 布局（刻意缺 js-yaml，验证 afterPack 会直接拦下）
    const stageNoYaml = path.join(tmpDir, 'stage-no-yaml')
    stageSyntheticApp(
      stageNoYaml,
      ELECTRON_UPDATER_REQUIRED_PACKAGES.filter((p) => p !== 'js-yaml'),
    )
    const winAppOut = path.join(tmpDir, 'win-broken')
    const winAsar = path.join(winAppOut, 'resources', 'app.asar')
    fs.mkdirSync(path.dirname(winAsar), { recursive: true })
    await asar.createPackage(stageNoYaml, winAsar)

    assert.throws(
      () => verifyAfterPackContext({ appOutDir: winAppOut, packager: { config: { asar: true } } }),
      (err) => {
        assert.match(err.message, /js-yaml/)
        return true
      },
    )

    // release 目录批量扫描（此时 release 下仅 macAsar 完整）
    const releaseRes = verifyBuildTargets([path.join(tmpDir, 'release')], {
      desktopDir: DEFAULT_DESKTOP_DIR,
    })
    assert.equal(releaseRes.length, 1)
    assert.equal(releaseRes[0].asarPath, macAsar)

    // CLI 入口端到端验证：完整 app.asar 返回 0 且打印 PASS；缺包返回非零退出码并打印缺哪些包
    const cliScript = path.join(DEFAULT_DESKTOP_DIR, 'scripts', 'verify-asar-deps.mjs')
    const cliOk = execFileSync(process.execPath, [cliScript, macAsar], { encoding: 'utf8' })
    assert.match(cliOk, /PASS .*app\.asar \(16\/16:/)

    assert.throws(
      () => execFileSync(process.execPath, [cliScript, winAsar], { encoding: 'utf8', stdio: 'pipe' }),
      (err) => {
        assert.notEqual(err.status, 0)
        const combined = `${err.stdout || ''}\n${err.stderr || ''}`
        assert.match(combined, /FAIL/)
        assert.match(combined, /js-yaml/)
        return true
      },
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
