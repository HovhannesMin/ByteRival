import express from 'express'
import helmet from 'helmet'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { Server } from 'socket.io'
import { z } from 'zod'
import { openDatabase, Problem } from './db'
import { GameEngine } from './game'
import { body, buildApi, media, roomToken, signedIn, validOrigin } from './http'
import { gameIdSchema, identifiers } from '../shared/model'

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

const db = openDatabase()
const games = new GameEngine(db)
const app = express()
app.disable('x-powered-by')
if (production) app.set('trust proxy', 'loopback')
app.use(
  helmet({
    contentSecurityPolicy: production
      ? {
          directives: {
            'img-src': ["'self'", 'data:'],
            'connect-src': [
              "'self'",
              process.env.PUBLIC_ORIGIN!,
              process.env.PUBLIC_ORIGIN!.replace(/^https:/, 'wss:'),
            ],
          },
        }
      : false,
    strictTransportSecurity: production ? undefined : false,
  }),
)
const server = createServer(app)
const io = new Server(server, {
  serveClient: false,
  maxHttpBufferSize: 8192,
  connectTimeout: 8000,
  allowRequest: (req, callback) => {
    // Same-origin polling sends no Origin on the first GET. Socket middleware
    // independently verifies the room, role, and cookie before subscribing.
    const origin = req.headers.origin
    const allowed = origin
      ? validOrigin(origin, req.headers.host)
      : req.headers['sec-fetch-site'] === 'same-origin' && !req.url?.includes('transport=websocket')
    callback(null, allowed)
  },
})
const errorMessage = (error: unknown) =>
  error instanceof Problem ? error.message : 'The room is temporarily unavailable.'
const identity = (cookie: string | undefined, room: string, role: 'host' | 'student') => {
  if (role === 'host') {
    const user = signedIn(db, cookie)
    return user && games.game(room)?.owner === user.id ? { id: user.id, role } : undefined
  }
  const raw = roomToken(cookie, room)
  const player = raw && games.player(room, raw)
  return player ? { id: player.id, role } : undefined
}

const connections = new Map<string, Set<string>>()
function broadcast(room: string) {
  const game = games.game(room)
  if (!game) return
  const active = [...(connections.get(room) ?? [])].flatMap((id) => {
    const socket = io.sockets.sockets.get(id)
    if (!socket) return []
    const viewer = identity(socket.handshake.headers.cookie, room, socket.data.role)
    if (!viewer) {
      socket.emit('room:error', 'Your room connection ended. Join again to continue.')
      socket.disconnect(true)
      return []
    }
    return [{ socket, viewer }]
  })
  const connected = new Set(
    active.filter((item) => item.viewer.role === 'student').map((item) => item.viewer.id),
  )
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
    socket.emit('room:state', games.state(game, viewer, connected, joinOrigin))
  }
}

const authSchema = z.object({ room: gameIdSchema, role: z.enum(['host', 'student']) })
io.use((socket, next) => {
  try {
    const auth = body(authSchema, socket.handshake.auth)
    if (!identity(socket.handshake.headers.cookie, auth.room, auth.role))
      throw new Problem(403, 'This room connection is unauthorized.')
    socket.data.room = auth.room
    socket.data.role = auth.role
    next()
  } catch (error) {
    next(new Error(errorMessage(error)))
  }
})
io.on('connection', (socket) => {
  const room: string = socket.data.room
  if (!connections.has(room)) connections.set(room, new Set())
  connections.get(room)!.add(socket.id)
  broadcast(room)
  let attempts = 0
  let attemptReset = Date.now()
  socket.on('room:answer', (input: unknown, respond: unknown) => {
    const ack =
      typeof respond === 'function'
        ? (respond as (result: { ok: boolean; error?: string }) => void)
        : () => {}
    try {
      const raw = roomToken(socket.handshake.headers.cookie, room)
      if (socket.data.role !== 'student' || !raw)
        throw new Problem(403, 'Only a verified player can answer.')
      if (Date.now() - attemptReset > 10_000) {
        attempts = 0
        attemptReset = Date.now()
      }
      if (++attempts > 25) throw new Problem(429, 'Too many requests. Wait a moment.')
      const answer = body(
        z.object({ question: identifiers, selected: z.array(identifiers).min(1).max(6) }),
        input,
      )
      games.answer(room, raw, answer.question, answer.selected)
      ack({ ok: true })
      broadcast(room)
    } catch (error) {
      ack({ ok: false, error: errorMessage(error) })
    }
  })
  socket.on('disconnect', () => {
    const sockets = connections.get(room)
    sockets?.delete(socket.id)
    if (!sockets?.size) connections.delete(room)
    else queueMicrotask(() => broadcast(room))
  })
})

app.use('/api', buildApi(db, games, broadcast))
app.get('/media/:id', (req, res) => {
  media(db, games, req, res)
})
if (production) {
  const directory = resolve('dist/web')
  app.use(express.static(directory))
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
    else if (error.message.includes('UNIQUE constraint failed'))
      res.status(409).json({ error: 'A matching record already exists.' })
    else {
      console.error(
        JSON.stringify({
          event: 'request_error',
          type: error.name,
          code: (error as NodeJS.ErrnoException).code,
        }),
      )
      res.status(500).json({ error: 'QuizArena could not complete the request.' })
    }
  },
)
const timer = setInterval(() => {
  try {
    for (const room of games.advance()) broadcast(room)
  } catch (error) {
    console.error(JSON.stringify({ event: 'game_tick_error', type: (error as Error).name }))
  }
}, 150)
timer.unref()
server.listen(serverPort, process.env.BIND_HOST || (production ? '0.0.0.0' : '127.0.0.1'), () => {
  console.log(
    JSON.stringify({
      event: 'quiz_arena_ready',
      dashboard: production ? process.env.PUBLIC_ORIGIN : `http://localhost:${webPort}`,
      joinOrigin: allowedJoin,
    }),
  )
})
function shutdown() {
  clearInterval(timer)
  io.close(() => {
    db.connection.close()
    process.exit(0)
  })
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
