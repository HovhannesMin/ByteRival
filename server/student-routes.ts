import express, { type Response } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { parseCookie, stringifySetCookie } from 'cookie'
import { z } from 'zod'
import { gameIdSchema, hostActions, identifiers, textField } from '../shared/model'
import { answerInput } from '../shared/answer-policy'
import { practiceModes } from '../shared/practice'
import { studentPreviewDatabase } from '../shared/student-preview'
import { hash, Problem, type DB } from './db'
import { beginAcademyActivation, changeAccountPassword, independentRegistration, publicCapabilities } from './account-lifecycle'
import { issueToken } from './account-tokens'
import { body, limit } from './http'
import type { Practice } from './practice'
import type { GameEngine } from './game'
import { createStudentLive, liveCatalog, verifiedLiveStudent } from './student-live'
import {
  publicStudent, requireStudentSession,
  studentCookie, studentLogin, studentSession, studentToken, type StudentAccount,
} from './student-auth'
import { beginLearnerRegistration, resendLearnerRegistration, verifyLearnerRegistration } from './learner-registration'
import { requestStudentRegistration, verifyStudentLink } from './student-registration-links'
import { cancelEnrollment, enrollmentOptions, requestEnrollment, studentRequests } from './enrollment'
import { privateBoard, studentHome } from './student-portal'
import { archivePersonalQuiz, deletePersonalQuiz, duplicatePersonalQuiz, listPersonalQuizzes,
  ownedPersonalQuiz, personalQuizInput, savePersonalQuiz } from './personal-quizzes'
import { requireLearning } from './learning-modules'
import { verifiedLearner } from './learning-auth'
import { leaderboardMetrics } from '../shared/ranking'

