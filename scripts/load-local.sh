#!/usr/bin/env bash
set -euo pipefail
export QA_LOAD_V13="${QA_LOAD_V13:-1}" QA_LOAD_LOCAL_SQLITE=1 QA_LEGACY_ANSWERS=1 QA_LOAD_MULTIMEDIA="${QA_LOAD_MULTIMEDIA:-1}" QA_LOAD_TIERS="${QA_LOAD_TIERS:-50}" NODE_ENV=test DATABASE_BACKEND=sqlite
export DATABASE_URL= DATABASE_URL_UNPOOLED= PG_SCHEMA= BIND_HOST=127.0.0.1 PORT="${QA_LOAD_PORT:-54339}"
export DATABASE_PATH="data/load/v11_$(openssl rand -hex 6).sqlite" QA_LOAD_KEY="$(openssl rand -hex 32)"
export QA_LOAD_TARGET="http://127.0.0.1:$PORT" PUBLIC_ORIGIN="http://127.0.0.1:$PORT"
mkdir -p data/load
node --import tsx server/index.ts > data/load/v11-server.log 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true' EXIT
node --input-type=module <<'JS'
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch(process.env.QA_LOAD_TARGET + '/api/load-test/metrics', {
      headers: { 'x-quiz-load-key': process.env.QA_LOAD_KEY },
      signal: AbortSignal.timeout(1000),
    })
    if (res.ok && (await res.json()).schema === process.env.DATABASE_PATH) process.exit(0)
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 250))
}
console.error('The isolated local load server did not start. See data/load/v11-server.log.')
process.exit(1)
JS
node --import tsx scripts/load-room.ts | tee data/load/v13-local.ndjson
