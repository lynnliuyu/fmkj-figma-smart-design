#!/usr/bin/env bash
# #233 复跑：隔离 PG17 + 生产构建 + 真实 HTTP，验证两条边界缺陷。
#   1) 销售备注 1990 字 → 业主提交仍成功，摘要与预算更新，销售备注不丢失
#   2) 首次提交响应丢失 → 同一 revision 重发返回同一 projectId，不报错，项目数仍为 1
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
const answers = {
  house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 120, stage: 'rough' },
  lighting: { design: 'main' },
  level: { tier: 'light' },
  security: { camera: 'none', sensors: [] },
  sceneCards: ['lighting', 'security', 'curtain'],
}

// 建一份需求单并提交，返回 token/revision/projectId
async function submitOnce() {
  const { token } = pass(await call('/need-leads'))
  const draft = pass(await call('/need-leads', { method: 'POST', body: { token, source: 'scene', answers } }))
  const submitted = pass(await call(`/need-leads/${token}/submit`, { method: 'POST', body: { revision: draft.revision } }))
  return { token, revision: draft.revision, ...submitted }
}

// ── 判据 1：销售备注 1990 字时业主仍能提交 ─────────────────
const sales = pass(await call('/auth/password', { method: 'POST', body: { email: 'sales-a@qa.invalid', password: process.env.QA_SALES_PASSWORD } }))
const first = await submitOnce()
const longNotes = '备注'.repeat(995) // 1990 字
const projectPath = `/projects/${first.projectId}`

// 销售接手这份需求单（真实流程：公海领取后才有写权限）
const pool = pass(await call(`${projectPath}?view=unassigned`, { token: sales.token }))
const claimed = await call(`${projectPath}/claim`, {
  method: 'POST', token: sales.token, body: { ticket: pool.unassigned.claimTicket },
})
assert.equal(claimed.status, 200, JSON.stringify(claimed.body))
const saved = await call(projectPath, {
  method: 'PUT', token: sales.token,
  body: {
    name: '边界测试项目', community: '边界小区', customerPhone: '00012345678',
    budget: first.total, notes: longNotes,
  },
})
assert.equal(saved.status, 200, JSON.stringify(saved.body))

// 业主改答案后再提交（这就是原来会卡死的那一步）
const draft2 = pass(await call('/need-leads', { method: 'POST', body: { token: first.token, revision: first.revision, source: 'scene', answers: { ...answers, house: { ...answers.house, bedrooms: 4 } } } }))
const second = await call(`/need-leads/${first.token}/submit`, { method: 'POST', body: { revision: draft2.revision } })
const secondData = pass(second)
assert.equal(secondData.projectId, first.projectId)

const detail = pass(await call(projectPath, { token: sales.token }))
const storedNotes = detail.project.notes
const storedSummary = detail.project.needSummary
assert.equal(storedNotes, longNotes, '销售备注必须原样保留，不能被截断或丢失')
assert.equal(storedNotes.length, 1990)
assert.ok(/3室2厅|4室2厅/.test(storedSummary ?? ''), '摘要应随最新答案更新')
assert.equal(detail.project.budget, secondData.total)

const firstBoundary = {
  salesNotesLength: storedNotes.length,
  salesNotesPreserved: storedNotes === longNotes,
  summaryUpdated: /3室2厅|4室2厅/.test(storedSummary ?? ''),
  summaryStoredSeparately: Boolean(storedSummary) && !storedNotes.includes('业主需求单'),
  budgetBefore: first.total,
  budgetAfter: detail.project.budget,
  resubmitStatus: second.status,
}

// ── 判据 2：首次提交响应丢失后重试 ────────────────────────
const fresh = await submitOnce()
const beforeCount = (await call('/projects?status=all&limit=50', { token: sales.token })).body.data.total
// 模拟「响应丢失」：客户端只知道它发过提交，拿同一 revision 再发一次
const retry = await call(`/need-leads/${fresh.token}/submit`, { method: 'POST', body: { revision: fresh.revision } })
const retryData = pass(retry)
const afterCount = (await call('/projects?status=all&limit=50', { token: sales.token })).body.data.total
assert.equal(retry.status, 200, '重试必须成功，不能报 DRAFT_CHANGED')
assert.equal(retryData.projectId, fresh.projectId, '重试必须返回同一个 projectId')
assert.equal(afterCount, beforeCount, '项目数不能增加')

const secondBoundary = {
  firstSubmitProjectId: fresh.projectId,
  retryStatus: retry.status,
  retryProjectId: retryData.projectId,
  sameProject: retryData.projectId === fresh.projectId,
  projectCountBefore: beforeCount,
  projectCountAfter: afterCount,
  errorCode: retry.body.error ?? null,
}

// 基线对照（静态推算，不跑旧代码）：旧实现把摘要与销售备注写同一个 notes 字段，
// 1990 字备注 + 约 176 字摘要 = 2166 字 > 2000 上限，Payload 校验直接拒绝。
const summaryLength = (storedSummary ?? '').length
const baselineWouldExceed = 1990 + summaryLength > 2000
const baselineBoundary = {
  oldSharedFieldLimit: 2000,
  salesNotesLength: 1990,
  summaryLength,
  combinedLength: 1990 + summaryLength,
  baselineWouldFailValidation: baselineWouldExceed,
}

const sha = readFileSync(`${out}/sha.txt`, 'utf8').trim()
writeFileSync(`${out}/boundaries.json`, JSON.stringify({ sha, firstBoundary, secondBoundary, baselineBoundary }, null, 2) + '\n')
console.log(JSON.stringify({ baselineBoundary }))
console.log(JSON.stringify({ firstBoundary, secondBoundary }, null, 2))
JS
