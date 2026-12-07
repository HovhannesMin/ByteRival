import express, { type RequestHandler, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { identifiers, textField } from '../shared/model'
import { accountEmail, capability, currentPassword, passwordFields, samePassword } from './credentials'
import { applyLecturer, beginRecovery, completeAcademyActivation, isPlatformAdmin, publicCapabilities, resendLecturerVerification, resetAccountPassword, reviewLecturer, setAccountBlocked, verifyLecturerEmail } from './account-lifecycle'
import { hash, Problem, type DB } from './db'
import { body, limit } from './http'
import { studentCookie } from './student-auth'

const role = z.enum(['student','lecturer'])
const invalid = 'Too many attempts. Try again in a minute.'
const keyed = () => rateLimit({
  windowMs: 60 * 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (req) => hash(String(req.body?.email ?? '').slice(0, 200).toLowerCase()),
  message: { error: invalid },
})
export function accountRoutes(db: DB) {
  const api = express.Router()
  const access = limit(30, 60_000, invalid)
  api.get('/capabilities', (_req, res) => res.json(publicCapabilities()))
  const lecturerRequests = keyed()
  api.post('/apply', access, lecturerRequests, async (req, res) => {
    const input = body(z.strictObject({ first_name:textField(60), last_name:textField(60), email:accountEmail,
      organization:z.string().trim().max(120).default(''), ...passwordFields }).refine(samePassword, 'Passwords do not match.'), req.body)
    await applyLecturer(db, input)
    res.sendStatus(202)
  })
  api.post('/verify/lecturer/resend', access, lecturerRequests, async (req, res) => {
    await resendLecturerVerification(db, body(z.strictObject({email:accountEmail}), req.body).email)
    res.sendStatus(202)
  })
  api.post('/verify/lecturer', access, async (req, res) => {
    const data = body(z.strictObject({ token:capability,password:currentPassword }),req.body)
    await verifyLecturerEmail(db, data.token,data.password)
    res.sendStatus(204)
  })
  api.post('/verify/student', access, async (req, res) => {
    const data = body(z.strictObject({ token:capability, ...passwordFields }).refine(samePassword, 'Passwords do not match.'), req.body)
    studentCookie(res, await completeAcademyActivation(db, data.token, data.password), true)
    res.sendStatus(204)
  })
  api.post('/forgot/:role', access, keyed(), async (req, res) => {
    const actorRole = body(role, req.params.role)
    await beginRecovery(db, actorRole, body(z.strictObject({email:accountEmail}),req.body).email)
    res.sendStatus(202)
  })
  api.post('/reset/:role', access, async (req, res) => {
    const actorRole = body(role, req.params.role)
    const data = body(z.strictObject({ token:capability, ...passwordFields }).refine(samePassword, 'Passwords do not match.'), req.body)
    await resetAccountPassword(db, actorRole, data.token, data.password)
    res.sendStatus(204)
  })
  return api
}
export function platformRoutes(db: DB, lecturer: (header?: string) => Promise<{ id: string } | undefined>) {
  const api = express.Router()
  const protect: RequestHandler = async (req, res, next) => {
    const actor = await lecturer(req.headers.cookie)
    if (!actor) throw new Problem(401, 'Sign in to continue.')
    if (!await isPlatformAdmin(db, actor.id)) throw new Problem(403, 'Platform administrator access is required.')
    res.locals.platformActor = actor.id
    next()
  }
  api.use(protect)
  const actor = (res: Response) => res.locals.platformActor as string
  api.get('/applications', async (req,res) => {
    const { page } = body(z.object({ page:z.coerce.number().int().min(1).max(10000).default(1) }),req.query)
    res.json(await db.all(`SELECT email,name,organization,status,updated FROM lecturer_applications
      ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,updated DESC,email LIMIT 50 OFFSET ?`, (page-1)*50))
  })
  api.post('/applications/review',limit(30,60_000,invalid),async (req,res) => {
    const data = body(z.strictObject({ email:accountEmail, decision:z.enum(['approve','reject']) }),req.body)
    await reviewLecturer(db,actor(res),data.email,data.decision)
    res.sendStatus(204)
  })
  api.get('/accounts/:role',async (req,res) => {
    const accountRole = body(role,req.params.role)
    const { search, page } = body(z.object({ search:z.string().trim().max(100).default(''),page:z.coerce.number().int().min(1).max(10000).default(1) }),req.query)
    const sql = accountRole === 'lecturer'
      ? `SELECT l.id,l.name,l.email,b.blocked FROM lecturers l LEFT JOIN account_blocks b ON b.role='lecturer' AND b.account_id=l.id
         WHERE l.demo=0 AND l.id<>'auriqade-independent-learners' AND lower(l.email) LIKE ? ORDER BY l.email LIMIT 50 OFFSET ?`
      : `SELECT s.id,s.display_name AS name,a.email,b.blocked FROM student_accounts a JOIN students s ON s.id=a.student_id
         LEFT JOIN account_blocks b ON b.role='student' AND b.account_id=s.id WHERE lower(a.email) LIKE ? ORDER BY a.email LIMIT 50 OFFSET ?`
    res.json(await db.all(sql, '%' + search.toLowerCase() + '%',(page-1)*50))
  })
  api.patch('/accounts/:role/:id',limit(30,60_000,invalid), async (req,res) => {
    await setAccountBlocked(db,actor(res),body(role,req.params.role),body(identifiers,req.params.id),
      body(z.strictObject({blocked:z.boolean()}),req.body).blocked)
    res.sendStatus(204)
  })
  api.get('/events',async (_req,res) => res.json(await db.all('SELECT action,target_role,created FROM platform_account_events ORDER BY created DESC LIMIT 100')))
  return api
}
