#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
preview="$(mktemp -d "${TMPDIR:-/tmp}/byterival-learning-preview.XXXXXX")"
export NODE_ENV=development DATABASE_BACKEND=sqlite DATABASE_PATH="$preview/learning.sqlite"
export DATABASE_URL= DATABASE_URL_UNPOOLED= PG_SCHEMA= RENDER_EXTERNAL_URL= PUBLIC_ORIGIN= JOIN_ORIGIN=
export QA_LOAD_KEY= QA_LOAD_LOCAL_SQLITE= EMAIL_PROVIDER=disabled BYTERIVAL_JUDGE_VERIFIED=0 BYTERIVAL_AI_EXTERNAL_APPROVED=0
export BYTERIVAL_LEARNING_FIXTURE=1 BYTERIVAL_PREVIEW_MODULES=1 BYTERIVAL_OPENROUTER_POLICY_APPROVED=0
if [[ "${BYTERIVAL_LOCAL_AI_PREVIEW:-0}" == 1 ]]; then
  export BYTERIVAL_AI_PROVIDER=multi
else
  export BYTERIVAL_AI_PROVIDER=mock BYTERIVAL_OLLAMA_LOCAL_ONLY=0 BYTERIVAL_LLAMA_CPP_LOCAL_ONLY=0
fi
export BIND_HOST=127.0.0.1 PORT="${QA_LEARNING_API_PORT:-54781}" WEB_PORT="${QA_LEARNING_WEB_PORT:-54783}"
export BYTERIVAL_CONTROL_KEY="$(openssl rand -hex 32)" BYTERIVAL_LEARNING_ADMIN_HANDOFF="$preview/admin-setup.private.txt"
node --import tsx scripts/learning-preview-fixture.ts
printf 'Local ByteRival preview: http://localhost:%s\n' "$WEB_PORT"
printf 'Local-only Control Center setup file: %s\n' "$BYTERIVAL_LEARNING_ADMIN_HANDOFF"
exec ./node_modules/.bin/concurrently -k -n api,web 'node --import tsx server/index.ts' 'vite --host 127.0.0.1'
