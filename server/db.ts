import { DatabaseSync } from 'node:sqlite'
import type { PoolClient } from 'pg'
import type { LoadMetrics } from './load-metrics'
import { createStore, type DB } from './async-store'
import { postgresMigration, postgresQuery, schemaName } from './postgres-sql'
export type { DB } from './async-store'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual } from 'node:crypto'

export const id = randomUUID
export const token = () => randomBytes(32).toString('base64url')
export const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export const passwordHash = (password: string) => {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`
}
export function verifyPassword(password: string, digest: string) {
  const [salt, expected] = digest.split(':')
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(expected, 'hex'))
}

export async function openDatabase(path?: string, metrics?: LoadMetrics, migrate = true): Promise<DB> {
  // Explicit paths are SQLite test fixtures. Production never falls back.
  const usePostgres = path === undefined && (process.env.DATABASE_BACKEND === 'postgres' || process.env.NODE_ENV === 'production')
  const url = usePostgres ? process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL : undefined
  if (usePostgres && !url) throw new Error('PostgreSQL requires DATABASE_URL_UNPOOLED or DATABASE_URL.')
  if (process.env.NODE_ENV === 'production' && !url) throw new Error('Production requires DATABASE_URL (prefer a direct Neon URL).')
  let db: DB
  if (url) {
    const { default: pg } = await import('pg')
    const schema = schemaName(process.env.PG_SCHEMA || '')
    if (schema === 'public' || schema.startsWith('pg_') || schema === 'information_schema') throw new Error('Choose a dedicated PG_SCHEMA.')
    let connection: URL
    try { connection = new URL(url) } catch { throw new Error('Invalid PostgreSQL connection URL.') }
    if (connection.hostname.includes('-pooler')) throw new Error('Use the direct (unpooled) PostgreSQL URL.')
    if (connection.hostname.endsWith('.neon.tech')) connection.searchParams.set('sslmode', 'verify-full')
    const pool = new pg.Pool({ connectionString: connection.href, max: 1, connectionTimeoutMillis: 10000, statement_timeout: 30000,
      options: `-c search_path=${schema}`,
      types: { getTypeParser: (oid, format) => {
        if (oid === 20 || oid === 1700) return Number
        return pg.types.getTypeParser(oid, format)
      } } })
    pool.on('error', () => console.error('Idle PostgreSQL connection lost. The pool will reconnect on demand.'))
    let client: PoolClient | undefined
    let connectionError: Error | undefined
    const onClientError = (error: Error) => { connectionError = error }
    async function measured<T>(query: () => Promise<T>): Promise<T> {
      if (!metrics) return query()
      const start = performance.now()
      try { return await query() }
      finally { metrics.recordDb(performance.now() - start) }
    }
    db = createStore({ recordQueue: metrics?.recordQueue, beginSql: 'BEGIN', lockSql: `SELECT pg_advisory_xact_lock(71421025, hashtext('${schema}'))`,
      async acquire() {
        client = await pool.connect()
        client.on('error', onClientError)
      },
      release() {
        client?.off('error', onClientError)
        client?.release(connectionError)
        client = undefined
        connectionError = undefined
      },
      async query(sql, values) {
        const result = await measured(() => (client ?? pool).query(postgresQuery(sql), values))
        const changes = result.rowCount ?? 0
        if (metrics && ['INSERT','UPDATE','DELETE'].includes(result.command)) metrics.recordWrite(changes)
        return { rows: result.rows, changes }
      },
      async exec(sql) { await measured(() => (client ?? pool).query(sql)) },
      async close() { await pool.end() },
    })
  } else {
    const filename = path || process.env.DATABASE_PATH
      || (existsSync('data/byterival.sqlite') || !existsSync('data/quizarena.sqlite') ? 'data/byterival.sqlite' : 'data/quizarena.sqlite')
    if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 })
    const connection = new DatabaseSync(filename)
    connection.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
    db = createStore({ beginSql: 'BEGIN IMMEDIATE', recordQueue: metrics?.recordQueue,
      async query(sql, values) {
        const start = metrics ? performance.now() : 0
        try {
          const statement = connection.prepare(sql)
          if (/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql)) return { rows: statement.all(...values), changes: 0 }
          const changes = Number(statement.run(...values).changes)
          if (metrics && /^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql)) metrics.recordWrite(changes)
          return { rows: [], changes }
        } finally { metrics?.recordDb(performance.now() - start) }
      },
      async exec(sql) { connection.exec(sql) },
      async close() { connection.close() },
    })
  }
  if (!migrate) return db
  try {
    await db.transaction(async () => {
      if (url && process.env.NODE_ENV === 'production') {
        const safe = await db.one<{ ready: number }>(`SELECT CASE WHEN current_database()='byterival'
          AND current_schema()='byterival_app' AND to_regclass('byterival_app.games') IS NOT NULL
          AND to_regclass('byterival_app.migrations') IS NOT NULL THEN 1 ELSE 0 END AS ready`)
        if (!safe?.ready) throw new Error('Production database identity or classroom schema could not be verified.')
        const baseline = await db.one('SELECT name FROM migrations WHERE name=?', '001_initial.sql')
        if (!baseline) throw new Error('Production migration history could not be verified.')
      } else if (url) await db.exec(`CREATE SCHEMA IF NOT EXISTS "${schemaName(process.env.PG_SCHEMA || '')}"`)
      await db.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)')
      const directory = resolve('migrations')
      for (const file of readdirSync(directory).filter((name) => name.endsWith('.sql')).sort()) {
        if (await db.one('SELECT name FROM migrations WHERE name=?', file)) continue
        const sql = readFileSync(resolve(directory, file), 'utf8')
        await db.exec(url ? postgresMigration(file, sql) : sql)
        await db.run('INSERT INTO migrations VALUES (?)', file)
      }
    })
    return db
  } catch (error) { await db.close(); throw error }
}

export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function required<T>(value: T | undefined, message = 'This record could not be found.'): T {
  if (value === undefined) throw new Problem(404, message)
  return value
}
