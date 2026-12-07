import { addOfficialCourses } from './academy'
import { accountLink, accountNotice, EmailDeliveryProblem, emailReady, publicAccountOrigin, queueAccountEmail,
  requireAccountEmail, sendAccountEmail } from './account-email'
import { consumeAccountToken, findAccountToken, issueToken, resetAge, verificationAge } from './account-tokens'
import { digestPassword, matchesPassword } from './credentials'
import { hash, id, Problem, required, type DB } from './db'
import { learnerOwner } from './learner-registration'
import { newStudentSession } from './student-auth'

export type AccountRole = 'lecturer' | 'student'
type LecturerApplication = {
  email: string; name: string; organization: string; password: string | null;
  status: 'unverified' | 'pending' | 'approved' | 'rejected'; verified: number | null
}
export function independentRegistration() { return process.env.BYTERIVAL_INDEPENDENT_REGISTRATION === '1' }
export function lecturerRegistration() { return process.env.BYTERIVAL_LECTURER_APPLICATIONS === '1' }
const invalid = 'This link is invalid, expired, or already used.'
const invalidInvite = 'This invitation is invalid, expired, or already used.'

export async function accountEvent(db: DB, actor: string | null, role: AccountRole, target: string, action: string) {
  await db.run('INSERT INTO platform_account_events(id,actor,target_role,target,action,created) VALUES (?,?,?,?,?,?)',
    id(), actor, role, target, action, Date.now())
}
export async function isPlatformAdmin(db: DB, lecturer: string) {
  return Boolean(await db.one('SELECT lecturer_id FROM platform_admins WHERE lecturer_id=?', lecturer))
}
async function deliverToken(db: DB, email: string, kind: 'lecturer-verification'|'student-activation'|'lecturer-reset'|'student-reset',
  issued: { raw: string; digest: string; expires: number } | undefined, path: string) {
  if (!issued) return
  try { await sendAccountEmail(email, kind, accountLink(path, issued.raw), issued.expires) }
  catch (error) {
    // A slow failed provider reply must not erase a subsequently issued token.
    if (!(error instanceof EmailDeliveryProblem && error.uncertain))
      await db.run('DELETE FROM account_tokens WHERE digest=?', issued.digest)
    throw error
  }
}
type TokenDelivery = Parameters<typeof deliverToken>
function queueToken(...args: TokenDelivery) {
  if (args[3] && !queueAccountEmail(() => deliverToken(...args)))
    console.warn(JSON.stringify({ event: 'account_email_delivery_capacity' }))
}

export async function applyLecturer(db: DB, input: { first_name: string; last_name: string; organization: string; email: string; password: string }) {
  if (!lecturerRegistration()) throw new Problem(404, 'Lecturer registration is currently closed.')
  requireAccountEmail()
  const password = await digestPassword(input.password)
  const issued = await db.transaction(async () => {
    if (await db.one('SELECT 1 FROM lecturers WHERE email=?', input.email)) return
    const previous = await db.one<LecturerApplication>('SELECT status FROM lecturer_applications WHERE email=?', input.email)
    if (previous && previous.status !== 'unverified') return
    const challenge = await issueToken(db, 'lecturer-verification', input.email, input.email, '', verificationAge())
    if (!challenge) return
    const now = Date.now()
    await db.run(`INSERT INTO lecturer_applications(email,name,organization,password,status,created,updated)
      VALUES (?,?,?,?,'unverified',?,?) ON CONFLICT(email) DO UPDATE SET
      name=excluded.name,organization=excluded.organization,password=excluded.password,updated=excluded.updated`,
    input.email, input.first_name + ' ' + input.last_name, input.organization, password, now, now)
    return challenge
  })
  queueToken(db, input.email, 'lecturer-verification', issued, '/account/verify/lecturer')
}

