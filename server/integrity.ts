import { hash, id, Problem, required, type DB } from './db'
import { roomBatch, type Outcome } from './room-batch'
import { integrityFreshMs, type IntegrityEpisode, type IntegrityHealth, type IntegrityKind, type IntegrityReport, type IntegrityReview, type MonitoringMode } from '../shared/integrity'
import { activeGamePlayer } from './game'
import { integrityRetentionDays } from './integrity-delivery'

type Event = Omit<IntegrityReport['rows'][number]['events'][number], 'blocked'> & { participant_id: string; blocked?: number | null }
export type MonitorPulse = { at: number; pending: boolean; available: boolean }
type Stored = Event & { id: string; ordinal: number }
type Signal = { kind: IntegrityKind; digest: string; observed: number; id: string; question?: number; delayed: boolean }
type Room = { monitoring: MonitoringMode; phase: string; question_index: number; completed: number | null; fullscreen_monitoring: number;
  integrity_policy: 1 | 2; updated: number }
const terminal = ['FINAL_PODIUM', 'COMPLETED', 'CANCELLED']
const connections = ['connected', 'disconnected']
const questionScreens = ['QUESTION_ACTIVE', 'QUESTION_CLOSED', 'ANSWER_REVEAL']
const maxEvents = 768

function summarize(events: Event[]) {
  let exits = 0, returns = 0, awayMs = 0, maxAwayMs = 0, incomplete = 0, copies = 0, fullscreenExits = 0, interruptions = 0
  let blockedAttempts = 0
  let left: IntegrityEpisode | undefined, question: number | undefined, fullscreenSupported: boolean | undefined, visible: boolean | undefined
  let leftDelayed = false
  const episodes: IntegrityEpisode[] = []
  let status: IntegrityReport['rows'][number]['status'] = 'Unknown'
  for (const event of events) {
    switch (event.kind) {
      case 'hidden':
      case 'hidden-delayed':
        if (left === undefined) {
          left = { left: event.observed, question: event.question_index }
          episodes.push(left)
          exits++
          question = event.question_index
          leftDelayed = event.kind === 'hidden-delayed'
        }
        visible = false
        status = 'Away'
        break
      case 'visible':
      case 'visible-delayed':
        if (left !== undefined) {
          returns++
          left.returned = event.observed
          if (leftDelayed || event.kind === 'visible-delayed') incomplete++
          else {
            left.duration = Math.max(0, event.observed - left.left)
            awayMs += left.duration
            maxAwayMs = Math.max(maxAwayMs, left.duration)
          }
        }
        visible = true
        status = left === undefined ? 'Focused' : 'Returned'
        left = undefined
        break
      case 'blur': if (left === undefined) status = 'Focus changed'; break
      case 'focused': if (left === undefined && status !== 'Returned') status = 'Focused'; break
      case 'disconnected':
        interruptions++
        if (left !== undefined) leftDelayed = true
        status = 'Disconnected'
        visible = undefined
        break
      case 'connected': if (status === 'Disconnected') status = 'Unknown'; break
      case 'coverage-gap': incomplete++; if (left) leftDelayed = true; break
      case 'copy': case 'cut': copies++; blockedAttempts += Number(event.blocked === 1); break
      case 'fullscreen-exit': fullscreenExits++; break
      case 'fullscreen-supported': fullscreenSupported = true; break
      case 'fullscreen-unavailable': fullscreenSupported = false; break
    }
  }
  return { exits, returns, awayMs, maxAwayMs, episodes, incomplete: incomplete + Number(left !== undefined), question, status, copies, blockedAttempts, fullscreenExits,
    interruptions, fullscreenSupported, visible, latest: events.at(-1)?.observed }
}

