#!/usr/bin/env bash
# #228 复跑：隔离 PG17 + 生产构建 + 真实 structure 接口 → 用 wcc 编译的模板和原 Page.load 渲染费用区。
# 证据只写到仓库之外（或 .artifacts/），不要写进被 lint 扫描的源码目录。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
out=${1:?Pass an evidence directory outside the repository worktree}
mkdir -p "$out"
out=$(cd "$out" && pwd)
[[ ! -e "$out/api-summary.json" ]]
port=${QA_APP_PORT:?Set QA_APP_PORT to a free loopback port}
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port != 55432 ]]
lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null && { echo 'port busy' >&2; exit 1; }
wcc=/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec/wcc
[[ -x $wcc ]]

pg=eevee-228-$(openssl rand -hex 4)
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
export PAYLOAD_DB_PUSH=false NEXT_TELEMETRY_DISABLED=1
export PUBLIC_URL="http://127.0.0.1:$port"
export MEDIA_DIR="$out/media"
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

# 照明 + 安防 + 窗帘（#228 复跑场景）
node --input-type=module - "$out" <<'JS'
import { writeFileSync } from 'node:fs'
const call = async (path, body) => {
  const res = await fetch(process.env.PUBLIC_URL + '/mp/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json()
  if (res.status !== 200) throw new Error(`${path} -> ${res.status} ${JSON.stringify(json)}`)
  return json.data
}
const out = process.argv[2]
const { token } = await call('/need-leads')
const answers = {
  house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 120, stage: 'rough' },
  lighting: { design: 'main' },
  level: { tier: 'light' },
  security: { camera: 'none', sensors: [] },
  sceneCards: ['lighting', 'security', 'curtain'],
}
const saved = await call('/need-leads', { token, source: 'scene', answers })
const structure = await call(`/need-leads/${token}/structure`, { revision: saved.revision })
writeFileSync(`${out}/api-structure.json`, JSON.stringify({
  ...structure,
  token,
  revision: saved.revision,
}, null, 2) + '\n')
writeFileSync(`${out}/api-summary.json`, JSON.stringify({
  equipment: structure.pricing.totals.equipment,
  install: structure.pricing.totals.install,
  total: structure.pricing.totals.total,
  pendingPrice: structure.pricing.pendingPrice,
}, null, 2) + '\n')
console.log(JSON.stringify({ equipment: structure.pricing.totals.equipment, total: structure.pricing.totals.total, pending: structure.pricing.pendingPrice.length }))
JS

mkdir -p "$out/render-candidate" "$out/render-baseline"
cp miniprogram/pages/need-result/index.wxml "$out/render-candidate/"
git show "origin/main:miniprogram/pages/need-result/index.wxml" > "$out/render-baseline/index.wxml"
git show "origin/main:miniprogram/pages/need-result/index.js" > "$out/render-baseline/index.js"
cp miniprogram/pages/need-result/index.js "$out/render-candidate/index.js"
cp miniprogram/utils/format.js "$out/render-candidate/format.js"
git show "origin/main:miniprogram/utils/format.js" > "$out/render-baseline/format.js"
(cd "$out/render-candidate" && "$wcc" index.wxml > template.js)
(cd "$out/render-baseline" && "$wcc" index.wxml > template.js)

node --input-type=module - "$out" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
const out = process.argv[2]
const response = JSON.parse(readFileSync(`${out}/api-structure.json`, 'utf8'))
const pricing = response.pricing
const expectedNames = ['智能网关', '双键开关', '窗帘电轨']

function render(dir) {
  const format = { exports: {} }
  runInNewContext(readFileSync(`${dir}/format.js`, 'utf8'), { module: format, exports: format.exports })
  let page = { data: {} }
  runInNewContext(readFileSync(`${dir}/index.js`, 'utf8'), {
    Page: (config) => { page = { ...config, data: { ...(config.data || {}) } } },
    require: () => ({ request: async () => response, toast() {}, feeView: format.exports.feeView, isOwner: () => false }),
    wx: { getStorageSync: () => '', setStorageSync() {}, navigateTo() {}, redirectTo() {}, navigateBack() {} },
    setTimeout, clearTimeout,
  })
  page.setData = (patch) => Object.assign(page.data, patch)
  const framework = { window: {}, console }
  runInNewContext(readFileSync(`${dir}/template.js`, 'utf8'), framework)
  return { page, template: framework.$gwx('index.wxml') }
}

const text = (node) => (node == null ? '' : typeof node !== 'object' ? String(node) : (node.children || []).map(text).join(' '))

const candidate = render(`${out}/render-candidate`)
await candidate.page.onLoad({ token: response.token, revision: response.revision })
const candidateTree = candidate.template(candidate.page.data)
const candidateText = text(candidateTree).replace(/\s+/g, ' ')
writeFileSync(`${out}/rendered-candidate.txt`, candidateText + '\n')

const baseline = render(`${out}/render-baseline`)
await baseline.page.onLoad({ token: response.token, revision: response.revision })
const baselineText = text(baseline.template(baseline.page.data)).replace(/\s+/g, ' ')
writeFileSync(`${out}/rendered-baseline.txt`, baselineText + '\n')

assert.equal(pricing.totals.equipment, 0)
assert.equal(pricing.totals.total, pricing.totals.install)
assert.ok(baselineText.includes('¥0'), 'baseline must show the ¥0 equipment bug')
assert.ok(baselineText.includes('③ 合计 ¥3708'), 'baseline must call the labour fee 合计')
assert.ok(!candidateText.includes('¥0'), 'candidate must not render ¥0 equipment')
assert.ok(candidateText.includes(`① 设备费 待报价（${pricing.pendingPrice.length} 类设备需现场核价）`))
assert.ok(candidateText.includes('③ 人工费合计 ¥3,708'))
assert.ok(candidateText.includes('以上为安装调试费，设备费需现场核价后补齐。'))
assert.ok(!candidateText.includes('③ 合计'), 'candidate total is no longer a bare 合计')
for (const name of expectedNames) assert.ok(candidateText.includes(name), `pending list must show ${name}`)
assert.ok(!/gateway|switch-2|curtain-track/.test(candidateText), 'no internal device codes shown')

