import { z } from 'zod'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { hash, id, required, Problem, type DB } from './db'
import {
  exercise,
  jobRequest,
  maxBattleSeats,
  maxQueue,
  options,
  type Ticket,
  type IndexEntry,
  type Exercise,
  type Dashboard,
} from '../shared/judge'
import { evaluate, wasi, pin, type Gateway } from './judge-gateway'
import { notifyProgress, progressRoutes, restricted } from './problem-progress'
import { verifiedLearner } from './learning-auth'

const defaults: Dashboard['cfg'] = {
  enabled: true,
  daily: 150,
  perMinute: 5,
  queue: maxQueue,
  seats: maxBattleSeats,
  maxTests: 22,
  maxSource: 16000,
  maxOutput: 8192,
}
// Bound queue age independently of the 45s execution watchdog. A full FIFO
// can contain 60 jobs, each with one infrastructure retry, even after a cap change.
const queueLifetime = maxQueue * 2 * 55000
const pending = "status IN ('Queued','Running')"
export const available = () => Boolean(process.env.BR_WASI_KEY && process.env.BR_WASI_KEY.length >= 48)
export async function settings(db: DB) {
  const r = await db.one<{ value: string }>("SELECT value FROM learning_settings WHERE key='wasi-v1'")
  return r ? options.parse(JSON.parse(r.value)) : defaults
}
export function ensure(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Problem(409, reason)
}
export async function status(db: DB, owner = 'library') {
  const cfg = await settings(db)
  const catalog = await db.all<IndexEntry>(
    "SELECT slug,title,version,difficulty,topic FROM judge_library WHERE published=1 AND owner IN ('library',?) ORDER BY created,slug",
    owner,
  )
  const reason = !available()
    ? 'Worker is not connected.'
    : !cfg.enabled
      ? 'Execution disabled by administrator.'
      : !wasi.healthy
        ? 'Worker is unavailable or starting.'
        : ''
  return { ready: !reason, reason, pin, cfg, catalog }
}
export async function metrics(db: DB): Promise<Dashboard> {
  const totals = required(
    await db.one<{ n: number; last: number | null }>(
      "SELECT count(*) AS n,max(CASE WHEN status IN ('Accepted','Executed') THEN finished END) AS last FROM judge_jobs WHERE received>?",
      Date.now() - 86400000,
    ),
  )
  return {
    ...(await status(db)),
    rateLimited,
    busy: busy,
    last: totals.last,
    daily: totals.n,
    counts: await db.all(
      'SELECT status,COUNT(*) AS n,AVG(duration) AS latency FROM judge_jobs WHERE received>? GROUP BY status',
      Date.now() - 86400000,
    ),
  }
}
export async function version(db: DB, key: string) {
  return exercise.parse(
    JSON.parse(
      required(
        await db.one<{ body: string }>('SELECT body FROM judge_library WHERE version=?', key),
        'Unavailable problem version.',
      ).body,
    ),
  )
}
export async function addExercise(db: DB, body: Exercise, owner: string) {
  const data = JSON.stringify(body),
    key = hash(owner + ':' + data)
  await db.run(
    'UPDATE judge_library SET published=0 WHERE owner=? AND slug=? AND version<>? AND published=1',
    owner,
    body.slug,
    key,
  )
  await db.run(
    'INSERT INTO judge_library(version,slug,title,owner,topic,difficulty,body,created,published) VALUES (?,?,?,?,?,?,?,?,1) ON CONFLICT(version) DO UPDATE SET published=1',
    key,
    body.slug,
    body.title,
    owner,
    body.topic,
    body.difficulty,
    data,
    Date.now(),
  )
  return key
}
export type Principal = { key: string; teacher: boolean }
export type Work = {
  role: string
  id: string
  actor: string
  room: string | null
  card: number
  side: string
  kind: string
  provider: string
  version: string
  received: number
  claim: string
  language: Ticket['language']
  source: string
  stdin: string
  retries: number
}
export type Competition = {
  seat: (db: DB, u: Principal, x: Ticket, now: number) => Promise<string>
  finish: (db: DB, j: Work, result: string) => Promise<string>
  signal: (room: string) => void
}
export async function submit(
  db: DB,
  u: Principal,
  x: Ticket,
  arena: Competition,
  provider: Gateway = wasi,
  now = Date.now(),
) {
  const actor = u.key,
    role = u.teacher ? 'lecturer' : 'student',
    key = hash(role + actor + x.request),
    digest = hash(JSON.stringify(x))
  return db.transaction(async () => {
    const old = await db.one<{ digest: string }>('SELECT digest FROM judge_jobs WHERE id=?', key)
    if (old) {
      ensure(old.digest === digest, 'Request already used.')
      return { id: key }
    }
    const cfg = await settings(db)
    ensure(cfg.enabled && provider.healthy, 'Execution service unavailable.')
    ensure(
      x.source.length <= cfg.maxSource &&
        Buffer.byteLength(x.source) <= 32000 &&
        !x.stdin.includes('\0'),
      'Invalid input size.',
    )
    const limits = required(
      await db.one<{ daily: number; queued: number; mine: number; recent: number }>(
        'SELECT COUNT(*) AS daily,COUNT(CASE WHEN ' +
          pending +
          ' THEN 1 END) AS queued,COUNT(CASE WHEN actor=? AND ' +
          pending +
          ' THEN 1 END) AS mine,COUNT(CASE WHEN actor=? AND received>? THEN 1 END) AS recent FROM judge_jobs WHERE received>?',
        actor,
        actor,
        now - 60000,
        now - 86400000,
      ),
    )
    if (
      limits.mine ||
      limits.recent >= cfg.perMinute ||
      limits.daily >= cfg.daily ||
      limits.queued >= cfg.queue
    ) {
      rateLimited++
      throw new Problem(429, 'Execution budget reached or another job pending.')
    }
    ensure(x.kind === 'run' || x.version, 'Choose a problem.')
    if (x.version) {
      const v = required(
        await db.one<{ published: number; owner: string; body: string }>(
          'SELECT published,owner,body FROM judge_library WHERE version=?',
          x.version,
        ),
      )
      ensure(
        x.room || (v.published && v.owner === 'library') || (u.teacher && v.owner === actor),
        'Version unavailable.',
      )
      const p = exercise.parse(JSON.parse(v.body))
      ensure(
        x.kind === 'run' || p.examples.length + p.hidden.length <= cfg.maxTests,
        'Case budget exceeded.',
      )
    }
    const side = x.room ? await arena.seat(db, u, x, now) : null
    const ordinal = required(
      await db.one<{ n: number }>('SELECT COALESCE(MAX(ordinal),0)+1 AS n FROM judge_jobs'),
    ).n
    await db.run(
      "INSERT INTO judge_jobs(id,actor,role,version,room,card,side,kind,language,source,stdin,digest,provider,received,ordinal,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Queued')",
      key,
      actor,
      role,
      x.version || null,
      x.room || null,
      x.card ?? null,
      side,
      x.kind,
      x.language,
      x.source,
      x.kind === 'run' ? x.stdin : '',
      digest,
      provider.pin,
      now,
      ordinal,
    )
    return { id: key }
  })
}
export async function cycle(db: DB, arena: Competition, provider: Gateway = wasi) {
  const j = await db.transaction(async () => {
    const row = await db.one<Work>(
      'SELECT * FROM judge_jobs WHERE ' + pending + ' ORDER BY ordinal LIMIT 1',
    )
    if (!row) return
    const claim = id()
    if (
      !(
        await db.run(
          "UPDATE judge_jobs SET claim=?,claimed=?,status='Running' WHERE id=? AND (status='Queued' OR (status='Running' AND claimed<?))",
          claim,
          Date.now(),
          row.id,
          Date.now() - 55000,
        )
      ).changes
    )
      return
    return { ...row, claim }
  })
  if (!j) return
  let result: { status: string; passed: number; total: number; diagnostic: string | null }
  const start = Date.now(),
    cfg = await settings(db)
  const expired = start - j.received >= queueLifetime
  try {
    ensure(
      !expired && j.provider === provider.pin && cfg.enabled && provider.healthy,
      'Expired or unavailable.',
    )
    const p = j.kind === 'submit' ? await version(db, j.version) : null
    result = await evaluate(provider, j.language, j.source, j.stdin, p, cfg.maxOutput)
  } catch {
    if (!expired && cfg.enabled && j.provider === provider.pin && provider === wasi && provider.healthy) wasi.down()
    if (j.retries < 1 && cfg.enabled && !expired && j.provider === provider.pin) {
      await db.run(
        "UPDATE judge_jobs SET status='Queued',retries=retries+1,claim=NULL WHERE id=? AND claim=? AND status='Running'",
        j.id,
        j.claim,
      )
      return
    }
    result = {
      status: expired ? 'Expired' : 'Service Unavailable',
      passed: 0,
      total: 0,
      diagnostic: null,
    }
  }
  await db.transaction(async () => {
    if (
      !(await db.one(
        "SELECT 1 FROM judge_jobs WHERE id=? AND claim=? AND status='Running'",
        j.id,
        j.claim,
      ))
    )
      return
    if (j.kind === 'submit' && j.role === 'lecturer' && !j.room && result.status === 'Accepted')
      await db.run(
        'UPDATE judge_library SET published=1 WHERE owner=? AND version=? AND published=0',
        j.actor,
        j.version,
      )
    const final = j.room ? await arena.finish(db, j, result.status) : result.status
    await db.run(
      'UPDATE judge_jobs SET status=?,passed=?,total=?,diagnostic=?,duration=?,finished=? WHERE id=? AND claim=?',
      final,
      result.passed,
      result.total,
      result.diagnostic,
      Date.now() - start,
      Date.now(),
      j.id,
      j.claim,
    )
  })
  if (j.room) arena.signal(j.room)
  if (j.kind === 'submit') notifyProgress({key:j.actor,teacher:j.role==='lecturer'})
}
let busy = false,
  scan = 0,
  rateLimited = 0
