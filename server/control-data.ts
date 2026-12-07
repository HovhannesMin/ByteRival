import { z } from 'zod'
import sharp from 'sharp'
import { identifiers, textField } from '../shared/model'
import { id, Problem, required, type DB } from './db'
import { discoveryModes } from './enrollment'
import { activeGames, activePractice } from './control-policy'
import { learnerOwner } from './learner-registration'

const pageSize = 24
export const listInput = z.object({
  q: z.string().trim().max(100).default(''), status: z.string().trim().max(30).default(''),
  page: z.coerce.number().int().min(1).max(10000).default(1),
})
type Filter = z.infer<typeof listInput>
const like = (q: string) => '%' + q.toLowerCase().replace(/[!%_]/g,'!$&') + '%'
const memberships = `FROM memberships m WHERE m.archived=0 AND (m.student_id=s.id OR EXISTS (
  SELECT 1 FROM student_account_links l WHERE l.student_id=m.student_id AND l.account_id=s.id))`
const people = `FROM student_accounts u JOIN students s ON s.id=u.student_id LEFT JOIN account_blocks b ON b.role='student' AND b.account_id=s.id`
const lecturers = `FROM lecturers l LEFT JOIN account_blocks b ON b.role='lecturer' AND b.account_id=l.id`
const livingLecturer = `l.demo=0 AND l.id<>'${learnerOwner}'`
const orgs = `FROM organizations o LEFT JOIN control_organization_settings os ON os.organization_id=o.id`
const requests = `FROM student_enrollment_requests r JOIN student_accounts u ON u.student_id=r.account_id
  JOIN students s ON s.id=r.account_id JOIN groups g ON g.id=r.group_id JOIN courses c ON c.id=g.course_id
  JOIN lecturers l ON l.id=c.owner LEFT JOIN course_organizations co ON co.course_id=c.id LEFT JOIN organizations o ON o.id=co.organization_id`

export async function controlOverview(db: DB, since: number, until: number, online: number) {
  const now = Date.now()
  const summary = await db.one<Record<string,number>>(`SELECT
    (SELECT count(*) ${people}) AS registered,
    (SELECT count(*) ${people} WHERE u.verified_at IS NOT NULL) AS verified,
    (SELECT count(*) ${people} WHERE u.verified_at IS NULL) AS unverified,
    (SELECT count(*) FROM student_registration_links WHERE expires>?) AS pending_verification,
    (SELECT count(*) ${people} WHERE NOT EXISTS(SELECT 1 ${memberships})) AS independent,
    (SELECT count(*) FROM students WHERE owner<>?) AS academic,
    (SELECT count(*) ${lecturers} WHERE ${livingLecturer}) AS lecturers,
    (SELECT count(*) FROM organizations WHERE archived=0) AS organizations,
    (SELECT count(*) FROM courses WHERE owner<>?) AS courses,
    (SELECT count(*) FROM groups g JOIN courses c ON c.id=g.course_id WHERE c.owner<>?) AS groups,
    (SELECT count(*) FROM quizzes WHERE status='published') AS published,
    (SELECT count(*) FROM quizzes WHERE status='draft') AS drafts,
    (SELECT count(*) FROM quizzes WHERE status='archived') AS archived_quizzes,
    (SELECT count(*) FROM games g WHERE ${activeGames})+
      (SELECT count(*) FROM practice_rooms p WHERE ${activePractice} AND p.kind='private') AS live_rooms,
    (SELECT count(*) FROM games g WHERE NOT EXISTS(SELECT 1 FROM student_live_rooms r WHERE r.game_id=g.id)
      AND g.created>=? AND g.created<?) AS classrooms,
    (SELECT count(*) FROM student_live_rooms r JOIN games g ON g.id=r.game_id WHERE g.created>=? AND g.created<?)+
      (SELECT count(*) FROM practice_rooms WHERE kind='private' AND created>=? AND created<?) AS student_rooms,
    (SELECT count(*) FROM lecturer_applications WHERE status='pending') AS lecturer_requests,
    (SELECT count(*) FROM student_enrollment_requests WHERE status='pending') AS enrollment_requests,
    (SELECT count(*) FROM student_accounts WHERE verified_at>=? AND verified_at<?) AS newly_verified`,
    now,learnerOwner,learnerOwner,learnerOwner,now-43_200_000,now,since,until,since,until,since,until,since,until)
  const day=86_400_000
  const series=await db.all<{day:number;registrations:number;rooms:number;enrollments:number}>(`SELECT bucket AS day,
    SUM(registrations) AS registrations,SUM(rooms) AS rooms,SUM(enrollments) AS enrollments FROM (
      SELECT CAST((created-created%?)/? AS INTEGER) AS bucket,count(*) AS registrations,0 AS rooms,0 AS enrollments
        FROM student_accounts WHERE created>=? AND created<? GROUP BY 1
      UNION ALL SELECT CAST((created-created%?)/? AS INTEGER),0,count(*),0 FROM games WHERE created>=? AND created<? GROUP BY 1
      UNION ALL SELECT CAST((created-created%?)/? AS INTEGER),0,0,count(*) FROM student_enrollment_requests WHERE created>=? AND created<? GROUP BY 1
    ) entries GROUP BY bucket ORDER BY bucket`,day,day,since,until,day,day,since,until,day,day,since,until)
  const recent=await db.all('SELECT action,actor,target,reason,success,created FROM control_events WHERE category=? ORDER BY created DESC,id LIMIT 8','security')
  const byDay=new Map(series.map(row=>[row.day,row]))
  const days=Array.from({length:Math.ceil((until-since)/day)},(_,offset)=>{
    const bucket=since/day+offset
    return byDay.get(bucket)??{day:bucket,registrations:0,rooms:0,enrollments:0}
  })
  return { summary:{...summary,active_participants:online}, series:days, recent, since, until }
}

