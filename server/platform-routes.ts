import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { textField } from '../shared/model'
import { accountEmail, capability, currentPassword, passwordFields, samePassword } from './credentials'
import { applyLecturer, beginRecovery, completeAcademyActivation, publicCapabilities, resendLecturerVerification, resetAccountPassword, verifyLecturerEmail } from './account-lifecycle'
import { hash, type DB } from './db'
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
  api.get('/capabilities', async (_req, res) => res.json(await publicCapabilities(db)))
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
