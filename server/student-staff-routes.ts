import type { RequestHandler, Response, Router } from 'express'
import { z } from 'zod'
import { gameIdSchema, identifiers } from '../shared/model'
import { type DB, Problem, required } from './db'
import type { GameEngine } from './game'
import { body } from './http'
import { publicationJoins, publishedQuestions, publishedTitle } from './quiz-publication'
import { guestPermissionList, setGuestPermission } from './guest-practice'
import { setPracticePermission, setPublicPracticePermission } from './practice'
import { linkLearner, unlinkLearner } from './learner-registration'
import { issueActivation } from './student-auth'
import { archivedRecords, checkDeletion, permanentlyDelete, recordTypes } from './student-management'

export function studentStaffRoutes(staff: Router, db: DB, games: GameEngine, owner: (res: Response) => string, access: RequestHandler) {
  staff.get('/student-accounts', async (_req, res) => {
    res.json(await db.all(`SELECT s.id,s.display_name AS name,s.archived,a.email,
      l.account_id AS verified_account FROM students s LEFT JOIN student_accounts a ON a.student_id=s.id
      LEFT JOIN student_account_links l ON l.student_id=s.id AND l.owner=s.owner WHERE s.owner=? ORDER BY s.display_name`, owner(res)))
  })
  staff.put('/student-accounts/:id/verification', access, async (req, res) => {
    const { accountId } = body(z.object({ accountId: gameIdSchema }), req.body)
    await linkLearner(db, owner(res), body(identifiers, req.params.id), accountId)
    res.sendStatus(204)
  })
  staff.delete('/student-accounts/:id/verification', access, async (req, res) => {
    await unlinkLearner(db, owner(res), body(identifiers, req.params.id))
    res.sendStatus(204)
  })
  staff.post('/student-accounts/:id/invitation', access, async (req, res) => {
    res.status(201).json(await issueActivation(db, owner(res), body(identifiers, req.params.id)))
  })
  staff.delete('/student-accounts/:id/invitation', access, async (req, res) => {
    const student = body(identifiers, req.params.id)
    await db.run('DELETE FROM student_activations WHERE student_id=? AND student_id IN (SELECT id FROM students WHERE owner=?)',
      student, owner(res))
    res.sendStatus(204)
  })
  staff.get('/guest-permissions', async (_req, res) => {
    res.json(await guestPermissionList(db, owner(res)))
  })
  staff.put('/guest-permissions/:quiz', access, async (req, res) => {
    const { enabled } = body(z.strictObject({ enabled: z.boolean() }), req.body)
    await setGuestPermission(db, owner(res), body(identifiers, req.params.quiz), enabled)
    res.sendStatus(204)
  })
  staff.get('/public-practice', async (_req, res) => {
    res.json(await db.all(`SELECT p.quiz_id,CASE WHEN ${publishedTitle}=v.title AND ${publishedQuestions}=v.questions THEN 0 ELSE 1 END AS changed
      FROM public_practice_permissions p JOIN quizzes q ON q.id=p.quiz_id ${publicationJoins} JOIN quiz_versions v ON v.id=p.version_id WHERE q.owner=?`, owner(res)))
  })
  staff.put('/public-practice/:quiz', async (req, res) => {
    const { enabled } = body(z.object({ enabled: z.boolean() }), req.body)
    await setPublicPracticePermission(db, owner(res), body(identifiers, req.params.quiz), enabled)
    res.sendStatus(204)
  })
  staff.get('/practice-permissions', async (_req, res) => {
    res.json(await db.all(`SELECT p.quiz_id,p.group_id,p.solo,p.multiplayer,
      CASE WHEN ${publishedTitle}=v.title AND ${publishedQuestions}=v.questions THEN 0 ELSE 1 END AS changed
      FROM practice_permissions p JOIN quizzes q ON q.id=p.quiz_id ${publicationJoins} JOIN quiz_versions v ON v.id=p.version_id WHERE q.owner=?`, owner(res)))
  })
  staff.put('/practice-permissions/:quiz/:group', async (req, res) => {
    const input = body(z.object({ solo: z.boolean(), multiplayer: z.boolean() }), req.body)
    await setPracticePermission(db, owner(res), body(identifiers, req.params.quiz), body(identifiers, req.params.group), input.solo, input.multiplayer)
    res.sendStatus(204)
  })
  staff.get('/practice-rooms', async (_req, res) => {
    res.json(await db.all(`SELECT r.id,v.title,g.name AS "group",r.kind,r.mode,r.phase,r.created,
      (SELECT count(*) FROM practice_players p WHERE p.room_id=r.id) AS players
      FROM practice_rooms r JOIN quiz_versions v ON v.id=r.version_id JOIN groups g ON g.id=r.group_id
      JOIN courses c ON c.id=g.course_id WHERE c.owner=? ORDER BY r.created DESC LIMIT 100`, owner(res)))
  })
  staff.get('/archive', async (_req, res) => res.json(await archivedRecords(db, owner(res))))
  staff.get('/archive/:type/:id', async (req, res) => {
    res.json(await checkDeletion(db, owner(res), body(z.enum(recordTypes), req.params.type), body(identifiers, req.params.id)))
  })
  staff.delete('/archive/:type/:id', async (req, res) => {
    const { confirmation } = body(z.object({ confirmation: z.string().max(12) }), req.body)
    await permanentlyDelete(db, owner(res), body(z.enum(recordTypes), req.params.type), body(identifiers, req.params.id), confirmation)
    res.sendStatus(204)
  })
  staff.post('/games/:room/rematch', async (req, res) => {
    const source = body(gameIdSchema, req.params.room)
    const { ranked } = body(z.object({ ranked: z.boolean().default(false) }), req.body)
    const result = await db.transaction(async () => {
      const previous = required(await games.game(source))
      if (previous.owner !== owner(res) || !await db.one('SELECT 1 FROM games WHERE id=? AND completed IS NOT NULL', source)) throw new Problem(404, 'Completed room unavailable.')
      const existing = await db.one<{ id: string; pin: string }>(
        'SELECT g.id,g.pin FROM official_rematches r JOIN games g ON g.id=r.rematch_id WHERE r.original_id=?', source)
      if (existing) return existing
      const next = await games.create(previous.owner, previous.assignment_id, ranked, Boolean(!ranked && previous.guests),
        previous.arena_theme, previous.monitoring, Boolean(previous.fullscreen_monitoring), {
          mode: previous.game_mode, rankingMode: previous.ranking_mode, lightningSeconds: previous.lightning_seconds ?? undefined, accountOnly: Boolean(previous.account_only),
        })
      await db.run('INSERT INTO official_rematches VALUES (?,?)', source, next.id)
      return next
    })
    res.status(201).json(result)
  })
}