export async function resendLecturerVerification(db: DB, email: string) {
  if (!lecturerRegistration()) throw new Problem(404, 'Lecturer registration is currently closed.')
  requireAccountEmail()
  const issued = await db.transaction(async () => {
    const application = await db.one<LecturerApplication>('SELECT status FROM lecturer_applications WHERE email=?', email)
    if (application?.status !== 'unverified') return
    return issueToken(db, 'lecturer-verification', email, email, '', verificationAge())
  })
  queueToken(db, email, 'lecturer-verification', issued, '/account/verify/lecturer')
}
export async function verifyLecturerEmail(db: DB, raw: string, password: string) {
  const pending = await findAccountToken(db,'lecturer-verification',raw)
  const application = pending && await db.one<{password:string}>('SELECT password FROM lecturer_applications WHERE email=?',pending.subject)
  if (!await matchesPassword(password,application?.password) || !pending || !application)
    throw new Problem(400, 'This link or the application password is invalid.')
  return db.transaction(async () => {
    const record = await consumeAccountToken(db, 'lecturer-verification', raw)
    const now = Date.now()
    if (!(await db.run(`UPDATE lecturer_applications SET status='pending',verified=?,updated=?
      WHERE email=? AND status='unverified' AND password=?`, now, now, record.subject,application.password)).changes) throw new Problem(400, invalid)
    await accountEvent(db, null, 'lecturer', record.subject, 'email-verified')
  })
}
export async function reviewLecturer(db: DB, administrator: string, email: string, decision: 'approve'|'reject') {
  const approved = await db.transaction(async () => {
    if (!await isPlatformAdmin(db, administrator)) throw new Problem(403, 'Platform administrator access is required.')
    const application = required(await db.one<LecturerApplication>('SELECT * FROM lecturer_applications WHERE email=?', email))
    if (application.status !== 'pending' || !application.verified || !application.password)
      throw new Problem(409, 'This application is no longer awaiting approval.')
    const now = Date.now()
    if (decision === 'reject') {
      await db.run("UPDATE lecturer_applications SET status='rejected',password=NULL,updated=? WHERE email=?", now, email)
      await accountEvent(db, administrator, 'lecturer', email, 'application-rejected')
      return false
    }
    if (await db.one('SELECT 1 FROM lecturers WHERE email=?', email)) throw new Problem(409, 'This application cannot be approved.')
    const owner = id()
    await db.run('INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)', owner, email, application.name, application.password)
    await addOfficialCourses(db, owner)
    await db.run("UPDATE lecturer_applications SET status='approved',password=NULL,lecturer_id=?,updated=? WHERE email=?", owner, now, email)
    await accountEvent(db, administrator, 'lecturer', owner, 'application-approved')
    return true
  })
  if (approved) await accountNotice(email, 'lecturer-approved')
}
type Invite = { student_id: string; owner: string; recipient: string | null; expires: number; digest: string }
function readInvite(db: DB, digest: string) {
  return db.one<Invite>(`SELECT a.student_id,s.owner,a.recipient,a.expires,a.digest FROM student_activations a
    JOIN students s ON s.id=a.student_id JOIN lecturers l ON l.id=s.owner
    WHERE a.digest=? AND a.expires>? AND a.revoked IS NULL AND s.archived=0 AND s.owner<>?
    AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='lecturer' AND b.account_id=s.owner)
    AND NOT EXISTS (SELECT 1 FROM student_accounts x WHERE x.student_id=s.id)
    AND NOT EXISTS (SELECT 1 FROM student_account_links x WHERE x.student_id=s.id)
    AND (?=0 OR l.demo=0)`, digest, Date.now(), learnerOwner, Number(process.env.NODE_ENV === 'production'))
}
export async function beginAcademyActivation(db: DB, rawInvite: string, email: string) {
  requireAccountEmail()
  const issued = await db.transaction(async () => {
    const invite = await readInvite(db, hash(rawInvite))
    if (!invite?.recipient || invite.recipient !== email) throw new Problem(409, invalidInvite)
    if (await db.one('SELECT 1 FROM student_accounts WHERE email=?', email)) return
    return issueToken(db, 'student-activation', invite.student_id, email, invite.digest,
      Math.min(verificationAge(), invite.expires - Date.now()))
  })
  queueToken(db, email, 'student-activation', issued, '/account/verify/student')
}
export async function completeAcademyActivation(db: DB, raw: string, password: string) {
  if (!await findAccountToken(db, 'student-activation', raw)) throw new Problem(400, invalid)
  const digest = await digestPassword(password)
  return db.transaction(async () => {
    const challenge = await consumeAccountToken(db, 'student-activation', raw)
    const invite = await readInvite(db, challenge.payload)
    if (!invite || invite.student_id !== challenge.subject || invite.recipient !== challenge.recipient)
      throw new Problem(400, invalid)
    if (await db.one('SELECT 1 FROM student_accounts WHERE email=?', challenge.recipient))
      throw new Problem(409, 'Sign in to your existing student account and contact your lecturer to link it.')
    const now = Date.now()
    await db.run('INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,?,?)',
      invite.student_id, challenge.recipient, digest, now, now)
    await db.run('DELETE FROM student_activations WHERE student_id=?', invite.student_id)
    await db.run('INSERT INTO audit_logs VALUES (?,?,?,?,?,?)', id(), invite.owner, 'student-account-activated', invite.student_id, '{}', now)
    await accountEvent(db, null, 'student', invite.student_id, 'email-verified')
    return newStudentSession(db, invite.student_id)
  })
}

