import type { Router } from 'express'
import type { Server, Namespace } from 'socket.io'
import { z } from 'zod'
import { hash, Problem, type DB } from './db'
import { verifiedLearner } from './learning-auth'
import { pin } from './judge-gateway'
import type { Principal } from './online-judge'
import type { PersonalRecord, Progress } from '../shared/problem-progress'
import library from './study-library.json'

const slugs = new Set(library.map((p) => p.slug))
const role = (u: Principal) => (u.teacher ? 'lecturer' : 'student')
const scope = (u: Principal) => hash('study:' + role(u) + ':' + u.key)
const bookmarkKey = (u: Principal) => 'arena-stars:' + scope(u)
const params = (u: Principal) => [u.key, role(u), pin, Date.now()]
// judge_jobs is the durable ledger. A grouped projection changes in the very
// transaction that finalizes the verdict. No second writer or backfill race.
// Slugs are stable across corrections. A different exercise needs a new slug.
const eligibility = `
  FROM judge_jobs j JOIN judge_library l ON l.version=j.version
  LEFT JOIN code_battles b ON b.id=j.room
  WHERE j.actor=? AND j.role=? AND j.provider=? AND j.kind='submit'
    AND l.owner='library' AND j.finished IS NOT NULL
    AND j.total>=2 AND j.passed BETWEEN 0 AND j.total
    AND j.total=json_array_length(l.body -> 'examples') + json_array_length(l.body -> 'hidden')
    AND (j.room IS NULL OR (b.profile='output-v1' AND b.cancelled IS NULL AND b.ends<=?
      AND COALESCE(CAST(b.problem ->> 'pending' AS INTEGER),0)=0))
    AND ((j.status='Accepted' AND j.passed=j.total)
      OR (j.passed<j.total AND j.status IN ('Wrong Answer','Compilation Error','Runtime Error',
        'Time Limit Exceeded','Memory Limit Exceeded','Output Limit Exceeded')))`

export async function restricted(db: DB, u: Principal) {
  if (u.teacher) return false
  return !!(await db.one(
    `SELECT 1 FROM code_battle_players p JOIN code_battles b ON p.battle_id=b.id
    WHERE p.account_id=? AND b.cancelled IS NULL AND b.starts IS NOT NULL
      AND (b.ends>? OR (b.profile='output-v1' AND COALESCE(CAST(b.problem ->> 'pending' AS INTEGER),0)>0)) LIMIT 1`,
    u.key,
    Date.now(),
  ))
}
async function bookmarks(db: DB, u: Principal): Promise<string[]> {
  const row = await db.one<{ value: string }>(
    'SELECT value FROM learning_settings WHERE key=?',
    bookmarkKey(u),
  )
  return row ? JSON.parse(row.value) : []
}
export async function progress(db: DB, u: Principal): Promise<Progress> {
  const records = await db.all<PersonalRecord>(
    `
    WITH personal AS (
      SELECT l.slug,j.id,j.status,j.finished,j.ordinal ${eligibility}
    ), totals AS (
      SELECT slug, COUNT(*) AS attempts, COUNT(CASE WHEN status='Accepted' THEN 1 END) AS accepted,
      MIN(CASE WHEN status='Accepted' THEN finished END) AS first_solved,
      MAX(CASE WHEN status='Accepted' THEN ordinal END) AS latest
      FROM personal GROUP BY slug
    )
    SELECT t.slug,t.attempts,t.accepted,t.first_solved,j.id AS last_solution FROM totals t
    LEFT JOIN judge_jobs j ON j.ordinal=t.latest`,
    ...params(u),
  )
  const versions = await db.all<{ slug: string; version: string }>(
    "SELECT slug,version FROM judge_library WHERE owner='library' AND published=1 ORDER BY created DESC,version",
  )
  return { records, versions, bookmarks: await bookmarks(db, u), restricted: await restricted(db, u) }
}

let channel: Namespace | undefined
export function progressEvents(
  io: Server,
  db: DB,
  staff: (cookie?: string) => Promise<{ id: string } | null | undefined>,
) {
  channel = io.of('/problem-progress')
  channel.use(async (s, next) => {
    try {
      const teacher = z.enum(['student', 'lecturer']).parse(s.handshake.auth.role) === 'lecturer'
      const cookie = s.request.headers.cookie
      const actor = teacher ? await staff(cookie) : await verifiedLearner(db, cookie)
      if (!actor) throw Error()
      s.data.scope = scope({ teacher, key: actor.id })
      next()
    } catch {
      next(new Error('Sign in required'))
    }
  })
  channel.on('connection', (s) => {
    void s.join(s.data.scope)
  })
}
// Payload-free invalidation. Each read reauthenticates, including after logout.
export function notifyProgress(u: Principal) {
  channel?.to(scope(u)).emit('refresh')
}

export function progressRoutes(api: Router, db: DB) {
  api.get('/progress', async (_, res) => {
    res.set('Cache-Control', 'private, no-store').json(await progress(db, res.locals.u))
  })
  api.put('/bookmarks', async (req, res) => {
    const request = z.strictObject({ slug: z.string(), saved: z.boolean() }).safeParse(req.body)
    if (!request.success || !slugs.has(request.data.slug)) throw new Problem(400, 'Unknown problem.')
    const u: Principal = res.locals.u
    const { slug, saved } = request.data
    const result = await db.transaction(async () => {
      const marks = new Set(await bookmarks(db, u))
      if (saved) marks.add(slug)
      else marks.delete(slug)
      await db.run(
        'INSERT INTO learning_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
        bookmarkKey(u),
        JSON.stringify([...marks]),
      )
      return [...marks]
    })
    notifyProgress(u)
    res.json(result)
  })
  api.get('/submissions/:slug', async (req, res) => {
    const before = z.coerce
      .number()
      .int()
      .positive()
      .safeParse(req.query.before ?? Number.MAX_SAFE_INTEGER)
    if (!before.success || !slugs.has(req.params.slug))
      throw new Problem(400, 'Invalid history request.')
    const u: Principal = res.locals.u
    const rows = await db.all(
      `SELECT j.id,j.ordinal,j.received,j.language,j.version,j.status,j.passed,j.total,j.duration,
        CASE WHEN j.source<>'' THEN 1 ELSE 0 END AS retained
        ${eligibility} AND l.slug=? AND j.ordinal<? ORDER BY j.ordinal DESC LIMIT 21`,
      ...params(u),
      req.params.slug,
      before.data,
    )
    res
      .set('Cache-Control', 'private, no-store')
      .json({ rows: rows.slice(0, 20), more: rows.length > 20 })
  })
}
