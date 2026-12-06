#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export NODE_ENV=test BIND_HOST=127.0.0.1 PORT="${QA_LOAD_PORT:-54349}" QA_LEGACY_ANSWERS=0
export QA_LOAD_TARGET="http://127.0.0.1:$PORT" PUBLIC_ORIGIN="http://127.0.0.1:$PORT"
export QA_LOAD_KEY="$(openssl rand -hex 32)" DATABASE_URL=
if [[ "${QA_TEST_POSTGRES:-}" == 1 ]]; then
  [[ "${DATABASE_URL_UNPOOLED:-}" == postgresql://*127.0.0.1:*'/quizarena_loadtest' ]]
  export DATABASE_BACKEND=postgres PG_SCHEMA="qa_load_$(openssl rand -hex 6)" QA_LOAD_LOCAL_SQLITE=
else
  export DATABASE_BACKEND=sqlite DATABASE_URL_UNPOOLED= PG_SCHEMA= QA_LOAD_LOCAL_SQLITE=1
  export DATABASE_PATH="data/load/v11_$(openssl rand -hex 6).sqlite"
fi
mkdir -p data/load
node --import tsx server/index.ts > "data/load/editable-$PORT.log" 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true' EXIT
node --input-type=module <<'JS'
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    const response = await fetch(process.env.QA_LOAD_TARGET + '/api/load-test/metrics', {
      headers: { 'x-quiz-load-key': process.env.QA_LOAD_KEY }, signal: AbortSignal.timeout(1000), redirect: 'error',
    })
    if (response.ok && (await response.json()).schema === (process.env.PG_SCHEMA || process.env.DATABASE_PATH)) process.exit(0)
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 250))
}
throw new Error('The isolated editable-answer test server did not start.')
JS
node --import tsx scripts/load-editable.ts | tee "data/load/editable-$PORT.ndjson"
