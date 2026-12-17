import {supervise} from './judge-process'
import {progressEvents} from './problem-progress'
import {runQueue} from './online-judge'
import {sprintEvents,sprintCompetition} from './sprint'
import { startLearningRetention } from './learning-control'
import { startJudgeWorker } from './learning-code'
import express from 'express'
import helmet from 'helmet'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { Server } from 'socket.io'
import { z } from 'zod'
import { hash, openDatabase, Problem } from './db'
import { startAccountMailWorker } from './account-mail-queue'
import { checkGmailStartup, observeEmailDelivery } from './account-email'
import { controlAudit } from './control-auth'
import { answerInput, type AnswerReceipt } from '../shared/answer-policy'
import { GameEngine } from './game'
import { Practice } from './practice'
import { GuestPractice } from './guest-practice'
import { requireStudentSession, studentSession, studentToken } from './student-auth'
import { verifiedLiveStudent } from './student-live'
import { body, buildApi, media, playerToken, signedIn } from './http'
import { clientIntegrityKinds, integrityV2Kinds, type IntegrityAck } from '../shared/integrity'
import { integrityRecorder, type MonitorPulse } from './integrity'
import { integrityDelivery, pruneIntegrity } from './integrity-delivery'
import { setupLoadMetrics } from './load-metrics'
import { allowedRoomRequest } from './socket-security'
import { gameIdSchema } from '../shared/model'

if (!process.env.PUBLIC_ORIGIN && process.env.RENDER_EXTERNAL_URL) process.env.PUBLIC_ORIGIN = process.env.RENDER_EXTERNAL_URL
const production = process.env.NODE_ENV === 'production'
const webPort = Number(process.env.WEB_PORT || 5173)
const serverPort = Number(process.env.PORT || 3001)
if (
  production &&
  (!process.env.PUBLIC_ORIGIN || new URL(process.env.PUBLIC_ORIGIN).protocol !== 'https:')
)
  throw new Error('Set PUBLIC_ORIGIN to your HTTPS origin.')
const network = Object.values(networkInterfaces())
  .flat()
  .filter((a) => a?.family === 'IPv4' && !a.internal)
const primary = network.find((a) => a?.address.startsWith('192.168.')) ?? network[0]
const lan = primary ? `http://${primary.address}:${webPort}` : undefined
const allowedJoin = process.env.JOIN_ORIGIN || (production ? process.env.PUBLIC_ORIGIN : lan)
if (allowedJoin && !['http:', 'https:'].includes(new URL(allowedJoin).protocol))
  throw new Error('JOIN_ORIGIN must use HTTP or HTTPS.')

const loadMetrics = setupLoadMetrics()
const staging = process.env.BYTERIVAL_ISOLATED_STAGING === '1'
if (staging && (!production || !loadMetrics || process.env.DATABASE_VERIFY_SCHEMA !== '1'))
  throw new Error('Remote staging must be private and verify its prepared schema.')
const db = await openDatabase(undefined, loadMetrics, process.env.DATABASE_VERIFY_SCHEMA === '1' ? 'verify' : true)
const editableAnswers = !(process.env.NODE_ENV === 'test' && process.env.QA_LEGACY_ANSWERS === '1')
const games = new GameEngine(db, Date.now, 3_000, editableAnswers)
const practice = new Practice(db, Date.now, allowedJoin, editableAnswers)
const guests = new GuestPractice(db, Date.now, undefined, editableAnswers)
const observe = integrityRecorder(db)
const deliverIntegrity = integrityDelivery(db)
void pruneIntegrity(db).catch(() => console.error(JSON.stringify({ event: 'integrity_retention_error' })))
const app = express()
app.disable('x-powered-by')
app.use((_req, res, next) => {
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), fullscreen=(self)')
  next()
})
if (loadMetrics) {
  if (staging) app.get('/api/health', async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    try { await db.one('SELECT 1 AS ok'); res.json({ ok: true }) }
    catch { res.status(503).json({ ok: false }) }
  })
  app.use((req, res, next) => {
    if (loadMetrics.allowed(req.headers['x-quiz-load-key'])) next()
    else res.sendStatus(404)
  })
  app.get('/api/load-test/metrics', (_req, res) => res.json(loadMetrics.snapshot()))
  app.post('/api/load-test/reset', (_req, res) => { loadMetrics.reset(); res.sendStatus(204) })
}
if (production) app.set('trust proxy', process.env.RENDER === 'true' ? 1 : 'loopback')
app.use(
  helmet({
    contentSecurityPolicy: production
      ? {
          directives: {
            'img-src': ["'self'", 'data:'],
            'frame-ancestors': ["'none'"],
            'connect-src': [
              "'self'",
              process.env.PUBLIC_ORIGIN!,
              process.env.PUBLIC_ORIGIN!.replace(/^https:/, 'wss:'),
            ],
          },
        }
      : false,
    strictTransportSecurity: production ? undefined : false,
    frameguard: { action: 'deny' },
  }),
)
const server = createServer(app)
const io = new Server(server, {
  serveClient: false,
  maxHttpBufferSize: 8192,
  connectTimeout: 8000,
  allowRequest: (req, callback) => {
    callback(null, (!loadMetrics || loadMetrics.allowed(req.headers['x-quiz-load-key'])) && allowedRoomRequest(req))
  },
})
sprintEvents(io,db,cookie=>signedIn(db,cookie))
progressEvents(io,db,cookie=>signedIn(db,cookie))
const errorMessage = (error: unknown) =>
  error instanceof Problem ? error.message : 'The room is temporarily unavailable.'
