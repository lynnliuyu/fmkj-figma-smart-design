import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const base = new URL(process.env.QA_BASE_URL)
const database = new URL(process.env.DATABASE_URI)
assert.equal(process.env.QA_DISPOSABLE_DB, '1')
assert(base.hostname === '127.0.0.1' && database.hostname === '127.0.0.1')
assert(base.port && database.port && database.port !== '55432')
const { Client } = createRequire(import.meta.resolve('@payloadcms/db-postgres'))('pg')
const db = new Client({ connectionString: database.href })
const baseAnswers = {
  house: { bedrooms: 3, livingRooms: 2, area: 100 },
  ecosystem: { primary: 'mijia' },
}
const selected = {
  ...baseAnswers,
  budgetBand: 'b3',
  lighting: { design: 'partial', color: 'tunable' },
  level: { prefer: 'voice' },
  panels: { screenSwitch: true, centralScreen: 'wall' },
  scenes: ['home', 'movie'],
}

async function call(path, data, status = 200) {
  const reply = await fetch(new URL('/mp/v1' + path, base), {
    ...(data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : {}),
    signal: AbortSignal.timeout(10_000),
  })
  assert.equal(reply.status, status, `${path.split('/').at(-1)} response`)
  const body = await reply.json()
  return body.data
}
const save = (token, revision, answers) =>
  call('/need-leads', { token, revision, answers, includeEstimate: true })
const quantity = (result, type) =>
  result.structured.devices.find((device) => device.deviceType === type)?.qty ?? 0

async function seedCatalog() {
  const brand = randomUUID()
  await db.query(
    "INSERT INTO brands (id, name, slug) VALUES ($1, '合成验收品牌', 'need-estimator-qa')",
    [brand],
  )
  const entries = [
    ['switch-2', '米家双键开关', 100, '米家'],
    ['switch-2', 'Apple 双键开关', 360, 'Apple Home'],
    ['gateway', '米家网关', 400, '米家'],
    ['gateway', 'Apple 网关', 800, 'Apple Home'],
    ['ceiling-light', '暖光主灯', 4300, '米家'],
    ['ceiling-light', '冷暖主灯', 2200, '米家'],
    ['downlight', '冷暖筒灯', 300, '米家'],
    ['light-strip', '冷暖灯带（每米）', 100, '米家'],
    ['touch-panel', '带屏开关', 350, '米家'],
    ['touch-panel', '墙挂中控屏', 1200, '米家'],
    ['curtain-track', '窗帘电机', 350, '米家'],
    ['speaker', '语音音箱', 300, '米家'],
  ]
  for (const [index, [type, name, price, platform]] of entries.entries()) {
    const {
      rows: [p],
    } = await db.query(
      "INSERT INTO products (brand_id, device_type, name, sku, status, price, market_price, stock, unit) VALUES ($1,$2,$3,$4,'active',1,$5,1000,'个') RETURNING id",
      [brand, type, name, 'QA-259-' + index, price],
    )
    await db.query('INSERT INTO products_platforms ("order", parent_id, value) VALUES (1,$1,$2)', [
      p.id,
      platform,
    ])
  }
}

