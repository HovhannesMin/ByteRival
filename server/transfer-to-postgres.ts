import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import pg from 'pg'
import { postgresMigration, schemaName } from './postgres-sql'
import { createHash } from 'node:crypto'

// Explicit target, source and consent: no accidental writes to public/default schema.
const schema = schemaName(process.env.PG_SCHEMA || '')
const url = process.env.DATABASE_URL_UNPOOLED
const filename = process.env.DATABASE_PATH
if (!url || !filename || !existsSync(filename) || process.env.CONFIRM_NEON_IMPORT !== 'yes')
  throw new Error('Set DATABASE_URL_UNPOOLED, DATABASE_PATH (verified SQLite backup), PG_SCHEMA and CONFIRM_NEON_IMPORT=yes.')
if (schema === 'public' || schema.startsWith('pg_') || schema === 'information_schema')
  throw new Error('Choose a dedicated ByteRival schema.')
const source = new DatabaseSync(filename, { readOnly: true })
const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10000 })
const files = readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort()
const tables = ['lecturers', 'auth_sessions', 'courses', 'groups', 'students', 'memberships',
  'quizzes', 'quiz_versions', 'assignments', 'games', 'participants', 'rounds', 'answers', 'results', 'audit_logs', 'uploads', 'leaderboard_shares', 'session_achievements', 'integrity_events', 'integrity_reviews', 'fair_play_events', 'question_bank',
  'student_accounts', 'student_activations', 'student_sessions', 'practice_permissions', 'practice_rooms',
  'practice_players', 'practice_answers', 'practice_results', 'student_import_identities', 'official_rematches', 'student_account_links', 'public_practice_permissions', 'student_pending_registrations', 'guest_quiz_permissions', 'quiz_publications', 'lecturer_applications', 'platform_admins', 'account_blocks', 'account_tokens', 'platform_account_events', 'participant_account_sessions', 'answer_drafts', 'practice_answer_drafts']

// Compare canonical content, not just row counts. PG bigint is returned as a
// string by default; normalize the corresponding SQLite numbers, and binary data.
function digest(rows: Record<string, unknown>[], names: string[], numeric: Set<string>) {
  return createHash('sha256').update(rows.map((row) => JSON.stringify(names.map((name) => {
    const v = row[name]
    if (v === null) return null
    if (v instanceof Uint8Array) return ['bytes', Buffer.from(v).toString('base64')]
    return numeric.has(name) ? String(v) : v
  }))).sort().join('\n')).digest('hex')
}

async function main() {
  try {
    const integrity = source.prepare('PRAGMA integrity_check').get() as { integrity_check: string }
    if (integrity.integrity_check !== 'ok' || source.prepare('PRAGMA foreign_key_check').all().length)
      throw new Error('SQLite integrity or foreign-key check failed.')
    await client.connect()
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(71421025, hashtext($1))', [schema])
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`)
    await client.query(`SET LOCAL search_path TO "${schema}"`)
    await client.query('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)')
    for (const name of files) {
      if ((await client.query('SELECT 1 FROM migrations WHERE name=$1', [name])).rowCount) continue
      await client.query(postgresMigration(name, readFileSync(resolve('migrations', name), 'utf8')))
      await client.query('INSERT INTO migrations(name) VALUES($1)', [name])
    }
    const counts: Record<string, number> = {}
    const sourceTables = new Set(source.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name))
    for (const table of tables) {
      // The source may be a snapshot from an older release.
      if (!sourceTables.has(table)) continue
      const columns = source.prepare(`PRAGMA table_info("${table}")`).all() as { name: string; type: string }[]
      const names = columns.map((column) => column.name)
      const numeric = new Set(columns.filter((column) => column.type === 'INTEGER').map((column) => column.name))
      const rows = source.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all() as Record<string, unknown>[]
      const fieldList = names.map((name) => `"${name}"`).join(',')
      const before = (await client.query(`SELECT ${fieldList} FROM "${table}"`)).rows
      // A nonempty target is acceptable only if an earlier import is identical.
      if (before.length && digest(before, names, numeric) !== digest(rows, names, numeric))
        throw new Error(`${table}: target contains differing data; choose a fresh schema.`)
      if (!before.length) {
        // Batch inserts to minimize network round trips. Keep binary rows small.
        const batchSize = table === 'uploads' ? 1 : 100
        for (let i = 0; i < rows.length; i += batchSize) {
          const batch = rows.slice(i, i + batchSize)
          const args = batch.flatMap((row) => names.map((name) => {
            const v = row[name]
            return v instanceof Uint8Array ? Buffer.from(v) : v
          }))
          const placeholders = batch.map((_, row) => `(${names.map((_, col) => `$${row * names.length + col + 1}`).join(',')})`).join(',')
          await client.query(`INSERT INTO "${table}" (${fieldList}) VALUES ${placeholders}`, args)
        }
      }
      const after = (await client.query(`SELECT ${fieldList} FROM "${table}"`)).rows
      if (rows.length !== after.length || digest(after, names, numeric) !== digest(rows, names, numeric))
        throw new Error(`${table}: content verification failed.`)
      counts[table] = rows.length
    }
    await client.query('COMMIT')
    console.log(JSON.stringify({ schema, counts, contentVerified: true }))
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* connection might be closed */ }
    throw error
  } finally { await client.end(); source.close() }
}
await main().catch((error: unknown) => {
  // Do not log raw PostgreSQL error details, which may include student information.
  const code = (error as { code?: string }).code
  console.error('Import did not complete. No successful cutover.', code || (error as Error).name)
  process.exitCode = 1
})
