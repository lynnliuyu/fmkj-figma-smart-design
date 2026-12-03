// Use a fresh, migrated local database and standalone preloaded with mcp-vision-mock.mjs.
import assert from 'node:assert/strict'
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const base = new URL(process.env.MCP_TEST_BASE)
const dbUrl = new URL(process.env.DATABASE_URI)
const log = process.env.MCP_TEST_VISION_LOG
assert.equal(process.env.MCP_TEST_DISPOSABLE_DB, '1')
assert.equal(process.env.AI_VISION_SMOKE, '1')
assert(base.hostname === '127.0.0.1' && dbUrl.hostname === '127.0.0.1')
assert(base.port && dbUrl.port && dbUrl.port !== '55432' && log)
const require = createRequire(import.meta.resolve('@payloadcms/db-postgres'))
const { Client } = require('pg')
const db = new Client({ connectionString: dbUrl.href })
const id = randomUUID()
const projectId = randomUUID()
const email = `vision-${id}@example.com`
const password = randomBytes(24).toString('hex')
const plan = await readFile(new URL('../public/demo-plans/gy-1f-showcase.png', import.meta.url))
const requests = async () => (await readFile(log, 'utf8')).trim().split('\n').filter(Boolean)
const scene = async () =>
  (await db.query('SELECT point_map FROM projects WHERE id = $1', [projectId])).rows[0].point_map
const fetchPath = (path, options) => fetch(new URL(path, base), options)

async function signIn() {
  const salt = randomBytes(32).toString('hex')
  const hash = pbkdf2Sync(password, salt, 25_000, 512, 'sha256').toString('hex')
  await db.query(
    "INSERT INTO users (id, name, email, status, salt, hash, ai_credits) VALUES ($1,'Vision smoke',$2,'active',$3,$4,100)",
    [id, email, salt, hash],
  )
  await db.query(
    "INSERT INTO projects (id, owner_id, name, status) VALUES ($1,$2,'Vision smoke','active')",
    [projectId, id],
  )
  const response = await fetchPath('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  assert.equal(response.status, 200)
  const session = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('app-session='))
  assert(session)
  return session.split(';')[0]
}

async function upload(cookie, explicitKind) {
  const body = new FormData()
  body.set('file', new File([plan], 'smoke-plan.png', { type: 'image/png' }))
  if (explicitKind) body.set('kind', 'floor-plan')
  const response = await fetchPath('/ai/upload', {
    method: 'POST',
    headers: { Cookie: cookie },
    body,
  })
  assert.equal(response.status, 200, await response.clone().text())
  return response.json()
}

async function chat(cookie, { mediaId, url }) {
  const message = `请把图纸添加到项目\n【已上传附件】\n- [图片] plan.png (mediaId: ${mediaId}, URL: ${url})`
  const response = await fetchPath('/ai/chat', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, projectId }),
  })
  assert.equal(response.status, 200, await response.clone().text())
  const events = (await response.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(events.at(-1)?.type, 'done', JSON.stringify(events))
  return events
}

await db.connect()
try {
  assert.deepEqual(await requests(), [])
  assert.equal(
    (await db.query('SELECT count(*)::int AS count FROM ai_settings_ai_models')).rows[0].count,
    0,
  )
  const {
    rows: [settings],
  } = await db.query('INSERT INTO ai_settings DEFAULT VALUES RETURNING id')
  await db.query(
    `INSERT INTO ai_settings_ai_models (_order, _parent_id, id, name, channel_id, api_model, reasoning)
     VALUES (1,$1,'smoke-neon','Gemini 4 Neon','dashscope','gemini-4-neon',true),
            (2,$1,'smoke-deepseek','DeepSeek V4.1-Flash','deepseek','deepseek-flash',false)`,
    [settings.id],
  )
  const cookie = await signIn()
  for (const [index, explicitKind] of [false, true].entries()) {
    const image = await upload(cookie, explicitKind)
    assert.equal(image.visionStatus, explicitKind ? 'pending' : 'done')
    await chat(cookie, image)
    const status = await fetchPath(`/ai/upload?mediaId=${image.mediaId}`, {
      headers: { Cookie: cookie },
    })
    assert.equal(status.status, 200)
    const recognition = await status.json()
    assert.equal(recognition.status, 'done')
    assert.equal(recognition.detectedPointCount, 1)
    assert.equal(recognition.vision.brief, '客厅开关布置与玄关走线')
    assert.deepEqual(await requests(), Array(index + 1).fill('recognition'))
    const { elements } = await scene()
    const sheet = elements.find((el) => el.customData?.mediaId === image.mediaId)
    assert(sheet)
    const point = elements.find(
      (el) =>
        el.customData?.deviceType === 'switch-2' && el.x >= sheet.x && el.x < sheet.x + sheet.width,
    )
    assert(point)
    const x = (point.x + point.width / 2 - sheet.x) / sheet.width
    const y = (point.y + point.height / 2 - sheet.y) / sheet.height
    // The existing scene serializer rounds canvas positions to one decimal place.
    assert(Math.abs(x - 0.51234) <= 0.051 / sheet.width, JSON.stringify({ x, y }))
    assert(Math.abs(y - 0.34123) <= 0.051 / sheet.height, JSON.stringify({ x, y }))
    const cache = JSON.parse(
      await readFile(join(dirname(log), 'fmkj-ai-detected-points-v2.json'), 'utf8'),
    )
    assert.deepEqual(cache[image.mediaId].points, [
      { type: 'switch-2', x: 0.51234, y: 0.34123, room: '客厅' },
    ])
    console.log(
      `PASS ${explicitKind ? 'explicit floor plan' : 'general attachment'}: upload + chat + sheet import, 1 vision call, ratios 0.51234/0.34123 preserved before canvas serialization`,
    )
  }
  const before = await scene()
  await writeFile(`${log}.fail`, '')
  const failed = await upload(cookie, true)
  const events = await chat(cookie, failed)
  assert(events.some((event) => event.type === 'status' && /图纸视觉识别失败/.test(event.text)))
  const status = await (
    await fetchPath(`/ai/upload?mediaId=${failed.mediaId}`, { headers: { Cookie: cookie } })
  ).json()
  assert.equal(status.status, 'failed')
  assert.equal(status.detectedPointCount, 0)
  assert.equal(status.detectedAreaCount, 0)
  assert.match(status.visionError, /图纸视觉识别失败/)
  assert.deepEqual(await scene(), before)
  assert.deepEqual(await requests(), ['recognition', 'recognition', 'recognition-failed'])
  console.log(
    'PASS provider 503: one attempt, explicit failure, zero detected points or rooms, saved scene preserved',
  )
} finally {
  await rm(`${log}.fail`, { force: true })
  await db.end()
}