const listViews = {
  organizations: {
    select:`SELECT o.id,o.name,o.description,o.archived,os.website,COALESCE(os.visibility,'public') AS visibility,
      COALESCE(os.enrollment,1) AS enrollment,COALESCE(os.suspended,0) AS suspended,
      CASE WHEN os.logo IS NULL THEN 0 ELSE 1 END AS logo,
      (SELECT count(*) FROM organization_lecturers ol WHERE ol.organization_id=o.id) AS lecturers,
      (SELECT count(*) FROM course_organizations c WHERE c.organization_id=o.id) AS courses`,
    from:orgs, name:'o.name', state:"CASE WHEN o.archived=1 THEN 'archived' WHEN os.suspended=1 THEN 'suspended' ELSE 'active' END",
    order:'o.name,o.id',
  },
  lecturers: {
    select:`SELECT l.id,l.name,l.email,b.blocked,(SELECT count(*) FROM courses c WHERE c.owner=l.id) AS courses,
      (SELECT count(*) FROM auth_sessions a WHERE a.lecturer_id=l.id AND a.expires>0) AS sessions`,
    from:lecturers, name:"l.name || ' ' || l.email", state:"CASE WHEN b.blocked IS NULL THEN 'active' ELSE 'suspended' END",
    order:'l.name,l.id', fixed:livingLecturer,
  },
  applications: {
    select:'SELECT email AS id,email,name,organization,status,created,verified,updated',
    from:'FROM lecturer_applications', name:"name || ' ' || email", state:'status',
    order:"CASE WHEN status='pending' THEN 0 ELSE 1 END,updated DESC,email",
  },
  users: {
    select:`SELECT s.id,s.display_name AS name,u.email,u.created,u.verified_at,b.blocked,
      (SELECT count(*) ${memberships}) AS memberships,
      CASE WHEN EXISTS(SELECT 1 FROM student_accounts du WHERE du.student_id<>u.student_id AND lower(du.email)=lower(u.email))
        THEN 1 ELSE 0 END AS duplicate_email`,
    from:people, name:"s.display_name || ' ' || u.email", state:"CASE WHEN b.blocked IS NOT NULL THEN 'suspended' WHEN u.verified_at IS NOT NULL THEN 'verified' ELSE 'unverified' END",
    order:'u.created DESC,u.student_id',
  },
  pending: {
    select:'SELECT email AS id,email,first_name,last_name,created,expires',
    from:'FROM student_registration_links', name:"first_name || ' ' || last_name || ' ' || email", state:null, order:'created DESC,email',
  },
  courses: {
    select:`SELECT c.id,c.title,c.description,c.owner,c.color,c.archived,co.organization_id,o.name AS organization,l.name AS lecturer,
      (SELECT count(*) FROM groups g WHERE g.course_id=c.id) AS groups`,
    from:`FROM courses c JOIN lecturers l ON l.id=c.owner LEFT JOIN course_organizations co ON co.course_id=c.id
      LEFT JOIN organizations o ON o.id=co.organization_id`, name:'c.title',
    state:"CASE WHEN c.archived=1 THEN 'archived' ELSE 'active' END", order:'c.title,c.id', fixed:livingLecturer,
  },
  groups: {
    select:`SELECT g.id,g.name,g.description,g.color,g.archived,g.course_id,c.title AS course,c.owner,l.name AS lecturer,
      COALESCE(d.visibility,'private') AS visibility,(SELECT count(*) FROM memberships m WHERE m.group_id=g.id AND m.archived=0) AS members`,
    from:`FROM groups g JOIN courses c ON c.id=g.course_id JOIN lecturers l ON l.id=c.owner LEFT JOIN group_discovery d ON d.group_id=g.id`,
    name:"g.name || ' ' || c.title", state:"CASE WHEN g.archived=1 THEN 'archived' ELSE 'active' END", order:'g.name,g.id', fixed:livingLecturer,
  },
  enrollment: {
    select:`SELECT r.id,s.display_name AS applicant,o.name AS organization,c.title AS course,g.name AS name,r.status,
      l.name AS lecturer,r.created,r.reviewed`,
    from:requests,name:"s.display_name || ' ' || g.name",state:'r.status',order:'r.created DESC,r.id',
  },
  quizzes: {
    select:`SELECT q.id,q.title,q.status,l.name AS lecturer,c.title AS course,q.updated,
      CASE WHEN EXISTS(SELECT 1 FROM guest_quiz_permissions gp WHERE gp.quiz_id=q.id) THEN 1 ELSE 0 END AS guests,
      CASE WHEN EXISTS(SELECT 1 FROM student_live_permissions lp WHERE lp.quiz_id=q.id) THEN 1 ELSE 0 END AS student_live,
      CASE WHEN EXISTS(SELECT 1 FROM public_practice_permissions pp WHERE pp.quiz_id=q.id) THEN 1 ELSE 0 END AS solo`,
    from:'FROM quizzes q JOIN lecturers l ON l.id=q.owner JOIN courses c ON c.id=q.course_id',
    name:"q.title || ' ' || l.name",state:'q.status',order:'q.updated DESC,q.id',fixed:livingLecturer,
  },
  announcements: {
    select:'SELECT id,title,title_hy,message,message_hy,audience,organization_id,publish_at,archived',
    from:'FROM control_announcements',name:"title || ' ' || title_hy",
    state:"CASE WHEN archived=1 THEN 'archived' WHEN publish_at IS NULL THEN 'draft' ELSE 'scheduled' END",
    order:"CASE WHEN publish_at IS NULL THEN 1 ELSE 0 END,publish_at DESC,id",
  },
}
export const controlLists = Object.keys(listViews) as [keyof typeof listViews,...(keyof typeof listViews)[]]
export async function controlList(db: DB, view: keyof typeof listViews, input: Filter) {
  const { select,from,name,state,order } = listViews[view]
  const where = 'fixed' in listViews[view] ? listViews[view].fixed + ' AND ' : ''
  const status = input.status && state ? ' AND ' + state + '=?' : ''
  const values = [like(input.q), ...(status?[input.status]:[])]
  const rows = await db.all(`${select} ${from} WHERE ${where}lower(${name}) LIKE ? ESCAPE '!'${status}
    ORDER BY ${order} LIMIT ? OFFSET ?`,...values,pageSize+1,(input.page-1)*pageSize)
  return {rows:rows.slice(0,pageSize), more:rows.length>pageSize}
}

