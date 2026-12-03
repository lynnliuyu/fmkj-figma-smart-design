import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'

// Run only with a fresh, migrated, disposable local database and a server connected to it.
const base = new URL(process.env.MCP_TEST_BASE ?? 'http://127.0.0.1:35525')
const database = new URL(process.env.DATABASE_URI ?? 'postgresql://127.0.0.1/invalid')
assert.equal(process.env.MCP_TEST_DISPOSABLE_DB, '1')
assert(base.hostname === '127.0.0.1' && database.hostname === '127.0.0.1')
assert(base.port && database.port && database.port !== '55432' && database.pathname !== '/invalid')
const password = 'Synthetic-' + randomBytes(16).toString('hex')
const suffix = randomBytes(4).toString('hex')
const users = ['owner', 'guest', 'disabled'].map((role) => ({
  id: randomUUID(),
  name: 'Synthetic ' + role,
  email: `${role}-${suffix}@example.com`,
  status: 'active',
}))
const [owner, guest, disabled] = users
const getLegacyKey = () => process.env.MCP_TEST_LEGACY_KEY
const require = createRequire(import.meta.resolve('@payloadcms/db-postgres'))
const { Client } = require('pg')
const db = new Client({ connectionString: database.href })
// The app's member login verifies the same standard PBKDF2 credential as Payload.
const { pbkdf2Sync } = await import('node:crypto')
const salt = randomBytes(32).toString('hex')
const hash = pbkdf2Sync(password, salt, 25_000, 512, 'sha256').toString('hex')
const privateId = randomUUID()
const readId = randomUUID()
const editId = randomUUID()
const ownerProjectId = randomUUID()
const quoteId = randomUUID()
const secrets = []
let rpcId = 0
let browser
const protocol = '2025-11-25'
const headers = {
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
}

