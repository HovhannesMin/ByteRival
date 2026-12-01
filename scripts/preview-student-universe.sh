#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export NODE_ENV=development DATABASE_BACKEND=sqlite DATABASE_PATH=data/auriqade-student-universe-preview.sqlite
export DATABASE_URL= DATABASE_URL_UNPOOLED= PG_SCHEMA= PUBLIC_ORIGIN= RENDER_EXTERNAL_URL= JOIN_ORIGIN=
export PORT="${QA_STUDENT_PREVIEW_API_PORT:-5319}" WEB_PORT="${QA_STUDENT_PREVIEW_WEB_PORT:-5381}"
export BIND_HOST=127.0.0.1 QA_LOAD_KEY= QA_LOAD_LOCAL_SQLITE=
node --import tsx server/seed.ts
node --import tsx scripts/seed-student-universe-preview.ts
exec ./node_modules/.bin/concurrently -k -n api,web 'node --import tsx server/index.ts' 'vite --host 0.0.0.0'
