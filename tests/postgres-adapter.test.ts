import { describe, it, expect, vi } from 'vitest'
import { openDatabase } from '../server/db'
import { requireRemoteStaging } from '../server/load-metrics'
import { postgresMigration, postgresQuery, schemaName } from '../server/postgres-sql'

describe('database adapter and PostgreSQL compatibility', () => {
  it('translates placeholders, nullable parameters, aliases and SQLite functions', () => {
    expect(postgresQuery("SELECT '?' AS literal, s.display_name COLLATE NOCASE, 1 AS correctTime WHERE (? IS NULL OR g.id=?)"))
      .toBe("SELECT '?' AS literal, lower(s.display_name), 1 AS \"correctTime\" WHERE ($1::text IS NULL OR g.id=$2)")
    expect(postgresQuery('WHERE (? IS NULL OR c.completed>=?)')).toBe('WHERE ($1::bigint IS NULL OR c.completed>=$2)')
    expect(postgresQuery('SELECT max(m.archived,g.archived,c.archived) FROM courses c ORDER BY c.rowid'))
      .toBe('SELECT greatest(m.archived,g.archived,c.archived) FROM courses c ORDER BY c.sort_order')
    expect(postgresMigration('001_initial.sql', 'CREATE TABLE x (n INTEGER, b BLOB);')).toContain('n BIGINT, b BYTEA')
    expect(() => schemaName('x; DROP SCHEMA public')).toThrow()
  })
  it('rejects remote load settings without dedicated staging identities', () => {
    const staged=new URL('postgresql://dpg-fictional-a.ohio-postgres.render.com/quizarena_loadtest')
    const schema='qa_load_123456abcdef'
    const origin='https://byterival-beta-staging-test.onrender.com'
    vi.stubEnv('QA_LOAD_KEY','a'.repeat(64))
    try {
      expect(()=>requireRemoteStaging(staged,schema,origin)).not.toThrow()
      expect(()=>requireRemoteStaging(staged,schema,'https://byterival.onrender.com')).toThrow()
      expect(()=>requireRemoteStaging(staged,'byterival_app',origin)).toThrow()
      expect(()=>requireRemoteStaging(new URL('postgresql://production.neon.tech/byterival'),schema,origin)).toThrow()
    } finally { vi.unstubAllEnvs() }
  })
  it('serializes concurrent transactions and rolls back nested failures', async () => {
    const db = await openDatabase(':memory:')
    try {
      await db.exec('CREATE TABLE counter (n INTEGER NOT NULL)')
      await db.run('INSERT INTO counter VALUES (?)', 0)
      await Promise.all(Array.from({ length: 12 }, () => db.transaction(async () => {
        const row = (await db.one<{ n: number }>('SELECT n FROM counter'))!
        await db.run('UPDATE counter SET n=?', row.n + 1)
      })))
      expect((await db.one<{ n: number }>('SELECT n FROM counter'))?.n).toBe(12)
      await expect(db.transaction(async () => {
        await db.run('UPDATE counter SET n=?', 99)
        await db.transaction(async () => { await db.run('UPDATE counter SET n=?', 100) })
        throw new Error('rollback')
      })).rejects.toThrow('rollback')
      expect((await db.one<{ n: number }>('SELECT n FROM counter'))?.n).toBe(12)
    } finally { await db.close() }
  })
})
