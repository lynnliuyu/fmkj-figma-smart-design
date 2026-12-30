// 桌面端自检：语法检查 + 纯函数测试 + 打包配置一致性。不需要启动 Electron，也不需要安装依赖。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
let failures = 0

function check(name, fn) {
  try {
    fn()
    console.log(`✓ ${name}`)
  } catch (error) {
    failures += 1
    console.error(`✗ ${name}\n  ${String(error.message).split('\n').join('\n  ')}`)
  }
}

// 1. 语法检查
const scripts = []
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) walk(full)
    else if (/\.(c?js|mjs)$/.test(entry)) scripts.push(full)
  }
}
walk(path.join(root, 'src'))
walk(path.join(root, 'scripts'))
for (const file of scripts) {
  check(`语法 ${path.relative(root, file)}`, () => execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }))
}

// 2. 纯函数
const urls = require('../src/lib/urls.js')

check('normalizeServerUrl', () => {
  assert.equal(urls.normalizeServerUrl('fmkj.top'), 'https://fmkj.top')
  assert.equal(urls.normalizeServerUrl(' https://fmkj.top/projects?a=1 '), 'https://fmkj.top')
  assert.equal(urls.normalizeServerUrl('http://192.168.1.10:3000/'), 'http://192.168.1.10:3000')
  assert.equal(urls.normalizeServerUrl('javascript:alert(1)'), null)
  assert.equal(urls.normalizeServerUrl('file:///etc/passwd'), null)
  assert.equal(urls.normalizeServerUrl('https://user:pass@fmkj.top'), null)
  assert.equal(urls.normalizeServerUrl(''), null)
})

check('isSameOrigin', () => {
  assert.ok(urls.isSameOrigin('https://fmkj.top/projects', 'https://fmkj.top'))
  assert.ok(urls.isSameOrigin('blob:https://fmkj.top/123', 'https://fmkj.top'))
  assert.ok(!urls.isSameOrigin('https://fmkj.top.evil.com/', 'https://fmkj.top'))
  assert.ok(!urls.isSameOrigin('http://fmkj.top/', 'https://fmkj.top'))
  assert.ok(!urls.isSameOrigin('about:blank', 'https://fmkj.top'))
  assert.ok(!urls.isSameOrigin('file:///tmp/x.html', 'https://fmkj.top'))
})

check('isSafeExternalUrl', () => {
  assert.ok(urls.isSafeExternalUrl('https://unsplash.com'))
  assert.ok(urls.isSafeExternalUrl('mailto:hi@example.com'))
  assert.ok(!urls.isSafeExternalUrl('file:///C:/Windows/system32/calc.exe'))
  assert.ok(!urls.isSafeExternalUrl('smb://share/x'))
  assert.ok(!urls.isSafeExternalUrl('javascript:alert(1)'))
})

