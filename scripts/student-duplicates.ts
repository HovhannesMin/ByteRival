import { createHash } from 'node:crypto'
import { createReadStream, realpathSync, statSync, writeFileSync, readFileSync } from 'node:fs'
import { isAbsolute, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import pg from 'pg'
import { z } from 'zod'
import { openDatabase, type DB, type Problem } from '../server/db'
import { postgresQuery, schemaName } from '../server/postgres-sql'
import { deleteConfirmedEmptyDuplicate, duplicateReport } from '../server/student-management'
import { identifiers } from '../shared/model'

const repo = realpathSync(process.cwd())
const identify = z.object({ database: z.string().min(1), schema: z.string().min(1) })
const planShape = z.object({
  target: identify,
  owner: identifiers,
  backup: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  restoreVerified: z.literal(true),
  pairs: z.array(z.object({
    canonical: identifiers, redundant: identifiers, evidence: z.string().trim().min(20).max(500),
  })).min(1).max(100),
}).strict()

function verifyPrivate(path: string, exists: boolean) {
  if (!isAbsolute(path)) throw new Error('Use an absolute path for private files.')
  const filename = exists ? realpathSync(path) : resolve(realpathSync(resolve(path, '..')), path.split(sep).at(-1)!)
  if (filename === repo || filename.startsWith(repo + sep)) throw new Error('Keep private files outside the repository.')
  if (exists) {
    const file = statSync(filename)
    if (!file.isFile() || file.mode & 0o077) throw new Error('The private file requires mode 0600.')
  }
  return filename
}
async function readOnly(owner: string, url: string | undefined, schema: string | undefined, file: string | undefined) {
  if (url && schema && !file) {
    const connection = new URL(url)
    if (connection.hostname.endsWith('.neon.tech')) connection.searchParams.set('sslmode', 'verify-full')
    if (connection.hostname.includes('-pooler')) throw new Error('Choose the direct connection for the read-only report.')
    const client = new pg.Client({ connectionString: connection.href, options: '-c search_path=' + schemaName(schema),
      types: { getTypeParser: (oid, format) => oid === 20 ? Number : pg.types.getTypeParser(oid, format) } })
    await client.connect()
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      const data = {
        all: async <T>(sql: string, ...values: unknown[]) => (await client.query(postgresQuery(sql), values)).rows as T[],
        one: async <T>(sql: string, ...values: unknown[]) => (await client.query(postgresQuery(sql), values)).rows[0] as T | undefined,
      }
      return await duplicateReport(data, owner)
    } finally { await client.end() }
  }
  if (!url && file) {
    const connection = new DatabaseSync(file, { readOnly: true })
    try {
      connection.exec('BEGIN')
      return await duplicateReport({
        all: async <T>(sql: string, ...values: Parameters<DB['all']> extends [string, ...infer Params] ? Params : never) =>
          connection.prepare(sql).all(...values) as T[],
        one: async <T>(sql: string, ...values: Parameters<DB['one']> extends [string, ...infer Params] ? Params : never) =>
          connection.prepare(sql).get(...values) as T | undefined,
      }, owner)
    } finally { connection.close() }
  }
  throw new Error('Choose a direct PostgreSQL URL and PG_SCHEMA, or a separate SQLite file.')
}
async function apply(path: string) {
  const plan = planShape.parse(JSON.parse(readFileSync(verifyPrivate(path, true), 'utf8')))
  const backup = verifyPrivate(plan.backup, true)
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(backup)) digest.update(chunk)
  if (digest.digest('hex') !== plan.sha256) throw new Error('Backup checksum did not match the verified restore plan.')
  const approved = new Set(plan.pairs.map((pair) => pair.redundant))
  if (approved.size !== plan.pairs.length || plan.pairs.some((pair) => approved.has(pair.canonical)))
    throw new Error('Each redundant ID must appear once and cannot also be canonical.')
  const pgMode = process.env.DATABASE_BACKEND === 'postgres'
  const schema = process.env.PG_SCHEMA
  const file = process.env.QA_DUPLICATE_SQLITE_FILE
  if (pgMode ? !process.env.DATABASE_URL_UNPOOLED || schema !== plan.target.schema || Boolean(file)
    : !file || !isAbsolute(file) || realpathSync(file) !== plan.target.database || plan.target.schema !== 'main')
    throw new Error('The planned maintenance target does not match the selected database.')
  const db = await openDatabase(pgMode ? undefined : file, undefined, false)
  try {
    await db.transaction(async () => {
      if (pgMode) {
        const actual = await db.one<{ database: string; schema: string }>('SELECT current_database() AS database,current_schema() AS schema')
        if (actual?.database !== plan.target.database || actual.schema !== plan.target.schema)
          throw new Error('The connected database does not match the approved plan.')
      }
      for (const pair of plan.pairs) await deleteConfirmedEmptyDuplicate(db, plan.owner, pair.canonical, pair.redundant, pair.evidence)
    })
    console.log(`Removed ${approved.size} approved empty records. Academic dependencies were checked again inside the transaction.`)
  } finally { await db.close() }
}

const [mode, first, second, third] = process.argv.slice(2)
try {
  if (mode === 'report' && first && second && !third) {
    const output = verifyPrivate(second, false)
    const report = await readOnly(identifiers.parse(first), process.env.DATABASE_URL_UNPOOLED, process.env.PG_SCHEMA, process.env.QA_DUPLICATE_SQLITE_FILE)
    writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    console.log(`Inspected ${report.examined} roster records. Private report contains ${report.duplicateGroups} candidate groups.`)
  } else if (mode === 'apply' && first && second === '--confirm-reviewed-ids' && !third) await apply(first)
  else throw new Error('Use report OWNER_ID /private/path/report.json or apply /private/path/approved.json --confirm-reviewed-ids.')
} catch (error) {
  const message = error instanceof Error && error.name === 'Problem' ? (error as Problem).message : 'Maintenance stopped. Check the operation, private files and selected database.'
  console.error(message)
  process.exitCode = 1
}
