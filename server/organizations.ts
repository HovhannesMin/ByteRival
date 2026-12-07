import { id, Problem, required, type DB } from './db'
import { learnerOwner } from './learner-registration'
import type { discoveryModes } from './enrollment'

export async function organizationList(db: DB, actor: string, admin: boolean) {
  const organizations = await db.all(`SELECT o.*,CASE WHEN ?=1 OR ol.role='manager' THEN 1 ELSE 0 END AS manager
    FROM organizations o LEFT JOIN organization_lecturers ol ON ol.organization_id=o.id AND ol.lecturer_id=?
    WHERE ?=1 OR ol.lecturer_id IS NOT NULL ORDER BY o.name,o.id`, Number(admin), actor, Number(admin))
  const courses = await db.all(`SELECT c.id,c.title,co.organization_id FROM courses c LEFT JOIN course_organizations co ON co.course_id=c.id
    WHERE c.owner=? AND c.archived=0 ORDER BY c.title`, actor)
  const groups = await db.all(`SELECT g.id,g.name,c.title AS course,COALESCE(d.visibility,'private') AS visibility FROM groups g
    JOIN courses c ON c.id=g.course_id LEFT JOIN group_discovery d ON d.group_id=g.id
    WHERE c.owner=? AND c.archived=0 AND g.archived=0 ORDER BY c.title,g.name`, actor)
  return { organizations, courses, groups, admin }
}
type OrganizationInput = { name: string; description: string; archived: boolean }
async function canManage(db: DB, actor: string, admin: boolean, organization: string) {
  if (!admin && !await db.one("SELECT lecturer_id FROM organization_lecturers WHERE organization_id=? AND lecturer_id=? AND role='manager'", organization, actor))
    throw new Problem(403, 'Organization manager access is required.')
}
export async function saveOrganization(db: DB, actor: string, admin: boolean, input: OrganizationInput, organization?: string) {
  return db.transaction(async () => {
    if (organization) {
      await canManage(db, actor, admin, organization)
      required(await db.one('SELECT id FROM organizations WHERE id=?', organization))
      await db.run('UPDATE organizations SET name=?,description=?,archived=? WHERE id=?', input.name,input.description,Number(input.archived),organization)
      return organization
    }
    if (!admin) throw new Problem(403, 'Platform administrator access is required.')
    const newId = id()
    await db.run('INSERT INTO organizations VALUES (?,?,?,0)', newId, input.name, input.description)
    await db.run("INSERT INTO organization_lecturers VALUES (?,?,'manager')", newId, actor)
    return newId
  })
}
export async function setOrganizationLecturer(db: DB, actor: string, admin: boolean, organization: string, email: string, role: 'lecturer' | 'manager' | 'remove') {
  await db.transaction(async () => {
    await canManage(db, actor, admin, organization)
    const lecturer = required(await db.one<{ id: string }>('SELECT id FROM lecturers WHERE email=? AND demo=0 AND id<>?', email, learnerOwner))
    const current = await db.one<{ role: string }>('SELECT role FROM organization_lecturers WHERE organization_id=? AND lecturer_id=?', organization, lecturer.id)
    if (!admin && (role === 'manager' || current?.role === 'manager')) throw new Problem(403, 'Only platform administrators manage organization managers.')
    if (role === 'remove') await db.run('DELETE FROM organization_lecturers WHERE organization_id=? AND lecturer_id=?', organization, lecturer.id)
    else await db.run(`INSERT INTO organization_lecturers VALUES (?,?,?) ON CONFLICT(organization_id,lecturer_id) DO UPDATE SET role=excluded.role`,
      organization, lecturer.id, role)
  })
}
export async function setCourseOrganization(db: DB, owner: string, course: string, organization: string | null) {
  await db.transaction(async () => {
    required(await db.one('SELECT id FROM courses WHERE id=? AND owner=? AND archived=0', course, owner))
    if (!organization) { await db.run('DELETE FROM course_organizations WHERE course_id=?', course); return }
    required(await db.one(`SELECT o.id FROM organizations o JOIN organization_lecturers ol ON ol.organization_id=o.id
      WHERE o.id=? AND ol.lecturer_id=? AND o.archived=0`, organization, owner), 'Choose an authorized organization.')
    await db.run(`INSERT INTO course_organizations VALUES (?,?) ON CONFLICT(course_id) DO UPDATE SET organization_id=excluded.organization_id`, course, organization)
  })
}
export async function setGroupDiscovery(db: DB, owner: string, group: string, visibility: typeof discoveryModes[number]) {
  await db.transaction(async () => {
    required(await db.one('SELECT g.id FROM groups g JOIN courses c ON c.id=g.course_id WHERE g.id=? AND c.owner=? AND g.archived=0 AND c.archived=0', group, owner))
    await db.run(`INSERT INTO group_discovery VALUES (?,?) ON CONFLICT(group_id) DO UPDATE SET visibility=excluded.visibility`, group, visibility)
  })
}