export async function controlEvents(db: DB, category: string, input: Filter) {
  const categories = category==='audit' ? "category='admin'" : 'category=?'
  const args = category==='audit'?[]:[category]
  const rows=await db.all(`SELECT action, actor, target, success, reason, created FROM control_events WHERE ${categories}
    AND lower(action) LIKE ? ESCAPE '!' ORDER BY created DESC,id LIMIT ? OFFSET ?`, ...args,like(input.q),pageSize+1,(input.page-1)*pageSize)
  return {rows:rows.slice(0,pageSize),more:rows.length>pageSize}
}

export async function controlUserDetail(db: DB, account: string) {
  const user=required(await db.one(`SELECT s.id,s.display_name AS name,u.email,u.verified_at,u.created,b.blocked ${people} WHERE s.id=?`,account))
  const groups=await db.all(`SELECT g.id,g.name,c.title AS course,m.enrolled FROM groups g JOIN courses c ON c.id=g.course_id
    JOIN memberships m ON m.group_id=g.id JOIN students s ON s.id=? WHERE m.archived=0 AND g.archived=0 AND c.archived=0
    AND (m.student_id=s.id OR EXISTS(SELECT 1 FROM student_account_links l WHERE l.student_id=m.student_id AND l.account_id=s.id))
    ORDER BY c.title,g.name LIMIT 100`,account)
  const recent=await db.all(`SELECT action,created FROM platform_account_events WHERE target_role='student' AND target=? ORDER BY created DESC LIMIT 30`,account)
  return {user,groups,recent}
}

