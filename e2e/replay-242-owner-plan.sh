#!/usr/bin/env bash
# #242 复跑：隔离 PG17 + 生产构建 + 真实 HTTP，验证三个判据 + #228 兼容。
#   1) 有/无待查价设备时，业主版「我的方案」摘要文案正确（人工费 vs 预算约）
#   2) community 为空时没有前导「 · 」
#   3) pendingPrice[].name 在 structure 接口、落库、详情三处口径一致（中文类别名）
# 证据只写到仓库之外，避免被 lint/tsc 扫描。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
out=${1:?Pass an evidence directory outside the repository}
mkdir -p "$out"
out=$(cd "$out" && pwd)
[[ ! -e "$out/results.json" ]]
port=${QA_APP_PORT:?Set QA_APP_PORT to a free loopback port}
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port != 55432 ]]
lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null && { echo 'port busy' >&2; exit 1; }
wcc=/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec/wcc
[[ -x $wcc ]]

pg=eevee-242-$(openssl rand -hex 4)
pg_password=$(openssl rand -hex 20)
server_pid=
cleanup() {
  [[ -n $server_pid ]] && kill "$server_pid" 2>/dev/null || true
  docker stop "$pg" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker run -d --rm --name "$pg" -e POSTGRES_USER=eevee -e POSTGRES_DB=eevee \
  -e POSTGRES_PASSWORD="$pg_password" -p 127.0.0.1::5432 postgres:17-trixie >/dev/null
pg_port=$(docker port "$pg" 5432/tcp | awk -F: '{print $NF}')
[[ $pg_port != 55432 ]]
export DATABASE_URI="postgres://eevee:$pg_password@127.0.0.1:$pg_port/eevee"
export PAYLOAD_SECRET="$(openssl rand -hex 32)" PAYLOAD_CONFIG_PATH=src/payload.selfhost.config.ts
export PAYLOAD_DB_PUSH=false NEXT_TELEMETRY_DISABLED=1 MEDIA_DIR="$out/media"
export PUBLIC_URL="http://127.0.0.1:$port"
for i in $(seq 1 20); do docker exec "$pg" pg_isready -U eevee -d eevee >/dev/null 2>&1 && break; sleep 1; done

git rev-parse HEAD | tee "$out/sha.txt"
pnpm exec payload migrate > "$out/migrate.log" 2>&1
pnpm build > "$out/build.log" 2>&1
cp -R .next/static .next/standalone/.next/
cp -R public .next/standalone/
PORT="$port" HOSTNAME=127.0.0.1 node .next/standalone/server.js > "$out/app.log" 2>&1 &
server_pid=$!
for i in $(seq 1 25); do
  curl --max-time 2 -fsS -o /dev/null "$PUBLIC_URL/login" 2>/dev/null && break
  kill -0 "$server_pid"
  sleep 1
done
curl --max-time 2 -fsS -o /dev/null "$PUBLIC_URL/login"

node --input-type=module - "$out" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const out = process.argv[2]
const base = process.env.PUBLIC_URL + '/mp/v1'
const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  return { status: res.status, body: await res.json() }
}
const pass = ({ status, body }) => {
  assert.equal(status, 200, JSON.stringify(body))
  return body.data
}
const answers = {
  house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 120, stage: 'rough' },
  lighting: { design: 'main' },
  level: { tier: 'light' },
  security: { camera: 'none', sensors: [] },
  sceneCards: ['lighting', 'security', 'curtain'],
}

// 页面实际使用的 format.js（真源码，不是重写）
const format = { exports: {} }
runInNewContext(readFileSync('miniprogram/utils/format.js', 'utf8'), {
  module: format,
  exports: format.exports,
})
const { planMetaText } = format.exports