check('deepLinkToUrl / findDeepLinkArg / urlToDeepLink / sanitizeCopyableLink / shouldRememberVisitPath', () => {
  const server = 'https://fmkj.top'
  assert.equal(urls.deepLinkToUrl('fanmeng://open/projects/42', 'fanmeng', server), 'https://fmkj.top/projects/42')
  assert.equal(urls.deepLinkToUrl('FANMENG://open/projects/42', 'fanmeng', server), 'https://fmkj.top/projects/42')
  assert.equal(
    urls.deepLinkToUrl('FanMeng://projects/42?tab=quote&secret=drop#frag', 'fanmeng', server),
    'https://fmkj.top/projects/42?tab=quote',
  )
  // 非桌面路由白名单一律拒绝
  assert.equal(urls.deepLinkToUrl('fanmeng://open//evil.com/x', 'fanmeng', server), null)
  assert.equal(urls.deepLinkToUrl('fanmeng://open/../../etc', 'fanmeng', server), null)
  assert.equal(urls.deepLinkToUrl('fanmeng://open/admin/users', 'fanmeng', server), null)
  assert.equal(urls.deepLinkToUrl('fanmeng://open/api/projects', 'fanmeng', server), null)
  assert.equal(urls.deepLinkToUrl('https://evil.com/projects', 'fanmeng', server), null)
  assert.equal(urls.deepLinkToUrl('not a url', 'fanmeng', server), null)

  assert.equal(urls.findDeepLinkArg(['--foo', 'FANMENG://open/projects/1'], 'fanmeng'), 'FANMENG://open/projects/1')
  assert.equal(urls.findDeepLinkArg(['--foo', 'https://fmkj.top'], 'fanmeng'), null)

  // 复制深链：仅保留白名单路由与白名单参数，剥离 fragment 与敏感参数，非白名单回退 /projects
  assert.equal(
    urls.urlToDeepLink('https://fmkj.top/projects/42?tab=quote&token=leak#sec', 'fanmeng', server),
    'fanmeng://open/projects/42?tab=quote',
  )
  assert.equal(urls.urlToDeepLink('https://fmkj.top/admin/users?a=1', 'fanmeng', server), 'fanmeng://open/projects')
  assert.equal(urls.urlToDeepLink('https://evil.com/projects', 'fanmeng', server), 'fanmeng://open/projects')

  // 复制分享链接：允许 /share/:token（去参数去 fragment）与白名单业务路由，拒绝敏感路径
  assert.equal(
    urls.sanitizeCopyableLink('https://fmkj.top/share/tok_abc12345?pw=1#x', server),
    'https://fmkj.top/share/tok_abc12345',
  )
  assert.equal(
    urls.sanitizeCopyableLink('https://fmkj.top/projects/42?tab=quote&secret=1#h', server),
    'https://fmkj.top/projects/42?tab=quote',
  )
  // 打印页展示参数完整保留（r3 回归防护）：报价/方案/图纸/交底/合同/布线/验收/采购/勘测/售后
  assert.equal(
    urls.sanitizeCopyableLink(
      'https://fmkj.top/print/quotes/q1?layout=standard&style=classic&markers=product&plans=0&auto=pdf&token=leak#frag',
      server,
    ),
    'https://fmkj.top/print/quotes/q1?layout=standard&style=classic&markers=product&plans=0',
  )
  assert.equal(
    urls.urlToDeepLink(
      'https://fmkj.top/print/quotes/q1?layout=standard&style=classic&markers=product&plans=0&token=leak',
      'fanmeng',
      server,
    ),
    'fanmeng://open/print/quotes/q1?layout=standard&style=classic&markers=product&plans=0',
  )
  assert.equal(
    urls.sanitizeCopyableLink(
      'https://fmkj.top/print/projects/p1/proposal?template=qixu&markers=product&scope=no-lights&quoteId=q1&token=leak',
      server,
    ),
    'https://fmkj.top/print/projects/p1/proposal?template=qixu&markers=product&scope=no-lights&quoteId=q1',
  )
  assert.equal(
    urls.sanitizeCopyableLink(
      'https://fmkj.top/print/projects/p1/plans?style=classic&layout=a4&scope=all&quoteId=q1&secret=1',
      server,
    ),
    'https://fmkj.top/print/projects/p1/plans?style=classic&layout=a4&scope=all&quoteId=q1',
  )
  assert.equal(
    urls.sanitizeCopyableLink(
      'https://fmkj.top/print/projects/p1/checklist?style=classic&layout=compact&scope=all&quoteId=q1',
      server,
    ),
    'https://fmkj.top/print/projects/p1/checklist?style=classic&layout=compact&scope=all&quoteId=q1',
  )
  assert.equal(
    urls.sanitizeCopyableLink('https://fmkj.top/print/contracts/c1?style=classic&layout=standard&extra=1', server),
    'https://fmkj.top/print/contracts/c1?style=classic&layout=standard',
  )
  assert.equal(
    urls.sanitizeCopyableLink('https://fmkj.top/print/projects/p1/wiring?style=classic&layout=room', server),
    'https://fmkj.top/print/projects/p1/wiring?style=classic&layout=room',
  )
  assert.equal(
    urls.sanitizeCopyableLink('https://fmkj.top/print/projects/p1/handover?style=classic&extra=1', server),
    'https://fmkj.top/print/projects/p1/handover?style=classic',
  )
  assert.equal(
    urls.sanitizeCopyableLink('https://fmkj.top/print/projects/p1/after-sales?style=classic&backup=1', server),
    'https://fmkj.top/print/projects/p1/after-sales?style=classic&backup=1',
  )
  assert.equal(urls.sanitizeCopyableLink('https://fmkj.top/print/export-file?id=1&name=a.pdf', server), 'https://fmkj.top/projects')
  assert.equal(urls.sanitizeCopyableLink('https://fmkj.top/admin/secret', server), 'https://fmkj.top/projects')
  assert.equal(urls.sanitizeCopyableLink('https://evil.com/share/tok_abc12345', server), 'https://fmkj.top/projects')

  assert.equal(urls.shouldRememberVisitPath('/projects/42'), true)
  assert.equal(urls.shouldRememberVisitPath('/download'), false)
  assert.equal(urls.shouldRememberVisitPath('/desktop-only'), false)
  assert.equal(urls.shouldRememberVisitPath('/share/abc123'), false)
  assert.equal(urls.shouldRememberVisitPath('/login'), false)
  assert.equal(urls.shouldRememberVisitPath('/print/quotes/1'), false)
})

