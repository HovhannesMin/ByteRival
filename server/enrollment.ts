import { randomInt } from 'node:crypto'
import { controlSettings } from './control-policy'
import { consumeAccountToken } from './account-tokens'
import { hash, id, Problem, required, token, type DB } from './db'
import { linkLearner } from './learner-registration'

export const discoveryModes = ['private', 'closed', 'open'] as const
const discoverable = `FROM groups g JOIN courses c ON c.id=g.course_id JOIN lecturers l ON l.id=c.owner
 JOIN course_organizations co ON co.course_id=c.id JOIN organizations o ON o.id=co.organization_id
 JOIN organization_lecturers ol ON ol.organization_id=o.id AND ol.lecturer_id=c.owner
 JOIN group_discovery d ON d.group_id=g.id LEFT JOIN control_organization_settings os ON os.organization_id=o.id`
const activeGroup = 'g.archived=0 AND c.archived=0 AND o.archived=0 AND l.demo=0 AND COALESCE(os.suspended,0)=0'
const requests = `FROM student_enrollment_requests er JOIN groups g ON g.id=er.group_id
 JOIN courses c ON c.id=g.course_id LEFT JOIN course_organizations co ON co.course_id=c.id
 LEFT JOIN organizations o ON o.id=co.organization_id`
const summaries = `SELECT er.id,er.status,er.created,er.reviewed,er.reason,g.id AS group_id,g.name AS group_name,c.title AS course,o.name AS organization`
type Student = { id: string; email: string; first_name: string; last_name: string; display_name: string }
function verified(db: DB, account: string) {
  return db.one<Student>(`SELECT s.id,a.email,s.first_name,s.last_name,s.display_name
    FROM student_accounts a JOIN students s ON s.id=a.student_id
    WHERE a.student_id=? AND a.verified_at IS NOT NULL AND s.archived=0
    AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='student' AND b.account_id=a.student_id)`, account)
}
export async function enrollmentOptions(db: DB, account: string) {
  if (!(await controlSettings(db)).discovery || !await verified(db, account)) return []
  return db.all(`SELECT o.id AS organization_id,o.name AS organization,c.id AS course_id,c.title AS course,
    g.id AS group_id,g.name AS group_name,
    CASE WHEN COALESCE(os.enrollment,1)=0 THEN 'closed' ELSE d.visibility END AS visibility ${discoverable}
    WHERE ${activeGroup} AND COALESCE(os.visibility,'public')='public' AND d.visibility IN ('open','closed') ORDER BY o.name,c.title,g.name,g.id LIMIT 1000`)
}
export function studentRequests(db: DB, account: string) {
  return db.all(summaries+' '+requests+' WHERE er.account_id=? ORDER BY er.created DESC LIMIT 200', account)
}
function existingRoster(db: DB, account: string, owner: string) {
  return db.one<{ id: string; archived: number }>(`SELECT s.id,s.archived FROM students s WHERE s.owner=? AND (
    s.id=? OR EXISTS (SELECT 1 FROM student_account_links al WHERE al.account_id=? AND al.student_id=s.id AND al.owner=s.owner))`, owner, account, account)
}
export async function requestEnrollment(db: DB, account: string, group: string) {
  return db.transaction(async () => {
    const settings=await controlSettings(db)
    if (!settings.discovery || !settings.enrollment || settings.maintenance) throw new Problem(403,'Enrollment is currently closed.')
    if (!await verified(db, account)) throw new Problem(403, 'Verify your email to request enrollment.')
    const target = required(await db.one<{ owner: string }>(
      `SELECT c.owner ${discoverable} WHERE g.id=? AND ${activeGroup} AND COALESCE(os.visibility,'public')='public' AND COALESCE(os.enrollment,1)=1 AND d.visibility='open'`, group), 'Enrollment is unavailable for this group.')
    const roster = await existingRoster(db, account, target.owner)
    if (roster && !roster.archived && await db.one('SELECT 1 FROM memberships WHERE group_id=? AND student_id=? AND archived=0', group, roster.id))
      throw new Problem(409, 'You already belong to this group.')
    const pending = await db.one<{ id: string }>("SELECT id FROM student_enrollment_requests WHERE group_id=? AND account_id=? AND status='pending'", group, account)
    if (pending) return pending.id
    const count = await db.one<{ total: number }>(
      "SELECT count(*) AS total FROM student_enrollment_requests WHERE account_id=? AND (status='pending' OR created>?)", account, Date.now()-86_400_000)
    if ((count?.total ?? 0) >= 12) throw new Problem(429, 'Wait before requesting another group.')
    const request = id()
    await db.run("INSERT INTO student_enrollment_requests(id,group_id,account_id,status,created) VALUES (?,?,?,'pending',?)", request, group, account, Date.now())
    return request
  })
}
export async function cancelEnrollment(db: DB, account: string, request: string) {
  if (!(await db.run("UPDATE student_enrollment_requests SET status='cancelled',reviewed=? WHERE id=? AND account_id=? AND status='pending'",
    Date.now(), request, account)).changes) throw new Problem(404, 'Pending enrollment request not found.')
}
export async function lecturerRequests(db: DB, owner: string) {
  const history = await db.all(summaries + `,a.email,s.display_name AS name,a.verified_at AS verified
    ${requests} JOIN student_accounts a ON a.student_id=er.account_id JOIN students s ON s.id=a.student_id
    WHERE c.owner=? ORDER BY CASE WHEN er.status='pending' THEN 0 ELSE 1 END,er.created DESC LIMIT 200`, owner)
  const roster = await db.all('SELECT id,display_name AS name FROM students WHERE owner=? AND archived=0 ORDER BY display_name,id LIMIT 2000', owner)
  return { requests: history, roster }
}
type Review = { decision: 'approve' | 'reject'; record?: string; create?: boolean; confirmAmbiguous?: boolean; linkCode?: string; reason?: string }
async function enrollmentRecord(db: DB, owner: string, student: Student, input: Review) {
  const existing = await existingRoster(db, student.id, owner)
  if (existing) {
    if (existing.archived || input.record && input.record !== existing.id)
      throw new Problem(409, 'Review this student’s existing academic record before approval.')
    return existing.id
  }
  if (input.record) {
    if (!input.linkCode || input.create) throw new Problem(422, 'Ask the student for their one-time linking code.')
    const consent = await consumeAccountToken(db, 'student-link', input.linkCode)
    if (consent.subject !== student.id || consent.recipient !== student.email) throw new Problem(403, 'This linking code does not belong to that account.')
    await linkLearner(db, owner, input.record, student.id)
    return input.record
  }
  if (!input.create) throw new Problem(422, 'Choose an academic record or confirm this is a new student.')
  if (!input.confirmAmbiguous && await db.one(
    'SELECT 1 FROM students WHERE owner=? AND lower(trim(display_name))=lower(trim(?)) LIMIT 1',owner,student.display_name))
    throw new Problem(409, 'A roster record has the same name. Review it before creating a separate record.')
  const roster = id()
  await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)', roster, owner, student.first_name, student.last_name,
    student.display_name, randomInt(20), hash(token()), 0, Date.now())
  await linkLearner(db, owner, roster, student.id)
  return roster
}
export async function reviewEnrollment(db: DB, owner: string, request: string, input: Review, override=false) {
  await db.transaction(async () => {
    const entry = required(await db.one<{ account_id: string; group_id: string; status: string }>(`
      SELECT er.account_id,er.group_id,er.status FROM student_enrollment_requests er JOIN groups g ON g.id=er.group_id
      JOIN courses c ON c.id=g.course_id WHERE er.id=? AND c.owner=?`, request, owner))
    const status = input.decision === 'approve' ? 'approved' : 'rejected'
    if (entry.status === status) return
    if (entry.status !== 'pending') throw new Problem(409, 'This request has already changed.')
    if (input.decision === 'approve') {
      const student = await verified(db, entry.account_id)
      if (!student) throw new Problem(409, 'This student account is unavailable.')
      required(await db.one(`SELECT g.id ${discoverable} WHERE g.id=? AND c.owner=? AND ${activeGroup} AND ((d.visibility='open' AND COALESCE(os.enrollment,1)=1) OR ?=1)`, entry.group_id, owner,Number(override)),
        'Enrollment is unavailable for this group.')
      const roster = await enrollmentRecord(db, owner, student, input)
      await db.run(`INSERT INTO memberships(group_id,student_id,enrolled,archived) VALUES (?,?,?,0)
        ON CONFLICT(group_id,student_id) DO UPDATE SET archived=0`, entry.group_id, roster, Date.now())
    }
    const changed = await db.run("UPDATE student_enrollment_requests SET status=?,reviewed=?,reviewed_by=?,reason=? WHERE id=? AND status='pending'",
      status, Date.now(), override?null:owner, input.decision === 'reject' ? input.reason || null : null, request)
    if (!changed.changes) throw new Problem(409, 'This request has already changed.')
    if(!override) await db.run('INSERT INTO audit_logs VALUES (?,?,?,?,?,?)', id(), owner, 'enrollment-' + status, request, '{}', Date.now())
  })
}
