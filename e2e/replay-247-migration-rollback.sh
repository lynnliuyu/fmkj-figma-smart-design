#!/usr/bin/env bash
# #247 复跑：4 处历史迁移的 down() 在级联删表后重复 DROP CONSTRAINT，
# 以及 Payload `migrate:down` 整批回滚非原子时的中断恢复演练。
#
# 批次构造方式：Payload CLI 的 `migrate` 读的是 `migrationDir` 目录（不是 migrations/index.ts），
# 所以这里通过**移动迁移文件**来构造真实批次——把暂时不该存在的迁移 .ts/.json 挪到临时目录，
# 跑完自动挪回。账本 batch 由 Payload 自己写，不手改。
#
# 模式：
#   reverse <target>       未修复基线：只保留 <= target 的迁移，migrate 后 migrate:down 必须失败，
#                          并顺带做「中断后半回滚状态」的取证
#   recovery -             中断恢复演练（**全量单批**场景）：备份 → 全量 migrate（一批 20 条）
#                          → migrate:down（在旧代码下必在某条失败并中断）→ 记录半回滚状态
#                          （含"失败的是哪条"和"此前已提交几条"）→ 前向 migrate 看能否恢复结构
#                          → 用备份恢复并比对 schema。注意：必须在**未修复**的提交上跑才复现中断。
#   isolated <target>      修复后：批次 1 = target 之前，批次 2 = 只有 target；只回滚批次 2 再重应用
#   full                   修复后：全量 migrate → 整批 migrate:down → 重 migrate
#   shape                  修复后：按生产形状分 5 次 migrate（真实批次）→ 逐批 down → 分批 up
#
# 用法：bash e2e/replay-247-migration-rollback.sh <mode> <target|-> <证据目录> <端口>
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
mode=${1:?mode}
target=${2:?-}
out=${3:?evidence dir}
port=${4:?port}
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port != 55432 ]]
mkdir -p "$out"
out=$(cd "$out" && pwd)
lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null && { echo 'port busy' >&2; exit 1; }

