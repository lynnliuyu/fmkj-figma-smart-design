#!/usr/bin/env bash
# #201 复跑：20261104_032108_after_sales_feedback_costs.down() 能否真正回滚并重新应用。
#
# 批次构造：一次 `migrate` 调用会把本次应用的所有迁移写成同一个 batch
# （本脚本单次全量应用 → 20 条记录全是 batch 1，见 ledger-before.txt）。
# 为了只回滚目标迁移，这里在应用完后把目标那条的 batch 显式提到最高值，
# 构造「只含该迁移的最近批次」，再执行 `migrate:down`。
#
# 更正（2026-12-01 独立验收核对）：本文件早期注释写过「getMigrations() 取 [0] 不是 max，
# 因此连续两次 migrate 都会写 batch 1」——该说法不成立。`getMigrations()` 是按 `-batch`
# 排序后取 `[0]`，本来就是最大值；新批次号由 `@payloadcms/drizzle/dist/migrate.js`
# （按 `-name` 排序后首条）算出 `newBatch = latestBatch + 1`。隔离批次纯粹是本脚本
# 为「单次空库全量迁移后只回滚目标迁移」做的构造，不是绕过 Payload 的批次逻辑。
#
# 用法：EXPECT_OK=1|0 bash e2e/replay-201-migration-down.sh <证据目录> <端口>
#   EXPECT_OK=0：未修复版本，必须 exit 1 且报 constraint does not exist
#   EXPECT_OK=1：修复版本，必须 exit 0 并通过 schema/账本断言
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
out=${1:?Pass an evidence directory}
port=${2:?Pass a free loopback port}
mkdir -p "$out"
out=$(cd "$out" && pwd)
[[ ! -e "$out/summary.json" ]]
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port != 55432 ]]
lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null && { echo 'port busy' >&2; exit 1; }

