import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

// Connect only to the QA simulator copy configured with this loopback API.
const base = process.env.QA_BASE_URL
assert.match(base ?? '', /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/)
const automator = createRequire(import.meta.url)(process.env.QA_AUTOMATOR_MODULE)
const wsEndpoint = process.env.QA_AUTOMATOR_WS
assert.match(wsEndpoint ?? '', /^ws:\/\/127\.0\.0\.1:\d+$/)
const app = await automator.connect({ wsEndpoint })
const out = process.argv[2]

async function until(check, label) {
  for (let i = 0; i < 60; i++) {
    const result = await check()
    if (result) return result
    await wait(200)
  }
  throw new Error(`Simulator timed out: ${label} (page ${(await app.currentPage()).path})`)
}
const pageIs = (route) =>
  until(async () => {
    const page = await app.currentPage()
    return page.path === `pages/${route}/index` && page
  }, route)
const element = (page, selector) => until(() => page.$(selector), `${page.path} ${selector}`)
const screenshot = (name) => app.screenshot({ path: join(out, `mp-${name}.png`) })
const tapText = async (page, text) => {
  const elements = [...(await page.$$('button')), ...(await page.$$('.list-item'))]
  for (const entry of elements) {
    if ((await entry.text()).includes(text)) return entry.tap()
  }
  assert.fail(`${page.path}: no button or row containing ${text}`)
}

async function request(path, body) {
  const res = await fetch(
    base + '/mp/v1' + path,
    body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  )
  assert.equal(res.status, 200)
  return (await res.json()).data
}

