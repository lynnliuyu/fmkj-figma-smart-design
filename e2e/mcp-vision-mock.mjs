// Preload only for isolated production smoke tests. No provider traffic leaves this process.
import assert from 'node:assert/strict'
import fs, { appendFileSync, existsSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { dirname, join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

assert.equal(process.env.MCP_TEST_DISPOSABLE_DB, '1')
const database = new URL(process.env.DATABASE_URI ?? 'postgresql://127.0.0.1/invalid')
assert(database.hostname === '127.0.0.1' && database.port && database.port !== '55432')
assert.equal(process.env.HOSTNAME, '127.0.0.1')
const log = process.env.MCP_TEST_VISION_LOG
assert(log)
const aiSmoke = process.env.AI_VISION_SMOKE === '1'
for (const method of ['existsSync', 'readFileSync', 'writeFileSync']) {
  const original = fs[method]
  fs[method] = (file, ...args) =>
    original(
      typeof file === 'string' &&
        /^\/tmp\/fmkj-(?:ai-detected-points-v2|usage-diagnostics)\.json$/.test(file)
        ? join(dirname(log), file.slice('/tmp/'.length))
        : file,
      ...args,
    )
}
syncBuiltinESMExports()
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
  if (aiSmoke && url.hostname === 'api.deepseek.com' && url.pathname.endsWith('/chat/completions'))
    return fakeText(JSON.parse(init.body))
  const visionHosts = [
    'vision.test.invalid',
    'dashscope.aliyuncs.com',
    'token-plan.cn-beijing.maas.aliyuncs.com',
  ]
  if (!visionHosts.includes(url.hostname) || !url.pathname.endsWith('/chat/completions')) {
    appendFileSync(log, `unexpected outbound request: ${url.hostname}\n`)
    throw new Error('Only the local app and the mock vision provider are available')
  }
  const body = JSON.parse(init.body)
  assert(body.messages.at(-1).content[0].image_url.url.startsWith('data:image/'))
  if (aiSmoke) return fakeRecognition(body)
  const plan = body.messages[0].content.includes('全屋智能方案设计师')
  appendFileSync(log, (plan ? 'plan' : 'recognition') + '\n')
  const result = plan
    ? { placements: [{ deviceType: 'ap-node', x: 0.42, y: 0.34, room: '客厅' }] }
    : {
        drawingType: 'switch_plan',
        points: [{ type: 'switch-2', x: 0.51, y: 0.34, room: '客厅' }],
      }
  return Promise.resolve(
    Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] }),
  )
}

async function fakeRecognition(body) {
  const failing = existsSync(`${log}.fail`)
  appendFileSync(log, (failing ? 'recognition-failed' : 'recognition') + '\n')
  assert.equal(body.model, 'gemini-4-neon')
  assert(body.max_tokens >= 16_384)
  assert.match(body.messages.at(-1).content.at(-1).text, /drawingType/)
  await setTimeout(500)
  if (failing) return new Response('synthetic outage', { status: 503 })
  return Response.json({
    choices: [
      {
        message: {
          content: JSON.stringify({
            kind: 'floor-plan',
            drawingType: 'switch_plan',
            brief: '客厅开关布置与玄关走线',
            points: [{ type: 'switch-2', x: 0.51234, y: 0.34123 }],
            areas: [{ name: '客厅', rect: [0.2, 0.2, 0.7, 0.7] }],
          }),
        },
      },
    ],
    usage: { prompt_tokens: 550, completion_tokens: 1400 },
  })
}

async function fakeText(body) {
  const last = body.messages.at(-1)
  if (last.role === 'tool') {
    const output = JSON.parse(last.content)
    return Response.json({ choices: [{ message: { content: output.error || '图纸已添加' } }] })
  }
  assert.equal(last.role, 'user')
  assert.match(last.content, /客厅开关布置与玄关走线|图纸视觉识别失败/)
  const [, mediaId, url] = last.content.match(
    /mediaId: ([^,]+), URL: ((?:http:\/\/127\.0\.0\.1:\d+)?\/api\/media\/file\/[^\s,)]+)/,
  )
  return Response.json({
    choices: [
      {
        message: {
          tool_calls: [
            {
              id: 'smoke-add-sheet',
              type: 'function',
              function: { name: 'add_floor_sheet', arguments: JSON.stringify({ mediaId, url }) },
            },
          ],
        },
      },
    ],
  })
}
