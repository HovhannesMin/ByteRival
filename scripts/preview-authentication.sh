#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

preview="$(mktemp -d "${TMPDIR:-/tmp}/byterival-auth-review.XXXXXX")"
export NODE_ENV=development DATABASE_BACKEND=sqlite DATABASE_PATH="$preview/byterival.sqlite"
export DATABASE_URL= DATABASE_URL_UNPOOLED= PG_SCHEMA= PUBLIC_ORIGIN= RENDER_EXTERNAL_URL= JOIN_ORIGIN=
export BREVO_API_KEY= RESEND_API_KEY= EMAIL_FROM= VERIFICATION_EMAIL_FROM= EMAIL_REPLY_TO=
export BYTERIVAL_AUTH_LOCAL_FIXTURE=1 BYTERIVAL_INDEPENDENT_REGISTRATION=1 BYTERIVAL_LECTURER_APPLICATIONS=1
export QA_EMAIL_OUTBOX="$preview/outbox.jsonl" BIND_HOST=127.0.0.1 QA_LOAD_KEY=
export PORT="${QA_AUTH_API_PORT:-54661}" WEB_PORT="${QA_AUTH_WEB_PORT:-54663}"
: > "$QA_EMAIL_OUTBOX"
node --import tsx scripts/seed-authentication-preview.ts
if [[ "${BYTERIVAL_EDITABLE_PREVIEW:-}" == 1 ]]; then
  node --import tsx scripts/seed-editable-preview.ts
fi
printf 'Local URL: http://localhost:%s\n' "$WEB_PORT"
printf 'Fictional database: %s\nLocal email outbox: %s\n' "$DATABASE_PATH" "$QA_EMAIL_OUTBOX"
exec ./node_modules/.bin/concurrently -k -n api,web 'node --import tsx server/index.ts' 'vite --host 0.0.0.0'
