import { type Competition, settings, version } from './online-judge'
import { pin as wasiPin, wasi } from './judge-gateway'
import { sprintAttempts } from '../shared/sprint'
import { battleSeats, maxBattleSeats, language, type Language } from '../shared/judge'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import type { Server, Namespace } from 'socket.io'
import { z } from 'zod'
import { verifiedLearner } from './learning-auth'
import { eligibleGroup, pinNumber } from './code-battle'
import { required, Problem, id, hash, token, type DB } from './db'
import { rounds, makeCard } from './sprint-tasks'
import type { Sprint, Card, Mode, Solve } from '../shared/sprint'

type Staff = (cookie?: string) => Promise<{ id: string } | undefined>
type Actor = { key: string; teacher: boolean }
type Room = {
  id: string
  pin: string
  title: string
  host_account: string | null
  lecturer_id: string | null
  group_id: string | null
  problem: string
  minutes: number
  starts: number | null
  ends: number | null
  cancelled: number | null
  created: number
}
type State = {
  mode: Mode
  capacity: number
  teams: Record<string, number>
  cards: Card[]
  attempts: Record<string, string[]>
  events: Solve[]
  chain: boolean
  freeze: number | null
  announcement: string
  watch?: string
  languages?: Language[]
  mystery?: boolean
  pin?: string
  pending?: number
}
type Seat = {
  account_id: string
  player_id: string
  name: string
  ready: number
}
const create = z.strictObject({
  judged: z
    .strictObject({
      languages: z.array(language).min(1).max(3),
      mystery: z.boolean(),
      tasks: z
        .array(
          z.strictObject({ version: z.string().length(64), points: z.number().int().min(50).max(2000) }),
        )
        .min(1)
        .max(10),
    })
    .optional(),
  title: z.string().trim().min(2).max(80),
  mode: z.enum(['duel', 'teams', 'solo']),
  capacity: z.number().int().min(2).max(maxBattleSeats),
  minutes: z.number().int().min(1).max(60),
  chain: z.boolean(),
  group: z.string().max(100),
  tasks: z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(rounds.length - 1),
    )
    .max(10),
  custom: z
    .strictObject({
      title: z.string().trim().min(2).max(80),
      text: z.string().trim().min(5).max(1500),
      input: z.string().trim().min(1).max(1200),
      answer: z
        .string()
        .trim()
        .regex(/^-?\d{1,12}(?:\s+-?\d{1,12}){2}$/),
      points: z.number().int().min(50).max(1000),
    })
    .optional(),
})
const command = z.strictObject({
  op: z.enum([
    'start',
    'ready',
    'submit',
    'finish',
    'cancel',
    'freeze',
    'unfreeze',
    'announce',
    'share',
    'revoke',
    'leave',
  ]),
  card: z.number().int().min(0).max(10).optional(),
  request: z.uuid().optional(),
  message: z.string().trim().max(160).optional(),
})
function ensure(value: unknown, reason = 'This action is unavailable.'): asserts value {
  if (!value) throw new Problem(409, reason)
}
function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value)
  if (!result.success) throw new Problem(400, 'Check the fields and try again.')
  return result.data
}
async function identity(db: DB, staff: Staff, teacher: boolean, cookie?: string) {
  const user = teacher ? await staff(cookie) : await verifiedLearner(db, cookie)
  if (!user) throw new Problem(401, 'Sign in first.')
  return { teacher, key: user.id }
}
function phase(r: Room, now = Date.now()) {
  if (r.cancelled || (!r.starts && now - r.created >= 1800000)) return 'cancelled'
  if (!r.starts) return 'lobby'
  return now < r.starts ? 'countdown' : now < r.ends! ? 'running' : 'finished'
}
const host = (r: Room, u: Actor) => u.key === (u.teacher ? r.lecturer_id : r.host_account)
const seats = (db: DB, key: string) =>
  db.all<Seat>(
    'SELECT p.account_id,p.player_id,p.ready,s.display_name AS name FROM code_battle_players p JOIN students s ON s.id=p.account_id WHERE p.battle_id=? ORDER BY p.joined,p.player_id',
    key,
  )
