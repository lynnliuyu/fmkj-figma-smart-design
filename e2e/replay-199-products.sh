#!/usr/bin/env bash
# #199 证据：起一次性 PG17 + 两个平台不同的产品 + 生产构建 + 真实登录截图。
# 用法：bash e2e/replay-199-products.sh <证据目录> <端口>
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
out=${1:?evidence dir}
port=${2:?port}
mkdir -p "$out"
out=$(cd "$out" && pwd)
[[ ! -e "$out/done.txt" ]]
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port != 55432 ]]
lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null && { echo 'port busy' >&2; exit 1; }

pg=eevee-199-$(openssl rand -hex 4)
pg_password=$(openssl rand -hex 20)
app_pid=
cleanup() {
  [[ -n $app_pid ]] && kill "$app_pid" 2>/dev/null || true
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
QA_PASSWORD=qa-199-pass-123456
export QA_PASSWORD
for i in $(seq 1 20); do docker exec "$pg" pg_isready -U eevee -d eevee >/dev/null 2>&1 && break; sleep 1; done

git rev-parse HEAD | tee "$out/sha.txt"
pnpm exec payload migrate > "$out/migrate.log" 2>&1
NEW_PASSWORD="$QA_PASSWORD" pnpm exec payload run --input '{"scriptPath":"scripts/set-password.ts","scriptArgs":["users","qa-199@example.test"]}' > "$out/user.log" 2>&1

cat > scripts/.qa-199-products.ts <<'TS'
import { getPayload } from 'payload'
import config from '../src/payload.selfhost.config'

const payload = await getPayload({ config })
try {
  const brand = await payload.create({
    collection: 'brands',
    overrideAccess: true,
    data: { name: 'QA 199', slug: 'qa-199' },
  })
  const rows = [
    { name: 'QA 199 米家网关', sku: 'QA199-MI', platforms: ['米家'], deviceType: 'gateway' },
    { name: 'QA 199 HomeKit 网关', sku: 'QA199-HK', platforms: ['Apple Home'], deviceType: 'gateway' },
  ] as const
  for (const row of rows) {
    await payload.create({
      collection: 'products',
      overrideAccess: true,
      data: {
        name: row.name,
        sku: row.sku,
        platforms: [...row.platforms],
        deviceType: row.deviceType,
        brand: brand.id,
        status: 'active',
        price: 100,
        unit: '个',
        stock: 10,
      },
    })
  }
} finally {
  await payload.db.destroy?.()
}
TS
pnpm exec payload run --input '{"scriptPath":"scripts/.qa-199-products.ts"}' > "$out/fixture.log" 2>&1
rm -f scripts/.qa-199-products.ts

pnpm build > "$out/build.log" 2>&1
cp -R .next/static .next/standalone/.next/
cp -R public .next/standalone/
PORT="$port" HOSTNAME=127.0.0.1 node .next/standalone/server.js > "$out/app.log" 2>&1 &
app_pid=$!
for i in $(seq 1 25); do
  curl --max-time 2 -fsS -o /dev/null "$PUBLIC_URL/login" 2>/dev/null && break
  kill -0 "$app_pid"
  sleep 1
done
curl --max-time 2 -fsS -o /dev/null "$PUBLIC_URL/login"

label=$(basename "$out")
node e2e/capture-199-products.mjs "$PUBLIC_URL" "$out" "$label" qa-199@example.test "$QA_PASSWORD" 2>&1 | tee "$out/capture.log"
echo ok > "$out/done.txt"