export function integrityRecorder(db: DB) {
  const record = roomBatch<Signal, boolean>(db, (roomId, signals) => db.transaction(async () => {
    const outcomes: Outcome<boolean>[] = signals.map(() => ({ value: false }))
    const room = await db.one<Room>('SELECT monitoring,phase,question_index,completed,fullscreen_monitoring,integrity_policy,updated FROM games WHERE id=?', roomId)
    if (!room || room.monitoring === 'off' || terminal.includes(room.phase)) return outcomes
    const keys = [...new Set(signals.map((event) => event.digest))]
    const people = await db.all<{ id: string; token_hash: string }>(
      `SELECT p.id,p.token_hash FROM participants p WHERE p.game_id=? AND p.removed=0
      AND p.token_hash IN (${keys.map(() => '?').join(',')}) AND ${activeGamePlayer}`, roomId, ...keys, Date.now(),
    )
    if (!people.length) return outcomes
    const playerByToken = new Map(people.map((person) => [person.token_hash, person.id]))
    const logs = await db.all<Stored>(
      `SELECT id,participant_id,kind,observed,question_index,ordinal FROM fair_play_events WHERE game_id=?
      AND participant_id IN (${people.map(() => '?').join(',')}) ORDER BY ordinal`, roomId, ...people.map((person) => person.id),
    )
    const grouped = new Map<string, Stored[]>()
    for (const item of logs) {
      const values = grouped.get(item.participant_id) ?? []
      values.push(item)
      grouped.set(item.participant_id, values)
    }
    const inserts: Stored[] = []
    for (const [index, signal] of signals.entries()) {
      if (room.integrity_policy === 2 && !connections.includes(signal.kind)) continue
      const player = playerByToken.get(signal.digest)
      if (!player) continue
      const events = grouped.get(player) ?? []
      if (events.some((event) => event.id === signal.id)) { outcomes[index] = { value: true }; continue }
      const fullscreen = signal.kind.startsWith('fullscreen-')
      const action = ['copy', 'cut', 'context-menu'].includes(signal.kind)
      if (fullscreen && !room.fullscreen_monitoring) continue
      if (signal.kind === 'context-menu' && room.monitoring !== 'strict') continue
      if (signal.question !== undefined && (signal.question < 0 || signal.question > room.question_index)) continue
      if (action && !questionScreens.includes(room.phase)) continue
      if (!action && !connections.includes(signal.kind) && !fullscreen && signal.kind !== 'visible' && room.phase !== 'QUESTION_ACTIVE') continue
      if (signal.question !== undefined && signal.question !== room.question_index && signal.kind !== 'visible') continue
      if (events.length >= maxEvents || events.filter((event) => event.observed > signal.observed - 10_000).length >= 48) continue
      const kind: IntegrityKind = signal.delayed && signal.kind === 'hidden' ? 'hidden-delayed'
        : signal.delayed && signal.kind === 'visible' ? 'visible-delayed' : signal.kind
      const family = ['hidden', 'visible'].includes(signal.kind) ? ['hidden', 'visible', 'hidden-delayed', 'visible-delayed', ...connections]
        : ['blur', 'focused'].includes(signal.kind) ? ['blur', 'focused', ...connections]
        : ['fullscreen-enter', 'fullscreen-exit'].includes(signal.kind) ? ['fullscreen-enter', 'fullscreen-exit']
        : connections.includes(signal.kind) ? connections : [signal.kind]
      const previous = events.findLast((event) => family.includes(event.kind))
      if (previous?.kind.replace('-delayed', '') === signal.kind && (!action || signal.observed - previous.observed < 350)) {
        outcomes[index] = { value: true }
        continue
      }
      const entry = { id: signal.id, ordinal: events.length, participant_id: player, kind,
        question_index: room.question_index, observed: signal.observed }
      events.push(entry)
      grouped.set(player, events)
      inserts.push(entry)
      outcomes[index] = { value: true }
    }
    if (inserts.length) await db.run('INSERT INTO fair_play_events(id,game_id,participant_id,kind,observed,question_index,ordinal) VALUES ' + inserts.map(() => '(?,?,?,?,?,?,?)').join(','),
      ...inserts.flatMap((e) => [e.id, roomId, e.participant_id, e.kind, e.observed, e.question_index, e.ordinal]),
    )
    return outcomes
  }))
  return (room: string, token: string, kind: IntegrityKind, eventId: string = id(), question?: number, delayed = false) =>
    record(room, { kind, digest: hash(token), observed: Date.now(), id: eventId, question, delayed })
}

async function ownedRoom(db: DB, room: string, owner: string) {
  return required(await db.one<Room & { title: string }>(
    `SELECT x.monitoring,x.fullscreen_monitoring,x.integrity_policy,x.phase,x.question_index,x.completed,x.updated,v.title
    FROM games x JOIN quiz_versions v ON v.id=x.version_id JOIN assignments a ON a.id=x.assignment_id
    JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id WHERE x.id=? AND c.owner=?`,
    room, owner,
  ), 'Room not found.')
}

export async function integrityReport(db: DB, room: string, owner: string, online: ReadonlySet<string>,
  pulses: ReadonlyMap<string, MonitorPulse> = new Map(), now = Date.now()): Promise<IntegrityReport> {
  const game = await ownedRoom(db, room, owner)
  const policy = game.integrity_policy
  const expired = policy === 2 && terminal.includes(game.phase) && (game.completed ?? game.updated) < now - integrityRetentionDays() * 86_400_000
  if (game.monitoring === 'off' || expired) return { mode: game.monitoring, phase: game.phase, title: game.title, policy, expired, rows: [] }
  const players = await db.all<{ id: string; name: string; avatar: number }>(
    'SELECT id,display_name AS name,avatar FROM participants WHERE game_id=? AND removed=0 ORDER BY display_name',
    room,
  )
  const events = await db.all<Event>(
    `SELECT participant_id,kind,observed,question_index,blocked FROM (
      SELECT participant_id,kind,observed,question_index,0 AS ordinal,NULL AS blocked FROM integrity_events WHERE game_id=?
      UNION ALL SELECT participant_id,kind,observed,question_index,ordinal,blocked FROM fair_play_events WHERE game_id=?
    ) e ORDER BY observed,ordinal`, room, room,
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
    mode: game.monitoring, phase: game.phase, title: game.title, policy,
    rows: players.map((player) => {
      const items = byPlayer.get(player.id) ?? []
      const summary = summarize(items)
      const pulse = pulses.get(player.id)
      const isConnected = online.has(player.id)
      let health: IntegrityHealth | undefined
      if (policy === 2) {
        if (terminal.includes(game.phase)) health = summary.incomplete || !items.some((item) => ['visible','hidden','visible-delayed','hidden-delayed'].includes(item.kind))
          ? 'Coverage incomplete' : undefined
        else if (!isConnected) health = 'Disconnected'
        else if (!pulse || !pulse.available || now - pulse.at >= integrityFreshMs) health = 'Monitoring unavailable'
        else if (pulse.pending) health = 'Events pending'
        else health = summary.incomplete > 0 && summary.status !== 'Away' ? 'Coverage incomplete' : 'Monitoring active'
      }
      return {
        ...player, ...summary, connected: isConnected, health,
        review: byReview.get(player.id),
        events: items.map(({ kind, observed, question_index, blocked }) => ({ kind, observed, question_index,
          ...(blocked == null ? {} : { blocked: Boolean(blocked) }) })),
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
