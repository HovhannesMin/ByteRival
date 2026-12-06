import { hash, type DB } from './db'
import { activeGamePlayer } from './game'
import { roomBatch, type Outcome } from './room-batch'
import { monitoredPhase, type IntegrityAck, type IntegrityKind, type IntegrityObservation } from '../shared/integrity'

type Signal = IntegrityObservation & { stream: string; digest: string; received: number }
type Room = { monitoring: string; integrity_policy: number; phase: string; question_index: number; updated: number; fullscreen_monitoring: number }
const placeholders = (values: readonly unknown[]) => values.map(() => '?').join(',')
const maxEvents = 768
const clipboard = ['copy', 'cut', 'context-menu']
const closing = ['FINAL_PODIUM', 'COMPLETED']
const recoveryWindow = 90_000

export function integrityDelivery(db: DB) {
  const write = roomBatch<Signal, IntegrityAck>(db, (game, signals) => db.transaction(async () => {
    const rejected: Outcome<IntegrityAck> = { value: 'rejected' }
    const room = await db.one<Room>('SELECT monitoring,integrity_policy,phase,question_index,updated,fullscreen_monitoring FROM games WHERE id=?', game)
    if (!room || room.integrity_policy !== 2 || room.monitoring === 'off' || room.phase === 'CANCELLED')
      return signals.map(() => rejected)

    const keys = [...new Set(signals.map((signal) => signal.digest))]
    const people = await db.all<{ id: string; token_hash: string }>(
      `SELECT p.id,p.token_hash FROM participants p WHERE p.game_id=? AND p.removed=0
        AND p.token_hash IN (${placeholders(keys)}) AND ${activeGamePlayer}`, game, ...keys, Date.now())
    if (!people.length) return signals.map(() => rejected)
    const playerByDigest = new Map(people.map((person) => [person.token_hash, person.id]))
    const players = people.map((person) => person.id)
    const streams = [...new Set(signals.map((signal) => signal.stream))]
    const stats = await db.all<{ participant_id: string; ordinal: number }>(
      `SELECT participant_id,MAX(ordinal) AS ordinal FROM fair_play_events
        WHERE game_id=? AND participant_id IN (${placeholders(players)}) GROUP BY participant_id`, game, ...players)
    const cursors = await db.all<{ participant_id: string; stream: string; last: number }>(
      `SELECT participant_id,stream,MAX(sequence) AS last FROM fair_play_events
        WHERE game_id=? AND participant_id IN (${placeholders(players)}) AND stream IN (${placeholders(streams)})
        GROUP BY participant_id,stream`, game, ...players, ...streams)
    const stored = await db.all<{ participant_id: string; id: string; sequence: number | null; stream: string | null }>(
      `SELECT participant_id,id,sequence,stream FROM fair_play_events WHERE game_id=? AND participant_id IN (${placeholders(players)})
        AND id IN (${placeholders(signals)})`, game, ...players, ...signals.map((signal) => signal.id))
    const ids = new Map(stored.map((row) => [row.participant_id + '/' + row.id, row]))
    const ordinals = new Map(stats.map((row) => [row.participant_id, row.ordinal]))
    const sequence = new Map(cursors.map((row) => [row.participant_id + '/' + row.stream, row.last]))
    const values: (string | number | null)[][] = []
    const replies = signals.map((signal): Outcome<IntegrityAck> => {
      const player = playerByDigest.get(signal.digest)
      if (!player) return rejected
      const eventKey = player + '/' + signal.id
      const prior = ids.get(eventKey)
      if (prior) return prior.stream === signal.stream && prior.sequence === signal.sequence ? { value: 'recorded' } : rejected
      const currentQuestion = signal.question === room.question_index
      if (signal.question > room.question_index || (signal.question < 0 && !signal.kind.startsWith('fullscreen-') && signal.kind !== 'coverage-gap')) return rejected
      const lateDelivery = signal.delayed || !currentQuestion
      if (closing.includes(room.phase) && (!lateDelivery || signal.received > room.updated + recoveryWindow)) return rejected
      const allowedPhase = monitoredPhase(room.phase) || (lateDelivery && closing.includes(room.phase))
      if (signal.kind.startsWith('fullscreen-')) {
        if (!room.fullscreen_monitoring) return rejected
      } else if (!allowedPhase && signal.kind !== 'coverage-gap') return rejected
      if (signal.kind === 'context-menu' && room.monitoring !== 'strict') return rejected

      const cursor = player + '/' + signal.stream
      const last = sequence.get(cursor) ?? 0
      if (signal.sequence <= last) return rejected
      if (signal.sequence > last + 1 && signal.kind !== 'coverage-gap') return { value: 'retry' }
      const ordinal = (ordinals.get(player) ?? -1) + 1
      if (ordinal >= maxEvents) return rejected
      const kind: IntegrityKind = lateDelivery && signal.kind === 'hidden' ? 'hidden-delayed'
        : lateDelivery && signal.kind === 'visible' ? 'visible-delayed' : signal.kind
      const blocked = clipboard.includes(signal.kind) ? Number(room.monitoring === 'strict' && Boolean(signal.blocked)) : null
      values.push([signal.id,game,player,kind,signal.received,signal.question,ordinal,signal.stream,signal.sequence,blocked])
      ordinals.set(player, ordinal)
      sequence.set(cursor, signal.sequence)
      ids.set(eventKey, { participant_id: player, id: signal.id, sequence: signal.sequence, stream: signal.stream })
      return { value: 'recorded' }
    })
    if (values.length) await db.run(
      'INSERT INTO fair_play_events(id,game_id,participant_id,kind,observed,question_index,ordinal,stream,sequence,blocked) VALUES ' +
      values.map(() => '(?,?,?,?,?,?,?,?,?,?)').join(',') + ' ON CONFLICT DO NOTHING', ...values.flat())
    return replies
  }))
  return (game: string, raw: string, stream: string, events: IntegrityObservation[], received = Date.now()) => {
    const digest = hash(raw)
    return Promise.all(events.map((event) => write(game, { ...event, stream, digest, received })))
  }
}

export function integrityRetentionDays() {
  const days = Number(process.env.INTEGRITY_RETENTION_DAYS ?? 90)
  return Number.isInteger(days) && days >= 7 && days <= 365 ? days : 90
}

export function pruneIntegrity(db: DB, now = Date.now()) {
  const cutoff = now - integrityRetentionDays() * 86_400_000
  const oldRooms = `SELECT id FROM games WHERE integrity_policy=2 AND phase IN ('COMPLETED','FINAL_PODIUM','CANCELLED')
    AND COALESCE(completed,updated)<?`
  return db.transaction(async () => {
    await db.run('DELETE FROM fair_play_events WHERE game_id IN (' + oldRooms + ')', cutoff)
    await db.run('DELETE FROM integrity_reviews WHERE game_id IN (' + oldRooms + ')', cutoff)
  })
}
