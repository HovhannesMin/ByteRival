#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export NODE_ENV=development DATABASE_BACKEND=sqlite DATABASE_PATH=data/byterival-ranking-preview.sqlite
export DATABASE_URL= DATABASE_URL_UNPOOLED= PG_SCHEMA= PUBLIC_ORIGIN= RENDER_EXTERNAL_URL= JOIN_ORIGIN=
export PORT="${QA_RANKING_API_PORT:-5327}" WEB_PORT="${QA_RANKING_WEB_PORT:-5387}" BIND_HOST=127.0.0.1
node --import tsx server/seed.ts
exec ./node_modules/.bin/concurrently -k -n api,web 'node --import tsx server/index.ts' 'vite --host 0.0.0.0'