try {
  const { token } = await request('/need-leads')
  const draft = await request('/need-leads', {
    token,
    answers: { house: { type: 'flat', bedrooms: 1, livingRooms: 1, area: 60 } },
  })
  await app.evaluate(() => {
    wx.removeStorageSync('fmkj_mp_token')
    wx.removeStorageSync('fmkj_need_draft_v2')
    wx.removeStorageSync('fmkj_need_answers')
    wx.setStorageSync('fmkj_mp_identity', 'owner')
  })
  await app.evaluate((ticket) => wx.setStorageSync('fmkj_need_token', ticket), token)

  await app.reLaunch('/pages/plans/index')
  let page = await pageIs('plans')
  await until(
    async () => (await page.data()).houseText === '平层 · 1 室 · 1 厅 · 60㎡',
    'draft house summary',
  )
  await screenshot('plans-draft')

  const bar = await element(page, '#owner-tabbar')
  const tabs = await bar.$$('.tab')
  assert.equal(tabs.length, 4)
  const pageId = (await page.data()).__webviewId__
  await tabs[0].tap()
  assert.equal((await (await app.currentPage()).data()).__webviewId__, pageId)
  await tabs[1].tap()
  page = await pageIs('need-result')
  await until(
    async () => (await page.data()).revision === draft.revision && (await page.data()).result,
    'token-only result',
  )
  await app.navigateBack()
  page = await pageIs('lists')
  await wait(300)
  assert.equal((await app.currentPage()).path, 'pages/lists/index')
  await tapText(page, '打开清单')
  page = await pageIs('need-result')
  await until(async () => (await page.data()).result, 'result after reopening')
  await tapText(page, '返回修改')
  page = await pageIs('need')
  await until(async () => {
    const data = await page.data()
    return !data.loading && !data.restoring && data.answers.house.bedrooms === 1
  }, 'restore token on return')
  await (await element(page, '[data-key="wizard"]')).tap()
  await until(async () => (await page.data()).entry === 'wizard', 'questionnaire selected')
  const roomChoices = await page.$$('[data-field="bedrooms"]')
  assert.deepEqual(await Promise.all(roomChoices.map((item) => item.text())), [
    '1 室',
    '2 室',
    '3 室',
    '4 室',
    '5 室',
    '6 室+',
  ])
  await screenshot('need-rooms')
  console.log('PASS 看清单点击、系统返回停在 Tab、返回修改直达填表并恢复户型')

  await app.reLaunch('/pages/mine/index')
  page = await pageIs('mine')
  await until(async () => (await page.data()).identityLabel === '业主版', 'mine owner mode')
  assert.ok(await page.$('.hero'))
  assert.equal(await page.$('.profile'), null)
  assert.equal(await page.$('[bindtap="scanWebLogin"]'), null)
  const mineText = (
    await Promise.all((await page.$$('.list-item')).map((item) => item.text()))
  ).join('\n')
  assert.doesNotMatch(mineText, /服务器|扫码登录电脑端/)
  await screenshot('mine-owner')
  await tapText(page, '切换身份')
  page = await pageIs('identity')
  await (await element(page, '.id-vendor')).tap()
  page = await pageIs('login')
  assert.equal(await app.evaluate(() => wx.getStorageSync('fmkj_mp_identity')), 'owner')
  await screenshot('login-owner-exit')
  await app.navigateBack()
  await pageIs('identity')
  await app.navigateBack()
  page = await pageIs('mine')
  await tapText(page, '切换身份')
  page = await pageIs('identity')
  await (await element(page, '.id-vendor')).tap()
  page = await pageIs('login')
  await tapText(page, '我是业主，免登录使用')
  await pageIs('plans')
  console.log('PASS 我的页业主视图、切换身份和登录页业主退路')

  await request(`/need-leads/${token}/submit`, {
    revision: draft.revision,
    phone: '13800000000',
    community: '松风花园',
  })
  await app.evaluate(() => wx.removeStorageSync('fmkj_need_draft_v2'))
  await app.reLaunch(`/pages/need-result/index?token=${token}`)
  page = await pageIs('need-result')
  await until(async () => (await page.data()).submitted, 'submitted view')
  assert.equal((await page.$$('input')).length, 0)
  assert.ok(await page.$('.done'))
  await app.pageScrollTo(5000)
  await wait(300)
  await screenshot('result-submitted')
  await tapText(page, '重新提交给顾问')
  await until(async () => (await page.data()).editingSubmission, 'explicit resubmit')
  assert.equal((await page.$$('input')).length, 2)
  console.log('PASS 已提交页回显与显式重提')

  await app.reLaunch('/pages/advisor/index')
  page = await pageIs('advisor')
  const company = await until(
    async () => (await page.data()).company,
    'advisor company information',
  )
  const contact = company.phone ? '拨打电话' : '微信客服'
  const advisorButtons = await Promise.all((await page.$$('button')).map((button) => button.text()))
  assert.ok(advisorButtons.some((text) => text.includes(contact)))
  await screenshot('advisor-contact')

  const { token: expired } = await request('/need-leads')
  await app.evaluate((ticket) => {
    wx.setStorageSync('fmkj_need_token', ticket)
    wx.setStorageSync('fmkj_need_draft_v2', {
      token: ticket,
      revision: 'expired',
      change: 1,
      confirmed: 1,
      pending: null,
      answers: { house: { type: 'flat', bedrooms: 1, livingRooms: 1, area: 60 } },
    })
  }, expired)
  await app.reLaunch('/pages/plans/index')
  page = await pageIs('plans')
  await until(async () => (await page.data()).expired, 'expired plan')
  await screenshot('plans-expired')
  await tapText(page, '重新填写需求')
  page = await pageIs('need')
  assert.equal(await app.evaluate(() => wx.getStorageSync('fmkj_need_token')), '')
  await until(async () => {
    const data = await page.data()
    return !data.loading && data.answers.house.bedrooms === 1
  }, 'retained draft answers')
  await tapText(page, '看清单和估算')
  page = await pageIs('need-result')
  const recovered = await until(async () => {
    const data = await page.data()
    return data.result && data
  }, 'regenerated result')
  assert.notEqual(recovered.token, expired)
  assert.equal(recovered.result.house.bedrooms, 1)
  console.log('PASS 顾问联系方式与 404 重填保留答案')
} finally {
  await app.evaluate(() => {
    for (const key of ['fmkj_need_token', 'fmkj_need_draft_v2', 'fmkj_mp_identity'])
      wx.removeStorageSync(key)
  })
  app.disconnect()
}