// ── 场景 A：有待查价设备（目录里没有参考价）────────────────
const { token } = pass(await call('/need-leads'))
const draft = pass(await call('/need-leads', { method: 'POST', body: { token, source: 'scene', answers } }))
const structure = pass(await call(`/need-leads/${token}/structure`, { method: 'POST', body: { revision: draft.revision } }))
assert.ok(structure.pricing.pendingPrice.length > 0)
const names = structure.pricing.pendingPrice.map((p) => p.name)
assert.deepEqual(names, ['智能网关', '双键开关', '窗帘电轨'])
assert.ok(!/gateway|switch-2|curtain-track/.test(names.join(',')))

const submit = pass(await call(`/need-leads/${token}/submit`, { method: 'POST', body: { revision: draft.revision } }))
const projectA = pass(await call(`/owner/project/${submit.projectId}`, { token })).project
const pendingA = structure.pricing.pendingPrice.length
const equipmentA = structure.pricing.totals.equipment
const metaA = planMetaText(projectA.community, projectA.budget, pendingA, equipmentA)

// 落库口径：需求单快照里的 pendingPrice 名字
const lead = pass(await call(`/need-leads/${token}`))
const storedNames = (lead.pricing.pendingPrice ?? []).map((p) => p.name)

const scenarioA = {
  pendingCount: pendingA,
  structureNames: names,
  storedNames,
  projectBudget: projectA.budget,
  metaText: metaA,
  labelsManualOnly: metaA.includes('人工费约') && metaA.includes('不含待查价设备'),
  noBudgetWording: !metaA.includes('预算约'),
}

// ── 场景 B：无待查价设备（给三类设备补参考价）────────────────
const { execFileSync } = await import('node:child_process')
writeFileSync('scripts/.qa-242-prices.ts', `import { getPayload } from 'payload'
import config from '../src/payload.selfhost.config'

const payload = await getPayload({ config })
try {
  const brand = await payload.create({ collection: 'brands', overrideAccess: true, data: { name: 'QA 242', slug: 'qa-242' } })
  for (const deviceType of ['gateway', 'switch-2', 'curtain-track'] as const) {
    await payload.create({ collection: 'products', overrideAccess: true, data: {
      name: 'QA 242 ' + deviceType, sku: 'QA242-' + deviceType, deviceType,
      brand: brand.id, status: 'active', price: 1, cost: 1, unit: '个', marketPrice: 500,
    } })
  }
} finally {
  await payload.db.destroy?.()
}
`)
execFileSync('pnpm', ['exec', 'payload', 'run', '--input', '{"scriptPath":"scripts/.qa-242-prices.ts"}'], { stdio: 'ignore' })
const { token: token2 } = pass(await call('/need-leads'))
const draft2 = pass(await call('/need-leads', { method: 'POST', body: { token: token2, source: 'scene', answers } }))
const structure2 = pass(await call(`/need-leads/${token2}/structure`, { method: 'POST', body: { revision: draft2.revision } }))
assert.equal(structure2.pricing.pendingPrice.length, 0)
const submit2 = pass(await call(`/need-leads/${token2}/submit`, { method: 'POST', body: { revision: draft2.revision } }))
const projectB = pass(await call(`/owner/project/${submit2.projectId}`, { token: token2 })).project
const metaB = planMetaText(projectB.community, projectB.budget, 0, structure2.pricing.totals.equipment)
const scenarioB = {
  pendingCount: 0,
  projectBudget: projectB.budget,
  metaText: metaB,
  normalBudgetWording: metaB.includes('预算约') && !metaB.includes('人工费'),
}

