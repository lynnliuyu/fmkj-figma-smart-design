#!/usr/bin/env bash
# #233 复跑：隔离 PG17 + 生产构建 + 真实 HTTP，验证两条边界缺陷 + #232 回归。
#   1) 销售备注 1990 字 → 业主提交仍成功，摘要与预算更新，销售备注不丢失
#   2) 首次提交响应丢失 → 同一 revision 重发返回同一 projectId，不报错，项目数仍为 1
#   3) converted 需求单改答案后重提 → 新答案真的进项目（防 #243 的假阳性）
# 证据只写到仓库之外，避免被 lint/tsc 扫描。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
out=${1:?Pass an evidence directory outside the repository}
mkdir -p "$out"
out=$(cd "$out" && pwd)
[[ ! -e "$out/boundaries.json" ]]
port=${QA_APP_PORT:?Set QA_APP_PORT to a free loopback port}
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port != 55432 ]]
lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null && { echo 'port busy' >&2; exit 1; }

pg=eevee-233-$(openssl rand -hex 4)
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
export QA_SALES_PASSWORD="$(openssl rand -hex 20)"
for i in $(seq 1 20); do docker exec "$pg" pg_isready -U eevee -d eevee >/dev/null 2>&1 && break; sleep 1; done

git rev-parse HEAD | tee "$out/sha.txt"
pnpm exec payload migrate > "$out/migrate.log" 2>&1
NEW_PASSWORD="$QA_SALES_PASSWORD" pnpm exec payload run --input '{"scriptPath":"scripts/set-password.ts","scriptArgs":["users","sales-a@qa.invalid"]}' > "$out/fixture.log" 2>&1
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
import { readFileSync, writeFileSync } from 'node:fs'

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
const answersFor = (bedrooms, area) => ({
  house: { type: 'flat', bedrooms, livingRooms: 2, area, stage: 'rough' },
  lighting: { design: 'main' },
  level: { tier: 'light' },
  security: { camera: 'none', sensors: [] },
  sceneCards: ['lighting', 'security', 'curtain'],
})

async function newDraft(answers) {
  const { token } = pass(await call('/need-leads'))
  const draft = pass(await call('/need-leads', { method: 'POST', body: { token, source: 'scene', answers } }))
  return { token, revision: draft.revision }
}
async function submit(draft) {
  const res = await call(`/need-leads/${draft.token}/submit`, { method: 'POST', body: { revision: draft.revision } })
  const ok = res.status === 200 && res.body?.ok !== false
  if (ok && res.body.data?.revision) {
    draft.retryRevision = draft.revision // 保留提交前的旧 revision，供「响应丢失重试」用例
    draft.revision = res.body.data.revision
  }
  return { status: res.status, body: res.body, data: ok ? res.body.data : null }
}
/** 从接口重新读项目：断言必须基于落库后的真实记录，不能复用提交响应里的快照。 */
async function readProject(projectId, salesToken) {
  return pass(await call(`/projects/${projectId}`, { token: salesToken })).project
}
async function saveAnswers(draft, answers) {
  // 任何对需求单的写（含提交本身）都会改版本号；保存前先取当前值，避免用过期 revision。
  draft.revision = pass(await call(`/need-leads/${draft.token}`)).revision
  const res = await call('/need-leads', {
    method: 'POST',
    body: { token: draft.token, revision: draft.revision, source: 'scene', answers },
  })
  if (res.status !== 200) {
    console.error('saveAnswers failed', JSON.stringify({ status: res.status, body: res.body, sent: draft.revision }))
  }
  const data = pass(res)
  draft.revision = data.revision // 保存同样会改版本号，后续提交必须用最新的
  return data
}

const sales = pass(await call('/auth/password', {
  method: 'POST',
  body: { email: 'sales-a@qa.invalid', password: process.env.QA_SALES_PASSWORD },
}))

// ── 判据 1：销售备注 1990 字时业主仍能提交 ─────────────────
const first = await newDraft(answersFor(3, 120))
const firstSubmit = pass(await submit(first)) // submit() 内已把新 revision 写回 first
const projectId = firstSubmit.projectId
const projectPath = `/projects/${projectId}`
const pool = pass(await call(`${projectPath}?view=unassigned`, { token: sales.token }))
assert.equal((await call(`${projectPath}/claim`, {
  method: 'POST', token: sales.token, body: { ticket: pool.unassigned.claimTicket },
})).status, 200)

const longNotes = '备注'.repeat(995) // 1990 字
assert.equal((await call(projectPath, {
  method: 'PUT', token: sales.token,
  body: { name: '边界测试项目', community: '边界小区', customerPhone: '00012345678', budget: firstSubmit.total, notes: longNotes },
})).status, 200)

// 业主改成 4 室 / 160㎡ 再提交（converted 状态下的真实重提）
const draft2 = await saveAnswers(first, answersFor(4, 160))
const secondSubmit = await submit(draft2)
const secondData = pass(secondSubmit)
assert.equal(secondData.projectId, projectId)

const afterSecond = await readProject(projectId, sales.token)
assert.equal(afterSecond.notes, longNotes, '销售备注必须原样保留')
assert.equal(afterSecond.notes.length, 1990)
// 必须断言「新」摘要内容，旧值 3室2厅 不能算通过
assert.ok(afterSecond.needSummary?.includes('4室2厅'), `摘要未更新到 4室2厅：${afterSecond.needSummary}`)
assert.ok(!afterSecond.needSummary?.includes('3室2厅'), '摘要不能还是旧的 3室2厅')
assert.notEqual(afterSecond.budget, firstSubmit.total, '预算必须随新答案变化')