pg=eevee-247-$(openssl rand -hex 4)
pg_password=$(openssl rand -hex 20)
stash_dir=$(mktemp -d /tmp/eevee-247-stash.XXXXXX)
restore_all() {
  for f in "$stash_dir"/*; do
    [[ -e $f ]] || continue
    mv "$f" src/migrations/ 2>/dev/null || true
  done
  rmdir "$stash_dir" 2>/dev/null || true
  git checkout -- src/migrations/index.ts 2>/dev/null || true
  docker stop "$pg" >/dev/null 2>&1 || true
}
trap restore_all EXIT

# 增删迁移文件后必须同步重写 index.ts：配置里的 prodMigrations 会 import 它，
# 引用了不存在的文件时 tsx 在加载配置阶段就会报 ERR_MODULE_NOT_FOUND。
rewrite_index() {
  local names
  names=$(ls src/migrations/*.ts | xargs -n1 basename | sed 's/\.ts$//' | { rg -v '^index$' || true; } | sort)
  {
    while IFS= read -r n; do printf "import * as migration_%s from './%s'\n" "$n" "$n"; done <<< "$names"
    printf '\nexport const migrations = [\n'
    while IFS= read -r n; do
      printf "  {\n    up: migration_%s.up,\n    down: migration_%s.down,\n    name: '%s',\n  },\n" "$n" "$n" "$n"
    done <<< "$names"
    printf ']\n'
  } > "$out/index.rewritten.ts"
  cp "$out/index.rewritten.ts" src/migrations/index.ts
  printf 'index.ts -> %s migrations\n' "$(printf '%s\n' "$names" | wc -l | tr -d ' ')"
}

docker_run() {
  docker run -d --rm --name "$pg" -e POSTGRES_USER=eevee -e POSTGRES_DB=eevee \
    -e POSTGRES_PASSWORD="$pg_password" -p 127.0.0.1::5432 postgres:17-trixie >/dev/null
  pg_port=$(docker port "$pg" 5432/tcp | awk -F: '{print $NF}')
  [[ $pg_port != 55432 ]]
  export DATABASE_URI="postgres://eevee:$pg_password@127.0.0.1:$pg_port/eevee"
  export PAYLOAD_SECRET="$(openssl rand -hex 32)" PAYLOAD_CONFIG_PATH=src/payload.selfhost.config.ts
  export PAYLOAD_DB_PUSH=false NEXT_TELEMETRY_DISABLED=1
  for i in $(seq 1 20); do docker exec "$pg" pg_isready -U eevee -d eevee >/dev/null 2>&1 && break; sleep 1; done
}

psql_q() { docker exec -i "$pg" psql -X -q -U eevee -d eevee -v ON_ERROR_STOP=1 -At "$@"; }
snapshot() {
  {
    psql_q <<'SQL'
SELECT 'TABLE|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' ORDER BY 1;
SQL
    psql_q <<'SQL'
SELECT 'COL|' || c.relname || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod)
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname='public' AND c.relkind='r' ORDER BY 1;
SQL
  } > "$1"
}
counts() {
  local tables cols ledger
  tables=$(psql_q -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r'")
  cols=$(psql_q -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped WHERE n.nspname='public' AND c.relkind='r'")
  # 整批回滚到最后时 payload_migrations 本身也会被删掉；Postgres 会静态解析 ELSE 分支，
  # 所以先单独判断表是否存在，再决定是否查询。
  if [[ $(psql_q -c "SELECT to_regclass('public.payload_migrations') IS NOT NULL") == t ]]; then
    ledger=$(psql_q -c "SELECT count(*) FROM payload_migrations")
  else
    ledger=none
  fi
  echo "tables=$tables cols=$cols ledger=$ledger"
}
ledger() {
  if [[ $(psql_q -c "SELECT to_regclass('public.payload_migrations') IS NOT NULL") == t ]]; then
    psql_q -c "SELECT batch || '|' || name FROM payload_migrations ORDER BY batch, name"
  else
    echo '(no ledger table)'
  fi
}
run_step() {
  local label=$1
  shift
  set +e
  "$@" > "$out/${label}.log" 2>&1
  local code=$?
  set -e
  echo "$code" > "$out/${label}.exit"
  printf '%-46s exit=%s\n' "$label" "$code"
  return 0
}
# 只保留 name <= cutoff 的迁移（=.ts 与 .json 一起挪走）
restrict_to() {
  local cutoff=$1
  for f in src/migrations/*; do
    local name
    name=$(basename "$f")
    name=${name%.ts}
    name=${name%.json}
    [[ $name == index ]] && continue
    if [[ $name > $cutoff ]]; then mv "$f" "$stash_dir/"; fi
  done
  rewrite_index >> "$out/rewrite-index.log" 2>&1
  printf 'restricted to <= %s, remaining=%s\n' "$cutoff" "$(ls src/migrations/*.ts | { rg -v index || true; } | wc -l | tr -d ' ')"
}
# 把 stashed 里名字 <= cutoff 的挪回来
release_to() {
  local cutoff=$1
  for f in "$stash_dir"/*; do
    [[ -e $f ]] || continue
    local name
    name=$(basename "$f")
    name=${name%.ts}
    name=${name%.json}
    if [[ ! $name > $cutoff ]]; then mv "$f" src/migrations/; fi
  done
  rewrite_index >> "$out/rewrite-index.log" 2>&1
  printf 'released <= %s, remaining=%s, stashed=%s\n' "$cutoff" \
    "$(ls src/migrations/*.ts | { rg -v index || true; } | wc -l | tr -d ' ')" "$(ls "$stash_dir" | wc -l | tr -d ' ')"
}
constraint_cause() { rg -o 'caused by: error: constraint "[a-z_]+"' "$1" | head -1; }

docker_run

case "$mode" in
  reverse)
    restrict_to "$target"
    run_step "reverse-${target}-migrate" pnpm exec payload migrate
    counts > "$out/reverse-${target}-counts-before-down.txt"
    run_step "reverse-${target}-down" pnpm exec payload migrate:down
    counts > "$out/reverse-${target}-counts-after-down.txt"
    ledger > "$out/reverse-${target}-ledger-after-down.txt"
    snapshot "$out/reverse-${target}-schema-after-down.txt"
    { echo "target=$target"; constraint_cause "$out/reverse-${target}-down.log"; } > "$out/reverse-${target}-cause.txt"
    cat "$out/reverse-${target}-cause.txt"
    exit 0
    ;;

  recovery)
    # 全量单批：一次 migrate 把 20 条写成同一批。旧代码下 down 逆序执行，
    # 到某条（本仓库是第 12 条 scenes_templates）失败，之前 11 条已经提交 → 半回滚。
    # 必须在未修复的提交上跑，修复后这一批能整体回滚，不会中断。
    t=fullbatch
    run_step "rec-${t}-migrate" pnpm exec payload migrate
    counts > "$out/rec-${t}-counts-original.txt"
    snapshot "$out/rec-${t}-schema-original.txt"
    ledger > "$out/rec-${t}-ledger-original.txt"
    docker exec -i "$pg" pg_dump -U eevee -d eevee -Fc > "$out/rec-${t}-before-down.dump"
    du -h "$out/rec-${t}-before-down.dump" | cut -f1 > "$out/rec-${t}-dump-size.txt"

    run_step "rec-${t}-down" pnpm exec payload migrate:down
    counts > "$out/rec-${t}-counts-half.txt"
    ledger > "$out/rec-${t}-ledger-half.txt"
    # 中断细节：失败的是哪条迁移、此前已经提交了几条
    {
      echo "failedMigration=$(rg -o 'Migrating down: \S+' "$out/rec-${t}-down.log" | tail -1 | sed 's/.*: //' | tr -d '\033' | sed 's/\[39m//g')"
      echo "committedBeforeFailure=$(rg -c 'Migrated down:' "$out/rec-${t}-down.log" || echo 0)"
      rg 'caused by: error: constraint' "$out/rec-${t}-down.log" | head -1
    } > "$out/rec-${t}-interrupt.txt"
    cat "$out/rec-${t}-interrupt.txt"

    # 前向 migrate：能否自愈？
    run_step "rec-${t}-forward-migrate" pnpm exec payload migrate
    counts > "$out/rec-${t}-counts-after-forward.txt"
    ledger > "$out/rec-${t}-ledger-after-forward.txt"
    snapshot "$out/rec-${t}-schema-after-forward.txt"
    # 前向 migrate 是否让 schema 回到原状？（表/列逐行 diff）
    if diff -q "$out/rec-${t}-schema-original.txt" "$out/rec-${t}-schema-after-forward.txt" > /dev/null; then
      echo "schema-recovered-by-forward-migrate=yes" > "$out/rec-${t}-forward-verdict.txt"
    else
      echo "schema-recovered-by-forward-migrate=no" > "$out/rec-${t}-forward-verdict.txt"
      diff "$out/rec-${t}-schema-original.txt" "$out/rec-${t}-schema-after-forward.txt" | head -40 \
        > "$out/rec-${t}-forward-diff.txt" || true
    fi
    cat "$out/rec-${t}-forward-verdict.txt"

    # 用备份恢复
    docker exec -i "$pg" dropdb -U eevee --if-exists eevee_restore
    docker exec -i "$pg" createdb -U eevee eevee_restore
    set +e
    docker exec -i "$pg" pg_restore -U eevee -d eevee_restore < "$out/rec-${t}-before-down.dump" > "$out/rec-restore.log" 2>&1
    echo $? > "$out/rec-restore.exit"
    set -e
    {
      docker exec -i "$pg" psql -X -q -U eevee -d eevee_restore -At \
        -c "SELECT 'TABLE|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' ORDER BY 1"
      docker exec -i "$pg" psql -X -q -U eevee -d eevee_restore -At \
        -c "SELECT 'COL|' || c.relname || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped WHERE n.nspname='public' AND c.relkind='r' ORDER BY 1"
    } > "$out/rec-${t}-schema-restored.txt"
    docker exec -i "$pg" psql -X -q -U eevee -d eevee_restore -At \
      -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r'" \
      > "$out/rec-${t}-tables-restored.txt"
    if diff -q "$out/rec-${t}-schema-original.txt" "$out/rec-${t}-schema-restored.txt" > /dev/null; then
      echo "schema-identical-to-original=yes" > "$out/rec-${t}-restore-verdict.txt"
    else
      echo "schema-identical-to-original=no" > "$out/rec-${t}-restore-verdict.txt"
    fi
    cat "$out/rec-${t}-restore-verdict.txt"
    echo "restore exit=$(cat "$out/rec-restore.exit") tables=$(cat "$out/rec-${t}-tables-restored.txt")"
    exit 0
    ;;

  isolated)
    prev=$(ls src/migrations/*.ts | xargs -n1 basename | sed 's/\.ts$//' | rg -v '^index$' | sort | awk -v t="$target" '$0 < t' | tail -1)
    restrict_to "$prev"
    run_step "iso-${target}-batch1" pnpm exec payload migrate
    release_to "$target"
    run_step "iso-${target}-batch2" pnpm exec payload migrate
    ledger > "$out/iso-${target}-ledger-before.txt"
    counts > "$out/iso-${target}-counts-before.txt"
    snapshot "$out/iso-${target}-schema-before.txt"
    run_step "iso-${target}-down" pnpm exec payload migrate:down
    ledger > "$out/iso-${target}-ledger-after-down.txt"
    counts > "$out/iso-${target}-counts-after-down.txt"
    run_step "iso-${target}-reapply" pnpm exec payload migrate
    counts > "$out/iso-${target}-counts-after.txt"
    snapshot "$out/iso-${target}-schema-after.txt"
    cat "$out/iso-${target}-counts-before.txt" "$out/iso-${target}-counts-after-down.txt" "$out/iso-${target}-counts-after.txt"
    exit 0
    ;;

  full)
    run_step full-migrate pnpm exec payload migrate
    counts > "$out/full-counts-before.txt"
    snapshot "$out/full-schema-before.txt"
    ledger > "$out/full-ledger-before.txt"
    run_step full-down pnpm exec payload migrate:down
    counts > "$out/full-counts-after-down.txt"
    ledger > "$out/full-ledger-after-down.txt"
    run_step full-reapply pnpm exec payload migrate
    counts > "$out/full-counts-after-reapply.txt"
    snapshot "$out/full-schema-after-reapply.txt"
    ledger > "$out/full-ledger-after-reapply.txt"
    cat "$out/full-counts-before.txt" "$out/full-counts-after-down.txt" "$out/full-counts-after-reapply.txt"
    exit 0
    ;;

  shape)
    CUTS=(
      20261029_075429_initial
      20261030_173534_mp_sync
      20261031_161835_membership_codes
      20261102_140755_model_pricing
      --all
    )
    # 先把所有迁移挪走，再按生产形状逐个放回，每次 migrate 就是一批
    restrict_to '0000'
    i=0
    for c in "${CUTS[@]}"; do
      i=$((i + 1))
      if [[ $c == --all ]]; then release_to 'zzzz'; else release_to "$c"; fi
      run_step "shape-up-${i}" pnpm exec payload migrate
      ledger > "$out/shape-ledger-up-${i}.txt"
      counts > "$out/shape-counts-up-${i}.txt"
    done
    snapshot "$out/shape-schema-full.txt"
    counts > "$out/shape-counts-full.txt"
    for n in 5 4 3 2 1; do
      run_step "shape-down-${n}" pnpm exec payload migrate:down
      ledger > "$out/shape-ledger-down-${n}.txt"
      counts > "$out/shape-counts-down-${n}.txt"
    done
    run_step "shape-down-empty" pnpm exec payload migrate:down
    counts > "$out/shape-counts-empty.txt"
    for n in 1 2 3 4 5; do
      run_step "shape-reup-${n}" pnpm exec payload migrate
    done
    counts > "$out/shape-counts-reup.txt"
    snapshot "$out/shape-schema-reup.txt"
    ledger > "$out/shape-ledger-reup.txt"
    echo "full:   $(cat "$out/shape-counts-full.txt")"
    echo "empty:  $(cat "$out/shape-counts-empty.txt")"
    echo "reup:   $(cat "$out/shape-counts-reup.txt")"
    diff -q "$out/shape-schema-full.txt" "$out/shape-schema-reup.txt" > /dev/null \
      && echo "schema-after-reup-identical-to-full=yes" \
      || echo "schema-after-reup-identical-to-full=no"
    exit 0
    ;;

  *)
    echo "unknown mode: $mode" >&2
    exit 2
    ;;
esac
