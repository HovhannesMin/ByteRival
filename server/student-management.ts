import { z } from 'zod'
import { id, Problem, required, type DB } from './db'
import { identifiers, textField } from '../shared/model'

export const recordTypes = ['students', 'groups', 'courses', 'quizzes'] as const
type RecordType = typeof recordTypes[number]
const ownedSource: Record<RecordType, string> = {
  students: 'students t', groups: 'groups t JOIN courses ON courses.id=t.course_id',
  courses: 'courses t', quizzes: 'quizzes t',
}
const ownedBy = (kind: RecordType) => kind === 'groups' ? 'courses.owner' : 't.owner'
const label: Record<RecordType, string> = { students: 'display_name', groups: 'name', courses: 'title', quizzes: 'title' }
const archived = (kind: RecordType) => kind === 'quizzes' ? "t.status='archived'" : 't.archived=1'
const dependencies: Record<RecordType, [string, string, string][]> = {
  students: [
    ['Group memberships', 'memberships', 'student_id=?'], ['Classroom participants', 'participants', 'student_id=? OR linked_student_id=?'],
    ['Student account', 'student_accounts', 'student_id=?'], ['Account invitation', 'student_activations', 'student_id=?'],
    ['Verified learner account', 'student_account_links', 'student_id=? OR account_id=?'],
    ['External roster identity', 'student_import_identities', 'student_id=?'],
  ],
  groups: [
    ['Group memberships', 'memberships', 'group_id=?'], ['Assignments', 'assignments', 'group_id=?'],
    ['Shared leaderboard', 'leaderboard_shares', 'group_id=?'], ['Practice permissions', 'practice_permissions', 'group_id=?'],
    ['Practice sessions', 'practice_rooms', 'group_id=?'], ['Enrollment history', 'student_enrollment_requests', 'group_id=?'],
  ],
  courses: [
    ['Groups', 'groups', 'course_id=?'], ['Quizzes', 'quizzes', 'course_id=?'], ['Bank questions', 'question_bank', 'course_id=?'],
  ],
  quizzes: [['Assignments', 'assignments', 'quiz_id=?'], ['Published snapshots', 'quiz_versions', 'quiz_id=?'],
    ['Practice permissions', 'practice_permissions', 'quiz_id=?'], ['Public practice permission', 'public_practice_permissions', 'quiz_id=?'],
    ['Guest quiz permission', 'guest_quiz_permissions', 'quiz_id=?']],
}
export async function deletionDependencies(db: Pick<DB, 'one'>, kind: RecordType, key: string) {
  const result = []
  for (const [name, table, predicate] of dependencies[kind]) {
    const row = await db.one<{ count: number }>(
      `SELECT count(*) AS count FROM ${table} WHERE ${predicate}`, ...(predicate.includes(' OR ') ? [key, key] : [key]))
    if (row?.count) result.push({ name, count: row.count })
  }
  return result
}
export async function archivedRecords(db: DB, owner: string) {
  const rows = []
  for (const kind of recordTypes) {
    const items = await db.all<{ id: string; name: string }>(`SELECT t.id,t.${label[kind]} AS name FROM ${ownedSource[kind]}
      WHERE ${ownedBy(kind)}=? AND ${archived(kind)} ORDER BY t.${label[kind]}`, owner)
    rows.push(...items.map((item) => ({ kind, ...item })))
  }
  return rows
}
export async function checkDeletion(db: DB, owner: string, kind: RecordType, key: string) {
  const item = required(await db.one<{ id: string; name: string }>(`SELECT t.id,t.${label[kind]} AS name FROM ${ownedSource[kind]}
    WHERE ${ownedBy(kind)}=? AND t.id=? AND ${archived(kind)}`, owner, key), 'Archived record unavailable.')
  const references = await deletionDependencies(db, kind, key)
  return { ...item, references, allowed: !references.length }
}
export async function permanentlyDelete(db: DB, owner: string, kind: RecordType, key: string, confirmation: string) {
  if (confirmation !== 'DELETE') throw new Problem(422, 'Type DELETE to confirm permanent deletion.')
  await db.transaction(async () => {
    const item = await checkDeletion(db, owner, kind, key)
    if (!item.allowed) throw new Problem(409, 'This record has dependencies and must remain archived.')
    if (kind === 'groups') await db.run('DELETE FROM group_discovery WHERE group_id=?', key)
    if (kind === 'courses') await db.run('DELETE FROM course_organizations WHERE course_id=?', key)
    await db.run(`DELETE FROM ${kind} WHERE id=?`, key)
    await db.run('INSERT INTO audit_logs VALUES (?,?,?,?,?,?)', id(), owner, 'permanent-delete', key, JSON.stringify({ kind }), Date.now())
  })
}

export const importStudent = z.object({
  first_name: textField(60), last_name: textField(60), display_name: z.string().trim().max(100).optional(),
  student_id: z.union([identifiers, z.literal('')]).optional(),
  external_id: z.string().trim().max(120).optional(),
})
type ImportRow = z.infer<typeof importStudent>
type Existing = { id: string; first_name: string; last_name: string; external_id: string | null }
export const normalizeIdentity = (value: string) => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
const nameKey = (row: Pick<ImportRow, 'first_name' | 'last_name'>) =>
  JSON.stringify([normalizeIdentity(row.first_name), normalizeIdentity(row.last_name)])