export async function enrollmentRoster(db:DB,request:string,search:string) {
  const target=required(await db.one<{owner:string}>(
    `SELECT c.owner ${requests} WHERE r.id=? AND r.status='pending'`,request))
  const rows=await db.all(`SELECT s.id,s.display_name AS name FROM students s WHERE s.owner=? AND s.archived=0
    AND lower(s.display_name) LIKE ? ESCAPE '!' ORDER BY s.display_name,s.id LIMIT 24`,target.owner,like(search))
  return {rows}
}
export async function organizationDetail(db: DB, organization: string) {
  required(await db.one('SELECT id FROM organizations WHERE id=?',organization))
  const assigned=await db.all(`SELECT l.id,l.name,l.email FROM organization_lecturers ol JOIN lecturers l ON l.id=ol.lecturer_id
    WHERE ol.organization_id=? AND ${livingLecturer} ORDER BY l.name LIMIT 200`,organization)
  return {assigned}
}
const website = z.url().refine(value=>{const url=new URL(value);return ['https:','http:'].includes(url.protocol) && !url.username && !url.password}).nullable()
export const organizationInput = z.strictObject({name:textField(100),description:z.string().trim().max(500),
  website,visibility:z.enum(['public','private']),enrollment:z.boolean(),suspended:z.boolean(),archived:z.boolean()})
export async function manageOrganization(db: DB, input: z.infer<typeof organizationInput>, organization?: string, fresh:string=id()) {
  const key=organization ?? fresh
  if (organization) {
    required(await db.one('SELECT id FROM organizations WHERE id=?',organization))
    await db.run('UPDATE organizations SET name=?,description=?,archived=? WHERE id=?',input.name,input.description,Number(input.archived),key)
  } else await db.run('INSERT INTO organizations VALUES (?,?,?,?)',key,input.name,input.description,Number(input.archived))
  await db.run(`INSERT INTO control_organization_settings(organization_id,website,visibility,enrollment,suspended) VALUES (?,?,?,?,?)
    ON CONFLICT(organization_id) DO UPDATE SET website=excluded.website,visibility=excluded.visibility,enrollment=excluded.enrollment,suspended=excluded.suspended`,
    key,input.website,input.visibility,Number(input.enrollment),Number(input.suspended))
  return key
}