const email = z.email().max(200).transform((value) => value.toLowerCase())
const password = z.string().min(12).max(128)
const registrationCookieName = 'byterival_registration'
function registrationCookie(res: Response, value: string, maxAge: number) {
  res.append('Set-Cookie', stringifySetCookie({
    name: registrationCookieName, value, httpOnly: true, sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production', path: '/api/student/register', maxAge,
  }))
}
export function studentRouter(db: DB, practice: Practice, notify: (room: string) => void, games: GameEngine, liveNotify: (room: string) => void) {
  const api = express.Router()
  const access = limit(150, 60_000, 'Too many attempts. Try again in a minute.')
  const attempt = (field: 'email' | 'code' | 'token') => rateLimit({
    windowMs: 60_000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (req) => hash(String(typeof req.body?.[field] === 'string' ? req.body[field] : '').slice(0, 200).toLowerCase()),
    message: { error: 'Too many attempts. Try again in a minute.' },
  })
  const joinLimit = limit(125, 60_000, 'Too many practice room attempts.')
  api.get('/auth', async (req, res) => {
    const user = await studentSession(db, studentToken(req.headers.cookie))
    const preview = process.env.NODE_ENV === 'development' && process.env.DATABASE_BACKEND === 'sqlite'
      && process.env.DATABASE_PATH === studentPreviewDatabase
    const availability = await publicCapabilities(db)
    res.json({
      user: user ? publicStudent(user) : null,
      ...availability,preview,
      independent: availability.independent || (preview && await independentRegistration(db) && process.env.BYTERIVAL_LOCAL_EMAIL_PREVIEW==='1'),
    })
  })
  const registrationLimit = limit(120, 60 * 60_000, 'Too many registration attempts.')
  const registrationPerEmail = rateLimit({
    windowMs: 60 * 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (req) => hash(String(req.body?.email ?? '').slice(0, 200).toLowerCase()),
    message: { error: 'Too many registration attempts.' },
  })
  api.post('/register/email', registrationLimit, registrationPerEmail, async (req, res) => {
    if (!await independentRegistration(db)) throw new Problem(404, 'Independent student registration is currently closed.')
    const input = body(z.strictObject({
      first_name: textField(60), last_name: textField(60), email, password, confirmPassword: password,
    }).refine(data => data.password === data.confirmPassword, 'Passwords do not match.'), req.body)
    await requestStudentRegistration(db, input.email, input)
    res.sendStatus(202)
  })
  api.post('/register/email/resend', registrationLimit, registrationPerEmail, async (req, res) => {
    if (!await independentRegistration(db)) throw new Problem(404, 'Independent student registration is currently closed.')
    await requestStudentRegistration(db, body(z.strictObject({ email }), req.body).email)
    res.sendStatus(202)
  })
  api.post('/register/email/verify', limit(120, 60_000, 'Too many verification attempts.'), attempt('token'), async (req, res) => {
    const input = body(z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password }), req.body)
    studentCookie(res, await verifyStudentLink(db, input.token, input.password), true)
    res.sendStatus(204)
  })
  api.post('/register', registrationLimit, registrationPerEmail, async (req, res) => {
    if (!await independentRegistration(db)) throw new Problem(404, 'Independent student registration is currently closed.')
    const input = body(z.object({
      first_name: textField(60), last_name: textField(60), email, password, confirmPassword: password,
    }).strict().refine((data) => data.password === data.confirmPassword, 'Passwords do not match.'), req.body)
    const previous = parseCookie(req.headers.cookie ?? '')[registrationCookieName]
    const { raw, maxAge, previewCode } = await beginLearnerRegistration(db, input, previous)
    registrationCookie(res, raw, maxAge / 1000)
    res.set('Cache-Control', 'no-store').status(202).json({ previewCode })
  })
  api.post('/register/resend', registrationLimit, rateLimit({
    windowMs: 60 * 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (req) => {
      const raw = parseCookie(req.headers.cookie ?? '')[registrationCookieName]
      return raw && /^[A-Za-z0-9_-]{43}$/.test(raw) ? hash(raw) : ipKeyGenerator(req.ip ?? 'unknown')
    },
    message: { error: 'Too many registration attempts.' },
  }), async (req, res) => {
    if (!await independentRegistration(db)) throw new Problem(404, 'Independent student registration is currently closed.')
    const previous = parseCookie(req.headers.cookie ?? '')[registrationCookieName]
    const { raw, maxAge, previewCode } = await resendLearnerRegistration(db, previous)
    registrationCookie(res, raw, maxAge / 1000)
    res.set('Cache-Control', 'no-store').status(202).json({ previewCode })
  })
  api.post('/register/verify', limit(180, 60_000, 'Too many verification attempts.'), async (req, res) => {
    if (!await independentRegistration(db)) throw new Problem(404, 'Independent student registration is currently closed.')
    const { code } = body(z.object({ code: z.string().regex(/^\d{8}$/) }).strict(), req.body)
    const raw = parseCookie(req.headers.cookie ?? '')[registrationCookieName]
    studentCookie(res, await verifyLearnerRegistration(db, raw, code), true)
    registrationCookie(res, '', 0)
    res.sendStatus(204)
  })
  api.post('/activate', access, attempt('code'), async (req, res) => {
    const input = body(z.strictObject({ code: z.string().regex(/^[A-Za-z0-9_-]{43}$/), email }), req.body)
    await beginAcademyActivation(db, input.code, input.email)
    res.sendStatus(202)
  })
  api.post('/login', access, attempt('email'), async (req, res) => {
    const input = body(z.object({ email, password: z.string().min(1).max(128) }), req.body)
    studentCookie(res, await studentLogin(db, input.email, input.password, studentToken(req.headers.cookie)), true)
    res.sendStatus(204)
  })
  api.post('/practice/:room/answer', rateLimit({ windowMs: 10_000, limit: 240,
    keyGenerator: (req) => {
      const raw = studentToken(req.headers.cookie)
      return raw && /^[A-Za-z0-9_-]{43}$/.test(raw) ? hash(raw) : ipKeyGenerator(req.ip ?? 'unknown')
    }, message: { error: 'Too many answer requests.' } }), async (req, res) => {
    const received = Date.now()
    const room = body(gameIdSchema, req.params.room)
    const input = body(answerInput, req.body)
    const result = await practice.answerFromSession(studentToken(req.headers.cookie), room, input, received)
    if (typeof result === 'object') { res.json(result); return }
    if (result) notify(room)
    res.sendStatus(204)
  })
  api.use(async (req, res, next) => {
    res.locals.student = await requireStudentSession(db, studentToken(req.headers.cookie))
    next()
  })
  const user = (res: Response) => res.locals.student as StudentAccount
  api.get('/live', async (_req,res)=>res.json(await liveCatalog(db,user(res).id)))
  api.post('/live', limit(15,60_000,'Too many practice room attempts.'), async (req,res) => {
    const { quiz,audience } = body(z.strictObject({ quiz:identifiers,audience:z.enum(['registered','guest']) }),req.body)
    res.status(201).json(await createStudentLive(db,games,user(res).id,quiz,audience))
  })
  api.post('/live/:room/action', access, async (req,res) => {
    const room=body(gameIdSchema,req.params.room)
    const input=body(z.strictObject({action:z.enum(hostActions),participant:identifiers.optional()}),req.body)
    await db.transaction(async()=>{
      if (!await verifiedLiveStudent(db,user(res).id)) throw new Problem(403,'Verify your email before hosting.')
      await games.action(room,user(res).id,input.action,input.participant,true)
    })
    liveNotify(room)
    res.sendStatus(204)
  })
  api.get('/enrollment/groups', async (_req, res) => res.json(await enrollmentOptions(db, user(res).id)))
  api.get('/enrollment/requests', async (_req, res) => res.json(await studentRequests(db, user(res).id)))
  api.post('/enrollment/requests', limit(40, 60_000, 'Too many enrollment attempts.'), async (req, res) => {
    const { group } = body(z.strictObject({ group: identifiers }), req.body)
    res.status(201).json({ id: await requestEnrollment(db, user(res).id, group) })
  })
  api.delete('/enrollment/requests/:id', access, async (req, res) => {
    await cancelEnrollment(db, user(res).id, body(identifiers, req.params.id))
    res.sendStatus(204)
  })
  api.post('/logout', async (req, res) => {
    const raw = studentToken(req.headers.cookie)
    if (raw) await db.run('DELETE FROM student_sessions WHERE digest=?', hash(raw))
    studentCookie(res, '', false)
    res.sendStatus(204)
  })
  api.post('/link-code', access, async (_req, res) => {
    const account = user(res)
    const issued = await db.transaction(async () => {
      if (!await db.one(`SELECT 1 FROM student_accounts a JOIN students s ON s.id=a.student_id
        WHERE s.id=? AND (s.owner='auriqade-independent-learners' OR a.verified_at IS NOT NULL)`,account.id))
        throw new Problem(409, 'Verify your email before creating a linking code.')
      return issueToken(db,'student-link',account.id,account.email,'',10*60_000)
    })
    if (!issued) throw new Problem(429,'Wait one minute before requesting another linking code.')
    res.json({ code:issued.raw, expires:issued.expires })
  })
  api.put('/preferences', async (req, res) => {
    const preferences = body(z.object({ reduceMotion: z.boolean() }).strict(), req.body)
    await db.run('UPDATE student_accounts SET preferences=? WHERE student_id=?', JSON.stringify(preferences), user(res).id)
    res.json(preferences)
  })
  api.put('/password', access, rateLimit({ windowMs: 60_000, limit: 12, keyGenerator: (_req, res) => user(res).id, message: { error: 'Too many attempts.' } }), async (req, res) => {
    const input = body(z.strictObject({ current: z.string().min(1).max(128), password, confirmPassword:password })
      .refine((data) => data.password===data.confirmPassword,'Passwords do not match.'), req.body)
    await changeAccountPassword(db,'student',user(res).id,input.current,input.password)
    // The password change revokes all previous devices before this fresh session.
    const live = await studentLogin(db,user(res).email,input.password)
    studentCookie(res, live, true)
    res.sendStatus(204)
  })
  api.get('/home', async (_req, res) => res.json(await studentHome(db, user(res))))
  api.get('/leaderboard/:group', async (req, res) => {
    const group = body(identifiers, req.params.group)
    const { month, metric } = body(z.object({ month: z.string().max(7).optional(), metric: z.enum(leaderboardMetrics).optional() }), req.query)
    res.json(await privateBoard(db, user(res), group, month, metric))
  })
  api.get('/library', async (_req, res) => res.json(await practice.library(user(res))))
  const personal = express.Router()
  personal.use(joinLimit,async (req,_res,next) => {
    await requireLearning(db,'quizAi')
    await verifiedLearner(db,req.headers.cookie)
    next()
  })
  personal.get('/',async (_req,res) => res.json(await listPersonalQuizzes(db,user(res).id)))
  personal.post('/',async (req,res) => {
    res.status(201).json({id:await savePersonalQuiz(db,user(res).id,body(personalQuizInput,req.body))})
  })
  personal.get('/:quiz',async (req,res) => {
    const quiz = await ownedPersonalQuiz(db,user(res).id,body(gameIdSchema,req.params.quiz))
    res.json({...quiz,questions:JSON.parse(quiz.questions)})
  })
  personal.put('/:quiz',async (req,res) => {
    res.json({id:await savePersonalQuiz(db,user(res).id,body(personalQuizInput,req.body),body(gameIdSchema,req.params.quiz))})
  })
  personal.post('/:quiz/duplicate',async (req,res) => {
    res.status(201).json({id:await duplicatePersonalQuiz(db,user(res).id,body(gameIdSchema,req.params.quiz))})
  })
  personal.patch('/:quiz',async (req,res) => {
    await archivePersonalQuiz(db,user(res).id,body(gameIdSchema,req.params.quiz),body(z.strictObject({archived:z.boolean()}),req.body).archived)
    res.sendStatus(204)
  })
  personal.delete('/:quiz',async (req,res) => {
    await deletePersonalQuiz(db,user(res).id,body(gameIdSchema,req.params.quiz))
    res.sendStatus(204)
  })
  personal.post('/:quiz/play',async (req,res) => {
    const params = body(z.strictObject({kind:z.enum(['solo','private']),mode:z.enum(practiceModes).default('classic')}),req.body)
    const id = await practice.createPersonal(user(res),body(gameIdSchema,req.params.quiz),params.kind,params.mode)
    res.status(201).json({id})
  })
  api.use('/my-quizzes',personal)
  api.post('/practice', joinLimit, async (req, res) => {
    const input = body(z.object({
      quiz: identifiers, group: identifiers, kind: z.enum(['solo', 'private']),
      mode: z.enum(practiceModes), seconds: z.number().int().optional(),
      topic: z.string().trim().max(120).optional(), retry: gameIdSchema.optional(),
    }).strict(), req.body)
    res.status(201).json({ id: await practice.create(user(res), input) })
  })
  api.post('/practice/join', joinLimit, async (req, res) => {
    const { pin } = body(z.object({ pin: z.string().regex(/^\d{6}$/) }), req.body)
    const id = await practice.join(user(res), pin)
    notify(id)
    res.json({ id })
  })
  api.get('/practice/:room', async (req, res) => {
    res.json(await practice.state(user(res), body(gameIdSchema, req.params.room)))
  })
  api.get('/practice/:room/review', async (req, res) => {
    res.json(await practice.review(user(res), body(gameIdSchema, req.params.room)))
  })
  api.post('/practice/:room/action', async (req, res) => {
    const room = body(gameIdSchema, req.params.room)
    const { action, index } = body(z.object({ action: z.enum(['start','next','close']), index: z.number().int().min(-1).max(500) }), req.body)
    await practice.action(user(res), room, action, index)
    notify(room)
    res.sendStatus(204)
  })
  api.post('/practice/:room/rematch', joinLimit, async (req, res) => {
    const room = body(gameIdSchema, req.params.room)
    const id = await practice.rematch(user(res), room)
    notify(room)
    res.status(201).json({ id })
  })
  return api
}
