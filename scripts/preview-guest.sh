#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export NODE_ENV=development DATABASE_BACKEND=sqlite DATABASE_PATH=data/byterival-guest-preview.sqlite
export DATABASE_URL= DATABASE_URL_UNPOOLED= PG_SCHEMA= PUBLIC_ORIGIN= RENDER_EXTERNAL_URL= JOIN_ORIGIN=
export PORT="${QA_GUEST_API_PORT:-5331}" WEB_PORT="${QA_GUEST_WEB_PORT:-5391}" BIND_HOST=127.0.0.1
if [[ ! -e "$DATABASE_PATH" ]]; then
  node --import tsx server/seed.ts
  node --import tsx --input-type=module <<'JS'
import { openDatabase } from './server/db.ts'
import { setGuestPermission } from './server/guest-practice.ts'
const db = await openDatabase()
try {
  for (const quiz of ['demo-quiz-0', 'demo-quiz-1']) await setGuestPermission(db, 'demo-lecturer', quiz, true)
} finally { await db.close() }
JS
fi
exec ./node_modules/.bin/concurrently -k -n api,web 'node --watch --import tsx server/index.ts' './node_modules/.bin/vite --host 0.0.0.0'