function accountQuery(role: AccountRole, byEmail: boolean) {
  if (role === 'lecturer') return `SELECT a.id,a.email,a.password FROM lecturers a
    WHERE ${byEmail ? 'a.email' : 'a.id'}=? AND a.id<>? AND (?=0 OR a.demo=0)
    AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='lecturer' AND b.account_id=a.id)`
  return `SELECT s.id,a.email,a.password FROM student_accounts a JOIN students s ON s.id=a.student_id JOIN lecturers l ON l.id=s.owner
    WHERE ${byEmail ? 'a.email' : 's.id'}=? AND s.id<>? AND (?=0 OR l.demo=0) AND s.archived=0
    AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='student' AND b.account_id=s.id)`
}
export function eligibleAccount(db: DB, role: AccountRole, key: string, byEmail = false) {
  return db.one<{ id: string; email: string; password: string }>(
    accountQuery(role, byEmail), key, learnerOwner, Number(process.env.NODE_ENV === 'production'))
}
export async function beginRecovery(db: DB, role: AccountRole, email: string) {
  requireAccountEmail()
  const purpose = role === 'lecturer' ? 'lecturer-reset' : 'student-reset'
  const issued = await db.transaction(async () => {
    const account = await eligibleAccount(db, role, email, true)
    if (!account) return
    return issueToken(db, purpose, account.id, email, hash(account.password), resetAge())
  })
  // Keep provider latency and rejections out of public and account-specific responses.
  queueToken(db, email, purpose, issued, '/account/reset/' + role)
}
async function revokeSessions(db: DB, role: AccountRole, account: string) {
  const statement = role === 'lecturer' ? 'DELETE FROM auth_sessions WHERE lecturer_id=?' : 'DELETE FROM student_sessions WHERE student_id=?'
  await db.run(statement, account)
  await db.run('DELETE FROM account_tokens WHERE purpose=? AND subject=?',
    role === 'lecturer' ? 'lecturer-reset' : 'student-reset', account)
}
async function updatePassword(db: DB, role: AccountRole, account: string, password: string, old: string) {
  const sql = role === 'lecturer' ? 'UPDATE lecturers SET password=? WHERE id=? AND password=?'
    : 'UPDATE student_accounts SET password=? WHERE student_id=? AND password=?'
  if (!(await db.run(sql, password, account, old)).changes) throw new Problem(409, 'Your password has already changed.')
  await revokeSessions(db, role, account)
}
export async function resetAccountPassword(db: DB, role: AccountRole, raw: string, password: string) {
  const purpose = role === 'lecturer' ? 'lecturer-reset' : 'student-reset'
  if (!await findAccountToken(db, purpose, raw)) throw new Problem(400, invalid)
  const digest = await digestPassword(password)
  const email = await db.transaction(async () => {
    const challenge = await consumeAccountToken(db, purpose, raw)
    const account = await eligibleAccount(db, role, challenge.subject)
    if (!account || account.email !== challenge.recipient || hash(account.password) !== challenge.payload)
      throw new Problem(400, invalid)
    await updatePassword(db, role, account.id, digest, account.password)
    await accountEvent(db, null, role, account.id, 'password-reset')
    return account.email
  })
  await accountNotice(email, 'password-changed')
}
export async function changeAccountPassword(db: DB, role: AccountRole, accountId: string, current: string, password: string) {
  const account = await eligibleAccount(db, role, accountId)
  if (!await matchesPassword(current, account?.password) || !account) throw new Problem(403, 'Current password is incorrect.')
  const digest = await digestPassword(password)
  await db.transaction(async () => {
    const currentAccount = await eligibleAccount(db, role, accountId)
    if (!currentAccount || currentAccount.password !== account.password) throw new Problem(409, 'Your password has already changed.')
    await updatePassword(db, role, account.id, digest, account.password)
    await accountEvent(db, null, role, account.id, 'password-changed')
  })
  await accountNotice(account.email, 'password-changed')
}
export async function setAccountBlocked(db: DB, administrator: string, role: AccountRole, account: string, blocked: boolean) {
  await db.transaction(async () => {
    if (!await isPlatformAdmin(db, administrator)) throw new Problem(403, 'Platform administrator access is required.')
    if (role === 'lecturer' && (account === learnerOwner || await isPlatformAdmin(db, account)))
      throw new Problem(409, 'An operator must manage platform administrators.')
    required(await db.one(role === 'lecturer' ? 'SELECT id FROM lecturers WHERE id=?' : 'SELECT student_id FROM student_accounts WHERE student_id=?', account))
    const result = blocked
      ? await db.run('INSERT INTO account_blocks(role,account_id,blocked) VALUES (?,?,?) ON CONFLICT(role,account_id) DO NOTHING',
        role, account, Date.now())
      : await db.run('DELETE FROM account_blocks WHERE role=? AND account_id=?', role, account)
    if (result.changes) {
      await revokeSessions(db, role, account)
      await accountEvent(db, administrator, role, account, blocked ? 'account-suspended' : 'account-restored')
    }
  })
}
export function publicCapabilities() {
  const ready = emailReady()
  return { independent: independentRegistration() && ready, lecturerApplications: lecturerRegistration() && ready, email: ready }
}
export function invitationUrl(code: string) {
  return publicAccountOrigin() + '/student/activate#code=' + encodeURIComponent(code)
}
