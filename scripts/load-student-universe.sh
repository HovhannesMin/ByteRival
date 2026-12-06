#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export NODE_ENV=test BIND_HOST=127.0.0.1 PORT="${QA_LOAD_PORT:-54356}"
export QA_LOAD_TARGET="http://127.0.0.1:$PORT" PUBLIC_ORIGIN="http://127.0.0.1:$PORT"
export QA_LOAD_KEY="$(openssl rand -hex 32)"
export QA_LEGACY_ANSWERS=1 QA_LOAD_TIERS=50 QA_LOAD_V13=1 QA_LOAD_MULTIMEDIA=0
export DATABASE_URL=
if [[ "${QA_TEST_POSTGRES:-}" = 1 ]]; then
  export DATABASE_BACKEND=postgres PG_SCHEMA="qa_load_$(openssl rand -hex 6)" QA_LOAD_LOCAL_SQLITE=
  [[ "$DATABASE_URL_UNPOOLED" == postgresql://*127.0.0.1:*'/quizarena_loadtest' ]]
else
  export DATABASE_BACKEND=sqlite DATABASE_URL_UNPOOLED= PG_SCHEMA= QA_LOAD_LOCAL_SQLITE=1
  export DATABASE_PATH="data/load/v11_$(openssl rand -hex 6).sqlite"
fi
mkdir -p data/load
node --import tsx server/index.ts > "data/load/student-universe-$PORT.log" 2>&1 &
server_pid=$!
classroom=
cleanup() {
  if [[ -n "$classroom" ]]; then kill "$classroom" 2>/dev/null || true; fi
  kill "$server_pid" 2>/dev/null || true
  wait "$server_pid" 2>/dev/null || true
}
trap cleanup EXIT
node --input-type=module <<'JS'
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch(process.env.QA_LOAD_TARGET + '/api/load-test/metrics', {
      headers: { 'x-quiz-load-key': process.env.QA_LOAD_KEY },
      signal: AbortSignal.timeout(1000),
    })
    if (res.ok && (await res.json()).schema === (process.env.PG_SCHEMA || process.env.DATABASE_PATH)) process.exit(0)
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 250))
}
throw new Error('Isolated load service did not start.')
JS
QA_PRACTICE_ROOMS=10 node --import tsx scripts/load-practice.ts
node --import tsx scripts/load-room.ts &
classroom=$!
QA_PRACTICE_MIXED=1 QA_PRACTICE_ROOMS=3 node --import tsx scripts/load-practice.ts
wait "$classroom"
classroom=
