// Runs against an isolated self-hosted build seeded with scripts/seed-smoke.ts.
import assert from 'node:assert/strict'
import sharp from 'sharp'

const base = process.env.SMOKE_BASE || 'http://localhost:3000'
const credentials = {
  email: process.env.SMOKE_EMAIL || 'demo@fmkj.local',
  password: process.env.SMOKE_PASS || 'demo12345',
}
const json = (body) => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})
const request = (path, options) => fetch(base + path, options)

const web = await request('/auth/login', { method: 'POST', ...json(credentials) })
assert.equal(web.status, 200)
const cookie = web.headers
  .getSetCookie()
  .find((value) => value.startsWith('app-session='))
  ?.split(';')[0]
assert.ok(cookie)
const mpPath = '/mp/v1'
const mp = await request(mpPath + '/auth/password', { method: 'POST', ...json(credentials) })
assert.equal(mp.status, 200)
const {
  data: { token },
} = await mp.json()
assert.ok(token)
const auth = { authorization: `Bearer ${token}` }
const mpPost = (path, body) =>
  request(mpPath + path, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const createQr = await request('/auth/wechat/qr', {
  method: 'POST',
  ...json({ preferMode: 'qrcode' }),
})
assert.equal(createQr.status, 200)
const { ticket } = await createQr.json()
const confirmations = await Promise.all([
  mpPost('/auth/qr-confirm', { ticket }),
  mpPost('/auth/qr-confirm', { ticket }),
])
assert.deepEqual(confirmations.map((res) => res.status).sort(), [200, 400])
const polls = await Promise.all(
  Array.from({ length: 2 }, () => request('/auth/wechat/qr?ticket=' + ticket)),
)
const results = await Promise.all(polls.map((res) => res.json()))
assert.deepEqual(results.map((result) => result.status).sort(), ['confirmed', 'expired'])
assert.equal(polls.filter((res) => res.headers.has('set-cookie')).length, 1)
console.log('PASS Web / mini-program sign-in and one-time QR confirmation and redemption')

for (const format of ['png', 'jpeg', 'webp']) {
  const form = new FormData()
  const image = await sharp({ create: { width: 12, height: 8, channels: 3, background: '#fff' } })
    .toFormat(format)
    .toBuffer()
  form.set('name', 'Issue 289 smoke test')
  form.set('logo', new Blob([image], { type: 'image/' + format }), 'logo.' + format)
  const saved = await request('/settings/company', {
    method: 'POST',
    headers: { cookie, origin: base },
    body: form,
  })
  assert.equal(saved.status, 200, await saved.text())
  const settings = await request('/settings', { headers: { cookie } })
  assert.equal(settings.status, 200)
  const paths = [
    ...(await settings.text()).matchAll(/\/api\/media\/file\/[a-z0-9-]+\.(?:png|jpeg|jpg|webp)/gi),
  ].map(([path]) => path)
  assert.ok(paths.length)
  const media = paths.find(
    (path) => path.endsWith('.' + format) || (format === 'jpeg' && path.endsWith('.jpg')),
  )
  assert.ok(media)
  const downloaded = await request(media)
  assert.equal(downloaded.status, 200)
  assert.match(downloaded.headers.get('content-security-policy') ?? '', /sandbox/)
  const metadata = await sharp(Buffer.from(await downloaded.arrayBuffer())).metadata()
  assert.deepEqual([metadata.format, metadata.width, metadata.height], [format, 12, 8])
  const head = await request(media, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.match(head.headers.get('content-security-policy') ?? '', /sandbox/)
}
console.log(
  'PASS company PNG, JPEG and WebP upload, stored image dimensions, GET/HEAD isolation headers',
)

const pdf = '%PDF-1.4\n%%EOF'
const exported = await request('/print/export-file?name=smoke.pdf', {
  method: 'POST',
  body: pdf,
  headers: { cookie, 'content-type': 'application/pdf' },
})
assert.equal(exported.status, 200)
const { url } = await exported.json()
const download = await request(url)
assert.equal(download.status, 200)
assert.equal(await download.text(), pdf)
console.log('PASS authenticated PDF export and download')

const makeProject = async () => {
  const res = await mpPost('/projects', { name: 'Issue 289 concurrency smoke' })
  assert.equal(res.status, 200)
  return (await res.json()).data.id
}
const makeContract = async () => {
  const id = await makeProject()
  const quote = await mpPost(`/projects/${id}/quotes`, {})
  assert.equal(quote.status, 200, `Could not create quote: ${await quote.clone().text()}`)
  const {
    data: { quoteId },
  } = await quote.json()
  const created = await mpPost(`/projects/${id}/contract`, { quoteId })
  assert.equal(created.status, 200, `Could not create contract: ${await created.clone().text()}`)
  const status = await request(`${mpPath}/projects/${id}/contract`, { headers: auth })
  assert.equal(status.status, 200)
  return (await status.json()).data.contract.number
}
const numbers = await Promise.all([makeContract(), makeContract()])
assert.equal(new Set(numbers).size, 2)
assert.ok(numbers.every((number) => /^HT\d{8}-\d+$/.test(number)))
console.log('PASS concurrent contracts get distinct daily numbers')

const id = await makeProject()
const shared = await request(`/projects/${id}/share`, { headers: { cookie } })
assert.equal(shared.status, 200)
const { shareConfig } = await shared.json()
assert.ok(shareConfig.token)
assert.equal(shareConfig.hasPassword, false)
assert.equal(Object.hasOwn(shareConfig, 'passwordHash'), false)
const sharedPdf = await request('/print/export-file', {
  method: 'POST',
  body: pdf,
  headers: {
    'content-type': 'application/pdf',
    'x-share-token': shareConfig.token,
    'x-share-project': id,
  },
})
assert.equal(sharedPdf.status, 200)
console.log('PASS unauthenticated PDF export with the project share token')

const current = await request(`/projects/${id}/point-map/data`, { headers: { cookie } })
assert.equal(current.status, 200)
const { revision } = await current.json()
const scene = (key) => ({
  elements: [{ id: key, type: 'rectangle', x: 1, y: 1, width: 12, height: 8 }],
})
const saves = await Promise.all(
  ['one', 'two'].map((key) =>
    request(`/projects/${id}/point-map/data`, {
      method: 'PUT',
      headers: { cookie, 'if-match': revision, 'content-type': 'application/json' },
      body: JSON.stringify(scene(key)),
    }),
  ),
)
assert.deepEqual(
  saves.map((res) => res.status).sort(),
  [200, 409],
  await Promise.all(saves.map((res) => res.clone().text())),
)
console.log(
  'PASS two edits against the same point-map revision yield one successful save and one conflict',
)
