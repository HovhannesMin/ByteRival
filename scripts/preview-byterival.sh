#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export NODE_ENV=development DATABASE_BACKEND=sqlite DATABASE_PATH=data/byterival-rebrand-preview.sqlite
export DATABASE_URL= DATABASE_URL_UNPOOLED= PG_SCHEMA= PUBLIC_ORIGIN= RENDER_EXTERNAL_URL= JOIN_ORIGIN=
if [[ ! -e "$DATABASE_PATH" && -e data/auriqade-rebrand-preview.sqlite ]]; then
  export DATABASE_PATH=data/auriqade-rebrand-preview.sqlite # Existing local preview
fi
export PORT=5309 WEB_PORT=5379 BIND_HOST=127.0.0.1 QA_LOAD_KEY= QA_LOAD_LOCAL_SQLITE=
node --import tsx server/seed.ts
exec ./node_modules/.bin/concurrently -k -n api,web 'node --import tsx server/index.ts' 'vite --host 0.0.0.0'
