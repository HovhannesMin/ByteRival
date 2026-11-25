import { useState, type FormEvent } from 'react'
import {
  BookOpen,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Code2,
  Download,
  FileUp,
  GraduationCap,
  Layers,
  Pencil,
  Plus,
  Radio,
  Rocket,
  Sparkles,
  Target,
  Trophy,
  Users,
} from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Papa from 'papaparse'
import {
  accents,
  artStyles,
  type Assignment,
  type Course,
  type Group,
  type Leader,
  type SessionSummary,
  type Student,
  type StudentProfile,
} from '../shared/model'
import { api, date, number, percent, saveFile } from './api'
import { CourseCard, LeaderRows, SessionRows } from './admin'
import { useResource, useWorkspace } from './state'
import {
  Alert,
  Avatar,
  avatarNames,
  Badge,
  CourseArt,
  Empty,
  ExternalCourse,
  Header,
  Modal,
  SeeAll,
  UploadInput,
} from './ui'

type StudentCode = { id: string; display_name: string; code: string }
type GroupPageData = {
  group: Group
  students: Student[]
  assignments: Assignment[]
  sessions: SessionSummary[]
  leaders: Leader[]
  difficulty: { name: string; accuracy: number; attempts: number }[]
}
const groupIcons = {
  users: Users,
  rocket: Rocket,
  sparkles: Sparkles,
  code: Code2,
  layers: Layers,
  target: Target,
}