// ── 场景 B2：混合（部分设备有价 + 另有待查价）──────────────
// 独立验收 2026-12-01 用这个场景抓到「人工费约 ¥18,708」的误导文案。
writeFileSync('scripts/.qa-242-partial.ts', `import { getPayload } from 'payload'
import config from '../src/payload.selfhost.config'

const payload = await getPayload({ config })
try {
  // 场景 B 已给三类都配了参考价；这里先把 gateway 的参考价清掉，制造「部分有价 + 另有待查价」
  const all = await payload.find({ collection: 'products', overrideAccess: true, limit: 100, depth: 0 })
  for (const doc of all.docs) {
    if (doc.deviceType === 'gateway') {
      await payload.update({ collection: 'products', id: doc.id, overrideAccess: true, data: { marketPrice: null } })
    }
  }
  const brand = await payload.create({ collection: 'brands', overrideAccess: true, data: { name: 'QA 242b', slug: 'qa-242b' } })
  for (const deviceType of ['switch-2', 'curtain-track'] as const) {
    await payload.create({ collection: 'products', overrideAccess: true, data: {
      name: 'QA 242b ' + deviceType, sku: 'QA242B-' + deviceType, deviceType,
      brand: brand.id, status: 'active', price: 1, cost: 1, unit: '个', marketPrice: 500,
    } })
  }
} finally {
  await payload.db.destroy?.()
}
`)
execFileSync('pnpm', ['exec', 'payload', 'run', '--input', '{"scriptPath":"scripts/.qa-242-partial.ts"}'], { stdio: 'ignore' })
try { unlinkSync('scripts/.qa-242-partial.ts') } catch {}

const { token: token3 } = pass(await call('/need-leads'))
const draft3 = pass(await call('/need-leads', { method: 'POST', body: { token: token3, source: 'scene', answers } }))
const structure3 = pass(await call(`/need-leads/${token3}/structure`, { method: 'POST', body: { revision: draft3.revision } }))
const submit3 = pass(await call(`/need-leads/${token3}/submit`, { method: 'POST', body: { revision: draft3.revision } }))
const projectC = pass(await call(`/owner/project/${submit3.projectId}`, { token: token3 })).project
const pricing3 = structure3.pricing
const pending3 = pricing3.pendingPrice.length
const equipment3 = pricing3.totals.equipment
const metaC = planMetaText(projectC.community, projectC.budget, pending3, equipment3)
const feeC = format.exports.feeView(pricing3)
assert.ok(pending3 > 0 && equipment3 > 0, '混合场景必须同时有已定价与待查价设备')
assert.ok(metaC.includes('合计约'), `混合场景不能叫人工费：${metaC}`)
assert.ok(!metaC.includes('人工费约'))
assert.ok(metaC.includes('不含待查价设备'))
// 页面与清单页口径一致：同一份数据，卡片与 feeView 指向同一状态
assert.equal(feeC.totalLabel, '合计（不含待查价设备）')
assert.ok(metaC.includes(feeC.totalText))
const scenarioMixed = {
  pendingCount: pending3,
  equipment: equipment3,
  install: pricing3.totals.install,
  budget: projectC.budget,
  cardText: metaC,
  checklistLabel: feeC.totalLabel,
  checklistTotalText: feeC.totalText,
  sameState: feeC.kind === 'mixed' && metaC.includes('合计约'),
  noManualWording: !metaC.includes('人工费约'),
}

// ── 场景 C：community 为空（两个项目都没写小区）────────────
const scenarioC = {
  emptyCommunityA: projectA.community,
  emptyCommunityB: projectB.community,
  metaWithPending: planMetaText('', 3708, 3, 0),
  metaMixed: planMetaText('', 18708, 1, 15000),
  metaWithoutPending: planMetaText('', 19208, 0, 15500),
  noLeadingSeparator:
    !planMetaText('', 3708, 3, 0).startsWith('·') &&
    !planMetaText('', 18708, 1, 15000).startsWith('·') &&
    !planMetaText('', 19208, 0, 15500).startsWith('·'),
  noLeadingSpace: !planMetaText('', 3708, 3, 0).startsWith(' '),
}

// ── #228 兼容：清单页费用区文案不受影响 ────────────────────
const fee = format.exports.feeView(structure.pricing)
const compat228 = {
  equipmentText: fee.equipmentText,
  totalLabel: fee.totalLabel,
  stillMarksPending: fee.hasPending && fee.totalLabel === '人工费合计',
}

try { unlinkSync('scripts/.qa-242-prices.ts') } catch {}
const result = { sha: readFileSync(`${out}/sha.txt`, 'utf8').trim(), scenarioA, scenarioB, scenarioMixed, scenarioC, compat228 }
writeFileSync(`${out}/results.json`, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))
JS

