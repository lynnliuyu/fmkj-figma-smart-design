import assert from 'node:assert/strict'

const base = process.env.QA_BASE_URL
assert.match(base ?? '', /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/)

async function call(path, { method = 'GET', body, token, status = 200 } = {}) {
  const res = await fetch(base + '/mp/v1' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  assert.equal(res.status, status, `${method} ${path.replace(/d1_[\w.-]+/, '<ticket>')}`)
  const json = await res.json()
  assert.equal(json.ok, status === 200)
  return status === 200 ? json.data : json
}

const { token } = await call('/need-leads')
const path = `/need-leads/${token}`
const catalog = await call('/need-leads/catalog')
assert.ok(catalog.options.houseTypes.length)
assert.equal(catalog.entries.find(({ key }) => key === 'budget').title, '预算偏好')
await call(path, { status: 404 })
const save = (answers, revision) =>
  call('/need-leads', { method: 'POST', body: { token, revision, answers } })
const preview = (revision) => call(path + '/structure', { method: 'POST', body: { revision } })
const submit = (revision, community, phone = '13800000000') =>
  call(path + '/submit', {
    method: 'POST',
    body: { revision, community, phone },
  })
const project = async (id) => (await call('/owner/project/' + id, { token })).project

const draft = await save({ house: { bedrooms: 1 }, ecosystem: { primary: 'apple' } })
assert.equal((await call(path)).revision, draft.revision)
const estimate = await preview(draft.revision)
assert.equal(estimate.structured.house.bedrooms, 1)
assert.equal(estimate.status, 'draft')
assert.equal(estimate.projectId, null)
for (const phone of [
  undefined,
  '',
  '123',
  '1380000000',
  '138000000000',
  '1380000000a',
  '+861380000000a',
  ' 123 ',
  '138 0000 0000',
]) {
  const failed = await call(path + '/submit', {
    method: 'POST',
    body: { revision: draft.revision, community: '松风花园', phone },
    status: 400,
  })
  assert.equal(failed.error, '请输入有效的 11 位手机号')
  const unchanged = await call(path)
  assert.equal(unchanged.revision, draft.revision)
  assert.equal(unchanged.projectId, null)
  assert.equal(unchanged.status, 'draft')
}
console.log('PASS 9 类非法号码返回 400，需求单版本、草稿状态和项目关联不变')
const first = await submit(draft.revision, '松风花园', ' +86 13800000000 ')
assert.equal(first.total, estimate.pricing.totals.total)
const reopened = await preview(first.revision)
assert.equal(reopened.status, 'converted')
assert.equal(reopened.projectId, first.projectId)
const before = await project(first.projectId)
assert.equal(before.community, '松风花园')
assert.equal(before.platform, 'Apple Home')
console.log('PASS 首次提交映射 Apple Home、清单重开回显已提交')

const edited = await save(
  { house: { bedrooms: 6 }, ecosystem: { primary: 'harmony' } },
  first.revision,
)
assert.equal((await preview(edited.revision)).structured.house.bedrooms, 6)
const second = await submit(edited.revision, '青禾花园', ' 13800000000 ')
assert.equal(second.projectId, first.projectId)
const after = await project(second.projectId)
assert.equal(after.community, '青禾花园')
assert.equal(after.platform, '华为鸿蒙智家')
await call(path + '/structure', { method: 'POST', body: { revision: draft.revision }, status: 409 })
const retry = await submit(edited.revision, '该重试无需写入')
assert.deepEqual(retry, second)
assert.equal((await project(second.projectId)).community, '青禾花园')
console.log('PASS 二次提交更新同一项目的小区和生态，旧提交重试保持幂等')
