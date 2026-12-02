// Preload only for the isolated MCP test server. No provider traffic leaves this process.
import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'

assert.equal(process.env.MCP_TEST_DISPOSABLE_DB, '1')
const database = new URL(process.env.DATABASE_URI ?? 'postgresql://127.0.0.1/invalid')
assert(database.hostname === '127.0.0.1' && database.port && database.port !== '55432')
assert.equal(process.env.HOSTNAME, '127.0.0.1')
const log = process.env.MCP_TEST_VISION_LOG
assert(log)
const originalFetch = globalThis.fetch
Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  get: () => testFetch,
  // Keep the interception when Next installs its fetch instrumentation.
  set: () => {},
})

function testFetch(input, init) {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  if (url.hostname === '127.0.0.1' && url.port === process.env.PORT)
    return originalFetch(input, init)
  if (['telemetry.nextjs.org', 'telemetry.payloadcms.com'].includes(url.hostname))
    return Promise.resolve(new Response(null, { status: 204 }))
  const visionHosts = ['dashscope.aliyuncs.com', 'token-plan.cn-beijing.maas.aliyuncs.com']
  if (!visionHosts.includes(url.hostname) || !url.pathname.endsWith('/chat/completions')) {
    appendFileSync(log, `unexpected outbound request: ${url.hostname}\n`)
    throw new Error('Only the local app and the mock vision provider are available')
  }
  const body = JSON.parse(init.body)
  assert(body.messages.at(-1).content[0].image_url.url.startsWith('data:image/'))
  const plan = body.messages[0].content.includes('全屋智能方案设计师')
  appendFileSync(log, (plan ? 'plan' : 'recognition') + '\n')
  const result = plan
    ? { placements: [{ deviceType: 'ap-node', x: 0.42, y: 0.34, room: '客厅' }] }
    : {
        drawingType: 'switch-layout',
        points: [{ type: 'switch-2', x: 0.51, y: 0.34, room: '客厅' }],
      }
  return Promise.resolve(
    Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] }),
  )
}