# ── 真实模块栈：miniprogram/pages/plans/index.js + utils/request.js → 真实后端 ──
node --input-type=module - "$out" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const out = process.argv[2]
const base = process.env.PUBLIC_URL + '/mp/v1'
const read = (p) => readFileSync(`miniprogram/${p}`, 'utf8')
const sent = []

// 真实 request.js，只把 wx.request 接到真实后端（fetch）
const requestModule = { exports: {} }
const wx = {
  getStorageSync: () => '',
  setStorageSync: () => {},
  removeStorageSync: () => {},
  showToast: () => {},
  reLaunch: () => {},
  navigateTo: () => {},
  navigateBack: () => {},
  request(options) {
    sent.push({ url: options.url, header: options.header })
    fetch(options.url, {
      method: options.method || 'GET',
      headers: options.header,
      body: options.data ? JSON.stringify(options.data) : undefined,
      signal: AbortSignal.timeout(15_000),
    })
      .then(async (res) => options.success({ statusCode: res.status, data: await res.json() }))
      .catch((error) => options.fail(error))
  },
}
runInNewContext(read('utils/request.js'), {
  module: requestModule,
  exports: requestModule.exports,
  require: (id) =>
    id.endsWith('/config')
      ? { BASE_URL: process.env.PUBLIC_URL, API_PREFIX: '/mp/v1' }
      : {},
  wx,
  console,
  setTimeout,
  clearTimeout,
})
const formatModule = { exports: {} }
runInNewContext(read('utils/format.js'), { module: formatModule, exports: formatModule.exports })

async function runPlans(token) {
  sent.length = 0
  let page = {}
  runInNewContext(read('pages/plans/index.js'), {
    Page: (config) => {
      page = { ...config, data: { ...(config.data ?? {}) } }
      page.setData = (patch) => Object.assign(page.data, patch)
    },
    require: (id) => {
      if (id.endsWith('/request')) return requestModule.exports
      if (id.endsWith('/identity')) return { ownerNeedToken: () => token, ownerNeedRevision: () => 'rev' }
      if (id.endsWith('/format')) return formatModule.exports
      return {}
    },
    wx,
    getApp: () => ({ globalData: {}, touchData: () => {} }),
    console,
    setTimeout,
    clearTimeout,
  })
  await page.load()
  return page
}

// 造一份真实需求单（有待查价）+ 提交，拿到业主 token 与项目
const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body && JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}
const pass = ({ status, body }) => {
  assert.equal(status, 200, JSON.stringify(body))
  return body.data
}
const answers = {
  house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 120, stage: 'rough' },
  lighting: { design: 'main' },
  level: { tier: 'light' },
  security: { camera: 'none', sensors: [] },
  sceneCards: ['lighting', 'security', 'curtain'],
}
const { token } = pass(await call('/need-leads'))
const draft = pass(await call('/need-leads', { method: 'POST', body: { token, source: 'scene', answers } }))
pass(await call(`/need-leads/${token}/submit`, { method: 'POST', body: { revision: draft.revision } }))

const page = await runPlans(token)
const ownerCall = sent.find((s) => s.url.includes('/owner/project/'))
assert.ok(ownerCall, 'plans 页必须请求业主项目详情')
assert.equal(ownerCall.header.Authorization, 'Bearer ' + token)
assert.ok(page.data.project, '真实后端必须返回项目（否则就是 401）')
assert.ok(page.data.metaText.length > 0, 'metaText 不能为空')
assert.ok(page.data.metaText.includes('（不含待查价设备）'))

const live = {
  ownerRequestHeader: ownerCall.header.Authorization.replace(token, '<owner-token>'),
  projectLoaded: Boolean(page.data.project),
  projectName: page.data.project.name,
  metaText: page.data.metaText,
  status: page.data.status,
}
writeFileSync(`${out}/live-runtime.json`, JSON.stringify(live, null, 2) + '\n')
console.log(JSON.stringify(live, null, 2))
JS
