import { hash, id, Problem, required, type DB } from './db'
import { roomBatch, type Outcome } from './room-batch'
import type { IntegrityKind, IntegrityReport, IntegrityReview, MonitoringMode } from '../shared/integrity'

type Event = IntegrityReport['rows'][number]['events'][number] & { participant_id: string }
type Signal = { kind: IntegrityKind; digest: string; observed: number }
type Room = { monitoring: MonitoringMode; phase: string; question_index: number; completed: number | null }
const away = (kind: IntegrityKind) => kind === 'hidden' || kind === 'blur'
const focus = (kind: IntegrityKind) => away(kind) || kind === 'focused' || kind === 'disconnected'
const maximum = 180
const terminal = ['FINAL_PODIUM', 'COMPLETED', 'CANCELLED']

function summarize(events: Event[], cutOff: number) {
  let exits = 0, awayMs = 0, left: number | undefined, interrupted: number | undefined
  let status: IntegrityReport['rows'][number]['status'] = 'Unknown'
  for (const event of events) {
    if (away(event.kind) && left === undefined) {
      status = 'Away'
      left = event.observed
      interrupted = event.question_index
      exits++
    } else if (event.kind === 'disconnected' || event.kind === 'focused') {
      if (left !== undefined) awayMs += Math.max(0, event.observed - left)
      status = event.kind === 'disconnected' ? 'Disconnected' : left !== undefined ? 'Returned' : 'Focused'
      left = undefined
    } else if (event.kind === 'connected' && status === 'Disconnected') status = 'Unknown'
  }
  if (left !== undefined) awayMs += Math.max(0, cutOff - left)
  return { exits, awayMs, question: interrupted, status, latest: events.at(-1)?.observed }
}

export function integrityRecorder(db: DB) {
  const record = roomBatch<Signal, void>(db, (roomId, signals) => db.transaction(async () => {
    const outcomes: Outcome<void>[] = signals.map(() => ({ value: undefined }))
    const room = await db.one<Room>('SELECT monitoring,phase,question_index,completed FROM games WHERE id=?', roomId)
    if (!room || room.monitoring === 'off' || terminal.includes(room.phase)) return outcomes
    const keys = [...new Set(signals.map((event) => event.digest))]
    const people = await db.all<{ id: string; token_hash: string }>(
      `SELECT id,token_hash FROM participants WHERE game_id=? AND removed=0
      AND token_hash IN (${keys.map(() => '?').join(',')})`, roomId, ...keys,
    )
    if (!people.length) return outcomes
    const playerByToken = new Map(people.map((person) => [person.token_hash, person.id]))
    const logs = await db.all<Event>(
      `SELECT participant_id,kind,observed,question_index FROM integrity_events WHERE game_id=?
      AND participant_id IN (${people.map(() => '?').join(',')}) ORDER BY observed,id`, roomId, ...people.map((person) => person.id),
    )
    const grouped = new Map<string, Event[]>()
    for (const item of logs) {
      const values = grouped.get(item.participant_id) ?? []
      values.push(item)
      grouped.set(item.participant_id, values)
    }
    const inserts: Event[] = []
    for (const signal of signals) {
      const player = playerByToken.get(signal.digest)
      if (!player) continue
      if (!['connected', 'disconnected'].includes(signal.kind) && room.phase !== 'QUESTION_ACTIVE') continue
      const events = grouped.get(player) ?? []
      if (events.length >= maximum) continue
      const last = events.at(-1)
      const lastFocus = events.findLast((event) => focus(event.kind))
      if (last?.kind === signal.kind ||
          (away(signal.kind) && lastFocus && away(lastFocus.kind)) ||
          (signal.kind === 'focused' && lastFocus?.kind === 'focused') ||
          (signal.kind === 'fullscreen-exit' && last && signal.observed - last.observed < 500)) continue
      const entry = { participant_id: player, kind: signal.kind, question_index: room.question_index,
        observed: Math.max(signal.observed, (last?.observed ?? 0) + 1) }
      events.push(entry)
      grouped.set(player, events)
      inserts.push(entry)
    }
    if (inserts.length) await db.run('INSERT INTO integrity_events VALUES ' + inserts.map(() => '(?,?,?,?,?,?)').join(','),
      ...inserts.flatMap((e) => [id(), roomId, e.participant_id, e.kind, e.observed, e.question_index]),
    )
    return outcomes
  }))
  return (room: string, token: string, kind: IntegrityKind) => record(room, { kind, digest: hash(token), observed: Date.now() })
}

async function ownedRoom(db: DB, room: string, owner: string) {
  return required(await db.one<Room & { title: string }>(
    `SELECT x.monitoring,x.phase,x.question_index,x.completed,v.title
    FROM games x JOIN quiz_versions v ON v.id=x.version_id JOIN assignments a ON a.id=x.assignment_id
    JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id WHERE x.id=? AND c.owner=?`,
    room, owner,
  ), 'Room not found.')
}

export async function integrityReport(db: DB, room: string, owner: string, online: ReadonlySet<string>): Promise<IntegrityReport> {
  const game = await ownedRoom(db, room, owner)
  if (game.monitoring === 'off') return { mode: game.monitoring, phase: game.phase, title: game.title, rows: [] }
  const players = await db.all<{ id: string; name: string; avatar: number }>(
    'SELECT id,display_name AS name,avatar FROM participants WHERE game_id=? AND removed=0 ORDER BY display_name',
    room,
  )
  const events = await db.all<Event>(
    'SELECT participant_id,kind,observed,question_index FROM integrity_events WHERE game_id=? ORDER BY observed,id', room,
  )
  const byPlayer = new Map<string, Event[]>()
  for (const event of events) {
    const items = byPlayer.get(event.participant_id) ?? []
    items.push(event)
    byPlayer.set(event.participant_id, items)
  }
  const reviews = await db.all<{ participant_id: string; label: IntegrityReview; note: string }>(
    'SELECT participant_id,label,note FROM integrity_reviews WHERE game_id=?', room,
  )
  const byReview = new Map(reviews.map(({ participant_id, ...review }) => [participant_id, review]))
  return {
    mode: game.monitoring, phase: game.phase, title: game.title,
    rows: players.map((player) => {
      const items = byPlayer.get(player.id) ?? []
      const summary = summarize(items, game.completed ?? (terminal.includes(game.phase) ? items.at(-1)?.observed ?? 0 : Date.now()))
      return {
        ...player, ...summary, connected: online.has(player.id),
        review: byReview.get(player.id),
        events: items.map(({ kind, observed, question_index }) => ({ kind, observed, question_index })),
      }
    }),
  }
}

export async function reviewIntegrity(db: DB, room: string, owner: string, player: string, label: IntegrityReview, note: string) {
  const game = await ownedRoom(db, room, owner)
  if (game.monitoring === 'off') throw new Problem(409, 'This room has monitoring turned off.')
  required(await db.one('SELECT id FROM participants WHERE game_id=? AND id=? AND removed=0', room, player), 'Participant not found.')
  await db.run(`INSERT INTO integrity_reviews VALUES (?,?,?,?,?)
    ON CONFLICT(game_id,participant_id) DO UPDATE SET label=excluded.label,note=excluded.note,updated=excluded.updated`,
    room, player, label, note, Date.now(),
  )
}
