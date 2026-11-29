#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export NODE_ENV=development DATABASE_BACKEND=sqlite DATABASE_PATH=data/quizarena-v1.3-preview.sqlite
export DATABASE_URL= DATABASE_URL_UNPOOLED= PG_SCHEMA= PUBLIC_ORIGIN= RENDER_EXTERNAL_URL= JOIN_ORIGIN=
export PORT=5305 WEB_PORT=5377 BIND_HOST=127.0.0.1 QA_LOAD_KEY= QA_LOAD_LOCAL_SQLITE=
node --import tsx server/seed.ts
exec ./node_modules/.bin/concurrently -k -n api,web 'node --import tsx server/index.ts' 'vite --host 0.0.0.0'
