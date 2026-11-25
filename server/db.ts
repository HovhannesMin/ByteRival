import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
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

export function openDatabase(path = process.env.DATABASE_PATH || 'data/quizarena.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const connection = new DatabaseSync(path)
  connection.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  let depth = 0
  const db = {
    connection,
    one<T>(sql: string, ...values: SQLInputValue[]) {
      return connection.prepare(sql).get(...values) as T | undefined
    },
    all<T>(sql: string, ...values: SQLInputValue[]) {
      return connection.prepare(sql).all(...values) as T[]
    },
    run(sql: string, ...values: SQLInputValue[]) {
      return connection.prepare(sql).run(...values)
    },
    transaction<T>(work: () => T): T {
      const outer = depth === 0
      const checkpoint = `qa_savepoint_${depth}`
      connection.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${checkpoint}`)
      depth++
      try {
        const result = work()
        connection.exec(outer ? 'COMMIT' : `RELEASE ${checkpoint}`)
        return result
      } catch (error) {
        connection.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${checkpoint}; RELEASE ${checkpoint}`)
        throw error
      } finally {
        depth--
      }
    },
  }
  connection.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)')
  const directory = resolve('migrations')
  for (const file of readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    db.transaction(() => {
      if (db.one('SELECT name FROM migrations WHERE name=?', file)) return
      connection.exec(readFileSync(resolve(directory, file), 'utf8'))
      db.run('INSERT INTO migrations VALUES (?)', file)
    })
  }
  return db
}
export type DB = ReturnType<typeof openDatabase>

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