TARGET=20261104_032108_after_sales_feedback_costs
pg=eevee-201-$(openssl rand -hex 4)
pg_password=$(openssl rand -hex 20)
cleanup() { docker stop "$pg" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --rm --name "$pg" -e POSTGRES_USER=eevee -e POSTGRES_DB=eevee \
  -e POSTGRES_PASSWORD="$pg_password" -p 127.0.0.1::5432 postgres:17-trixie >/dev/null
pg_port=$(docker port "$pg" 5432/tcp | awk -F: '{print $NF}')
[[ $pg_port != 55432 ]]
export DATABASE_URI="postgres://eevee:$pg_password@127.0.0.1:$pg_port/eevee"
export PAYLOAD_SECRET="$(openssl rand -hex 32)" PAYLOAD_CONFIG_PATH=src/payload.selfhost.config.ts
export PAYLOAD_DB_PUSH=false NEXT_TELEMETRY_DISABLED=1
for i in $(seq 1 20); do docker exec "$pg" pg_isready -U eevee -d eevee >/dev/null 2>&1 && break; sleep 1; done

psql_q() { docker exec -i "$pg" psql -X -q -U eevee -d eevee -v ON_ERROR_STOP=1 -At "$@"; }
table_list() {
  psql_q <<'SQL'
SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1;
SQL
}
schema_snapshot() {
  psql_q <<'SQL'
SELECT c.relname || ' | ' || a.attname || ' | ' || format_type(a.atttypid, a.atttypmod)
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY 1;
SQL
}

git rev-parse HEAD | tee "$out/sha.txt"
psql_q -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'" | tee "$out/empty-table-count.txt"

# ── 应用全部迁移（一次性空库）──────────────────────────────
pnpm exec payload migrate > "$out/migrate-all.log" 2>&1
echo "migrate(all) exit=$?" | tee "$out/migrate-all-exit.txt"
table_list > "$out/tables-before.txt"
schema_snapshot > "$out/schema-before.txt"
psql_q -c "SELECT id, name, batch FROM payload_migrations ORDER BY id" > "$out/ledger-before.txt"

# 把目标迁移提到最高批次，构造「只含该迁移的最近批次」
psql_q -c "UPDATE payload_migrations SET batch = (SELECT COALESCE(MAX(batch), 0) + 1 FROM payload_migrations) WHERE name = '$TARGET'" > "$out/batch-isolation.txt"
psql_q -c "SELECT name, batch FROM payload_migrations WHERE name = '$TARGET'" >> "$out/batch-isolation.txt"
psql_q -c "SELECT name, batch FROM payload_migrations WHERE batch = (SELECT MAX(batch) FROM payload_migrations)" > "$out/latest-batch-members.txt"
echo "latest batch members:"; cat "$out/latest-batch-members.txt"

# ── migrate:down：只回滚目标迁移 ──────────────────────────
set +e
pnpm exec payload migrate:down > "$out/migrate-down.log" 2>&1
down_exit=$?
set -e
echo "migrate:down exit=$down_exit" | tee "$out/migrate-down-exit.txt"

table_list > "$out/tables-after-down.txt"
schema_snapshot > "$out/schema-after-down.txt"
psql_q -c "SELECT id, name, batch FROM payload_migrations ORDER BY id" > "$out/ledger-after-down.txt"

# ── 重新应用 ──────────────────────────────────────────────
set +e
pnpm exec payload migrate > "$out/reapply.log" 2>&1
reapply_exit=$?
set -e
echo "reapply exit=$reapply_exit" | tee "$out/reapply-exit.txt"
table_list > "$out/tables-after-reapply.txt"
psql_q -c "SELECT id, name, batch FROM payload_migrations ORDER BY id" > "$out/ledger-after-reapply.txt"

node --input-type=module - "$out" "$down_exit" "$reapply_exit" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'

const [out, downExitRaw, reapplyExitRaw] = process.argv.slice(2)
const downExit = Number(downExitRaw)
const reapplyExit = Number(reapplyExitRaw)
const read = (f) => readFileSync(`${out}/${f}`, 'utf8')
const lines = (f) => read(f).split('\n').map((l) => l.trim()).filter(Boolean)

const dropped = [
  'service_records', 'service_records_rels', '_service_records_v', '_service_records_v_rels',
  'client_feedback', 'client_feedback_rels', '_client_feedback_v', '_client_feedback_v_rels',
]
const before = new Set(lines('tables-before.txt'))
const afterDown = new Set(lines('tables-after-down.txt'))
const afterReapply = new Set(lines('tables-after-reapply.txt'))
const relsColsAfterDown = lines('schema-after-down.txt')
  .filter((l) => l.startsWith('payload_locked_documents_rels | '))
  .map((l) => l.split(' | ')[1])

const result = {
  downExit,
  reapplyExit,
  constraintError: /does not exist/.test(read('migrate-down.log')),
  rolledBackTarget: /Migrated down:\s+20261104_032108/.test(read('migrate-down.log')),
  ledger: {
    targetRemovedAfterDown: !lines('ledger-after-down.txt').some((l) => l.includes('20261104_032108')),
    targetPresentAfterReapply: lines('ledger-after-reapply.txt').some((l) => l.includes('20261104_032108')),
  },
  tables: {
    before: before.size,
    afterDown: afterDown.size,
    allEightDropped: dropped.every((t) => !afterDown.has(t)),
    relsStillThere: afterDown.has('payload_locked_documents_rels'),
    othersIntact: [...before].filter((t) => !dropped.includes(t)).every((t) => afterDown.has(t)),
    allEightBackAfterReapply: dropped.every((t) => afterReapply.has(t)),
  },
  relsColumnsAfterDown: relsColsAfterDown,
  relsFkColumnsRemoved:
    !relsColsAfterDown.includes('service_records_id') &&
    !relsColsAfterDown.includes('client_feedback_id'),
}
writeFileSync(`${out}/summary.json`, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))

if (process.env.EXPECT_OK === '1') {
  assert.equal(downExit, 0, 'migrate:down 必须 exit 0')
  assert.equal(reapplyExit, 0, '重新应用必须 exit 0')
  assert.ok(result.rolledBackTarget, '必须回滚的是目标迁移')
  assert.ok(result.ledger.targetRemovedAfterDown)
  assert.ok(result.ledger.targetPresentAfterReapply)
  assert.ok(result.tables.allEightDropped, '8 张表必须已删')
  assert.ok(result.tables.relsStillThere, 'payload_locked_documents_rels 必须仍在')
  assert.ok(result.tables.othersIntact, '其它批次的表不能受影响')
  assert.ok(result.relsFkColumnsRemoved, '两个外键列必须已删')
  assert.ok(result.tables.allEightBackAfterReapply, '重新应用后 8 张表必须回来')
} else {
  assert.notEqual(downExit, 0, '未修复版本必须失败')
  assert.ok(result.constraintError, '未修复版本必须报 constraint does not exist')
}
JS