const roomOwner = async (cookie: string | undefined, game: NonNullable<Awaited<ReturnType<GameEngine['game']>>>) => {
  if (game.student_host) {
    const student = await studentSession(db, studentToken(cookie))
    return student?.id === game.student_host && await verifiedLiveStudent(db, student.id) ? student.id : undefined
  }
  const lecturer = await signedIn(db,cookie)
  return lecturer?.id === game.owner ? lecturer.id : undefined
}
const identity = async (cookie: string | undefined, room: string, role: 'host' | 'student', integrityView: boolean) => {
  if (role === 'host') {
    const game = await games.game(room)
    if (!game || integrityView && game.student_host) return
    const id = await roomOwner(cookie,game)
    return id ? { id, role } : undefined
  }
  const raw = playerToken(guests, cookie, room)
  const player = raw && await games.socketPlayer(room, raw)
  return player ? { id: player, role } : undefined
}

const connections = new Map<string, Set<string>>()
const integrityBudget = new Map<string, { start: number; count: number }>()
const pulses = new Map<string, Map<string, MonitorPulse>>()
const pendingIntegrity = new Set<string>()
const monitorPhases = new Map<string, string>()
function notifyIntegrity(room: string) {
  if (pendingIntegrity.has(room) || !connections.get(room)?.size) return
  pendingIntegrity.add(room)
  setTimeout(() => {
    pendingIntegrity.delete(room)
    for (const id of connections.get(room) ?? []) {
      const socket = io.sockets.sockets.get(id)
      if (socket?.data.role === 'host' && socket.data.integrityView) socket.emit('room:integrity:changed')
    }
  }, 150).unref()
}
function primaryStudent(room: string, player: string) {
  for (const id of connections.get(room) ?? []) {
    const socket = io.sockets.sockets.get(id)
    if (socket?.data.role === 'student' && socket.data.player === player) return id
  }
}
const observationId = z.string().regex(/^[a-f0-9-]{24,36}$/)
const observationBatch = z.strictObject({
  stream: observationId,
  events: z.array(z.strictObject({
    kind: z.enum(integrityV2Kinds), id: observationId, question: z.number().int().min(-1).max(1000),
    sequence: z.number().int().min(1).max(100_000), delayed: z.boolean().optional(), blocked: z.boolean().optional(),
  })).min(1).max(8),
})
const heartbeat = z.strictObject({ pending: z.boolean(), available: z.boolean() })
function onlinePlayers(room: string) {
  const players = new Set<string>()
  for (const id of connections.get(room) ?? []) {
    const socket = io.sockets.sockets.get(id)
    if (socket?.data.role === 'student') players.add(socket.data.player)
  }
  return players
}
const pendingBroadcasts = new Set<string>()
const broadcastIntervalMs = 35
function broadcast(room: string) {
  // Coalesce queued events and read one consistent snapshot for the whole room.
  if (pendingBroadcasts.has(room) || !connections.get(room)?.size) return
  pendingBroadcasts.add(room)
  setTimeout(() => {
    void db.enqueue(async () => {
      pendingBroadcasts.delete(room)
      if (!connections.get(room)?.size) return
      const game = (await games.game(room))
      if (!game) return
      if (game.monitoring !== 'off' && monitorPhases.get(room) !== game.phase) {
        monitorPhases.set(room, game.phase)
        notifyIntegrity(room)
      }
      const snapshot = await games.snapshot(game)
      const playersByToken = new Map(snapshot.players.filter((player) => player.login_allowed).map((player) => [player.token_hash, player.id]))
      const hostLogins = new Map<string | undefined, string | undefined>()
      const active = []
      for (const id of [...(connections.get(room) ?? [])]) {
        const socket = io.sockets.sockets.get(id)
        if (!socket) continue
        const cookie = socket.handshake.headers.cookie
        const raw = playerToken(guests, cookie, room)
        const player = raw ? playersByToken.get(hash(raw)) : undefined
        if (socket.data.role === 'host' && !hostLogins.has(cookie))
          hostLogins.set(cookie, await roomOwner(cookie, game))
        const hostId=hostLogins.get(cookie)
        const viewer = socket.data.role === 'host'
          ? hostId ? { id: hostId, role: 'host' as const } : undefined
          : player ? { id: player, role: 'student' as const } : undefined
        if (!viewer) {
          socket.emit('room:error', 'Your room connection ended. Join again to continue.')
          socket.disconnect(true)
          continue
        }
        socket.data.monitoring = game.monitoring
        socket.data.integrityPolicy = game.integrity_policy
        active.push({ socket, viewer })
      }
      const connected = new Set(
        active.filter((item) => item.viewer.role === 'student').map((item) => item.viewer.id),
      )
      if (!active.length) return
      const view = games.roomViews(game, connected, snapshot)
      loadMetrics?.recordPackets(active.length)
      for (const { socket, viewer } of active) {
        const origin = socket.handshake.headers.origin
        const originHost = origin ? new URL(origin).hostname : socket.handshake.headers.host?.split(':')[0]
        const joinOrigin =
          !production &&
          originHost &&
          !['localhost', '127.0.0.1', '[::1]'].includes(originHost) &&
          !process.env.JOIN_ORIGIN
            ? undefined
            : allowedJoin
        if (!socket.data.integrityView) socket.emit('room:state', view(viewer, joinOrigin))
      }
    }).catch(() => console.error(JSON.stringify({ event: 'broadcast_error' })))
  }, broadcastIntervalMs).unref()
}