function CourseForm({ course, close }: { course?: Course; close: () => void }) {
  const { refresh } = useWorkspace()
  const navigate = useNavigate()
  const [cover, setCover] = useState(course?.cover)
  const [error, setError] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const input = { ...Object.fromEntries(new FormData(e.currentTarget)), cover }
    try {
      const result = await api<{ id: string }>(
        course ? `/courses/${course.id}` : '/courses',
        course ? 'PUT' : 'POST',
        input,
      )
      refresh()
      close()
      if (!course) navigate(`/courses/${result.id}`)
    } catch (error) {
      setError((error as Error).message)
    }
  }
  return (
    <Modal title={course ? 'Edit course' : 'Add course'} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <label>
          Course title
          <input required name="title" defaultValue={course?.title} maxLength={120} />
        </label>
        <label>
          Description
          <textarea name="description" defaultValue={course?.description} rows={3} maxLength={1200} />
        </label>
        <div className="field-pair">
          <label>
            Accent color
            <input name="color" type="color" defaultValue={course?.color ?? accents[0]} />
          </label>
          <label>
            Original cover style
            <select name="artwork" defaultValue={course?.artwork ?? artStyles[0]}>
              {artStyles.map((style) => (
                <option key={style} value={style}>
                  {style[0].toUpperCase() + style.slice(1)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <UploadInput label="Custom course cover" value={cover} onChange={setCover} />
        <Alert>{error}</Alert>
        <button className="button primary">{course ? 'Save course' : 'Add course'}</button>
      </form>
    </Modal>
  )
}
export function Courses() {
  const { data } = useWorkspace()
  const [editing, setEditing] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [search, setSearch] = useState('')
  const visible = data.courses.filter(
    (c) => (showArchived || !c.archived) && c.title.toLowerCase().includes(search.toLowerCase()),
  )
  return (
    <>
      <Header
        title="Courses"
        description="Organize your classroom by course and cohort."
        actions={
          <button className="button primary" onClick={() => setEditing(true)}>
            <Plus size={18} /> Add course
          </button>
        }
      />
      <div className="filter-bar">
        <input
          aria-label="Search courses"
          placeholder="Search courses…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />{' '}
          Show archived
        </label>
      </div>
      {visible.length ? (
        <div className="course-grid">
          {visible.map((course) => (
            <CourseCard key={course.id} course={course} />
          ))}
        </div>
      ) : (
        <Empty title="No courses match" />
      )}
      {editing && <CourseForm close={() => setEditing(false)} />}
    </>
  )
}
function GroupForm({
  course,
  group,
  close,
  done,
}: {
  course: Course
  group?: Group
  close: () => void
  done?: () => void
}) {
  const { refresh } = useWorkspace()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  return (
    <Modal title={group ? 'Edit group' : 'Create group'} close={close}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = Object.fromEntries(new FormData(e.currentTarget))
          try {
            const result = await api<{ id: string }>(
              group ? `/groups/${group.id}` : '/groups',
              group ? 'PUT' : 'POST',
              { ...data, course_id: course.id, start_date: data.start_date || null },
            )
            refresh()
            done?.()
            close()
            if (!group) navigate(`/groups/${result.id}`)
          } catch (error) {
            setError((error as Error).message)
          }
        }}
      >
        <label>
          Group name
          <input
            name="name"
            required
            placeholder="Group 03"
            defaultValue={group?.name}
            maxLength={120}
          />
        </label>
        <label>
          Description
          <textarea name="description" rows={3} defaultValue={group?.description} maxLength={1200} />
        </label>
        <div className="field-pair">
          <label>
            Accent color
            <input type="color" name="color" defaultValue={group?.color ?? course.color} />
          </label>
          <label>
            Group icon
            <select name="icon" defaultValue={group?.icon ?? 'users'}>
              {Object.keys(groupIcons).map((icon) => (
                <option key={icon}>{icon}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="field-pair">
          <label>
            Start date
            <input name="start_date" type="date" defaultValue={group?.start_date ?? ''} />
          </label>
          <label>
            Timezone
            <input name="timezone" defaultValue={group?.timezone ?? 'Asia/Yerevan'} required />
          </label>
        </div>
        <Alert>{error}</Alert>
        <button className="button primary">{group ? 'Save group' : 'Create group'}</button>
      </form>
    </Modal>
  )
}
export function GroupCard({ group }: { group: Group }) {
  const Icon = groupIcons[group.icon as keyof typeof groupIcons] ?? Users
  return (
    <Link className="group-card panel" to={`/groups/${group.id}`}>
      <div className="group-card-top">
        <span
          className="metric-icon"
          style={{
            color: group.color,
            background: `color-mix(in srgb, ${group.color}, var(--panel) 87%)`,
          }}
        >
          <Icon size={22} />
        </span>
        {group.archived ? <Badge>Archived</Badge> : <ChevronRight size={18} />}
      </div>
      <h3>{group.name}</h3>
      <p>{group.description || group.course}</p>
      <div className="course-card-footer">
        <span>
          <Users size={15} />
          {group.students} students
        </span>
        <span>
          <ClipboardList size={15} />
          {group.completed} sessions
        </span>
      </div>
    </Link>
  )
}
export function CoursePage() {
  const { id } = useParams()
  const { data, refresh } = useWorkspace()
  const course = data.courses.find((c) => c.id === id)
  const [modal, setModal] = useState<'edit' | 'group' | null>(null)
  const [error, setError] = useState('')
  if (!course)
    return (
      <Empty title="Course unavailable">
        <Link to="/courses">Back to courses</Link>
      </Empty>
    )
  return (
    <>
      <Header
        title={course.title}
        description={course.description}
        breadcrumb={
          <>
            <Link to="/courses">Courses</Link>
            <ChevronRight size={14} />
            {course.title}
          </>
        }
        actions={
          <>
            <button className="button secondary" onClick={() => setModal('edit')}>
              <Pencil size={16} /> Edit course
            </button>
            {!course.archived && (
              <button className="button primary" onClick={() => setModal('group')}>
                <Plus size={17} /> Create group
              </button>
            )}
          </>
        }
      />
      <section className="course-banner panel">
        <CourseArt course={course} />
        <div>
          <span style={{ color: course.color }}>
            <BookOpen size={21} /> Course workspace
          </span>
          <h2>{course.title}</h2>
          <div className="course-card-footer">
            <span>
              <Users size={16} />
              {course.groups} groups
            </span>
            <span>
              <GraduationCap size={16} />
              {course.students} students
            </span>
            <span>
              <ClipboardList size={16} />
              {course.quizzes} quizzes
            </span>
          </div>
          {course.url && <ExternalCourse url={course.url} />}
        </div>
      </section>
      <section className="section">
        <div className="section-head">
          <div>
            <h2>Student groups</h2>
            <p>Each group keeps its own roster and ranked results.</p>
          </div>
        </div>
        {data.groups.some((g) => g.course_id === course.id) ? (
          <div className="course-grid">
            {data.groups
              .filter((g) => g.course_id === course.id)
              .map((group) => (
                <GroupCard key={group.id} group={group} />
              ))}
          </div>
        ) : (
          <Empty
            title="No groups yet"
            description="Create a group to enroll students and host sessions."
          />
        )}
      </section>
      <div className="section">
        <button
          className="button secondary"
          onClick={async () => {
            try {
              await api(`/courses/${course.id}/archive`, 'PATCH', { archived: !course.archived })
              refresh()
            } catch (error) {
              setError((error as Error).message)
            }
          }}
        >
          {course.archived ? 'Restore course' : 'Archive course'}
        </button>
        <Alert>{error}</Alert>
      </div>
      {modal === 'edit' && <CourseForm course={course} close={() => setModal(null)} />}
      {modal === 'group' && <GroupForm course={course} close={() => setModal(null)} />}
    </>
  )
}
export function Groups() {
  const { data } = useWorkspace()
  const [query, setQuery] = useState('')
  const [course, setCourse] = useState('')
  const [archived, setArchived] = useState(false)
  const [creating, setCreating] = useState(false)
  const activeCourses = data.courses.filter((c) => !c.archived)
  const visible = data.groups.filter(
    (g) =>
      (archived || (!g.archived && activeCourses.some((c) => c.id === g.course_id))) &&
      (!course || g.course_id === course) &&
      `${g.name} ${g.course}`.toLowerCase().includes(query.toLowerCase()),
  )
  const selected = activeCourses.find((c) => c.id === course) ?? activeCourses[0]
  return (
    <>
      <Header
        title="My Groups"
        description="Open a cohort to manage students, host quizzes, and review results."
        actions={
          selected && (
            <button className="button primary" onClick={() => setCreating(true)}>
              <Plus size={17} /> Create group
            </button>
          )
        }
      />
      <div className="filter-bar">
        <input
          placeholder="Search groups…"
          aria-label="Search groups"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Filter by course" value={course} onChange={(e) => setCourse(e.target.value)}>
          <option value="">All courses</option>
          {data.courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <label className="checkbox-label">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />{' '}
          Show archived
        </label>
      </div>
      {!visible.length && <Empty title="No groups match" />}
      {data.courses
        .filter((c) => visible.some((g) => g.course_id === c.id))
        .map((c) => (
          <section className="section" key={c.id}>
            <div className="section-head">
              <h2>{c.title}</h2>
            </div>
            <div className="course-grid">
              {visible
                .filter((g) => g.course_id === c.id)
                .map((g) => (
                  <GroupCard key={g.id} group={g} />
                ))}
            </div>
          </section>
        ))}
      {creating && selected && <GroupForm course={selected} close={() => setCreating(false)} />}
    </>
  )
}

function StudentForm({
  group,
  student,
  close,
  done,
}: {
  group?: Group
  student?: Student
  close: () => void
  done: (codes?: StudentCode[]) => void
}) {
  const { data, refresh } = useWorkspace()
  const [error, setError] = useState('')
  return (
    <Modal title={student ? 'Edit student' : 'Add student'} close={close}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const fields = Object.fromEntries(new FormData(e.currentTarget))
          try {
            const result = await api<StudentCode>(
              student ? `/students/${student.id}` : '/students',
              student ? 'PUT' : 'POST',
              { ...fields, group_id: group?.id || fields.group_id || undefined },
            )
            refresh()
            close()
            done(student ? undefined : [result])
          } catch (error) {
            setError((error as Error).message)
          }
        }}
      >
        <div className="field-pair">
          <label>
            First name
            <input name="first_name" defaultValue={student?.first_name} required maxLength={60} />
          </label>
          <label>
            Last name
            <input name="last_name" defaultValue={student?.last_name} required maxLength={60} />
          </label>
        </div>
        <label>
          Display name <span className="subtle">Optional</span>
          <input name="display_name" defaultValue={student?.display_name} maxLength={100} />
        </label>
        {!group && !student && (
          <label>
            Group
            <select name="group_id">
              <option value="">No group yet</option>
              {data.groups
                .filter((g) => !g.archived)
                .map((g) => (
                  <option value={g.id} key={g.id}>
                    {g.course} · {g.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <Alert>{error}</Alert>
        <button className="button primary">{student ? 'Save student' : 'Add student'}</button>
      </form>
    </Modal>
  )
}
function Codes({ rows, close }: { rows: StudentCode[]; close: () => void }) {
  return (
    <Modal title={rows.length === 1 ? 'Student access code' : 'Student access codes'} close={close}>
      <p className="subtle">
        Share each code privately with its student. Save this list before closing.
      </p>
      <div className="codes-list">
        {rows.map((s) => (
          <div key={s.id}>
            <strong>{s.display_name}</strong>
            <code>{s.code}</code>
          </div>
        ))}
      </div>
      <div className="header-actions">
        <button
          className="button secondary"
          onClick={() =>
            saveFile(
              'student-access-codes.csv',
              Papa.unparse(
                rows.map((s) => ({ Student: s.display_name, Code: s.code })),
                { escapeFormulae: true },
              ),
            )
          }
        >
          <Download size={17} /> Download codes
        </button>
        <button className="button primary" onClick={close}>
          Done
        </button>
      </div>
    </Modal>
  )
}
export function StudentTable({
  students,
  group,
  reload,
}: {
  students: Student[]
  group?: Group
  reload?: () => void
}) {
  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState(false)
  const [error, setError] = useState('')
  const shown = students.filter(
    (s) =>
      (archived || (!s.archived && !s.membership_archived)) &&
      s.display_name.toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <>
      <div className="filter-bar">
        <input
          aria-label="Search students"
          placeholder="Search students…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="checkbox-label">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />{' '}
          Show archived
        </label>
      </div>
      <Alert>{error}</Alert>
      {shown.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Character</th>
                <th>Enrolled</th>
                <th>Status</th>
                {group && <th>Membership</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link className="table-person" to={`/students/${s.id}`}>
                      <Avatar value={s.avatar} size={39} />
                      {s.display_name}
                    </Link>
                  </td>
                  <td>{avatarNames[s.avatar]}</td>
                  <td>{date(s.enrolled ?? s.created)}</td>
                  <td>
                    <Badge tone={s.archived || s.membership_archived ? 'neutral' : 'live'}>
                      {s.archived || s.membership_archived ? 'Archived' : 'Active'}
                    </Badge>
                  </td>
                  {group && (
                    <td>
                      <button
                        className="text-button"
                        disabled={Boolean(s.archived)}
                        onClick={async () => {
                          try {
                            await api(`/groups/${group.id}/members/${s.id}`, 'PUT', {
                              archived: !s.membership_archived,
                            })
                            reload?.()
                          } catch (error) {
                            setError((error as Error).message)
                          }
                        }}
                      >
                        {s.membership_archived ? 'Restore membership' : 'Archive membership'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No students to display" />
      )}
    </>
  )
}
export function Students() {
  const list = useResource<Student[]>('/students')
  const [add, setAdd] = useState(false)
  const [codes, setCodes] = useState<StudentCode[]>([])
  return (
    <>
      <Header
        title="Students"
        description="Manage permanent student profiles and private access codes."
        actions={
          <button className="button primary" onClick={() => setAdd(true)}>
            <Plus size={17} /> Add student
          </button>
        }
      />
      <section className="panel">
        <Alert>{list.error}</Alert>
        {list.data ? (
          <StudentTable students={list.data} />
        ) : (
          !list.error && <p role="status">Loading students…</p>
        )}
      </section>
      {add && (
        <StudentForm
          close={() => setAdd(false)}
          done={(rows) => {
            list.refresh()
            setCodes(rows ?? [])
          }}
        />
      )}
      {codes.length > 0 && <Codes rows={codes} close={() => setCodes([])} />}
    </>
  )
}
function RosterImport({
  group,
  close,
  done,
}: {
  group: Group
  close: () => void
  done: (students: StudentCode[]) => void
}) {
  const [error, setError] = useState('')
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Import students" close={close}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!file) return
          setError('')
          setBusy(true)
          try {
            if (file.size > 1_000_000) throw new Error('Choose a CSV under 1 MB.')
            const parsed = Papa.parse(await file.text(), {
              header: true,
              skipEmptyLines: 'greedy',
              transformHeader: (header) => header.trim(),
            })
            if (parsed.errors.length) throw new Error(parsed.errors[0].message)
            const students = await api<StudentCode[]>('/students/import', 'POST', {
              group_id: group.id,
              students: parsed.data,
            })
            close()
            done(students)
          } catch (error) {
            setError((error as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <p>Import first names, last names, and optional display names from a CSV.</p>
        <button
          type="button"
          className="text-button"
          onClick={() =>
            saveFile(
              'quiz-arena-roster-template.csv',
              'first_name,last_name,display_name\nArpi,Cloudvale,Arpi C.\n',
            )
          }
        >
          Download roster template
        </button>
        <label>
          Roster CSV
          <input
            type="file"
            accept=".csv,text/csv"
            required
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        </label>
        <Alert>{error}</Alert>
        <button className="button primary" disabled={busy || !file}>
          <FileUp size={17} /> {busy ? 'Importing…' : 'Import roster'}
        </button>
      </form>
    </Modal>
  )
}
function Enroll({
  group,
  roster,
  close,
  done,
}: {
  group: Group
  roster: Student[]
  close: () => void
  done: () => void
}) {
  const list = useResource<Student[]>('/students')
  const active = new Set(roster.filter((s) => !s.membership_archived).map((s) => s.id))
  const available = list.data?.filter((s) => !s.archived && !active.has(s.id)) ?? []
  const [error, setError] = useState('')
  return (
    <Modal title="Enroll an existing student" close={close}>
      <Alert>{list.error}</Alert>
      {list.data && !available.length ? (
        <Empty title="All active students are enrolled" />
      ) : (
        <form
          className="form-stack"
          onSubmit={async (e) => {
            e.preventDefault()
            const student = new FormData(e.currentTarget).get('student')
            try {
              await api(`/groups/${group.id}/members/${student}`, 'PUT', { archived: false })
              done()
              close()
            } catch (error) {
              setError((error as Error).message)
            }
          }}
        >
          <label>
            Student
            <select name="student" required>
              <option value="">Select a student</option>
              {available.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.display_name}
                </option>
              ))}
            </select>
          </label>
          <Alert>{error}</Alert>
          <button className="button primary">Enroll student</button>
        </form>
      )}
    </Modal>
  )
}
export function GroupPage() {
  const { id } = useParams()
  const { data, refresh } = useWorkspace()
  const resource = useResource<GroupPageData>(`/groups/${id}`)
  const [search, setSearch] = useSearchParams()
  const [modal, setModal] = useState<'add' | 'import' | 'edit' | 'enroll' | null>(null)
  const [codes, setCodes] = useState<StudentCode[]>([])
  const [error, setError] = useState('')
  const tab = search.get('tab') ?? 'overview'
  const reload = () => {
    refresh()
    resource.refresh()
  }
  if (!resource.data)
    return resource.error ? (
      <Empty title="Group unavailable" description={resource.error} />
    ) : (
      <p role="status">Loading group…</p>
    )
  const { group, students, assignments, sessions, leaders, difficulty } = resource.data
  const course = data.courses.find((c) => c.id === group.course_id)
  const available = !group.archived && !course?.archived
  const completed = sessions.filter((s) => s.completed)
  const active = sessions.filter((s) => !s.completed && s.phase !== 'CANCELLED')
  const tabs = [
    ['overview', 'Overview'],
    ['students', 'Students'],
    ['quizzes', 'Quizzes'],
    ['history', 'Quiz History'],
    ['leaderboard', 'Leaderboard'],
    ['analytics', 'Analytics'],
    ['settings', 'Settings'],
  ]
  const createLink = `/quizzes/new?course=${group.course_id}&group=${group.id}`
  const hostLink = `/quizzes?group=${group.id}&status=published`
  return (
    <>
      <Header
        title={group.name}
        description={`${group.course}${group.description ? ` · ${group.description}` : ''}`}
        breadcrumb={
          <>
            <Link to="/courses">Courses</Link>
            <ChevronRight size={14} />
            <Link to={`/courses/${group.course_id}`}>{group.course}</Link>
          </>
        }
        actions={
          available && (
            <>
              <Link to={createLink} className="button secondary">
                <Plus size={17} /> Create quiz
              </Link>
              <Link to={hostLink} className="button primary">
                <Radio size={17} /> Host quiz
              </Link>
            </>
          )
        }
      />
      <nav className="tabs" aria-label="Group sections">
        {tabs.map(([key, label]) => (
          <button
            type="button"
            aria-current={tab === key ? 'page' : undefined}
            key={key}
            className={tab === key ? 'selected' : ''}
            onClick={() => setSearch(key === 'overview' ? {} : { tab: key })}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === 'overview' && (
        <>
          <div className="metric-grid group-metrics">
            <article className="metric">
              <span className="metric-icon violet">
                <Users size={20} />
              </span>
              <div>
                <strong>{group.students}</strong>
                <span>Students</span>
              </div>
            </article>
            <article className="metric">
              <span className="metric-icon blue">
                <ClipboardList size={20} />
              </span>
              <div>
                <strong>{group.completed}</strong>
                <span>Completed sessions</span>
              </div>
            </article>
            <article className="metric">
              <span className="metric-icon teal">
                <Target size={20} />
              </span>
              <div>
                <strong>{percent(group.accuracy)}</strong>
                <span>Average accuracy</span>
              </div>
            </article>
          </div>
          <div className="workspace-insights section">
            <section className="panel">
              <div className="section-head">
                <h2>Recent activity</h2>
              </div>
              {active.length || completed.length ? (
                <SessionRows rows={[...active, ...completed.slice(0, 4)]} />
              ) : (
                <Empty title="No recent activity" />
              )}
            </section>
            <section className="panel">
              <div className="section-head">
                <h2>Group Top 5</h2>
                <SeeAll to={`/leaderboards/${group.id}`}>Leaderboard</SeeAll>
              </div>
              {leaders.length ? (
                <LeaderRows rows={leaders.slice(0, 5)} profile />
              ) : (
                <Empty title="No ranked results yet" />
              )}
            </section>
          </div>
        </>
      )}
      {tab === 'students' && (
        <section className="panel">
          <div className="section-head">
            <h2>Group roster</h2>
            <div className="header-actions">
              <a className="button secondary" href={`/api/groups/${group.id}/roster.csv`}>
                <Download size={17} /> Export
              </a>
              {available && (
                <>
                  <button className="button secondary" onClick={() => setModal('import')}>
                    <FileUp size={17} /> Import CSV
                  </button>
                  <button className="button secondary" onClick={() => setModal('enroll')}>
                    Enroll existing
                  </button>
                  <button className="button primary" onClick={() => setModal('add')}>
                    <Plus size={17} /> Add student
                  </button>
                </>
              )}
            </div>
          </div>
          <StudentTable students={students} group={group} reload={reload} />
        </section>
      )}
      {tab === 'quizzes' && (
        <section className="panel">
          <div className="section-head">
            <h2>Assigned quizzes</h2>
            <Link className="button secondary" to={hostLink}>
              Quiz library
            </Link>
          </div>
          {assignments.length ? (
            <div className="flex-list">
              {assignments.map((a) => (
                <Link
                  className="file-row"
                  key={a.id}
                  to={`/quizzes/${a.quiz_id}/edit?group=${group.id}`}
                >
                  <ClipboardList size={19} />
                  <span>
                    <strong>{a.title}</strong>
                    <small>{a.name}</small>
                  </span>
                  <Badge tone={a.status === 'published' ? 'live' : 'neutral'}>{a.status}</Badge>
                  <ChevronRight size={16} />
                </Link>
              ))}
            </div>
          ) : (
            <Empty title="No quiz assignments" />
          )}
        </section>
      )}
      {tab === 'history' && (
        <section className="panel">
          <div className="section-head">
            <h2>Quiz history</h2>
          </div>
          {completed.length ? <SessionRows rows={completed} /> : <Empty title="No completed sessions" />}
        </section>
      )}
      {tab === 'leaderboard' && <LeaderboardContent group={group} />}
      {tab === 'analytics' && (
        <>
          <Analytics sessions={completed} />
          {completed.length > 0 && (
            <div className="analytics-grid section">
              <BarChart
                title="Most challenging questions"
                max={100}
                rows={difficulty.map((q) => ({
                  name: q.name,
                  value: q.accuracy * 100,
                  detail: `${percent(q.accuracy)} · ${q.attempts}`,
                }))}
              />
              <section className="panel">
                <div className="section-head">
                  <div>
                    <h2>Historical top performers</h2>
                    <p>
                      {completed.length} completed sessions ·{' '}
                      {percent(completed.length / Math.max(1, sessions.length))} completion
                    </p>
                  </div>
                </div>
                {leaders.length ? (
                  <LeaderRows rows={leaders.slice(0, 5)} profile />
                ) : (
                  <Empty title="No ranked results yet" />
                )}
              </section>
            </div>
          )}
        </>
      )}
      {tab === 'settings' && (
        <section className="panel">
          <div className="section-head">
            <div>
              <h2>Group settings</h2>
              <p>
                {group.timezone} {group.start_date && `· Started ${date(group.start_date)}`}
              </p>
            </div>
          </div>
          <div className="header-actions">
            {course && (
              <button className="button secondary" onClick={() => setModal('edit')}>
                <Pencil size={16} /> Edit group
              </button>
            )}
            <button
              className="button secondary"
              onClick={async () => {
                try {
                  await api(`/groups/${group.id}/archive`, 'PATCH', { archived: !group.archived })
                  reload()
                } catch (error) {
                  setError((error as Error).message)
                }
              }}
            >
              {group.archived ? 'Restore group' : 'Archive group'}
            </button>
          </div>
          <Alert>{error}</Alert>
        </section>
      )}
      {modal === 'edit' && course && (
        <GroupForm course={course} group={group} close={() => setModal(null)} done={resource.refresh} />
      )}
      {modal === 'add' && (
        <StudentForm
          group={group}
          close={() => setModal(null)}
          done={(rows) => {
            reload()
            setCodes(rows ?? [])
          }}
        />
      )}
      {modal === 'import' && (
        <RosterImport
          group={group}
          close={() => setModal(null)}
          done={(rows) => {
            reload()
            setCodes(rows)
          }}
        />
      )}
      {modal === 'enroll' && (
        <Enroll group={group} roster={students} close={() => setModal(null)} done={reload} />
      )}
      {codes.length > 0 && <Codes rows={codes} close={() => setCodes([])} />}
    </>
  )
}
export function Analytics({ sessions }: { sessions: SessionSummary[] }) {
  const latest = [...sessions].slice(0, 12).reverse()
  return latest.length ? (
    <section className="analytics-grid">
      <BarChart
        title="Participation by session"
        rows={latest.map((x) => ({
          name: date(x.completed!),
          value: x.players,
          detail: `${x.players} students`,
        }))}
      />
      <BarChart
        title="Accuracy over time"
        rows={latest.map((x) => ({
          name: date(x.completed!),
          value: x.accuracy * 100,
          detail: percent(x.accuracy),
        }))}
        max={100}
      />
      <BarChart
        title="Average score progression"
        rows={latest.map((x) => ({
          name: date(x.completed!),
          value: x.average,
          detail: `${number(x.average)} pts`,
        }))}
      />
    </section>
  ) : (
    <Empty title="Analytics will appear after the first session" />
  )
}
export function BarChart({
  title,
  rows,
  max,
}: {
  title: string
  rows: { name: string; value: number; detail: string }[]
  max?: number
}) {
  const scale = max ?? Math.max(...rows.map((row) => row.value), 1)
  return (
    <article className="panel chart">
      <h2>{title}</h2>
      <ol>
        {rows.map((row, i) => (
          <li key={i}>
            <span>{row.name}</span>
            <meter min={0} max={scale} value={row.value} aria-label={row.name} />
            <strong>{row.detail}</strong>
          </li>
        ))}
      </ol>
    </article>
  )
}
export function StudentPage() {
  const { id } = useParams()
  const { refresh } = useWorkspace()
  const resource = useResource<StudentProfile>(`/students/${id}`)
  const [edit, setEdit] = useState(false)
  const [group, setGroup] = useState('')
  const [codes, setCodes] = useState<StudentCode[]>([])
  const [error, setError] = useState('')
  if (!resource.data)
    return resource.error ? (
      <Empty title="Student unavailable" description={resource.error} />
    ) : (
      <p role="status">Loading student…</p>
    )
  const { student, groups, history } = resource.data
  const activeGroup = groups.find((g) => g.id === group) ?? groups[0]
  const scope = history.filter((x) => x.group_id === activeGroup?.id)
  const wins = scope.filter((x) => x.rank === 1).length
  const accuracy =
    scope.reduce((a, x) => a + x.correct, 0) /
    Math.max(
      1,
      scope.reduce((a, x) => a + x.questions, 0),
    )
  const achievements = [
    ['First Quiz', scope.length > 0],
    ['First Victory', wins > 0],
    ['Perfect Score', scope.some((x) => x.questions > 0 && x.correct === x.questions)],
    ['Five Correct in a Row', scope.some((x) => x.streak >= 5)],
    ['Ten Correct in a Row', scope.some((x) => x.streak >= 10)],
    ['Five Quizzes Completed', scope.length >= 5],
    ['Consistent Performer', scope.length >= 3 && accuracy >= 0.75],
  ] as const
  async function change(path: string, method: string, payload?: unknown) {
    setError('')
    try {
      const result = await api<{ code?: string }>(`/students/${student.id}/${path}`, method, payload)
      if (result.code)
        setCodes([{ id: student.id, display_name: student.display_name, code: result.code }])
      resource.refresh()
      refresh()
    } catch (error) {
      setError((error as Error).message)
    }
  }
  return (
    <>
      <Header
        title={student.display_name}
        description={`Enrolled ${date(student.created)} · Student ID ${student.id}`}
        breadcrumb={<Link to="/students">Students</Link>}
        actions={
          <>
            <button className="button secondary" onClick={() => setEdit(true)}>
              <Pencil size={16} /> Edit profile
            </button>
            <a className="button primary" href={`/api/students/${student.id}/results.csv`}>
              <Download size={16} /> Export results
            </a>
          </>
        }
      />
      <section className="panel student-hero">
        <Avatar value={student.avatar} size={104} animate />
        <div>
          <h2>{avatarNames[student.avatar]}</h2>
          <p>{student.archived ? 'Archived student' : 'Student character'}</p>
        </div>
        <div className="header-actions">
          <button className="button secondary" onClick={() => void change('avatar', 'POST')}>
            <Sparkles size={16} /> Regenerate character
          </button>
          <button
            className="button secondary"
            onClick={() => {
              if (
                confirm(
                  'Replace this student’s access code? The previous code will stop working for new joins.',
                )
              )
                void change('code', 'POST')
            }}
          >
            Reset access code
          </button>
          <button
            className="button secondary"
            onClick={() => void change('archive', 'PATCH', { archived: !student.archived })}
          >
            {student.archived ? 'Restore student' : 'Archive student'}
          </button>
        </div>
      </section>
      <Alert>{error}</Alert>
      <section className="panel section">
        <div className="section-head">
          <div>
            <h2>Group performance</h2>
            <p>Statistics for the selected group.</p>
          </div>
          {activeGroup && (
            <select
              aria-label="Student group"
              value={activeGroup.id}
              onChange={(e) => setGroup(e.target.value)}
            >
              {groups.map((g) => (
                <option value={g.id} key={g.id}>
                  {g.course} · {g.name}
                  {g.archived ? ' (archived)' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
        {activeGroup ? (
          <>
            <div className="stat-line">
              <div>
                <strong>{number(activeGroup.total)}</strong>
                <span>Ranked points</span>
              </div>
              <div>
                <strong>{activeGroup.rank ? `#${activeGroup.rank}` : '—'}</strong>
                <span>Group rank</span>
              </div>
              <div>
                <strong>{scope.length}</strong>
                <span>Quizzes played</span>
              </div>
              <div>
                <strong>{percent(accuracy)}</strong>
                <span>Accuracy</span>
              </div>
              <div>
                <strong>{wins}</strong>
                <span>Wins</span>
              </div>
              <div>
                <strong>{number(Math.max(0, ...scope.map((x) => x.score)))}</strong>
                <span>Best score</span>
              </div>
              <div>
                <strong>{scope.reduce((a, x) => a + x.correct, 0)}</strong>
                <span>Correct answers</span>
              </div>
            </div>
            <div className="achievements">
              {achievements
                .filter(([, earned]) => earned)
                .map(([name]) => (
                  <Badge tone="purple" key={name}>
                    <Trophy size={14} />
                    {name}
                  </Badge>
                ))}
            </div>
          </>
        ) : (
          <Empty title="This student is not enrolled in a group" />
        )}
      </section>
      {scope.length > 0 && (
        <section className="section">
          <BarChart
            title="Score progression"
            rows={[...scope]
              .reverse()
              .slice(-12)
              .map((s) => ({
                name: date(s.completed),
                value: s.score,
                detail: `${number(s.score)} pts`,
              }))}
          />
          <article className="panel section">
            <h2>Quiz history</h2>
            <div className="flex-list">
              {scope.map((s) => (
                <Link key={s.id} className="file-row" to={`/reports/${s.id}`}>
                  <CalendarDays size={18} />
                  <span>
                    <strong>{s.title}</strong>
                    <small>
                      {date(s.completed)} · Rank {s.rank}
                    </small>
                  </span>
                  <strong>{number(s.score)} pts</strong>
                </Link>
              ))}
            </div>
          </article>
        </section>
      )}
      {edit && (
        <StudentForm student={student} close={() => setEdit(false)} done={() => resource.refresh()} />
      )}
      {codes.length > 0 && <Codes rows={codes} close={() => setCodes([])} />}
    </>
  )
}

export function Leaderboards() {
  const { data } = useWorkspace()
  const { id } = useParams()
  const navigate = useNavigate()
  const active = data.groups.find((g) => g.id === id) ?? data.groups.find((g) => !g.archived)
  return (
    <>
      <Header
        title="Group leaderboards"
        description="Track cumulative ranked performance for each classroom."
        actions={
          active && (
            <select
              className="group-select"
              aria-label="Leaderboard group"
              value={active.id}
              onChange={(e) => navigate(`/leaderboards/${e.target.value}`)}
            >
              {data.groups.map((g) => (
                <option value={g.id} key={g.id}>
                  {g.course} · {g.name}
                </option>
              ))}
            </select>
          )
        }
      />
      {active ? (
        <LeaderboardContent key={active.id} group={active} />
      ) : (
        <Empty title="Add a group to get started" />
      )}
    </>
  )
}
export function LeaderboardContent({ group }: { group: Group }) {
  const [period, setPeriod] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const query = new URLSearchParams({ period, ...(period === 'custom' && { from, to }) })
  const path = `/groups/${group.id}/leaderboard`
  const ready = period !== 'custom' || Boolean(from && to && from <= to)
  const result = useResource<Leader[]>(ready ? `${path}?${query}` : `${path}?period=all`)
  const rows = ready ? result.data : undefined
  return (
    <section>
      <div className="panel board-tools">
        <div>
          <h2>{group.name} standings</h2>
          <p>
            {group.course} · {group.timezone}
          </p>
        </div>
        <div className="header-actions">
          <select
            aria-label="Leaderboard period"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            <option value="all">All time</option>
            <option value="week">This week</option>
            <option value="month">This month</option>
            <option value="custom">Custom dates</option>
          </select>
          {period === 'custom' && (
            <>
              <input
                aria-label="From date"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
              <input
                aria-label="Through date"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </>
          )}
          {ready && (
            <a className="button secondary" href={`/api${path}.csv?${query}`}>
              <Download size={17} /> Export CSV
            </a>
          )}
        </div>
      </div>
      <Alert>{ready && result.error}</Alert>
      {!ready ? (
        <Empty title="Choose a start and end date" />
      ) : rows?.length ? (
        <>
          <div className="top-five section">
            {rows.slice(0, 5).map((row) => (
              <article key={row.id} className={`top-five-card place-${row.rank}`}>
                <span className={`rank-chip rank-${row.rank}`}>#{row.rank}</span>
                <Avatar value={row.avatar} size={66} />
                <Link to={`/students/${row.id}`}>{row.name}</Link>
                <strong>
                  {number(row.score)} <small>pts</small>
                </strong>
                <span>
                  {row.played} quizzes · {percent(row.correct / Math.max(1, row.questions))} accuracy
                </span>
                <span>
                  {row.wins} wins ·{' '}
                  {row.movement > 0
                    ? `↑ ${row.movement}`
                    : row.movement < 0
                      ? `↓ ${-row.movement}`
                      : 'Rank unchanged'}
                </span>
              </article>
            ))}
          </div>
          <div className="panel section">
            <h2>Full rankings</h2>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Student</th>
                    <th>Points</th>
                    <th>Quizzes</th>
                    <th>Accuracy</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>#{row.rank}</td>
                      <td>
                        <Link className="table-person" to={`/students/${row.id}`}>
                          <Avatar value={row.avatar} size={33} />
                          {row.name}
                        </Link>
                      </td>
                      <td>{number(row.score)}</td>
                      <td>{row.played}</td>
                      <td>{percent(row.correct / Math.max(1, row.questions))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : rows ? (
        <Empty title="No ranked scores for this period" />
      ) : (
        !result.error && <p role="status">Loading leaderboard…</p>
      )}
    </section>
  )
}