const firstBoundary = {
  salesNotesLength: afterSecond.notes.length,
  salesNotesPreserved: afterSecond.notes === longNotes,
  summaryBefore: firstSubmit.total,
  summaryAfter: afterSecond.needSummary,
  summaryUpdatedToNewAnswers: afterSecond.needSummary.includes('4室2厅'),
  summaryNoLongerOld: !afterSecond.needSummary.includes('3室2厅'),
  budgetBefore: firstSubmit.total,
  budgetAfter: afterSecond.budget,
  budgetChanged: afterSecond.budget !== firstSubmit.total,
  resubmitStatus: secondSubmit.status,
}

// ── 判据 2：首次提交响应丢失后重试 ────────────────────────
const fresh = await newDraft(answersFor(3, 120))
const freshSubmit = pass(await submit(fresh))
const countBefore = pass(await call('/projects?status=all&limit=50', { token: sales.token })).total
// 响应丢失后的重试：客户端手里仍是**提交前**的 revision，所以这里用 firstSubmit 之前的那个值。
const staleRevision = { token: fresh.token, revision: fresh.retryRevision }
const retry = await submit(staleRevision)
const retryData = pass(retry)
const countAfter = pass(await call('/projects?status=all&limit=50', { token: sales.token })).total
assert.equal(retry.status, 200, '重试必须成功，不能报 DRAFT_CHANGED')
assert.equal(retryData.projectId, freshSubmit.projectId, '重试必须返回同一个 projectId')
assert.equal(countAfter, countBefore, '项目数不能增加')

const secondBoundary = {
  firstSubmitProjectId: freshSubmit.projectId,
  retryStatus: retry.status,
  retryProjectId: retryData.projectId,
  sameProject: retryData.projectId === freshSubmit.projectId,
  projectCountBefore: countBefore,
  projectCountAfter: countAfter,
  errorCode: retry.body.error ?? null,
}

// ── 判据 3（#232 回归）：converted 需求单改答案重提，报价与销售追加备注保留 ──
const regression = await newDraft(answersFor(3, 120))
const regressionSubmit = pass(await submit(regression)) // submit() 内已把新 revision 写回 regression
const regressionId = regressionSubmit.projectId
const regressionPath = `/projects/${regressionId}`
const regressionPool = pass(await call(`${regressionPath}?view=unassigned`, { token: sales.token }))
await call(`${regressionPath}/claim`, {
  method: 'POST', token: sales.token, body: { ticket: regressionPool.unassigned.claimTicket },
})
await call(regressionPath, {
  method: 'PUT', token: sales.token,
  body: { name: '回归项目', community: '回归小区', budget: regressionSubmit.total, notes: '销售：客户要双控' },
})
const regressionDraft = await saveAnswers(regression, answersFor(5, 200))
const regressionResubmit = pass(await submit(regressionDraft))
assert.equal(regressionResubmit.projectId, regressionId)
const afterRegression = await readProject(regressionId, sales.token)
assert.equal(afterRegression.notes, '销售：客户要双控', '销售追加备注必须保留')
assert.ok(afterRegression.needSummary.includes('5室2厅'), '新答案必须进摘要')
assert.notEqual(afterRegression.budget, regressionSubmit.total, '预算必须同步新答案')

// 老项目迁移：把摘要按旧格式写回 notes，再重提一次，验证剥离逻辑在生产流程里可达
const legacyNotes = '【来自业主需求单 · 待销售接管】\n\n旧摘要\n—— 需求摘要结束 ——\n\n销售：C 追加文字'
await call(regressionPath, {
  method: 'PUT', token: sales.token,
  body: { name: '回归项目', community: '回归小区', budget: afterRegression.budget, notes: legacyNotes },
})
const legacyDraft = await saveAnswers(regression, answersFor(6, 220))
const legacySubmit = pass(await submit(legacyDraft))
const afterLegacy = await readProject(regressionId, sales.token)
assert.equal(legacySubmit.projectId, regressionId)
assert.equal(afterLegacy.notes, '销售：C 追加文字', '旧摘要块必须被剥离，销售文字保留')
assert.ok(afterLegacy.needSummary.includes('6室2厅'), '新摘要必须写入独立字段')

const thirdBoundary = {
  resubmitProjectId: afterRegression.projectId ?? regressionId,
  salesAppendedNotesPreserved: afterRegression.notes === '销售：客户要双控',
  newAnswersInSummary: afterRegression.needSummary.includes('5室2厅'),
  budgetSynced: afterRegression.budget !== regressionSubmit.total,
  legacyNotesStripped: afterLegacy.notes === '销售：C 追加文字',
  legacySummaryMovedToField: afterLegacy.needSummary.includes('6室2厅'),
  legacyNotesBefore: legacyNotes,
  legacyNotesAfter: afterLegacy.notes,
}

writeFileSync(
  `${out}/boundaries.json`,
  JSON.stringify({
    sha: readFileSync(`${out}/sha.txt`, 'utf8').trim(),
    firstBoundary,
    secondBoundary,
    thirdBoundary,
  }, null, 2) + '\n',
)
console.log(JSON.stringify({ firstBoundary, secondBoundary, thirdBoundary }, null, 2))
JS