const result = {
  equipment: pricing.totals.equipment,
  install: pricing.totals.install,
  total: pricing.totals.total,
  pendingPriceCount: pricing.pendingPrice.length,
  pendingNames: pricing.pendingPrice.map((p) => p.name),
  baseline: { showsZeroEquipment: true, callsLabourTotal: '③ 合计 ¥3708' },
  candidate: {
    equipmentFeeLine: `① 设备费 待报价（${pricing.pendingPrice.length} 类设备需现场核价）`,
    totalLabel: '人工费合计',
    totalText: '¥3,708',
    pendingNames: expectedNames,
    internalCodesHidden: true,
  },
}
writeFileSync(`${out}/render-results.json`, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))
JS

# ── 判据 3：三类设备补齐参考价后，合计自动恢复真实全包价 ──
cat > scripts/.qa-228-prices.ts <<'TS'
import { getPayload } from 'payload'
import config from '../src/payload.selfhost.config'

const payload = await getPayload({ config })
try {
  const brand = await payload.create({ collection: 'brands', overrideAccess: true, data: { name: 'QA 228 参考价', slug: 'qa-228-prices' } })
  for (const deviceType of ['gateway', 'switch-2', 'curtain-track'] as const) {
    await payload.create({ collection: 'products', overrideAccess: true, data: {
      name: 'QA 228 ' + deviceType, sku: 'QA228-' + deviceType, deviceType,
      brand: brand.id, status: 'active', price: 1, cost: 1, unit: '个', marketPrice: 500,
    } })
  }
} finally {
  await payload.db.destroy?.()
}
TS
pnpm exec payload run --input '{"scriptPath":"scripts/.qa-228-prices.ts"}' > "$out/fixture-prices.log" 2>&1
rm -f scripts/.qa-228-prices.ts

node --input-type=module - "$out" <<'JS'
import { writeFileSync } from 'node:fs'
const call = async (path, body) => {
  const res = await fetch(process.env.PUBLIC_URL + '/mp/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json()
  if (res.status !== 200) throw new Error(`${path} -> ${res.status}`)
  return json.data
}
const out = process.argv[2]
const { token } = await call('/need-leads')
const answers = {
  house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 120, stage: 'rough' },
  lighting: { design: 'main' },
  level: { tier: 'light' },
  security: { camera: 'none', sensors: [] },
  sceneCards: ['lighting', 'security', 'curtain'],
}
const saved = await call('/need-leads', { token, source: 'scene', answers })
const structure = await call(`/need-leads/${token}/structure`, { revision: saved.revision })
writeFileSync(`${out}/api-structure-priced.json`, JSON.stringify({ ...structure, token, revision: saved.revision }, null, 2) + '\n')
writeFileSync(`${out}/api-summary-priced.json`, JSON.stringify({
  equipment: structure.pricing.totals.equipment,
  install: structure.pricing.totals.install,
  total: structure.pricing.totals.total,
  pendingPriceCount: structure.pricing.pendingPrice.length,
}, null, 2) + '\n')
console.log(JSON.stringify({ pricedEquipment: structure.pricing.totals.equipment, pricedTotal: structure.pricing.totals.total, pricedPending: structure.pricing.pendingPrice.length }))
JS

node --input-type=module - "$out" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
const out = process.argv[2]
const response = JSON.parse(readFileSync(`${out}/api-structure-priced.json`, 'utf8'))
const summary = JSON.parse(readFileSync(`${out}/api-summary-priced.json`, 'utf8'))
assert.equal(summary.pendingPriceCount, 0)
assert.ok(summary.equipment > 0)
assert.equal(summary.total, summary.equipment + summary.install)
const format = { exports: {} }
runInNewContext(readFileSync(`${out}/render-candidate/format.js`, 'utf8'), { module: format, exports: format.exports })
let page = { data: {} }
runInNewContext(readFileSync(`${out}/render-candidate/index.js`, 'utf8'), {
  Page: (config) => { page = { ...config, data: { ...(config.data || {}) } } },
  require: () => ({ request: async () => response, toast() {}, feeView: format.exports.feeView, isOwner: () => false }),
  wx: { getStorageSync: () => '', setStorageSync() {}, navigateTo() {}, redirectTo() {}, navigateBack() {} },
  setTimeout, clearTimeout,
})
page.setData = (patch) => Object.assign(page.data, patch)
const framework = { window: {}, console }
runInNewContext(readFileSync(`${out}/render-candidate/template.js`, 'utf8'), framework)
await page.onLoad({ token: response.token, revision: response.revision })
const text = (node) => (node == null ? '' : typeof node !== 'object' ? String(node) : (node.children || []).map(text).join(' '))
const rendered = text(framework.$gwx('index.wxml')(page.data)).replace(/\s+/g, ' ')
writeFileSync(`${out}/rendered-priced.txt`, rendered + '\n')
assert.ok(rendered.includes('③ 合计 ¥'))
assert.ok(!rendered.includes('待报价'))
assert.ok(!rendered.includes('人工费合计'))
writeFileSync(`${out}/render-results-priced.json`, JSON.stringify({ summary, totalLabel: '合计', noPendingCopy: true }, null, 2) + '\n')
console.log(JSON.stringify({ priced: true, equipment: summary.equipment, total: summary.total, label: '合计' }))
JS