check('compareVersions', () => {
  assert.equal(urls.compareVersions('1.0.1', '1.0.0'), 1)
  assert.equal(urls.compareVersions('v1.2.0', '1.10.0'), -1)
  assert.equal(urls.compareVersions('1.0.0', '1.0'), 0)
  assert.equal(urls.compareVersions('2.0.0-beta.1', '1.9.9'), 1)
})

check('parseUpdateFeed', () => {
  const feed = urls.parseUpdateFeed(
    [
      'version: 1.2.3',
      'files:',
      '  - url: FanmengSpace-1.2.3-mac-arm64.zip',
      '    sha512: abc',
      '    size: 123',
      '  - url: FanmengSpace-1.2.3-mac-arm64.dmg',
      '    sha512: def',
      '    size: 456',
      'path: FanmengSpace-1.2.3-mac-arm64.zip',
      'sha512: abc',
      "releaseDate: '2026-10-31T08:00:00.000Z'",
    ].join('\n'),
  )
  assert.equal(feed.version, '1.2.3')
  assert.equal(feed.path, 'FanmengSpace-1.2.3-mac-arm64.zip')
  assert.equal(feed.releaseDate, '2026-10-31T08:00:00.000Z')
  assert.deepEqual(feed.files, [
    { url: 'FanmengSpace-1.2.3-mac-arm64.zip', size: 123 },
    { url: 'FanmengSpace-1.2.3-mac-arm64.dmg', size: 456 },
  ])
})

// 3. 配置与资源
check('app-config.json 与 electron-builder.yml、package.json 一致', () => {
  const cfg = JSON.parse(readFileSync(path.join(root, 'app-config.json'), 'utf8'))
  const yml = readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.match(yml, new RegExp(`^appId: ${cfg.appId.replace(/\./g, '\\.')}$`, 'm'), 'appId 不一致')
  assert.match(yml, new RegExp(`^\\s+- ${cfg.protocol}$`, 'm'), '协议名不一致')
  assert.ok(urls.normalizeServerUrl(cfg.defaultServerUrl), 'defaultServerUrl 无效')
  assert.ok(cfg.updatePath.startsWith('/'), 'updatePath 必须以 / 开头')
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'version 必须是 x.y.z')
  assert.equal(pkg.main, 'src/main.js')
  assert.ok(existsSync(path.join(root, pkg.main)))
})

check('图标与本地页面资源齐全', () => {
  const png = (file, min) => {
    const buf = readFileSync(path.join(root, file))
    assert.equal(buf.toString('hex', 1, 4), '504e47', `${file} 不是 PNG（如果是 Git LFS 指针，请先 git lfs pull）`)
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    assert.ok(width >= min && height >= min, `${file} 尺寸 ${width}×${height} 小于 ${min}`)
  }
  png('resources/icon-win.png', 256)
  png('resources/icon-mac.png', 512)
  for (const page of ['offline.html', 'settings.html']) {
    const html = readFileSync(path.join(root, 'src/renderer', page), 'utf8')
    assert.match(html, /Content-Security-Policy/, `${page} 缺少 CSP`)
    assert.match(html, /font-src\s+'self'/, `${page} CSP 缺少 font-src 'self'（离线鸿蒙黑体将被阻止加载）`)
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.ok(existsSync(path.join(root, 'src/renderer', ref)), `${page} 引用的 ${ref} 不存在`)
    }
  }

  // 离线自托管鸿蒙黑体（#393 / #597）：校验 @font-face 声明、woff2 魔数、体积预算（< 500KB）及打包清单覆盖
  const pagesCss = readFileSync(path.join(root, 'src/renderer/pages.css'), 'utf8')
  assert.match(pagesCss, /@font-face[\s\S]*font-family:\s*'HarmonyOS Sans SC'/, 'pages.css 缺少 HarmonyOS Sans SC @font-face')
  const fontRefs = [...pagesCss.matchAll(/url\(['"](\.\/fonts\/[^'"]+\.woff2)['"]\)/g)].map((m) => m[1])
  assert.ok(fontRefs.length >= 3, `pages.css 应声明至少 3 个字重（400/500/700），当前仅 ${fontRefs.length}`)
  let totalFontBytes = 0
  for (const relRef of new Set(fontRefs)) {
    const absFont = path.join(root, 'src/renderer', relRef)
    assert.ok(existsSync(absFont), `pages.css 引用的本地字体不存在：${relRef}`)
    const buf = readFileSync(absFont)
    assert.equal(buf.toString('ascii', 0, 4), 'wOF2', `${relRef} 不是合法 WOFF2 文件`)
    totalFontBytes += buf.length
  }
  assert.ok(
    totalFontBytes < 500 * 1024,
    `离线鸿蒙黑体总增量 ${(totalFontBytes / 1024).toFixed(1)} KB 超出 500 KB 预算`,
  )
  const yml = readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')
  assert.match(yml, /^\s*-\s+src\/\*\*\/\*$/m, 'electron-builder.yml 未包含 src/**/*，离线字体无法打入 app.asar')
})

