import { readFileSync } from 'node:fs'
import { hash, openDatabase } from '../server/db'
import { addExercise } from '../server/online-judge'
import { exercise } from '../shared/judge'
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
assert(
  process.env.NODE_ENV !== 'production' &&
    (!process.env.DATABASE_URL_UNPOOLED ||
      new URL(process.env.DATABASE_URL_UNPOOLED).hostname === '127.0.0.1') &&
    !process.env.DATABASE_URL,
  'Local fixture seeding only',
)
const file = process.argv[2]
assert(file && resolve(file) === file)
const raw = readFileSync(file, 'utf8').trim()
assert.equal(hash(raw), '8255ef1469811ed0d97cc402eaa3fd4dc31fed97c40f3929e7a7c0b67c21139d')
const rows = exercise.array().length(150).parse(JSON.parse(raw))
assert.equal(new Set(rows.map((x) => x.slug)).size, 150)
const db = await openDatabase(undefined, undefined, 'verify')
try {
  await db.transaction(async () => {
    for (const row of rows) await addExercise(db, row, 'library')
  })
  console.log('Verified judge library:', rows.length)
} finally {
  await db.close()
}