async function room(db: DB, key: string, u?: Actor) {
  const r = required(
    await db.one<Room>(
      "SELECT id,pin,title,host_account,lecturer_id,group_id,minutes,starts,ends,cancelled,created,problem FROM code_battles WHERE id=? AND profile='output-v1'",
      key,
    ),
  )
  const players = await seats(db, key)
  const me = u && !u.teacher ? players.find((p) => p.account_id === u.key) : undefined
  if (u) {
    if (!host(r, u) && !me) throw new Problem(403, 'Private competition.')
    if (r.group_id) await eligibleGroup(db, r.lecturer_id!, r.group_id, me?.account_id)
  }
  return { r, players, me, state: JSON.parse(r.problem) as State }
}
type Data = Awaited<ReturnType<typeof room>>
const teamOf = (s: State, key: string) => (s.teams[key] ? 'team' + s.teams[key] : key)
const update = (db: DB, r: Room, s: State) =>
  db.run("UPDATE code_battles SET problem=? WHERE id=? AND profile='output-v1'", JSON.stringify(s), r.id)
const digest = (key: string, card: number, text: string) =>
  hash(key + ':' + card + ':' + text.trim().split(/\s+/).map(Number).join(' '))
async function enter(db: DB, key: string, u: Actor, team: number) {
  ensure(!u.teacher)
  const { r, state: s, players } = await room(db, key)
  if (r.group_id) await eligibleGroup(db, r.lecturer_id!, r.group_id, u.key)
  if (players.some((p) => p.account_id === u.key)) return
  ensure(phase(r) === 'lobby' && players.length < s.capacity, 'Lobby full or closed.')
  if (s.mode === 'teams')
    ensure(
      team && players.filter((p) => s.teams[p.player_id] === team).length < s.capacity / 2,
      'Choose the other team.',
    )
  const pid = id()
  await db.run(
    'INSERT INTO code_battle_players (battle_id,account_id,player_id,joined) VALUES (?,?,?,?)',
    key,
    u.key,
    pid,
    Date.now(),
  )
  s.teams[pid] = s.mode === 'teams' ? team : 0
  await update(db, r, s)
}
async function open(db: DB, u: Actor, x: z.infer<typeof create>) {
  ensure(u.teacher ? x.group : !x.group && !x.custom)
  if (u.teacher) await eligibleGroup(db, u.key, x.group)
  const count = x.judged?.tasks.length ?? x.tasks.length + Number(!!x.custom)
  ensure(
    count > 0 &&
      new Set(x.tasks).size === x.tasks.length &&
      (x.mode !== 'duel' || (x.capacity === 2 && count === 1)) &&
      (x.judged || x.capacity <= 6) &&
      (x.mode !== 'teams' || (x.capacity >= 4 && x.capacity % 2 === 0)),
    'Check challenge count or team size.',
  )
  const recent = await db.one<{ n: number }>(
    'SELECT count(*) AS n FROM code_battles WHERE ' +
      (u.teacher ? 'lecturer_id' : 'host_account') +
      '=? AND created>=?',
    u.key,
    Date.now() - 3600000,
  )
  ensure((recent?.n || 0) < 10, 'Hourly room limit reached.')
  const key = id(),
    now = Date.now(),
    pin = await pinNumber(db, now)
  const items = x.tasks.map(makeCard)
  if (x.custom) {
    const { answer, title, text, input, points } = x.custom
    const lines = input.split(/\r?\n/)
    ensure(
      lines.length === 3 &&
        lines.every((line) => {
          const tokens = line.trim().split(/\s+/)
          return (
            tokens.length >= 2 &&
            Number(tokens[0]) === tokens.length - 1 &&
            tokens.every((n) => /^-?\d{1,12}$/.test(n))
          )
        }),
      'Enter three input lines. Begin each with the number of values on that line.',
    )
    items.push({
      card: { title, hy: title, text, am: text, input, points },
      answer,
    })
  }
  const judgedCards: Card[] = []
  if (x.judged) {
    const cfg = await settings(db)
    ensure(
      !x.custom &&
        !x.tasks.length &&
        wasi.healthy &&
        cfg.enabled &&
        x.capacity <= battleSeats(cfg) &&
        new Set(x.judged.tasks.map((t) => t.version)).size === count,
      'Judge unavailable, duplicate challenge or seat limit exceeded.',
    )
    for (const task of x.judged.tasks) {
      required(
        await db.one(
          "SELECT 1 FROM judge_library WHERE version=? AND published=1 AND (owner='library' OR owner=?)",
          task.version,
          u.teacher ? u.key : 'library',
        ),
      )
      const p = await version(db, task.version)
      ensure(p.examples.length + p.hidden.length <= cfg.maxTests, 'Test budget exceeded.')
      judgedCards.push({
        ...task,
        title: p.title,
        hy: p.hy,
        text: p.description,
        am: p.armenian,
        input: p.input + ' · ' + p.constraints,
        examples: p.examples,
        topic: p.topic,
        difficulty: p.difficulty,
      })
    }
  }
  const state: State = {
    mode: x.mode,
    capacity: x.capacity,
    teams: {},
    cards: x.judged ? judgedCards : items.map((v) => v.card),
    languages: x.judged?.languages,
    mystery: x.judged?.mystery,
    pin: x.judged ? wasiPin : undefined,
    attempts: {},
    events: [],
    chain: x.chain,
    freeze: null,
    announcement: '',
  }
  await db.run(
    "INSERT INTO code_battles(id,host_account,lecturer_id,group_id,pin,title,problem,private_tests,profile,languages,minutes,created) VALUES (?,?,?,?,?,?,?,?,'output-v1','[]',?,?)",
    key,
    u.teacher ? null : u.key,
    u.teacher ? u.key : null,
    x.group || null,
    pin,
    x.title,
    JSON.stringify(state),
    JSON.stringify(items.map((v, i) => digest(key, i, v.answer))),
    x.minutes,
    now,
  )
  if (!u.teacher) await enter(db, key, u, 1)
  return key
}
function present({ r, state: s, players, me }: Data, u?: Actor): Sprint {
  const now = Date.now(),
    stage = phase(r, now) === 'finished' && s.pending ? 'judging' : phase(r, now),
    owner = !!u && host(r, u),
    mine = me?.player_id,
    side = mine && teamOf(s, mine)
  const frozen = s.freeze !== null && ['running', 'judging'].includes(stage)
  const events = frozen && !u?.teacher ? s.events.slice(0, s.freeze!) : s.events
  const members = players.map((p, i) => ({
    key: p.player_id,
    team: s.teams[p.player_id],
    ready: !!p.ready,
    name: u ? p.name : 'Player ' + (i + 1),
  }))
  const scores: Sprint['scores'] = []
  for (const p of members) {
    const key = teamOf(s, p.key)
    if (scores.some((row) => row.key === key)) continue
    const solved = events.filter((e) => e.side === key)
    scores.push({
      key,
      name: p.team ? (p.team === 1 ? 'Mint' : 'Lavender') : p.name,
      points: solved.reduce((v, e) => v + e.points, 0),
      count: solved.length,
      last: Math.max(0, ...solved.map((e) => e.at)),
      rank: 0,
    })
  }
  const compare = (a: (typeof scores)[number], b: (typeof scores)[number]) =>
    b.points - a.points || b.count - a.count || a.last - b.last
  scores
    .sort(compare)
    .forEach(
      (row, i) => (row.rank = i && compare(row, scores[i - 1]) === 0 ? scores[i - 1].rank : i + 1),
    )
  const solved = (i: number) => s.events.some((e) => e.card === i && e.side === side)
  const cards = s.cards.map((c, i) => {
    const locked = stage !== 'finished' && (stage !== 'running' || (s.chain && i > 0 && !solved(i - 1)))
    return {
      title: s.mystery && locked && !u?.teacher ? 'Mystery' : c.title,
      hy: s.mystery && locked && !u?.teacher ? 'Գաղտնի' : c.hy,
      points: c.points,
      locked,
      open: u && (u.teacher || !locked) ? c : undefined,
      solved: solved(i),
      attempts: side ? s.attempts[side + ':' + i]?.length || 0 : 0,
      count: events.filter((e) => e.card === i).length,
    }
  })
  return {
    id: r.id,
    title: r.title,
    host: owner,
    pin: owner ? r.pin : undefined,
    mode: s.mode,
    capacity: s.capacity,
    minutes: r.minutes,
    phase: stage,
    languages: s.languages,
    pending: frozen && !u?.teacher ? undefined : s.pending,
    now,
    start: r.starts,
    end: r.ends,
    frozen,
    mine,
    side,
    members,
    cards,
    scores,
    events,
    announcement: s.announcement,
    chain: s.chain,
  }
}
async function act(db: DB, data: Data, u: Actor, x: z.infer<typeof command>) {
  const { r, players, me, state: s } = data,
    now = Date.now(),
    stage = phase(r, now)
  let watch: string | undefined, correct: boolean | undefined
  if (x.op === 'ready' || x.op === 'leave') {
    ensure(me && stage === 'lobby')
    if (x.op === 'leave') {
      ensure(!host(r, u))
      delete s.teams[me.player_id]
      await db.run('DELETE FROM code_battle_players WHERE battle_id=? AND account_id=?', r.id, u.key)
    } else
      await db.run(
        'UPDATE code_battle_players SET ready=? WHERE battle_id=? AND account_id=?',
        me.ready ? 0 : 1,
        r.id,
        u.key,
      )
  } else if (x.op === 'submit') {
    ensure(!s.languages, 'Use Submit Solution for this room.')
    const i = x.card
    ensure(
      me &&
        stage === 'running' &&
        i !== undefined &&
        s.cards[i] &&
        x.request &&
        x.message &&
        /^-?\d{1,12}(?:\s+-?\d{1,12}){2}$/.test(x.message),
      'Enter three integer outputs before time runs out.',
    )
    const side = teamOf(s, me.player_id)
    const solved = (index: number) => s.events.some((e) => e.side === side && e.card === index)
    ensure(!s.chain || !i || solved(i - 1), 'Solve the previous challenge first.')
    const attempts = (s.attempts[side + ':' + i] ??= [])
    if (solved(i)) return { correct: true }
    if (attempts.includes(x.request)) return { correct: false }
    ensure(attempts.length < 5, 'No attempts left.')
    attempts.push(x.request)
    const hidden = required(
      await db.one<{ private_tests: string }>('SELECT private_tests FROM code_battles WHERE id=?', r.id),
    )
    correct = digest(r.id, i, x.message) === JSON.parse(hidden.private_tests)[i]
    if (correct) {
      s.events.push({
        side,
        by: me.player_id,
        card: i,
        points: s.cards[i].points,
        first: !s.events.some((e) => e.card === i),
        at: now - r.starts!,
      })
      const winners = new Set(players.map((p) => teamOf(s, p.player_id)))
      if (s.mode === 'duel' || s.events.length === winners.size * s.cards.length)
        await db.run('UPDATE code_battles SET ends=? WHERE id=?', Math.max(r.starts! + 1, now), r.id)
    }
  } else {
    ensure(host(r, u))
    if (x.op === 'start') {
      if (s.languages) {
        const cfg = await settings(db)
        ensure(
          wasi.healthy && cfg.enabled && s.pin === wasiPin && s.capacity <= battleSeats(cfg),
          'Judge unavailable or seat limit exceeded.',
        )
      }
      ensure(
        stage === 'lobby' &&
          players.length >= (s.mode === 'solo' ? 2 : s.capacity) &&
          players.every((p) => p.ready),
        'Wait for all participants to be ready.',
      )
      if (r.group_id)
        await eligibleGroup(db, r.lecturer_id!, r.group_id, { battle: r.id })
      const starts = Date.now() + 5000
      await db.run(
        'UPDATE code_battles SET starts=?,ends=? WHERE id=?',
        starts,
        starts + r.minutes * 60000,
        r.id,
      )
    } else if (x.op === 'share') {
      watch = token()
      s.watch = hash(watch)
    } else if (x.op === 'revoke') delete s.watch
    else if (x.op === 'announce') {
      ensure(x.message && u.teacher)
      s.announcement = x.message
    } else if (x.op === 'freeze' || x.op === 'unfreeze') {
      ensure(stage === 'running' && u.teacher)
      s.freeze = x.op === 'freeze' ? s.events.length : null
    } else if (x.op === 'finish') {
      ensure(stage === 'running' && u.teacher)
      await db.run('UPDATE code_battles SET ends=? WHERE id=?', Math.max(now, r.starts! + 1), r.id)
    } else if (x.op === 'cancel') {
      ensure(stage === 'lobby' || (u.teacher && ['running', 'countdown'].includes(stage)))
      await db.run('UPDATE code_battles SET cancelled=? WHERE id=?', now, r.id)
    } else ensure(false)
  }
  await update(db, r, s)
  return { watch, correct }
}
let channel: Namespace | undefined
// One trailing invalidation per room, even during a full class join/submit burst.
const scheduled = new Set<string>()
function notifyRoom(key: string) {
  if (!channel || scheduled.has(key)) return
  scheduled.add(key)
  setTimeout(() => {
    scheduled.delete(key)
    channel?.to(key).emit('refresh')
  }, 1200).unref()
}
export function sprintEvents(io: Server, db: DB, staff: Staff) {
  channel = io.of('/sprints')
  channel.use(async (s, next) => {
    try {
      const { key, role } = parse(
        z.object({ key: z.uuid(), role: z.enum(['lecturer', 'student']) }),
        s.handshake.auth,
      )
      await room(db, key, await identity(db, staff, role === 'lecturer', s.request.headers.cookie))
      s.data.key = key
      next()
    } catch {
      next(new Error('Unavailable'))
    }
  })
  channel.on('connection', (s) => {
    void s.join(s.data.key)
  })
}
export function sprintRouter(db: DB, staff: Staff) {
  const router = Router()
  router.post('/watch/:id', rateLimit({ limit: 100, windowMs: 60000 }), async (req, res) => {
    const data = await room(db, parse(z.uuid(), req.params.id))
    if (!data.state.watch || data.state.watch !== hash(parse(z.string().length(43), req.body.token)))
      throw new Problem(403, 'Private scoreboard.')
    res.json(present(data))
  })
  for (const role of ['student', 'lecturer']) {
    const api = Router(),
      teacher = role === 'lecturer'
    router.use('/' + role, api)
    api.use(async (req, res, next) => {
      res.locals.user = await identity(db, staff, teacher, req.headers.cookie)
      next()
    })
    const limit = (n: number) =>
      rateLimit({
        windowMs: 60000,
        limit: n,
        keyGenerator: (_, res) => role + ':' + res.locals.user.key,
        legacyHeaders: false,
        standardHeaders: 'draft-8',
      })
    api.use(limit(140))
    api.get('/', async (_, res) => {
      const u: Actor = res.locals.user
      const groups = teacher
        ? await db.all(
            'SELECT g.id,g.name FROM groups g JOIN courses c ON g.course_id=c.id WHERE c.owner=? AND g.archived=0 AND c.archived=0 ORDER BY g.name',
            u.key,
          )
        : []
      const history = await db.all<Room>(
        "SELECT id,title,created,starts,ends,cancelled FROM code_battles WHERE profile='output-v1' AND " +
          (teacher
            ? 'lecturer_id=?'
            : 'id IN (SELECT battle_id FROM code_battle_players WHERE account_id=?)') +
          ' ORDER BY created DESC LIMIT 35',
        u.key,
      )
      res.json({
        rounds,
        groups,
        history: history.map((r) => ({
          id: r.id,
          title: r.title,
          created: r.created,
          phase: phase(r),
        })),
      })
    })
    api.post('/:id/rematch', limit(5), async (req, res) => {
      const u: Actor = res.locals.user
      const result = await db.transaction(async () => {
        const { r, state: s } = await room(db, parse(z.uuid(), req.params.id), u)
        ensure(
          host(r, u) && phase(r) === 'finished' && s.languages && !s.pending,
          'Only the host can replay a finished match.',
        )
        const tasks = s.cards.map((c) => ({ version: c.version!, points: c.points }))
        return open(db, u, {
          title: r.title,
          minutes: r.minutes,
          mode: s.mode,
          capacity: s.capacity,
          group: r.group_id || '',
          chain: s.chain,
          tasks: [],
          judged: { languages: s.languages, tasks, mystery: !!s.mystery },
        })
      })
      res.json({ id: result })
    })
    api.post('/create', limit(6), async (req, res) => {
      const x = parse(create, req.body)
      res.json({ id: await db.transaction(() => open(db, res.locals.user, x)) })
    })
    if (!teacher)
      api.post('/join', limit(12), async (req, res) => {
        const x = parse(
          z.strictObject({
            pin: z.string().regex(/^\d{6}$/),
            team: z.number().int().min(1).max(2),
          }),
          req.body,
        )
        const key = await db.transaction(async () => {
          const match = required(
            await db.one<{ id: string }>(
              "SELECT id FROM code_battles WHERE pin=? AND profile='output-v1' AND created>? AND cancelled IS NULL ORDER BY created DESC LIMIT 1",
              x.pin,
              Date.now() - 1800000,
            ),
          )
          await enter(db, match.id, res.locals.user, x.team)
          return match.id
        })
        notifyRoom(key)
        res.json({ id: key })
      })
    api.get('/:id', async (req, res) => {
      const u: Actor = res.locals.user
      const data = await room(db, parse(z.uuid(), req.params.id), u)
      const out = present(data, u)
      if (teacher && out.languages)
        out.reports = await db.all(
          "SELECT s.display_name AS name,j.language,j.card,j.status,j.received FROM judge_jobs j JOIN students s ON s.id=j.actor WHERE j.room=? AND j.kind='submit' ORDER BY ordinal DESC LIMIT 300",
          out.id,
        )
      res.json(out)
    })
    api.post('/:id', limit(35), async (req, res) => {
      const key = parse(z.uuid(), req.params.id),
        x = parse(command, req.body),
        u: Actor = res.locals.user
      const result = await db.transaction(async () => act(db, await room(db, key, u), u, x))
      if (x.op !== 'submit' || result.correct) notifyRoom(key)
      res.json(result)
    })
  }
  return router
}