export async function setLecturerAssignment(db: DB, organization: string, lecturer: string, assigned: boolean) {
  required(await db.one('SELECT id FROM organizations WHERE id=?',organization))
  if (assigned) {
    await validateLecturer(db,lecturer)
    await db.run(`INSERT INTO organization_lecturers VALUES (?,?,'lecturer') ON CONFLICT(organization_id,lecturer_id) DO NOTHING`,organization,lecturer)
  } else {
    if (await db.one(`SELECT 1 FROM course_organizations co JOIN courses c ON c.id=co.course_id
      WHERE co.organization_id=? AND c.owner=? AND c.archived=0 LIMIT 1`,organization,lecturer))
      throw new Problem(409,'Move or archive this lecturer’s active organization courses first.')
    await db.run('DELETE FROM organization_lecturers WHERE organization_id=? AND lecturer_id=?',organization,lecturer)
  }
}
function validateLecturer(db: DB, lecturer: string) {
  return db.one(`SELECT l.id ${lecturers} WHERE ${livingLecturer} AND l.id=? AND b.blocked IS NULL`,lecturer)
    .then(row=>required(row,'Choose an active lecturer.'))
}
export async function organizationLogo(db: DB, organization: string, original: Buffer) {
  required(await db.one('SELECT id FROM organizations WHERE id=?',organization))
  if (original.length===0 || original.length>2*1024*1024) throw new Problem(413,'Choose a PNG, JPEG, or WebP under 2 MB.')
  let logo: Buffer
  try {
    const source=sharp(original,{limitInputPixels:4_000_000})
    const metadata=await source.metadata()
    if (!metadata.format || !['png','jpeg','webp'].includes(metadata.format) || (metadata.pages ?? 1)>1) throw Error()
    logo=await source.rotate().resize(256,256,{fit:'inside',withoutEnlargement:true}).webp({quality:84}).toBuffer()
  } catch {throw new Problem(422,'Choose a valid PNG, JPEG, or WebP logo.')}
  await db.run(`INSERT INTO control_organization_settings(organization_id,visibility,enrollment,suspended,logo) VALUES (?,'private',0,0,?)
    ON CONFLICT(organization_id) DO UPDATE SET logo=excluded.logo`,organization,logo)
}
const courseShape = { title:textField(100),description:z.string().trim().max(1200),color:z.string().regex(/^#[a-f0-9]{6}$/i),
  archived:z.boolean() }
export const courseInput = z.strictObject({...courseShape,lecturer:identifiers,organization:identifiers.nullable()})
export const groupInput = z.strictObject({name:textField(100),description:courseShape.description,color:courseShape.color,
  course:identifiers,visibility:z.enum(discoveryModes),archived:z.boolean()})
export async function manageCourse(db: DB, data: z.infer<typeof courseInput>, key?:string, fresh:string=id()) {
  const course=key??fresh
  await validateLecturer(db,data.lecturer)
  if (data.organization) required(await db.one(`SELECT o.id FROM organizations o JOIN organization_lecturers ol ON ol.organization_id=o.id
    WHERE o.id=? AND ol.lecturer_id=? AND o.archived=0`,data.organization,data.lecturer),'Assign the lecturer to this organization first.')
  if (key) {
    const current=required(await db.one<{owner:string}>('SELECT owner FROM courses WHERE id=? AND owner<>?',key,learnerOwner))
    if (data.lecturer!==current.owner && await db.one(`SELECT 1 FROM groups WHERE course_id=? UNION ALL SELECT 1 FROM quizzes WHERE course_id=?
      UNION ALL SELECT 1 FROM question_bank WHERE course_id=? LIMIT 1`,key,key,key))
      throw new Problem(409,'Courses with academic records stay with their original lecturer.')
    await db.run('UPDATE courses SET owner=?,title=?,description=?,color=?,archived=? WHERE id=?',
      data.lecturer,data.title,data.description,data.color,Number(data.archived),course)
  } else await db.run("INSERT INTO courses(id,owner,title,description,color,artwork,archived) VALUES (?,?,?,?,?,'code',?)",
    course,data.lecturer,data.title,data.description,data.color,Number(data.archived))
  if (data.organization) await db.run(`INSERT INTO course_organizations VALUES (?,?) ON CONFLICT(course_id) DO UPDATE SET organization_id=excluded.organization_id`,course,data.organization)
  else await db.run('DELETE FROM course_organizations WHERE course_id=?',course)
  return course
}
export async function manageGroup(db: DB, data: z.infer<typeof groupInput>, key?:string, fresh:string=id()) {
  const group=key??fresh
  required(await db.one('SELECT id FROM courses WHERE id=? AND owner<>? AND (archived=0 OR ?=1)',data.course,learnerOwner,Number(data.archived)),
    'Choose an active course.')
  if (key) {
    const current=required(await db.one<{course_id:string}>(`SELECT g.course_id FROM groups g JOIN courses c ON c.id=g.course_id
      WHERE g.id=? AND c.owner<>?`,key,learnerOwner))
    if (current.course_id!==data.course && await db.one(`SELECT 1 FROM memberships WHERE group_id=? UNION ALL SELECT 1 FROM assignments WHERE group_id=?
      UNION ALL SELECT 1 FROM student_enrollment_requests WHERE group_id=? UNION ALL SELECT 1 FROM practice_permissions WHERE group_id=? LIMIT 1`,key,key,key,key))
      throw new Problem(409,'Groups with academic records stay in their original course.')
    await db.run('UPDATE groups SET course_id=?,name=?,description=?,color=?,archived=? WHERE id=?',
      data.course,data.name,data.description,data.color,Number(data.archived),key)
  } else await db.run('INSERT INTO groups(id,course_id,name,description,color,archived) VALUES (?,?,?,?,?,?)',
    group,data.course,data.name,data.description,data.color,Number(data.archived))
  await db.run('INSERT INTO group_discovery VALUES (?,?) ON CONFLICT(group_id) DO UPDATE SET visibility=excluded.visibility',group,data.visibility)
  return group
}