export async function planImport(db: DB, owner: string, input: unknown[]) {
  const existing = await db.all<Existing>(`SELECT s.id,s.first_name,s.last_name,x.external_id FROM students s
    LEFT JOIN student_import_identities x ON x.student_id=s.id WHERE s.owner=?`, owner)
  const byId = new Map(existing.map((row) => [row.id, row]))
  const byExternal = new Map(existing.filter((row) => row.external_id).map((row) => [row.external_id, row]))
  const names = new Set(existing.map(nameKey))
  const parsed = input.map((data) => importStudent.safeParse(data))
  const stableNames = new Map<string, string>()
  const conflicts = new Set<string>()
  for (const result of parsed) {
    if (!result.success) continue
    const student = result.data
    const name = nameKey(student)
    const keys = [
      student.student_id && 'id:' + student.student_id,
      student.external_id && 'external:' + normalizeIdentity(student.external_id),
    ].filter((key): key is string => Boolean(key))
    for (const key of keys) {
      if (stableNames.has(key) && stableNames.get(key) !== name) conflicts.add(key)
      stableNames.set(key, name)
    }
  }
  const seen = new Set<string>()
  const rows = parsed.map((result, index) => {
    const row = index + 2
    if (!result.success) return { row, status: 'invalid' as const }
    const student = result.data
    const name = nameKey(student)
    const external = student.external_id ? normalizeIdentity(student.external_id) : undefined
    const identity = student.student_id ? 'id:' + student.student_id : external ? 'external:' + external : 'name:' + name
    if (conflicts.has(identity) || (external && conflicts.has('external:' + external))) return { row, status: 'review' as const }
    if (seen.has(identity)) return { row, status: 'repeated' as const }
    seen.add(identity)
    const byStudentKey = student.student_id ? byId.get(student.student_id) : undefined
    const byExternalKey = external ? byExternal.get(external) : undefined
    const found = byStudentKey ?? byExternalKey
    if (found) return { row, status: found && nameKey(found) === name && (!byStudentKey || !byExternalKey || byStudentKey.id === byExternalKey.id)
      && (!student.student_id || found.id === student.student_id) ? 'existing' as const : 'review' as const }
    if (student.student_id || names.has(name)) return { row, status: 'review' as const }
    names.add(name)
    return { row, status: 'new' as const, student, external }
  })
  const counts = { new: 0, existing: 0, repeated: 0, review: 0, invalid: 0 }
  for (const row of rows) counts[row.status]++
  return { counts, rows }
}

export async function duplicateReport(db: Pick<DB, 'all' | 'one'>, owner: string) {
  const records = await db.all<Existing & { created: number; archived: number }>(
    `SELECT s.id,s.first_name,s.last_name,s.created,s.archived,x.external_id FROM students s
    LEFT JOIN student_import_identities x ON x.student_id=s.id WHERE s.owner=? ORDER BY s.created,s.id`, owner)
  const names = new Map<string, typeof records>()
  for (const record of records) {
    const key = nameKey(record)
    if (!names.has(key)) names.set(key, [])
    names.get(key)!.push(record)
  }
  const candidates = []
  for (const entries of names.values()) {
    if (entries.length < 2) continue
    const members = []
    for (const row of entries) {
      const groups = await db.all<{ group_id: string; archived: number }>(
        'SELECT group_id,archived FROM memberships WHERE student_id=? ORDER BY group_id', row.id)
      const references = await deletionDependencies(db, 'students', row.id)
      members.push({ id: row.id, created: row.created, archived: Boolean(row.archived), hasExternalIdentity: Boolean(row.external_id), groups, references })
    }
    const hasActivity = members.some((member) => member.references.some((entry) =>
      entry.name === 'Classroom participants' || entry.name === 'Student account'))
    candidates.push({ suggestedCanonical: members[0].id, members,
      classification: hasActivity ? 'name-match-with-protected-activity' : 'ambiguous-name-match',
      action: 'Review independently. Shared names do not establish identity.' })
  }
  return { examined: records.length, duplicateGroups: candidates.length, candidates }
}

export async function deleteConfirmedEmptyDuplicate(db: DB, owner: string, canonical: string, redundant: string, evidence: string) {
  if (canonical === redundant || evidence.trim().length < 20)
    throw new Problem(422, 'Provide distinct IDs and independent evidence of duplicate identity.')
  await db.transaction(async () => {
    const pair = await db.all<Existing & { archived: number }>(
      'SELECT id,first_name,last_name,archived FROM students WHERE owner=? AND id IN (?,?)', owner, canonical, redundant)
    const original = pair.find((row) => row.id === canonical && !row.archived)
    const duplicate = pair.find((row) => row.id === redundant)
    if (!original || !duplicate || nameKey(original) !== nameKey(duplicate))
      throw new Problem(409, 'The approved pair no longer matches the expected owner or identity.')
    const groups = (student: string) => db.all<{ group_id: string; archived: number }>(
      'SELECT group_id,archived FROM memberships WHERE student_id=? ORDER BY group_id', student)
    const approvedGroups = await groups(canonical)
    const duplicateGroups = await groups(redundant)
    const references = await deletionDependencies(db, 'students', redundant)
    if (references.some((item) => item.name !== 'Group memberships') ||
      duplicateGroups.some((group) => !approvedGroups.some((item) => item.group_id === group.group_id && item.archived <= group.archived)))
      throw new Problem(409, 'The redundant record has protected references or independent memberships.')
    await db.run('DELETE FROM memberships WHERE student_id=?', redundant)
    await db.run('DELETE FROM students WHERE id=? AND owner=?', redundant, owner)
    await db.run('INSERT INTO audit_logs VALUES (?,?,?,?,?,?)',
      id(), owner, 'delete-confirmed-empty-duplicate', redundant, JSON.stringify({ canonical, evidence }), Date.now())
  })
}
