// 桌面 IPC 注册测试（#296 / LYN-57）：不启动 Electron，断言每个通道都有来源守卫。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { registerDesktopIpc } = require('../src/desktop-ipc.js')

const CHANNELS = [
  'desktop:check-updates',
  'desktop:open-settings',
  'desktop:open-external',
  'desktop:retry',
  'desktop:set-theme',
  'desktop:new-window',
  'desktop:clear-cache',
  'desktop:show-about',
  'desktop:open-in-browser',
  'desktop:copy-link',
  'desktop:copy-deep-link',
  'desktop:navigate',
  'desktop:print-to-pdf',
  'desktop:save-batch-directory',
]

function harness({ trusted = true } = {}) {
  const handlers = new Map()
  const listeners = new Map()
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    on: (channel, handler) => listeners.set(channel, handler),
  }
  const calls = []
  const record = (name) => (...args) => {
    calls.push({ name, args })
    return { action: name }
  }

  registerDesktopIpc({
    ipcMain,
    fromTrusted: (event) => Boolean(event && event.trusted === trusted),
    actions: {
      checkForUpdates: record('checkForUpdates'),
      openSettings: record('openSettings'),
      openExternal: record('openExternal'),
      retry: record('retry'),
      setTheme: record('setTheme'),
      newWindow: record('newWindow'),
      clearCache: record('clearCache'),
      showAbout: record('showAbout'),
      openInBrowser: record('openInBrowser'),
      copyLink: record('copyLink'),
      copyDeepLink: record('copyDeepLink'),
      navigate: record('navigate'),
      ackGoBack: record('ackGoBack'),
      printToPdf: record('printToPdf'),
      saveBatchDirectory: record('saveBatchDirectory'),
    },
  })
  return { handlers, listeners, calls, trusted }
}

test('注册全部桌面通道', () => {
  const { handlers } = harness()
  for (const channel of CHANNELS) assert.ok(handlers.has(channel), `缺少通道 ${channel}`)
})

test('受信任来源可以调用，动作被转发并透传 event 绑定发送窗口', async () => {
  const { handlers, calls } = harness()
  const event = { trusted: true, sender: { id: 99 } }
  assert.deepEqual(await handlers.get('desktop:new-window')(event), { action: 'newWindow' })
  await handlers.get('desktop:open-external')(event, 'https://fmkj.top')
  assert.deepEqual(calls.at(-1), { name: 'openExternal', args: ['https://fmkj.top', event] })

  await handlers.get('desktop:copy-deep-link')(event)
  assert.deepEqual(calls.at(-1), { name: 'copyDeepLink', args: [event] })

  await handlers.get('desktop:print-to-pdf')(event, { fileName: '报价单' })
  assert.deepEqual(calls.at(-1), { name: 'printToPdf', args: [{ fileName: '报价单' }, event] })

  await handlers.get('desktop:save-batch-directory')(event, { files: [{ name: 'a.jpg', base64: 'QQ==' }] })
  assert.deepEqual(calls.at(-1), {
    name: 'saveBatchDirectory',
    args: [{ files: [{ name: 'a.jpg', base64: 'QQ==' }] }, event],
  })
})

test('desktop:navigate 只放行桌面业务路由白名单与允许查询参数，拒绝敏感路由/外链/协议注入', async () => {
  const { handlers, calls } = harness()
  const event = { trusted: true }

  assert.deepEqual(await handlers.get('desktop:navigate')(event, '/smart-home'), { action: 'navigate' })
  assert.deepEqual(calls.at(-1), { name: 'navigate', args: ['/smart-home', event] })

  // 过滤非白名单查询参数并剥离 fragment，同时完整保留报价打印页展示参数
  assert.deepEqual(
    await handlers.get('desktop:navigate')(event, '/projects/42?tab=quote&token=leak#secret'),
    { action: 'navigate' },
  )
  assert.deepEqual(calls.at(-1), { name: 'navigate', args: ['/projects/42?tab=quote', event] })

  assert.deepEqual(
    await handlers.get('desktop:navigate')(
      event,
      '/print/quotes/q1?layout=standard&style=classic&markers=product&plans=0&auto=pdf&token=leak#frag',
    ),
    { action: 'navigate' },
  )
  assert.deepEqual(calls.at(-1), {
    name: 'navigate',
    args: ['/print/quotes/q1?layout=standard&style=classic&markers=product&plans=0', event],
  })

  for (const blocked of [
    'https://evil.com/x',
    '//evil.com/x',
    'javascript:alert(1)',
    '/admin/collections',
    '/api/projects',
    '/auth/logout',
    '/print/export-file?id=1',
    '/unknown-route',
  ]) {
    assert.deepEqual(
      await handlers.get('desktop:navigate')(event, blocked),
      { ok: false, error: 'INVALID_ROUTE' },
      `未拦截非法路由 ${blocked}`,
    )
  }
  assert.equal(calls.length, 3)
})

test('不受信任来源一律 FORBIDDEN，动作不会执行', async () => {
  const { handlers, calls } = harness()
  const event = { trusted: false }
  for (const channel of CHANNELS) {
    assert.throws(() => handlers.get(channel)(event), /FORBIDDEN/, `${channel} 未校验来源`)
  }
  assert.deepEqual(calls, [])
})

test('set-theme 只把 light / dark 交给主进程，其它值归一为 null', () => {
  const { handlers, calls } = harness()
  const event = { trusted: true }
  handlers.get('desktop:set-theme')(event, 'dark', 'system')
  handlers.get('desktop:set-theme')(event, 'light', 'light')
  handlers.get('desktop:set-theme')(event, 'system', 'dark')
  handlers.get('desktop:set-theme')(event, '<script>', '<script>')
  assert.deepEqual(
    calls.map((call) => call.args.slice(0, 2)),
    [
      ['dark', 'system'],
      ['light', 'light'],
      [null, 'dark'],
      [null, 'system'],
    ],
  )
})

test('缺少依赖时直接报错，不会静默注册一半通道', () => {
  assert.throws(() => registerDesktopIpc({}), /IPC_MAIN_REQUIRED/)
  assert.throws(() => registerDesktopIpc({ ipcMain: { handle() {} } }), /GUARD_REQUIRED/)
  assert.throws(
    () => registerDesktopIpc({ ipcMain: { handle() {} }, fromTrusted: () => true }),
    /ACTIONS_REQUIRED/,
  )
})

test('desktop:go-back-ack 仅放行受信任来源与合法 requestId（#849）', () => {
  const { listeners, calls } = harness()
  assert.ok(listeners.has('desktop:go-back-ack'))
  const ack = listeners.get('desktop:go-back-ack')

  // 不受信任来源或非法 requestId 一律忽略
  ack({ trusted: false, sender: { id: 1 } }, 'gb-1')
  ack({ trusted: true, sender: { id: 1 } }, '')
  ack({ trusted: true, sender: { id: 1 } }, 'x'.repeat(100))
  assert.equal(calls.length, 0)

  // 合法回执正常转发
  const trustedEvent = { trusted: true, sender: { id: 7 } }
  ack(trustedEvent, 'gb-1')
  assert.deepEqual(calls.at(-1), { name: 'ackGoBack', args: ['gb-1', trustedEvent] })
})