const authSchema = z.strictObject({ room: gameIdSchema, role: z.enum(['host', 'student']), integrityView: z.boolean().optional() })
  .refine((auth) => !auth.integrityView || auth.role === 'host')
io.use(async (socket, next) => {
  try {
    const auth = body(authSchema, socket.handshake.auth)
    const viewer = await identity(socket.handshake.headers.cookie, auth.room, auth.role, auth.integrityView === true)
    if (!viewer)
      throw new Problem(403, 'This room connection is unauthorized.')
    socket.data.room = auth.room
    socket.data.role = auth.role
    socket.data.player = viewer.id
    socket.data.integrityView = auth.integrityView === true
    next()
  } catch (error) {
    next(new Error(errorMessage(error)))
  }
})
io.on('connection', (socket) => {
  const room: string = socket.data.room
  const rawPlayerToken = socket.data.role === 'student' ? playerToken(guests, socket.handshake.headers.cookie, room) : undefined
  if (rawPlayerToken && !onlinePlayers(room).has(socket.data.player))
    void observe(room, rawPlayerToken, 'connected').then((recorded) => { if (recorded) notifyIntegrity(room) }, () => {})
  if (!connections.has(room)) connections.set(room, new Set())
  connections.get(room)!.add(socket.id)
  broadcast(room)
  let attempts = 0
  let attemptReset = Date.now()
  socket.on('room:answer', async (input: unknown, respond: unknown) => {
    const ack =
      typeof respond === 'function'
        ? (respond as (result: { ok: boolean; error?: string; receipt?: AnswerReceipt }) => void)
        : () => {}
    try {
      const raw = playerToken(guests, socket.handshake.headers.cookie, room)
      if (socket.data.role !== 'student' || !raw)
        throw new Problem(403, 'Only a verified player can answer.')
      if (Date.now() - attemptReset > 10_000) {
        attempts = 0
        attemptReset = Date.now()
      }
      const answer = body(answerInput, input)
      if (++attempts > (answer.revision === undefined ? 25 : 240)) throw new Problem(429, 'Too many requests. Wait a moment.')
      const result = await games.answer(room, raw, answer.question, answer.selected, answer.retry, answer)
      if (!result) ack({ ok: true })
      else ack({ ok: true, receipt: result.receipt })
      if (!result || result.readinessChanged) broadcast(room)
    } catch (error) {
      ack({ ok: false, error: errorMessage(error) })
    }
  })
  let signalBudget = { start: 0, count: 0 }
  function reserveSignals(count: number) {
    const now = Date.now()
    let budget = integrityBudget.get(room)
    if (!budget || now - budget.start >= 10_000) { budget = { start: now, count: 0 }; integrityBudget.set(room, budget) }
    if (now - signalBudget.start >= 10_000) signalBudget = { start: now, count: 0 }
    if (budget.count + count > 2_400 || signalBudget.count + count > 48) return false
    budget.count += count
    signalBudget.count += count
    return true
  }
  socket.on('room:integrity', (payload: unknown, respond: unknown) => {
    const ack = typeof respond === 'function' ? respond as (value: boolean) => void : () => {}
    const raw = socket.data.role === 'student' ? playerToken(guests, socket.handshake.headers.cookie, room) : undefined
    if (!raw) return ack(false)
    const event = z.strictObject({ kind: z.enum(clientIntegrityKinds), id: observationId,
      question: z.number().int().min(-1).max(10_000).optional(), delayed: z.boolean().optional() }).safeParse(payload)
    if (!event.success) return ack(false)
    if (!reserveSignals(1)) return ack(false)
    const { kind, id, question, delayed } = event.data
    void observe(room, raw, kind, id, question, delayed).then((recorded) => {
      ack(recorded)
      if (recorded) notifyIntegrity(room)
    }, () => ack(false))
  })
  socket.on('room:integrity:batch', (payload: unknown, respond: unknown) => {
    if (typeof respond !== 'function') return
    const ack = respond as (result: IntegrityAck[]) => void
    const received = Date.now()
    const parsed = observationBatch.safeParse(payload)
    if (!parsed.success || socket.data.role !== 'student') { ack(['rejected']); return }
    const { stream, events } = parsed.data
    const repeat = (outcome: IntegrityAck) => events.map(() => outcome)
    const raw = playerToken(guests, socket.handshake.headers.cookie, room)
    if (!raw || socket.data.integrityPolicy !== 2 || socket.data.monitoring === 'off') { ack(repeat('rejected')); return }
    if (primaryStudent(room, socket.data.player) !== socket.id) { ack(repeat('standby')); return }
    if (!reserveSignals(events.length)) { ack(repeat('retry')); return }
    void deliverIntegrity(room, raw, stream, events, received).then((results) => {
      ack(results)
      if (results.includes('recorded')) notifyIntegrity(room)
    }, () => ack(repeat('retry')))
  })
  let lastPulse = 0
  socket.on('room:integrity:health', (payload: unknown) => {
    const now = Date.now()
    if (now - lastPulse < 1_000 || socket.data.role !== 'student' || socket.data.integrityPolicy !== 2 ||
        socket.data.monitoring === 'off' || primaryStudent(room, socket.data.player) !== socket.id) return
    const pulse = heartbeat.safeParse(payload)
    if (!pulse.success) return
    lastPulse = now
    const people = pulses.get(room) ?? new Map<string, MonitorPulse>()
    const previous = people.get(socket.data.player)
    people.set(socket.data.player, { at: now, ...pulse.data })
    pulses.set(room, people)
    if (!previous || previous.pending !== pulse.data.pending || previous.available !== pulse.data.available) notifyIntegrity(room)
  })
  socket.on('disconnect', () => {
    const sockets = connections.get(room)
    sockets?.delete(socket.id)
    if (rawPlayerToken && !onlinePlayers(room).has(socket.data.player)) {
      pulses.get(room)?.delete(socket.data.player)
      const record = () => observe(room, rawPlayerToken, 'disconnected')
      // A broadcast can disconnect a revoked player while it owns the database lane.
      // The detached write needs its own place in the queue.
      void (db.inLane() ? db.enqueue(record) : record()).then((recorded) => { if (recorded) notifyIntegrity(room) }, () => {})
    }
    if (!sockets?.size) { connections.delete(room); integrityBudget.delete(room); pulses.delete(room); monitorPhases.delete(room) }
    else queueMicrotask(() => broadcast(room))
  })
})