check('主进程安全选项与 updater openExternal', () => {
  const main = readFileSync(path.join(root, 'src/main.js'), 'utf8')
  const required = ['contextIsolation: true', 'nodeIntegration: false', 'sandbox: true', 'app.enableSandbox()', 'setWindowOpenHandler', "'will-navigate'", "'will-redirect'", "'will-attach-webview'", 'requestSingleInstanceLock', 'BrowserWindow.fromWebContents(event.sender)']
  for (const needle of required) assert.ok(main.includes(needle), `缺少 ${needle}`)
  const updater = readFileSync(path.join(root, 'src/updater.js'), 'utf8')
  assert.ok(!updater.includes('shell.openExternal'), 'updater.js 不得直接调 shell.openExternal，必须走 security.js')
  assert.ok(updater.includes("require('./security')"), 'updater.js 必须引入 security.js')
})

check('无边框窗口壳（#296 / #528）：无老式菜单栏、覆盖层主题同步、受信任 IPC', () => {
  const main = readFileSync(path.join(root, 'src/main.js'), 'utf8')
  const required = [
    'chromeOptionsFor(process.platform, currentTheme)',
    'setMenuBarVisibility(false)',
    'setAutoHideMenuBar(true)',
    'setTitleBarOverlay',
    'registerDesktopIpc({',
    'Menu.setApplicationMenu(isMac ? buildAppMenu(menuContext) : null)',
    "contents.on('did-create-window'",
    "contents.on('will-prevent-unload'",
    "app.on('will-quit'",
    'decideWindowOpenAction',
    'sessionRestore.consumeInitialRestoreUrl()',
    'sessionRestore.markCleanExit',
    'goBackGuard.requestGoBack',
    "win.on('app-command'",
    "'browser-backward'",
    "'browser-forward'",
  ]
  for (const needle of required) assert.ok(main.includes(needle), `main.js 缺少 ${needle}`)

  const preload = readFileSync(path.join(root, 'src/preload.js'), 'utf8')
  for (const channel of [
    'desktop:set-theme',
    'desktop:new-window',
    'desktop:clear-cache',
    'desktop:show-about',
    'desktop:open-in-browser',
    'desktop:copy-link',
    'desktop:copy-deep-link',
    'desktop:navigate',
    'desktop:go-back',
    'desktop:go-back-ack',
    'desktop:print-to-pdf',
    'desktop:save-batch-directory',
  ]) {
    assert.ok(preload.includes(channel), `preload.js 未暴露 ${channel}`)
  }

  const pages = readFileSync(path.join(root, 'src/renderer/pages.css'), 'utf8')
  assert.ok(pages.includes('-webkit-app-region: drag'), '本地页缺少窗口拖动条')
})

check('用户数据目录迁移行为', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/test-migrate-user-data.mjs')], { stdio: 'pipe' })
})

// 3.1 无边框窗口壳（#296 / LYN-57）
const chromeTests = [
  'test-window-chrome.mjs',
  'test-window-state.mjs',
  'test-shortcuts.mjs',
  'test-desktop-ipc.mjs',
  'test-kernel-hardening.mjs',
  'test-export-files.mjs',
  'test-asar-updater-deps.mjs',
  'test-updater.mjs',
  'test-proxy.mjs',
]
for (const name of chromeTests) {
  check(`桌面壳 ${name}`, () => {
    try {
      execFileSync(process.execPath, [path.join(root, 'scripts', name)], { stdio: 'pipe' })
    } catch (error) {
      const output = [error.stdout, error.stderr].filter(Boolean).map(String).join('\n')
      throw new Error(`\n${output}`)
    }
  })
}

// 4. Home Assistant 主进程桥（HC-1/HC-2）
const haTests = [
  'test-ha-client.mjs',
  'test-ha-discovery.mjs',
  'test-ha-token-store.mjs',
  'test-ha-bridge.mjs',
  'test-ha-preload.mjs',
]
for (const name of haTests) {
  check(`HA ${name}`, () => {
    try {
      execFileSync(process.execPath, [path.join(root, 'scripts', name)], { stdio: 'pipe' })
    } catch (error) {
      const output = [error.stdout, error.stderr].filter(Boolean).map(String).join('\n')
      throw new Error(`\n${output}`)
    }
  })
}

if (failures) {
  console.error(`\n${failures} 项检查未通过`)
  process.exit(1)
}
console.log('\n全部检查通过')