// Only the queue's trusted completion path can append solves for source-code competitions.
export const sprintCompetition: Competition = {
  async seat(db, u, x, now) {
    const { r, state: s, me } = await room(db, x.room!, u)
    const i = x.card
    ensure(
      me &&
        s.languages?.includes(x.language) &&
        s.pin === wasiPin &&
        phase(r, now) === 'running' &&
        i !== undefined &&
        x.version &&
        s.cards[i]?.version === x.version,
      'Submission unavailable.',
    )
    const side = teamOf(s, me.player_id),
      done = (k: number) => s.events.some((e) => e.side === side && e.card === k)
    ensure(!s.chain || !i || done(i - 1), 'Solve previous problem first.')
    if (x.kind === 'submit') {
      ensure(!done(i), 'Already solved.')
      const used = required(
        await db.one<{ n: number }>(
          "SELECT count(*) AS n FROM judge_jobs WHERE room=? AND side=? AND card=? AND kind='submit' AND status NOT IN ('Cancelled','Service Unavailable','Expired','Internal Judge Error')",
          r.id,
          side,
          i,
        ),
      )
      ensure(used.n < sprintAttempts(s.mode, s.capacity), 'Attempt limit reached.')
      s.pending = (s.pending || 0) + 1
      await update(db, r, s)
    }
    return side
  },
  async finish(db, j, result) {
    const { r, state: s, players } = await room(db, j.room!)
    if (j.kind === 'run') return result
    s.pending = Math.max(0, (s.pending || 1) - 1)
    const p = players.find((m) => m.account_id === j.actor)
    const solved = s.events.some((e) => e.side === j.side && e.card === j.card)
    if (
      !p ||
      !r.starts ||
      !r.ends ||
      r.cancelled ||
      j.received < r.starts ||
      j.received > r.ends ||
      j.provider !== s.pin ||
      s.cards[j.card]?.version !== j.version ||
      teamOf(s, p.player_id) !== j.side ||
      solved ||
      (s.mode === 'duel' && s.events.length)
    )
      result = 'Cancelled'
    else if (['Service Unavailable', 'Expired', 'Internal Judge Error'].includes(result)) {
      s.announcement = 'Judge unavailable. Competition cancelled without a winner.'
      await db.run('UPDATE code_battles SET cancelled=? WHERE id=?', Date.now(), r.id)
    } else {
      const attempts = (s.attempts[j.side + ':' + j.card] ??= [])
      attempts.push(j.id)
      if (result === 'Accepted') {
        s.events.push({
          side: j.side,
          by: p.player_id,
          card: j.card,
          first: !s.events.some((e) => e.card === j.card),
          at: j.received - r.starts,
          points: s.cards[j.card].points,
        })
        if (
          s.mode === 'duel' ||
          s.events.length === new Set(players.map((m) => teamOf(s, m.player_id))).size * s.cards.length
        )
          await db.run(
            'UPDATE code_battles SET ends=? WHERE id=?',
            Math.max(r.starts + 1, Math.min(r.ends, Date.now())),
            r.id,
          )
      }
    }
    await update(db, r, s)
    return result
  },
  signal(key) {
    notifyRoom(key)
  },
}