app.use('/leaderboard/share', (_req, res, next) => {
  res.set({ 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer' })
  next()
})
const practiceSockets = io.of('/practice')
const signalPractice = (room: string) => practiceSockets.to(room).emit('changed')
practiceSockets.use(async (socket, next) => {
  try {
    const room = body(gameIdSchema, socket.handshake.auth.room)
    const user = await requireStudentSession(db, studentToken(socket.handshake.headers.cookie))
    await practice.authorize(user, room)
    socket.data.room = room
    next()
  } catch {
    next(new Error('Practice room unavailable.'))
  }
})
practiceSockets.on('connection', (socket) => {
  const room = socket.data.room as string
  void socket.join(room)
  let pending = false
  let budget = 30
  let lastAnswer = Date.now()
  socket.on('answer', async (payload: unknown, ack: unknown) => {
    if (typeof ack !== 'function') return
    if (pending) { ack({ ok: false, error: 'An answer update is already saving.' }); return }
    const received = Date.now()
    budget = Math.min(30, budget + (received - lastAnswer) * .024)
    lastAnswer = received
    if (budget < 1) { ack({ ok: false, error: 'Too many answer requests.' }); return }
    budget--
    pending = true
    try {
      const input = body(answerInput, payload)
      const result = await practice.answerFromSession(studentToken(socket.handshake.headers.cookie), room, input, received)
      if (result === true) signalPractice(room)
      ack(typeof result === 'object' ? { ok: true, receipt: result } : { ok: true })
    } catch (error) { ack({ ok: false, error: errorMessage(error) }) }
    finally { pending = false }
  })
})

observeEmailDelivery((event,success)=>{ void controlAudit(db,'email',event,success).catch(()=>{}) })
app.use('/api', buildApi(db, games, broadcast, allowedJoin, onlinePlayers, practice, signalPractice, guests,
  room => pulses.get(room) ?? new Map(), () => ({
    sockets:io.engine.clientsCount,
    players:[...connections.keys()].reduce((count,room)=>count+onlinePlayers(room).size,0)+practiceSockets.sockets.size,
    connected:room=>onlinePlayers(room).size+(practiceSockets.adapter.rooms.get(room)?.size??0),
  })))
app.get('/media/:id', async (req, res) => {
  await media(db, games, req, res, practice, guests)
})
if (production) {
  const directory = resolve('dist/web')
  app.use(express.static(directory, { setHeaders(res, path) {
    if (path.endsWith('/byterival-sw.js')) res.setHeader('Cache-Control', 'no-cache')
  } }))
  app.get('/{*path}', (_req, res) => {
    res.sendFile(resolve(directory, 'index.html'))
  })
}
app.use(
  (
    error: Error & { status?: number },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (error instanceof Problem) res.status(error.status).json({ error: error.message })
    else if (error.status === 413) res.status(413).json({ error: 'This upload is too large.' })
    else if (error.status === 400) res.status(400).json({ error: 'The request could not be read.' })
    else if ((error.message.includes('UNIQUE constraint failed') || (error as NodeJS.ErrnoException).code === '23505'))
      res.status(409).json({ error: 'A matching record already exists.' })
    else {
      console.error(
        JSON.stringify({
          event: 'request_error',
          type: error.name,
          code: (error as NodeJS.ErrnoException).code,
        }),
      )
      res.status(500).json({ error: 'ByteRival could not complete the request.' })
    }
  },
)
let ticking = false
let lastTick = 0
let lastPracticeTick = 0
let lastRetention = Date.now()
const timer = setInterval(async () => {
  if (ticking) return
  const now = Date.now()
  if (!connections.size && !practiceSockets.sockets.size && now - lastTick < 5_000) return
  ticking = true
  lastTick = now
  try {
    if (now - lastRetention >= 3_600_000) { lastRetention = now; await pruneIntegrity(db, now) }
    await guests.advance()
    for (const room of (await games.advance())) broadcast(room)
    if (practiceSockets.sockets.size || now - lastPracticeTick >= 5_000) {
      lastPracticeTick = now
      for (const room of await practice.advance()) signalPractice(room)
    }
  } catch (error) {
    console.error(JSON.stringify({ event: 'game_tick_error', type: (error as Error).name }))
  } finally { ticking = false }
}, 150)
timer.unref()
const stopAccountMail = startAccountMailWorker(db)
const haltSandbox=supervise()
const stopWasi=runQueue(db,sprintCompetition)
const stopJudgeWorker = startJudgeWorker(db)
const stopLearningRetention = startLearningRetention(db)
server.listen(serverPort, process.env.BIND_HOST || (production ? '0.0.0.0' : '127.0.0.1'), () => {
  if (production) void checkGmailStartup()
  console.log(
    JSON.stringify({
      event: 'byterival_ready',
      dashboard: production ? process.env.PUBLIC_ORIGIN : `http://localhost:${webPort}`,
      joinOrigin: allowedJoin,
    }),
  )
})
function shutdown() {
  guests.close()
  clearInterval(timer)
  stopLearningRetention()
  haltSandbox()
  io.close(() => {
    void Promise.all([stopWasi(),stopAccountMail(),stopJudgeWorker()]).then(() => db.close()).finally(() => process.exit(0))
  })
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