const fetchPath = (path, options) => fetch(new URL(path, base), options)
async function login(user) {
  const res = await fetchPath('/auth/login', {
    method: 'POST',
    headers,
    body: JSON.stringify({ email: user.email, password }),
  })
  assert.equal(res.status, 200, 'synthetic member can sign in')
  return res.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('app-session='))
    ?.split(';')[0]
}
async function manage(cookie, method, data, origin = base.origin) {
  const res = await fetchPath('/settings/mcp/keys', {
    method,
    headers: { ...headers, Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
  })
  assert.equal(res.headers.get('cache-control'), 'no-store')
  return { status: res.status, body: await res.json() }
}
async function create(cookie, scope) {
  const { status, body } = await manage(cookie, 'POST', { scope })
  assert.equal(status, 201, 'personal key creation')
  assert(/^fm_mcp_[\w-]{43}$/.test(body.token), 'correct token format')
  assert.equal(body.key.scope, scope)
  assert(body.token.startsWith(body.key.prefix) && body.key.prefix.length === 11)
  assert(!JSON.stringify(body.key).includes(body.token))
  secrets.push(body.token)
  return body
}
async function rpc(token, method, params, options = {}) {
  const { path = '/api/mcp', origin, notice = false, cookie } = options
  const id = ++rpcId
  const res = await fetchPath(path, {
    method: 'POST',
    headers: {
      ...headers,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(origin ? { Origin: origin } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== 'initialize' && path === '/api/mcp'
        ? { 'MCP-Protocol-Version': protocol }
        : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      ...(notice ? {} : { id }),
      method,
      ...(params ? { params } : {}),
    }),
  })
  const text = await res.text()
  assert(!/\bat .+\(.+:[0-9]+:[0-9]+\)|"stack":/.test(text), 'no internal error stack')
  const body = text ? JSON.parse(text) : null
  if (res.ok && !notice) assert.equal(body?.id, id, 'JSON-RPC correlates request and reply')
  return { status: res.status, body, headers: res.headers }
}
async function handshake(token) {
  const init = await rpc(token, 'initialize', {
    protocolVersion: protocol,
    capabilities: {},
    clientInfo: { name: 'eevee-integration', version: '1.0.0' },
  })
  assert.equal(init.status, 200, 'initialize HTTP status')
  assert.equal(init.body?.result?.protocolVersion, protocol)
  assert.equal(init.body.result.serverInfo.name, 'fmkj-mcp')
  assert(init.body.result.capabilities.tools)
  assert.equal(
    (await rpc(token, 'notifications/initialized', undefined, { notice: true })).status,
    202,
  )
  assert.deepEqual((await rpc(token, 'ping')).body.result, {})
  return (await rpc(token, 'tools/list')).body.result.tools
}
async function call(token, name, args, shouldFail = false) {
  const { status, body } = await rpc(token, 'tools/call', { name, arguments: args })
  assert.equal(status, 200, name + ' HTTP status')
  const content = body.result?.content?.[0]?.text ?? JSON.stringify(body.error)
  assert.equal(Boolean(body.result?.isError), shouldFail, name + ' tool result: ' + content)
  return content.startsWith('{') ? JSON.parse(content) : { error: content }
}

async function verifyClaudeBridge(config, directory) {
  const { command, args, env } = config
  const child = spawn(command, args, {
    env: { ...process.env, ...env, MCP_REMOTE_CONFIG_DIR: join(directory, 'mcp-remote-cache') },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const lines = createInterface({ input: child.stdout })
  const replies = lines[Symbol.asyncIterator]()
  const timer = setTimeout(() => child.kill(), 25_000)
  const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  async function receive(id) {
    for (;;) {
      const reply = await replies.next()
      assert(!reply.done, 'mcp-remote exited before responding')
      const parsed = JSON.parse(reply.value)
      if (parsed.id === id) {
        assert(parsed.result, 'mcp-remote must return a result')
        return parsed.result
      }
    }
  }
  try {
    send({
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: protocol,
        capabilities: {},
        clientInfo: { name: 'qa', version: '1' },
      },
    })
    assert.equal((await receive(1)).serverInfo.name, 'fmkj-mcp')
    send({ method: 'notifications/initialized' })
    send({ id: 2, method: 'tools/list' })
    assert.equal((await receive(2)).tools.length, 12)
  } finally {
    clearTimeout(timer)
    lines.close()
    child.kill()
  }
}

try {
  await db.connect()
  for (const user of users) {
    await db.query(
      'INSERT INTO users (id, name, email, status, salt, hash) VALUES ($1,$2,$3,$4,$5,$6)',
      [user.id, user.name, user.email, user.status, salt, hash],
    )
  }
  assert.equal(
    (await db.query('SELECT current_database() AS name')).rows[0].name,
    database.pathname.slice(1),
  )
  await db.query(
    "INSERT INTO projects (id, owner_id, name, status) VALUES ($1,$5,$6,'active'),($2,$5,$7,'active'),($3,$5,$8,'active'),($4,$9,$10,'active')",
    [
      privateId,
      readId,
      editId,
      ownerProjectId,
      guest.id,
      'Synthetic private ' + suffix,
      'Synthetic read collaboration',
      'Synthetic edit collaboration',
      owner.id,
      'Synthetic owned project',
    ],
  )
  await db.query(
    "INSERT INTO projects_collaborators (_order, _parent_id, id, user_id, role) VALUES (1,$1,$4,$3,'read'),(1,$2,$5,$3,'edit')",
    [readId, editId, owner.id, randomUUID(), randomUUID()],
  )
  await db.query(
    "INSERT INTO quotes (id, project_id, title, status, total) VALUES ($1,$2,$3,'draft', 250)",
    [quoteId, ownerProjectId, 'Synthetic test quote'],
  )
  const brandId = randomUUID()
  await db.query('INSERT INTO brands (id, name, slug) VALUES ($1,$2,$3)', [
    brandId,
    'Synthetic brand',
    'mcp-' + suffix,
  ])
  await db.query(
    "INSERT INTO products (brand_id, name, sku, device_type, status, price, unit) VALUES ($1,$2,$3,'gateway','active',100,'个')",
    [brandId, 'Synthetic product ' + suffix, 'SKU-' + suffix],
  )
  const {
    rows: [apProduct, mislabeledLamp, panelProduct],
  } = await db.query(
    `INSERT INTO products (brand_id, name, sku, device_type, status, price, unit) VALUES
    ($1,'TP-Link Wi-Fi AP','QA-AP','ap-node','active',250,'个'),
    ($1,'Yeelight 客厅灯','QA-LAMP','ap-node','active',110,'个'),
    ($1,'智能中控屏','QA-PANEL','touch-panel','active',700,'个') RETURNING id`,
    [brandId],
  )
  await db.query('INSERT INTO proposal_templates (name, slug, enabled) VALUES ($1,$2,true)', [
    'Synthetic template',
    'mcp-' + suffix,
  ])
  const ownerCookie = await login(owner)
  const guestCookie = await login(guest)
  const disabledCookie = await login(disabled)
  assert.equal((await manage(null, 'GET')).status, 401)
  assert.equal((await manage(ownerCookie, 'POST', { scope: 'write' })).status, 400)
  assert.equal((await manage(ownerCookie, 'POST', { scope: 'read', user: guest.id })).status, 400)
  assert.equal(
    (await manage(ownerCookie, 'POST', { scope: 'read' }, 'https://unrelated.example')).status,
    403,
  )
  const read = await create(ownerCookie, 'read')
  const write = await create(ownerCookie, 'read_write')
  const guestKey = await create(guestCookie, 'read')
  const disabledKey = await create(disabledCookie, 'read')
  await db.query("UPDATE users SET status = 'disabled' WHERE id = $1", [disabled.id])
  const disabledReply = await rpc(disabledKey.token, 'ping')
  assert.equal(disabledReply.status, 401, 'disabled member: ' + JSON.stringify(disabledReply.body))
  const list = await manage(ownerCookie, 'GET')
  assert.deepEqual(
    new Set(list.body.keys.map((key) => key.id)),
    new Set([read.key.id, write.key.id]),
  )
  assert(!JSON.stringify(list.body).includes(read.token))
  assert.equal((await manage(ownerCookie, 'DELETE', { id: guestKey.key.id })).status, 404)
  assert.equal((await rpc(guestKey.token, 'ping')).status, 200)
  assert.equal(
    (await fetchPath('/api/mcp-api-keys', { headers: { Cookie: ownerCookie } })).status,
    403,
  )
  for (const token of [null, 'invalid', 'fm_mcp_' + 'A'.repeat(43)]) {
    const reject = await rpc(token, 'ping', undefined, { cookie: ownerCookie })
    assert.equal(reject.status, 401)
    assert.equal(reject.headers.get('www-authenticate'), 'Bearer')
  }
  assert.equal((await fetchPath('/api/mcp')).status, 401)
  const get = await fetchPath('/api/mcp', { headers: { Authorization: 'Bearer ' + read.token } })
  assert.equal(get.status, 405)
  assert.equal(get.headers.get('allow'), 'POST')
  assert.equal(
    (await rpc(read.token, 'ping', undefined, { origin: 'https://unrelated.example' })).status,
    403,
  )
  assert.equal(
    (await rpc(read.token, 'ping', undefined, { path: '/api/mcp?overrideAccess=true' })).status,
    400,
  )
  console.log('PASS member authentication, management isolation, Origin and override refusals')

  const tools = await handshake(read.token)
  const effects = {
    list_projects: [true, false],
    search_products: [true, false],
    get_project_details: [true, false],
    get_quote_summary: [true, false],
    list_proposal_templates: [true, false],
    list_point_map: [true, false],
    edit_point_map: [false, true],
    add_floor_sheet: [false, true],
    plan_points_with_vision: [false, true],
    create_project: [false, false],
    update_project: [false, true],
    import_points_json: [false, true],
    setup_rooms_and_points: [false, true],
    create_or_update_quote: [false, true],
    create_quote_from_competitor: [false, false],
    create_or_update_contract: [false, true],
  }
  assert.deepEqual(
    Object.fromEntries(
      tools.map(({ name, annotations }) => [
        name,
        [annotations.readOnlyHint, annotations.destructiveHint],
      ]),
    ),
    effects,
  )
  const legacyInit = await rpc(read.token, 'initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'legacy-client', version: '1.0.0' },
  })
  assert.equal(legacyInit.status, 200)
  assert.equal(legacyInit.body.result.protocolVersion, '2024-11-05')
  const forbidden = await rpc(read.token, 'tools/call', { name: 'getConfigInfo', arguments: {} })
  assert(forbidden.body.error || forbidden.body.result.isError)
  const projects = (await call(read.token, 'list_projects', { status: 'all' })).projects
  assert(projects.some((project) => project.id === ownerProjectId))
  assert(projects.some((project) => project.id === readId))
  assert(!projects.some((project) => project.id === privateId))
  assert.equal(
    (await call(read.token, 'get_project_details', { projectId: ownerProjectId })).project.id,
    ownerProjectId,
  )
  assert.equal(
    (await call(read.token, 'get_quote_summary', { projectId: ownerProjectId })).quotes[0].id,
    quoteId,
  )
  assert.equal((await call(read.token, 'search_products', { query: suffix })).products.length, 1)
  assert(
    (await call(read.token, 'list_proposal_templates', {})).templates.some(
      (template) => template.slug === 'mcp-' + suffix,
    ),
  )
  console.log('PASS MCP handshake, verified annotations and allowlist, six read tools')

  const snapshot = async () =>
    (
      await db.query(`SELECT (SELECT json_agg(p ORDER BY id) FROM projects p) AS projects,
    (SELECT json_agg(q ORDER BY id) FROM quotes q) AS quotes, (SELECT json_agg(c ORDER BY id) FROM contracts c) AS contracts`)
    ).rows[0]
  const beforeDenied = await snapshot()
  const writeArgs = {
    create_project: { name: 'Must not create' },
    update_project: { projectId: ownerProjectId, name: 'Must not update' },
    import_points_json: { projectId: ownerProjectId, jsonText: '{}' },
    add_floor_sheet: { projectId: ownerProjectId, importMode: 'none' },
    edit_point_map: { projectId: ownerProjectId, remove: [{ id: 'test' }] },
    plan_points_with_vision: { projectId: ownerProjectId },
    setup_rooms_and_points: { projectId: ownerProjectId, rooms: [{ name: '客厅', devices: [] }] },
    create_or_update_quote: { projectId: ownerProjectId, quoteId, title: 'Must not update' },
    create_quote_from_competitor: {
      projectId: ownerProjectId,
      items: [{ name: '测试', quantity: 1 }],
    },
    create_or_update_contract: { projectId: ownerProjectId },
  }
  for (const [name, args] of Object.entries(writeArgs)) {
    assert.match((await call(read.token, name, args, true)).error, /只读/)
  }
  await call(write.token, 'get_project_details', { projectId: privateId }, true)
  await call(write.token, 'get_quote_summary', { projectId: privateId }, true)
  await call(write.token, 'update_project', { projectId: privateId, name: 'Must not write' }, true)
  await call(write.token, 'update_project', { projectId: readId, name: 'Must not write' }, true)
  await call(
    write.token,
    'create_or_update_quote',
    { projectId: editId, quoteId, title: 'Wrong project' },
    true,
  )
  assert.deepEqual(
    await snapshot(),
    beforeDenied,
    'denied calls leave all three business tables unchanged',
  )
  const changed = await call(write.token, 'update_project', {
    projectId: editId,
    name: 'Synthetic edited collaboration',
  })
  assert.equal(changed.projectId, editId)
  const beforeInvalid = await snapshot()
  await call(write.token, 'create_project', { name: 'Rejected owner field', owner: guest.id }, true)
  assert.deepEqual(await snapshot(), beforeInvalid)
  const created = await call(write.token, 'create_project', { name: 'Synthetic MCP project' })
  assert.equal(
    (await db.query('SELECT owner_id FROM projects WHERE id = $1', [created.projectId])).rows[0]
      .owner_id,
    owner.id,
  )
  const projectId = created.projectId
  const empty = (await call(read.token, 'get_project_details', { projectId })).project
  assert.equal(empty.roomCount, 0)
  await db.query('UPDATE projects SET default_products = $1 WHERE id = $2', [
    { 'ap-node': mislabeledLamp.id },
    projectId,
  ])
  const placed = await call(write.token, 'setup_rooms_and_points', {
    projectId,
    rooms: [
      {
        name: '客厅',
        devices: [
          { deviceType: 'WiFi AP', count: 1 },
          { deviceType: 'touch-panel', count: 1 },
          { deviceType: 'switch-1', count: 1 },
          { deviceType: 'ceiling-light', count: 1 },
        ],
      },
      {
        name: '玄关',
        devices: [
          { deviceType: 'wifi-ap', count: 1 },
          { deviceType: 'touch-panel', count: 1 },
        ],
      },
    ],
  })
  assert.equal(placed.addedAreas, 2)
  assert.equal(placed.addedPoints, 4)
  assert.equal(placed.skippedDrawingOnly, 2)
  const details = (await call(read.token, 'get_project_details', { projectId })).project
  assert.equal(details.roomCount, 2)
  assert.equal(details.pointCount, 4)
  assert.equal(details.url, `/projects/${projectId}`)
  assert(!Object.hasOwn(details, 'pointMap'))
  const {
    rows: [savedProject],
  } = await db.query('SELECT point_map FROM projects WHERE id = $1', [projectId])
  assert.deepEqual(
    savedProject.point_map.elements
      .flatMap((element) => element.customData?.deviceType ?? [])
      .sort(),
    ['ap-node', 'ap-node', 'touch-panel', 'touch-panel'],
  )
  const generated = await call(write.token, 'create_or_update_quote', { projectId })
  assert.equal(generated.pendingPoints, 0)
  assert.equal(generated.total, 1900)
  const {
    quotes: [priced],
  } = await call(read.token, 'get_quote_summary', { projectId })
  assert.equal(priced.id, generated.quoteId)
  assert.deepEqual(
    priced.items.map(({ productId, quantity, price }) => ({ productId, quantity, price })),
    [
      { productId: panelProduct.id, quantity: 2, price: 700 },
      { productId: apProduct.id, quantity: 2, price: 250 },
    ],
  )
  const generatedContract = await call(write.token, 'create_or_update_contract', {
    projectId,
    quoteId: generated.quoteId,
    durationDays: 7,
    warrantyMonths: 24,
  })
  assert.equal(generatedContract.durationDays, 7)
  assert.equal(generatedContract.warrantyMonths, 24)
  assert.equal(generatedContract.amount, 1900)
  const {
    rows: [savedContract],
  } = await db.query(
    'SELECT duration_days::int, warranty_months::int FROM contracts WHERE id = $1',
    [generatedContract.contractId],
  )
  assert.deepEqual(savedContract, { duration_days: 7, warranty_months: 24 })
  const revisedContract = await call(write.token, 'create_or_update_contract', {
    projectId,
    warrantyMonths: 0,
  })
  assert.equal(revisedContract.contractId, generatedContract.contractId)
  assert.equal(revisedContract.durationDays, 7)
  assert.equal(revisedContract.warrantyMonths, 0)
  console.log(
    `PASS #263 project ${projectId}: ${details.roomCount} rooms, ${details.url}, ` +
      `${placed.addedPoints} saved points, ${priced.items[1].name} × ${priced.items[1].quantity}, ` +
      `no light line, quote ¥${generated.total}, contract ${generatedContract.durationDays} days / ` +
      `${generatedContract.warrantyMonths} months (updated to ${revisedContract.warrantyMonths})`,
  )
  const updatedQuote = await call(write.token, 'create_or_update_quote', {
    projectId: ownerProjectId,
    quoteId,
    title: 'Synthetic quote revision',
    items: [{ name: 'Synthetic quote line', quantity: 2, price: 125 }],
  })
  assert.equal(updatedQuote.title, 'Synthetic quote revision')
  assert.equal(updatedQuote.total, 250)
  const contract = await call(write.token, 'create_or_update_contract', {
    projectId: ownerProjectId,
  })
  assert.equal(
    (await db.query('SELECT project_id FROM contracts WHERE id = $1', [contract.contractId]))
      .rows[0].project_id,
    ownerProjectId,
  )
  console.log(
    'PASS all write tools rejected by read scope, zero rejected changes, permitted edit collaboration and writes',
  )

  const floorKey = (await create(ownerCookie, 'read_write')).token
  const floorRead = (await create(ownerCookie, 'read')).token
  const guestWrite = (await create(guestCookie, 'read_write')).token
  const visionLog = process.env.MCP_TEST_VISION_LOG
  const visionCalls = async () =>
    visionLog ? (await readFile(visionLog, 'utf8')).trim().split('\n').filter(Boolean) : []
  const placedProject = created.projectId
  const beforeMediaCount = async () =>
    (await db.query('SELECT count(*)::int AS count FROM media')).rows[0].count
  const beforeUpload = await beforeMediaCount()
  const floorImage = await readFile(
    new URL('../public/demo-plans/gy-1f-showcase.png', import.meta.url),
    'base64',
  )
  const floorInput = {
    projectId: placedProject,
    importMode: 'none',
    mimeType: 'image/png',
    imageBase64: floorImage,
  }
  await call(guestWrite, 'add_floor_sheet', floorInput, true)
  await call(floorKey, 'add_floor_sheet', { ...floorInput, projectId: readId }, true)
  await call(read.token, 'add_floor_sheet', floorInput, true)
  assert.equal(await beforeMediaCount(), beforeUpload)
  const originalVisionCalls = await visionCalls()
  assert.deepEqual(originalVisionCalls, [])
  const first = await call(floorKey, 'add_floor_sheet', {
    ...floorInput,
    sheetName: '独立验收一层',
    redetect: true,
  })
  assert.equal(first.recognizedPoints, 0)
  assert.equal(first.vision, null)
  assert.equal(first.pixelWidth, 2400)
  assert.equal(first.pixelHeight, 1600)
  const squareImage = await sharp(Buffer.from(floorImage, 'base64'))
    .resize(1000, 1000, { fit: 'cover' })
    .png()
    .toBuffer()
  const second = await call(floorKey, 'add_floor_sheet', {
    ...floorInput,
    imageBase64: squareImage.toString('base64'),
    sheetName: '独立验收二层',
  })
  assert.notEqual(first.sheetId, second.sheetId)
  assert.deepEqual(second.contentBox, { x: 1 / 6, y: 0, width: 2 / 3, height: 1 })
  assert.equal(second.sourceWidth, 1000)
  assert.equal(second.sourceHeight, 1000)
  assert.deepEqual(await visionCalls(), originalVisionCalls)
  const map = await call(floorRead, 'list_point_map', { projectId: placedProject })
  assert(map.spec.deviceTypes.some((type) => type.value === 'ap-node'))
  assert(map.spec.deviceTypes.some((type) => type.value === 'touch-panel'))
  assert(map.spec.areaTypes.some((type) => type.value === 'living'))
  assert.match(map.spec.import_points_json.coordinates, /0–1/)
  assert.match(map.spec.edit_point_map.coordinates, /场景坐标/)
  const found = map.sheets.find((sheet) => sheet.id === first.sheetId)
  assert.deepEqual(found, {
    id: first.sheetId,
    name: first.sheetName,
    x: found.x,
    y: found.y,
    width: first.width,
    height: first.height,
    url: first.url,
    mediaId: first.mediaId,
    pixelWidth: 2400,
    pixelHeight: 1600,
    contentBox: { x: 0, y: 0, width: 1, height: 1 },
    sourceWidth: 2400,
    sourceHeight: 1600,
  })
  const secondSheet = map.sheets.find((sheet) => sheet.id === second.sheetId)
  assert.deepEqual(secondSheet.contentBox, second.contentBox)
  const sourceImport = await call(floorKey, 'import_points_json', {
    projectId: placedProject,
    coordSpace: 'source',
    jsonText: JSON.stringify({
      sheetId: second.sheetId,
      unit: 'px',
      points: [{ type: 'switch-1', x: 200, y: 400 }],
    }),
  })
  assert.equal(sourceImport.addedPoints, 1)
  const sourceMap = await call(floorRead, 'list_point_map', { projectId: placedProject })
  const sourcePoint = sourceMap.points.find((point) => point.sheetId === second.sheetId)
  assert.equal(sourcePoint.x, secondSheet.x + 0.3 * secondSheet.width)
  assert.equal(sourcePoint.y, secondSheet.y + 0.4 * secondSheet.height)
  const image = await fetchPath(first.url, { headers: { Authorization: 'Bearer ' + floorRead } })
  assert.equal(image.status, 200)
  assert.match(image.headers.get('cache-control'), /private, no-store/)
  assert.match(image.headers.get('content-type'), /^image\//)
  await image.arrayBuffer()
  for (const opts of [{}, { headers: { Authorization: 'Bearer ' + guestWrite } }]) {
    const deniedMedia = await fetchPath(first.url, opts)
    assert.equal(deniedMedia.status, 404)
    assert.match(deniedMedia.headers.get('cache-control'), /no-store/)
  }
  const beforeInvalidFloorCalls = await snapshot()
  await call(guestWrite, 'list_point_map', { projectId: placedProject }, true)
  for (const input of [{ mediaId: first.mediaId }, { url: first.url }]) {
    await call(
      guestWrite,
      'add_floor_sheet',
      { projectId: privateId, importMode: 'none', ...input },
      true,
    )
  }
  for (const url of [
    'http://127.0.0.1:1/a.png',
    'http://169.254.169.254/a.png',
    'https://evil.example/a.png',
    'file:///tmp/a.png',
  ]) {
    await call(
      floorKey,
      'add_floor_sheet',
      { projectId: placedProject, importMode: 'none', url, mediaId: first.mediaId },
      true,
    )
  }
  assert.deepEqual(await snapshot(), beforeInvalidFloorCalls)
  assert.deepEqual(await visionCalls(), originalVisionCalls)
  const importArgs = {
    projectId: placedProject,
    jsonText: JSON.stringify({
      sheets: [
        {
          sheetId: first.sheetId,
          unit: 'ratio',
          areas: [{ name: '客厅', type: 'living', rect: [0.1, 0.1, 0.85, 0.85] }],
          points: [
            { type: 'switch-2', source: 'drawing', x: 0.2, y: 0.3 },
            { type: 'touch-panel', source: 'design', x: 0.23, y: 0.3 },
            { type: 'ap-node', source: 'design', x: 0.5, y: 0.6 },
          ],
        },
      ],
    }),
  }
  const appended = await call(floorKey, 'import_points_json', importArgs)
  assert.equal(appended.mode, 'append')
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await call(floorKey, 'import_points_json', { ...importArgs, mode: 'replace' })
    assert.equal(result.addedPoints, 3)
    assert.deepEqual(result.warnings, [])
    assert.deepEqual(result.sheets, [
      { sheetId: first.sheetId, sheetName: first.sheetName, addedPoints: 3, addedAreas: 1 },
    ])
  }
  const afterImports = await call(floorRead, 'list_point_map', { projectId: placedProject })
  const imported = afterImports.points.filter((p) => p.sheetId === first.sheetId)
  assert.deepEqual(
    imported.map(({ type }) => type),
    ['switch-2', 'touch-panel', 'ap-node'],
  )
  const [sw, panel, ap] = imported
  assert.equal(ap.x, found.x + 0.5 * found.width)
  assert.equal(ap.y, found.y + 0.6 * found.height)
  const edited = await call(floorKey, 'edit_point_map', {
    projectId: placedProject,
    move: [{ id: ap.id, dx: 20, dy: 0 }],
    remove: [{ id: panel.id }],
    add: [{ type: 'touch-panel', sheetId: first.sheetId, x: sw.x + 15, y: sw.y }],
  })
  assert.deepEqual(edited.counts, { added: 1, moved: 1, removed: 1, updated: 0, skipped: 0 })
  const afterEdit = await call(floorRead, 'list_point_map', { projectId: placedProject })
  assert.equal(afterEdit.points.find((p) => p.id === ap.id).x, ap.x + 20)
  assert(!afterEdit.points.some((p) => p.id === panel.id))
  const editorPage = await fetchPath(`/projects/${placedProject}/point-map`, {
    headers: { Cookie: ownerCookie },
  })
  assert.equal(editorPage.status, 200)
  assert.deepEqual(await visionCalls(), originalVisionCalls)
  console.log(
    'PASS #264 external mode: two plan images; protected URL; contentBox/source mapping; imported points; replace twice; added, moved, removed; zero vision calls',
  )

  if (visionLog || process.env.MCP_TEST_REAL_VISION === '1') {
    const visionKey = (await create(ownerCookie, 'read_write')).token
    const recognized = await call(visionKey, 'add_floor_sheet', {
      projectId: placedProject,
      mediaId: second.mediaId,
      importMode: 'switches',
      redetect: true,
    })
    assert.equal(recognized.vision.status, 'done')
    assert(recognized.recognizedPoints > 0)
    for (let attempt = 0; attempt < 5; attempt++) {
      const planned = await call(visionKey, 'plan_points_with_vision', {
        projectId: placedProject,
        sheetName: second.sheetName,
        deviceTypes: ['ap-node'],
      })
      assert(planned.created > 0)
      assert.deepEqual(planned.byType, { 'ap-node': visionLog ? 1 : planned.created })
    }
    const beforeLimitCalls = await visionCalls()
    const rate = await call(
      visionKey,
      'plan_points_with_vision',
      { projectId: placedProject },
      true,
    )
    assert.match(rate.error, /视觉调用过于频繁/)
    assert(rate.retryAfterSeconds > 0 && rate.retryAfterSeconds <= 300)
    assert.deepEqual(await visionCalls(), beforeLimitCalls)
    if (visionLog) {
      assert.deepEqual(beforeLimitCalls, ['recognition', 'plan', 'plan', 'plan', 'plan', 'plan'])
    }
    await call(visionKey, 'add_floor_sheet', {
      projectId: placedProject,
      mediaId: second.mediaId,
      importMode: 'none',
    })
    assert.deepEqual(await visionCalls(), beforeLimitCalls)
    const finalMap = await call(floorRead, 'list_point_map', { projectId: placedProject })
    const placedAps = finalMap.points.filter(
      (p) => p.sheetId === second.sheetId && p.type === 'ap-node',
    ).length
    assert(placedAps > 0)
    if (visionLog) assert.equal(placedAps, 1)
    console.log(
      `PASS #264 ${visionLog ? 'mock' : 'configured'} vision provider: recognition, planning × 5, seventh tool blocked, pure mount still allowed`,
    )
  }
  console.log(
    'PASS #264 cross-tenant media and project denial, read-only denial, invalid URLs, zero unexpected outbound calls',
  )

  const limit = await create(ownerCookie, 'read')
  for (let i = 0; i < 30; i++) assert.equal((await rpc(limit.token, 'ping')).status, 200)
  const throttled = await rpc(limit.token, 'ping')
  assert.equal(throttled.status, 429)
  assert(
    Number(throttled.headers.get('retry-after')) > 0 &&
      Number(throttled.headers.get('retry-after')) <= 60,
  )
  assert.equal((await rpc(write.token, 'ping')).status, 200)
  assert.equal((await manage(ownerCookie, 'DELETE', { id: limit.key.id })).status, 200)
  assert.equal((await rpc(limit.token, 'ping')).status, 401)
  assert.equal((await manage(ownerCookie, 'DELETE', { id: limit.key.id })).status, 200)
  assert(
    (await manage(ownerCookie, 'GET')).body.keys.find((key) => key.id === limit.key.id).lastUsedAt,
  )
  assert(
    getLegacyKey(),
    'set MCP_TEST_LEGACY_KEY and configure the test server with HARNESS_MCP_KEYS',
  )
  const legacy = await rpc(getLegacyKey(), 'tools/list', undefined, { path: '/api/harness-mcp' })
  assert.equal(legacy.status, 200)
  assert.equal(legacy.body.result.tools.length, 14)
  const legacySearch = await rpc(
    getLegacyKey(),
    'tools/call',
    {
      name: 'search_products',
      arguments: { query: 'Synthetic product' },
    },
    { path: '/api/harness-mcp' },
  )
  assert.equal(legacySearch.status, 200)
  assert(JSON.parse(legacySearch.body.result.content[0].text).products.length > 0)
  assert.equal(
    (await rpc(read.token, 'tools/list', undefined, { path: '/api/harness-mcp' })).status,
    401,
  )
  assert.equal((await rpc(getLegacyKey(), 'ping')).status, 401)
  console.log('PASS per-key limits, Retry-After, immediate revocation, legacy endpoint retained')

  if (process.env.MCP_TEST_SCREENSHOTS) {
    const directory = process.env.MCP_TEST_SCREENSHOTS
    await mkdir(directory, { recursive: true })
    browser = await chromium.launch()
    const context = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
      viewport: { width: 1366, height: 1024 },
    })
    await context.addCookies([
      {
        name: 'app-session',
        value: ownerCookie.slice('app-session='.length),
        url: base.origin,
        httpOnly: true,
      },
    ])
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(error.name))
    const floorLoaded = page.waitForResponse(
      (res) => new URL(res.url()).pathname === first.url && res.status() === 200,
    )
    assert.equal(
      (await page.goto(new URL(`/projects/${placedProject}/point-map`, base).href))?.status(),
      200,
    )
    assert.match((await floorLoaded).headers()['content-type'], /^image\//)
    const board = page.getByRole('application', { name: '画板' })
    await board.locator(`svg image[href="${first.url}"]`).waitFor({ state: 'visible' })
    await page.getByRole('button', { name: '一层平面图', exact: true }).click()
    await page.getByRole('menuitem', { name: new RegExp(first.sheetName) }).click()
    await page.waitForFunction(
      ({ x, y }) => {
        const markers = document.querySelectorAll('[aria-label="画板"] svg image')
        return Array.from(markers).some((image) => {
          const width = Number(image.getAttribute('width'))
          const height = Number(image.getAttribute('height'))
          const cx = Number(image.getAttribute('x')) + width / 2
          const cy = Number(image.getAttribute('y')) + height / 2
          return width > 0 && width < 100 && Math.hypot(cx - x, cy - y) < 12
        })
      },
      { x: ap.x + 20, y: ap.y },
    )
    await page.screenshot({ path: join(directory, 'mcp-floor-plan.png') })
    assert.equal((await page.goto(new URL('/settings', base).href))?.status(), 200)
    await page
      .getByRole('navigation', { name: '设置分区' })
      .getByRole('link', { name: 'MCP 接入' })
      .click()
    const section = page.locator('#settings-mcp')
    await section.getByText(/只读密钥可查看项目、图纸、点位和坐标规范/).waitFor()
    await section.getByRole('button', { name: '创建密钥' }).click()
    const secret = section.locator('[data-mcp-secret]')
    await secret.waitFor()
    const token = (await secret.textContent()).trim()
    secrets.push(token)
    assert(/^fm_mcp_[\w-]{43}$/.test(token))
    const clip = () => page.evaluate(() => navigator.clipboard.readText())
    await section.getByRole('button', { name: '复制密钥', exact: true }).click()
    assert((await clip()) === token, 'clipboard holds just-created secret')
    for (const name of ['Claude Desktop', 'Cursor', 'Codex']) {
      await section.getByRole('button', { name: `复制 ${name} 配置` }).click()
      await section.getByText(name + ' 配置已复制', { exact: true }).waitFor()
      const config = await clip()
      assert(
        config.includes(token) && config.includes(base.origin + '/api/mcp'),
        name + ' clipboard config',
      )
      const url = base.origin + '/api/mcp'
      const authorization = 'Bearer ' + token
      if (name === 'Claude Desktop') {
        const server = JSON.parse(config).mcpServers.fmkj
        assert(
          server.command === 'npx' &&
            server.args.join(' ') ===
              ['-y', 'mcp-remote', url, '--header', 'Authorization:${FMKJ_MCP_AUTH_HEADER}'].join(
                ' ',
              ),
        )
        assert(
          server.args.every((arg) => !/\s/.test(arg)) &&
            server.env.FMKJ_MCP_AUTH_HEADER === authorization,
        )
        if (process.env.MCP_TEST_CLAUDE_BRIDGE === '1') await verifyClaudeBridge(server, directory)
      } else if (name === 'Cursor') {
        assert(
          config ===
            JSON.stringify(
              { mcpServers: { fmkj: { url, headers: { Authorization: authorization } } } },
              null,
              2,
            ),
        )
      } else {
        assert(
          config ===
            `[mcp_servers.fmkj]\nurl = "${url}"\nhttp_headers = { Authorization = "${authorization}" }\n`,
        )
      }
    }
    await section
      .getByRole('heading', { name: 'MCP 接入' })
      .evaluate((element) => element.scrollIntoView({ block: 'start' }))
    await page.screenshot({
      path: join(directory, 'mcp-key-created.png'),
      mask: [secret],
      maskColor: '#253042',
    })
    await section.getByRole('button', { name: '关闭密钥展示' }).click()
    await secret.waitFor({ state: 'detached' })
    await page.reload()
    await section.getByRole('heading', { name: 'MCP 接入' }).waitFor()
    assert.equal(await secret.count(), 0, 'reload cannot retrieve a past key')
    const row = section.getByRole('row').filter({ hasText: token.slice(0, 11) })
    await row.getByRole('button', { name: '吊销' }).click()
    await row.getByText('已吊销', { exact: true }).waitFor()
    assert.equal((await rpc(token, 'ping')).status, 401)
    await section
      .getByRole('heading', { name: 'MCP 接入' })
      .evaluate((element) => element.scrollIntoView({ block: 'start' }))
    await page.screenshot({ path: join(directory, 'mcp-key-revoked.png') })
    assert.deepEqual(pageErrors, [], 'no Chromium runtime errors')
    console.log(
      'PASS Chromium settings route, create, four clipboard actions, one-time display, revoke, redacted screenshots',
    )
  }

  const persisted = (await db.query('SELECT * FROM mcp_api_keys')).rows
  assert.deepEqual(
    Object.keys(persisted[0]).sort(),
    [
      'id',
      'key_hash',
      'prefix',
      'user_id',
      'scope',
      'revoked_at',
      'last_used_at',
      'updated_at',
      'created_at',
    ].sort(),
    'only credential metadata columns are stored',
  )
  const stored = JSON.stringify(persisted)
  for (const secret of secrets) {
    assert(!stored.includes(secret), 'database contains no plaintext key')
    const digest = createHash('sha256').update(secret).digest('hex')
    assert(
      persisted.some((key) => key.key_hash === digest && key.prefix === secret.slice(0, 11)),
      'matching hash and prefix exist',
    )
  }
  console.log('PASS PostgreSQL holds only the matching hashes and short prefixes')
} finally {
  await browser?.close()
  await db.end()
}
