import type { RequestHandler, Response, Router } from 'express'
import { z } from 'zod'
import { rateLimit } from 'express-rate-limit'
import { gameIdSchema, identifiers, textField } from '../shared/model'
import { hash, type DB, Problem, required } from './db'
import type { GameEngine } from './game'
import { body } from './http'
import { publicationJoins, publishedQuestions, publishedTitle } from './quiz-publication'
import { guestPermissionList, setGuestPermission } from './guest-practice'
import { setPracticePermission, setPublicPracticePermission } from './practice'
import { linkLearner, unlinkLearner } from './learner-registration'
import { issueActivation, revokeActivation } from './student-auth'
import { invitationUrl, isPlatformAdmin } from './account-lifecycle'
import { discoveryModes, lecturerRequests, reviewEnrollment } from './enrollment'
import { organizationList, saveOrganization, setCourseOrganization, setGroupDiscovery, setOrganizationLecturer } from './organizations'
import { requireAccountEmail, sendAccountEmail } from './account-email'
import { consumeAccountToken } from './account-tokens'
import { accountEmail, capability } from './credentials'
import { archivedRecords, checkDeletion, permanentlyDelete, recordTypes } from './student-management'

export function studentStaffRoutes(staff: Router, db: DB, games: GameEngine, owner: (res: Response) => string, access: RequestHandler) {
  staff.get('/student-requests', async (_req, res) => res.json(await lecturerRequests(db, owner(res))))
  staff.put('/student-requests/:id', access, async (req, res) => {
    const review = body(z.strictObject({
      decision: z.enum(['approve','reject']), record: identifiers.optional(), create: z.boolean().optional(),
      confirmAmbiguous: z.boolean().optional(),
      linkCode: capability.optional(), reason: z.string().trim().max(300).optional(),
    }), req.body)
    await reviewEnrollment(db, owner(res), body(identifiers, req.params.id), review)
    res.sendStatus(204)
  })
  const organizationInput = z.strictObject({ name: textField(100), description: z.string().trim().max(300), archived: z.boolean().default(false) })
  staff.get('/organization-management', async (_req, res) => {
    res.json(await organizationList(db, owner(res), await isPlatformAdmin(db, owner(res))))
  })
  staff.post('/organization-management', access, async (req, res) => {
    res.status(201).json({ id: await saveOrganization(db, owner(res), await isPlatformAdmin(db, owner(res)), body(organizationInput, req.body)) })
  })
  staff.put('/organization-management/:id', access, async (req, res) => {
    await saveOrganization(db, owner(res), await isPlatformAdmin(db, owner(res)), body(organizationInput, req.body), body(identifiers, req.params.id))
    res.sendStatus(204)
  })
  staff.put('/organization-management/:id/lecturers', access, async (req, res) => {
    const { email, role } = body(z.strictObject({ email: accountEmail, role: z.enum(['manager','lecturer','remove']) }), req.body)
    await setOrganizationLecturer(db, owner(res), await isPlatformAdmin(db, owner(res)), body(identifiers, req.params.id), email, role)
    res.sendStatus(204)
  })
  staff.put('/courses/:id/organization', access, async (req, res) => {
    await setCourseOrganization(db, owner(res), body(identifiers, req.params.id),
      body(z.strictObject({ organization: identifiers.nullable() }), req.body).organization)
    res.sendStatus(204)
  })
  staff.put('/groups/:id/discovery', access, async (req, res) => {
    await setGroupDiscovery(db, owner(res), body(identifiers, req.params.id), body(z.strictObject({ visibility: z.enum(discoveryModes) }), req.body).visibility)
    res.sendStatus(204)
  })
  staff.get('/student-accounts', async (_req, res) => {
    res.json(await db.all(`SELECT s.id,s.display_name AS name,s.archived,a.email,
      l.account_id AS verified_account,
      CASE WHEN a.student_id IS NOT NULL OR l.account_id IS NOT NULL THEN 'active'
        WHEN i.revoked IS NOT NULL THEN 'revoked' WHEN i.expires<=? THEN 'expired'
        WHEN t.expires>? THEN 'verifying' WHEN i.recipient IS NOT NULL THEN 'pending' ELSE 'none' END AS invitation_status,
      i.recipient AS recipient
      FROM students s LEFT JOIN student_accounts a ON a.student_id=s.id
      LEFT JOIN student_account_links l ON l.student_id=s.id AND l.owner=s.owner
      LEFT JOIN student_activations i ON i.student_id=s.id
      LEFT JOIN account_tokens t ON t.subject=s.id AND t.purpose='student-activation'
      WHERE s.owner=? ORDER BY s.display_name`, Date.now(), Date.now(), owner(res)))
  })
  staff.put('/student-accounts/:id/verification', access, async (req, res) => {
    const { accountId, linkCode } = body(z.strictObject({ accountId: gameIdSchema, linkCode:capability }), req.body)
    await db.transaction(async () => {
      const consent = await consumeAccountToken(db,'student-link',linkCode)
      if (consent.subject !== accountId || !await db.one(`SELECT 1 FROM student_accounts a WHERE student_id=? AND email=?
        AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='student' AND b.account_id=a.student_id)`,accountId,consent.recipient))
        throw new Problem(403,'This linking code does not belong to that account.')
      await linkLearner(db, owner(res), body(identifiers, req.params.id), accountId)
    })
    res.sendStatus(204)
  })
  staff.delete('/student-accounts/:id/verification', access, async (req, res) => {
    await unlinkLearner(db, owner(res), body(identifiers, req.params.id))
    res.sendStatus(204)
  })
  const emailInvites = rateLimit({
    windowMs: 60_000, limit: 1, standardHeaders: 'draft-8', legacyHeaders: false,
    skip: req => req.body?.send !== true,
    keyGenerator: (req, res) => hash(owner(res) + ':' + req.params.id),
    message: { error: 'Wait one minute before sending another invitation email.' },
  })
  staff.post('/student-accounts/:id/invitation', access, emailInvites, async (req, res) => {
    const { email, send } = body(z.strictObject({email:accountEmail,send:z.boolean().default(false)}),req.body)
    if (send) requireAccountEmail()
    const invite = await issueActivation(db, owner(res), body(identifiers, req.params.id), email)
    const link = invitationUrl(invite.code)
    if (send) await sendAccountEmail(email,'student-invitation',link,invite.expires)
    res.status(201).json({ ...invite,link,sent:send })
  })
  staff.post('/student-accounts/invitations', access, async (req,res) => {
    const invitations = body(z.strictObject({ invitations:z.array(z.strictObject({student:identifiers,email:accountEmail})).min(1).max(20)
      .refine((rows) => new Set(rows.map(row => row.student)).size===rows.length,'Use each student once.') }),req.body).invitations
    const links = await db.transaction(async () => {
      const result = []
      for (const row of invitations) {
        const invite = await issueActivation(db,owner(res),row.student,row.email)
        result.push({student:row.student,link:invitationUrl(invite.code),expires:invite.expires})
      }
      return result
    })
    res.status(201).json(links)
  })
  staff.delete('/student-accounts/:id/invitation', access, async (req, res) => {
    await revokeActivation(db, owner(res), body(identifiers, req.params.id))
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