export function runQueue(db: DB, arena: Competition) {
  if (!available() && process.env.NODE_ENV !== 'production') return async () => {}
  let current: Promise<void> | undefined,
    probe = 0,
    housekeeping = 0
  const timer = setInterval(() => {
    if (current) return
    current = (async () => {
      if (available() && Date.now() >= probe) {
        await wasi.probe()
        probe = Date.now() + (wasi.healthy ? 30000 : 6500)
      }
      if (Date.now() >= housekeeping) {
        await db.run(
          "UPDATE judge_jobs SET source='',stdin='',diagnostic=NULL WHERE finished<? AND source<>''",
          Date.now() - 90 * 86400000,
        )
        housekeeping = Date.now() + 3600000
      }
      if (Date.now() < scan) return
      scan = Date.now() + 60000
      if (!(await db.one('SELECT 1 FROM judge_jobs WHERE ' + pending + ' LIMIT 1'))) return
      scan = Date.now() + 1000
      if (!wasi.healthy && Date.now() < wasi.retryAt && available() && wasi.retryAt - Date.now() < 10000)
        return
      if (!wasi.healthy && available()) await wasi.probe()
      scan = 0
      busy = true
      await cycle(db, arena)
    })()
      .catch(() => {
        scan = Date.now() + 3000
        console.error('Judge queue interrupted')
      })
      .finally(() => {
        busy = false
        current = undefined
      })
  }, 200)
  return async () => {
    clearInterval(timer)
    await current
  }
}
export function judgeRouter(
  db: DB,
  staff: (cookie?: string) => Promise<{ id: string } | undefined>,
  competition: Competition,
) {
  const router = Router()
  for (const role of ['student', 'lecturer']) {
    const api = Router(),
      teacher = role === 'lecturer'
    router.use('/' + role, api)
    api.use(async (req, res, next) => {
      res.locals.received = Date.now()
      const user = teacher
        ? await staff(req.headers.cookie)
        : await verifiedLearner(db, req.headers.cookie)
      if (!user) throw new Problem(401, 'Sign in required.')
      res.locals.u = { key: user.id, teacher }
      next()
    })
    api.use(
      rateLimit({ windowMs: 60000, limit: 180, keyGenerator: (_, res) => role + res.locals.u.key }),
    )
    // Classroom users often share an IP. Use the authenticated participant
    // rate limit for routing instead of the public monitoring endpoint.
    api.get('/availability', async (_, res) => {
      const cfg = await settings(db)
      res.set('Cache-Control', 'no-store').json({ ready: available() && cfg.enabled && wasi.healthy })
    })
    api.get('/', async (_, res) => res.json(await status(db, teacher ? res.locals.u.key : 'library')))
    if (teacher) {
      api.get('/custom', async (_, res) =>
        res.json(
          await db.all(
            'SELECT id,title FROM code_battle_problems WHERE lecturer_id=? ORDER BY created DESC LIMIT 100',
            res.locals.u.key,
          ),
        ),
      )
      api.post('/custom', async (req, res) => {
        const u: Principal = res.locals.u
        const parsed = jobRequest
          .pick({ language: true, request: true, source: true })
          .extend({ problem: z.uuid() })
          .safeParse(req.body)
        if (!parsed.success) throw new Problem(400, 'Check the reference solution.')
        const { problem, ...ticket } = parsed.data
        const row = required(
          await db.one<{
            title: string
            difficulty: string
            description: string
            examples: string
            private_tests: string
          }>(
            'SELECT title,difficulty,description,examples,private_tests FROM code_battle_problems WHERE lecturer_id=? AND id=?',
            u.key,
            problem,
          ),
        )
        const parsedBody = exercise.safeParse({
          slug: 'custom-' + problem,
          title: row.title,
          description: row.description,
          hy: row.title,
          armenian: row.description,
          difficulty: row.difficulty,
          topic: 'Custom',
          examples: JSON.parse(row.examples),
          hidden: JSON.parse(row.private_tests),
          ms: 2000,
          mb: 96,
          input: 'stdin',
          constraints: '2 s / 96 MiB',
        })
        if (!parsedBody.success) throw new Problem(400, 'Use 1–5 examples and 1–17 private tests.')
        const data = JSON.stringify(parsedBody.data),
          v = hash(u.key + ':' + data)
        await db.run(
          'INSERT INTO judge_library(version,slug,title,owner,topic,difficulty,body,created,published) VALUES (?,?,?,?,?,?,?,?,0) ON CONFLICT(version) DO NOTHING',
          v,
          parsedBody.data.slug,
          row.title,
          u.key,
          'Custom',
          row.difficulty,
          data,
          Date.now(),
        )
        res
          .status(202)
          .json(await submit(db, u, { ...ticket, version: v, kind: 'submit', stdin: '' }, competition))
        scan = 0
      })
    }
    api.post('/', async (req, res) => {
      const x = jobRequest.safeParse(req.body)
      if (!x.success) throw new Problem(400, 'Invalid job request.')
      res.status(202).json(await submit(db, res.locals.u, x.data, competition, wasi, res.locals.received))
      scan = 0
      if (x.data.room) competition.signal(x.data.room)
    })
    progressRoutes(api,db)
    api.get('/history', async (_, res) =>
      res.json(
        await db.all(
          'SELECT id,kind,language,room,version,card,received,status,passed,total,duration FROM judge_jobs WHERE role=? AND actor=? ORDER BY ordinal DESC LIMIT 60',
          role,
          res.locals.u.key,
        ),
      ),
    )
    api.get('/:id', async (req, res) => {
      const job = required(
          await db.one<import('../shared/judge').Job>(
            `SELECT id,kind,language,room,version,card,received,status,passed,total,duration,source,stdin,diagnostic,
              CASE WHEN j.status='Queued' THEN (SELECT COUNT(*) FROM judge_jobs q
                WHERE q.status IN ('Queued','Running') AND q.ordinal<=j.ordinal) END AS position
              FROM judge_jobs j WHERE role=? AND actor=? AND id=?`,
            role,
            res.locals.u.key,
            req.params.id,
          ),
        )
      if(job.source && await restricted(db,res.locals.u)) {
        delete job.source
        delete job.stdin
      }
      res.set('Cache-Control','private, no-store').json(job)
    })
    api.delete('/:id', async (req, res) => {
      ensure(
        (
          await db.run(
            "UPDATE judge_jobs SET status='Cancelled',finished=? WHERE role=? AND actor=? AND id=? AND status='Queued' AND room IS NULL",
            Date.now(),
            role,
            res.locals.u.key,
            req.params.id,
          )
        ).changes,
        'Only pending practice jobs can be cancelled.',
      )
      res.json({ ok: true })
    })
  }
  return router
}