try {
  await db.connect()
  await seedCatalog()
  const { token } = await call('/need-leads')
  const path = `/need-leads/${token}`
  const low = await save(token, '', { ...baseAnswers, budgetBand: 'b1' })
  const high = await save(token, low.revision, { budgetBand: 'b3' })
  assert(quantity(high, 'smart-ceiling-light') > quantity(low, 'smart-ceiling-light'))
  assert(high.pricing.totals.total > low.pricing.totals.total)
  const apple = await save(token, high.revision, {
    ecosystem: { primary: 'apple' },
    budgetBand: null,
  })
  assert.equal(
    apple.pricing.equipment.find((line) => line.deviceType === 'switch-2').unitMarketPrice,
    360,
  )
  assert.equal(
    low.pricing.equipment.find((line) => line.deviceType === 'switch-2').unitMarketPrice,
    100,
  )
  const full = await save(token, apple.revision, selected)
  assert.equal(full.pricing.pendingPrice.length, 0)
  assert(quantity(full, 'screen-switch') > 0 && quantity(full, 'central-screen-wall') === 1)
  assert(quantity(full, 'smart-downlight') > 0 && quantity(full, 'smart-speaker') > 0)
  assert(full.structured.pendingScenes.some(({ key }) => key === 'av'))
  const edits = { 'curtain-track': 0 }
  const edited = await save(token, full.revision, { deviceEdits: edits })
  const replay = await save(token, full.revision, { deviceEdits: edits })
  assert.equal(replay.revision, edited.revision)
  assert.equal(quantity(edited, 'curtain-track'), 0)
  assert(edited.pricing.totals.total < full.pricing.totals.total)
  assert(
    edited.pricing.install.every(({ key }) => key !== 'curtain_track' && key !== 'curtain_motor'),
  )
  await call(
    '/need-leads',
    { token, revision: full.revision, answers: { deviceEdits: { 'curtain-track': 4 } } },
    409,
  )
  const preview = await call(path + '/structure', { revision: edited.revision })
  assert.deepEqual(preview.pricing, edited.pricing)
  const submitted = await call(path + '/submit', {
    revision: edited.revision,
    phone: '13800000000',
  })
  assert.equal(submitted.total, edited.pricing.totals.total)
  const {
    rows: [project],
  } = await db.query('SELECT need_summary, budget FROM projects WHERE id=$1', [submitted.projectId])
  assert.equal(Number(project.budget), submitted.total)
  for (const text of ['冷暖可调', '带屏开关', '客厅墙挂', '回家、观影', '语音音箱'])
    assert(project.need_summary.includes(text), text)
  console.log(
    `PASS #259 HTTP budget 1–2万: ${quantity(low, 'smart-ceiling-light')} lights / ¥${low.pricing.totals.total}; 4–8万: ${quantity(high, 'smart-ceiling-light')} lights / ¥${high.pricing.totals.total}; 米家开关 ¥100 / Apple Home ¥360`,
  )
  console.log(
    `PASS #259 HTTP budget-aware options; curtains ${quantity(full, 'curtain-track')}→0, ¥${full.pricing.totals.total}→¥${edited.pricing.totals.total}; retry idempotent, stale write 409, preview = submit = project summary`,
  )

  if (process.env.QA_AUTOMATOR_WS) {
    assert.match(process.env.QA_AUTOMATOR_WS, /^ws:\/\/127\.0\.0\.1:\d+$/)
    const automator = createRequire(import.meta.url)(process.env.QA_AUTOMATOR_MODULE)
    const app = await automator.connect({ wsEndpoint: process.env.QA_AUTOMATOR_WS })
    const out = process.argv[2]
    async function until(check, label) {
      for (let i = 0; i < 80; i++) {
        const value = await check()
        if (value) return value
        await wait(200)
      }
      throw new Error('Simulator timed out: ' + label)
    }
    try {
      const { token: simToken } = await call('/need-leads')
      await save(simToken, '', selected)
      await app.evaluate((ticket) => {
        wx.removeStorageSync('fmkj_mp_token')
        wx.removeStorageSync('fmkj_need_draft_v2')
        wx.setStorageSync('fmkj_mp_identity', 'owner')
        wx.setStorageSync('fmkj_need_token', ticket)
      }, simToken)
      await app.reLaunch('/pages/lists/index')
      const page = await until(async () => {
        const current = await app.currentPage()
        return (
          current.path === 'pages/need-result/index' && (await current.data()).result && current
        )
      }, '清单 Tab 打开实际结果页')
      const before = await page.data()
      const beforeQty = quantity({ structured: before.result }, 'curtain-track')
      const beforeTotal = before.pricing.totals.total
      const edit = (delta) => page.$(`button[data-type="curtain-track"][data-delta="${delta}"]`)
      await (await edit(-1)).tap()
      const reduced = await until(async () => {
        const data = await page.data()
        return (
          !data.savingQuantity &&
          quantity({ structured: data.result }, 'curtain-track') === beforeQty - 1 &&
          data
        )
      }, '减一后服务端估算回显')
      assert(reduced.pricing.totals.total < beforeTotal)
      assert.match(
        await (await page.$('.est-num')).text(),
        new RegExp(String(reduced.pricing.totals.total).replace(/(?=(\d{3})+$)(?!^)/g, ',')),
      )
      await app.screenshot({ path: join(out, 'mp-259-reduced.png') })
      await (await edit(1)).tap()
      const restored = await until(async () => {
        const data = await page.data()
        return !data.savingQuantity && data.pricing.totals.total === beforeTotal && data
      }, '加一后原估算恢复')
      await app.navigateBack()
      const lists = await app.currentPage()
      assert.equal(lists.path, 'pages/lists/index')
      await (await lists.$('button')).tap()
      const reopened = await until(async () => {
        const current = await app.currentPage()
        return (
          current.path === 'pages/need-result/index' &&
          (await current.data()).result &&
          (await current.data())
        )
      }, '重开清单')
      assert.equal(reopened.revision, restored.revision)
      assert.equal(reopened.pricing.totals.total, beforeTotal)
      const saved = await call(`/need-leads/${simToken}`)
      assert.equal(saved.answers.deviceEdits['curtain-track'], beforeQty)
      await app.screenshot({ path: join(out, 'mp-259-reopened.png') })
      console.log(
        `PASS #259 WeChat DevTools: quantity ${beforeQty}→${beforeQty - 1}→${beforeQty}; estimate ¥${beforeTotal}→¥${reduced.pricing.totals.total}→¥${beforeTotal}; reopened list confirms saved revision`,
      )
    } finally {
      app.disconnect()
    }
  }
} finally {
  await db.end()
}
