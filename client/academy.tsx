import { BoardMetricControl, BoardValue } from './ranking'
import type { LeaderboardMetric } from '../shared/ranking'
import { ShareLeaderboard } from './leaderboard-share'
import { useTranslation } from './i18n'
import { useState, type CSSProperties, type FormEvent } from 'react'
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
  discovery: 'private'|'closed'|'open'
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
  const { t } = useTranslation()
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
    <Modal title={course ? t('Edit course') : t('Add course')} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <label>
          {t('Course title')}
          <input required name="title" defaultValue={course?.title} maxLength={120} />
        </label>
        <label>
          {t('Description')}
          <textarea name="description" defaultValue={course?.description} rows={3} maxLength={1200} />
        </label>
        <div className="field-pair">
          <label>
            {t('Accent color')}
            <input name="color" type="color" defaultValue={course?.color ?? accents[0]} />
          </label>
          <label>
            {t('Original cover style')}
            <select name="artwork" defaultValue={course?.artwork ?? artStyles[0]}>
              {artStyles.map((style) => (
                <option key={style} value={style}>
                  {style[0].toUpperCase() + style.slice(1)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <UploadInput label={t('Custom course cover')} value={cover} onChange={setCover} />
        <Alert>{error}</Alert>
        <button className="button primary">{course ? t('Save course') : t('Add course')}</button>
      </form>
    </Modal>
  )
}
export function Courses() {
  const { t } = useTranslation()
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
        title={t('Courses')}
        description={t('Organize your classroom by course and cohort.')}
        actions={
          <button className="button primary" onClick={() => setEditing(true)}>
            <Plus size={18} /> {t('Add course')}
          </button>
        }
      />
      <div className="filter-bar">
        <input
          aria-label={t('Search courses')}
          placeholder={t('Search courses…')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />{' '}
          {t('Show archived')}
        </label>
      </div>
      {visible.length ? (
        <div className="course-grid">
          {visible.map((course) => (
            <CourseCard key={course.id} course={course} />
          ))}
        </div>
      ) : (
        <Empty title={t('No courses match')} />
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
  const { t } = useTranslation()
  const { refresh } = useWorkspace()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  return (
    <Modal title={group ? t('Edit group') : t('Create group')} close={close}>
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
          {t('Group name')}
          <input
            name="name"
            required
            placeholder={t('Group 03')}
            defaultValue={group?.name}
            maxLength={120}
          />
        </label>
        <label>
          {t('Description')}
          <textarea name="description" rows={3} defaultValue={group?.description} maxLength={1200} />
        </label>
        <div className="field-pair">
          <label>
            {t('Accent color')}
            <input type="color" name="color" defaultValue={group?.color ?? course.color} />
          </label>
          <label>
            {t('Group icon')}
            <select name="icon" defaultValue={group?.icon ?? 'users'}>
              {Object.keys(groupIcons).map((icon) => (
                <option key={icon}>{icon}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="field-pair">
          <label>
            {t('Start date')}
            <input name="start_date" type="date" defaultValue={group?.start_date ?? ''} />
          </label>
          <label>
            {t('Timezone')}
            <input name="timezone" defaultValue={group?.timezone ?? 'Asia/Yerevan'} required />
          </label>
        </div>
        <Alert>{error}</Alert>
        <button className="button primary">{group ? t('Save group') : t('Create group')}</button>
      </form>
    </Modal>
  )
}
export function GroupCard({ group }: { group: Group }) {
  const { t } = useTranslation()
  const Icon = groupIcons[group.icon as keyof typeof groupIcons] ?? Users
  return (
    <Link className="group-card panel" to={`/groups/${group.id}`} style={{ '--group-accent': group.color } as CSSProperties}>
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
        {group.archived ? <Badge>{t('Archived')}</Badge> : <ChevronRight size={18} />}
      </div>
      <h3>{group.name}</h3>
      <p>{group.description || group.course}</p>
      <div className="course-card-footer">
        <span>
          <Users size={15} />
          {group.students} {t('students')}
        </span>
        <span>
          <ClipboardList size={15} />
          {group.completed} {t('sessions')}
        </span>
      </div>
    </Link>
  )
}
export function CoursePage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const { data, refresh } = useWorkspace()
  const course = data.courses.find((c) => c.id === id)
  const [modal, setModal] = useState<'edit' | 'group' | null>(null)
  const [error, setError] = useState('')
  if (!course)
    return (
      <Empty title={t('Course unavailable')}>
        <Link to="/courses">{t('Back to courses')}</Link>
      </Empty>
    )
  return (
    <>
      <Header
        title={course.title}
        description={course.description}
        breadcrumb={
          <>
            <Link to="/courses">{t('Courses')}</Link>
            <ChevronRight size={14} />
            {course.title}
          </>
        }
        actions={
          <>
            <button className="button secondary" onClick={() => setModal('edit')}>
              <Pencil size={16} /> {t('Edit course')}
            </button>
            {!course.archived && (
              <button className="button primary" onClick={() => setModal('group')}>
                <Plus size={17} /> {t('Create group')}
              </button>
            )}
          </>
        }
      />
      <section className="course-banner panel">
        <CourseArt course={course} />
        <div>
          <span style={{ color: course.color }}>
            <BookOpen size={21} /> {t('Course workspace')}
          </span>
          <h2>{course.title}</h2>
          <div className="course-card-footer">
            <span>
              <Users size={16} />
              {course.groups} {t('groups')}
            </span>
            <span>
              <GraduationCap size={16} />
              {course.students} {t('students')}
            </span>
            <span>
              <ClipboardList size={16} />
              {course.quizzes} {t('quizzes')}
            </span>
          </div>
          {course.url && <ExternalCourse url={course.url} />}
        </div>
      </section>
      <section className="section">
        <div className="section-head">
          <div>
            <h2>{t('Student groups')}</h2>
            <p>{t('Each group keeps its own roster and ranked results.')}</p>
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
            title={t('No groups yet')}
            description={t('Create a group to enroll students and host sessions.')}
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
          {course.archived ? t('Restore course') : t('Archive course')}
        </button>
        <Alert>{error}</Alert>
      </div>
      {modal === 'edit' && <CourseForm course={course} close={() => setModal(null)} />}
      {modal === 'group' && <GroupForm course={course} close={() => setModal(null)} />}
    </>
  )
}
export function Groups() {
  const { t } = useTranslation()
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
        title={t('My Groups')}
        description={t('Open a cohort to manage students, host quizzes, and review results.')}
        actions={
          selected && (
            <button className="button primary" onClick={() => setCreating(true)}>
              <Plus size={17} /> {t('Create group')}
            </button>
          )
        }
      />
      <div className="filter-bar">
        <input
          placeholder={t('Search groups…')}
          aria-label={t('Search groups')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label={t('Filter by course')}
          value={course}
          onChange={(e) => setCourse(e.target.value)}
        >
          <option value="">{t('All courses')}</option>
          {data.courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <label className="checkbox-label">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />{' '}
          {t('Show archived')}
        </label>
      </div>
      {!visible.length && <Empty title={t('No groups match')} />}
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
  const { t } = useTranslation()
  const { data, refresh } = useWorkspace()
  const [error, setError] = useState('')
  return (
    <Modal title={student ? t('Edit student') : t('Add student')} close={close}>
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
            {t('First name')}
            <input name="first_name" defaultValue={student?.first_name} required maxLength={60} />
          </label>
          <label>
            {t('Last name')}
            <input name="last_name" defaultValue={student?.last_name} required maxLength={60} />
          </label>
        </div>
        <label>
          {t('Display name')} <span className="subtle">{t('Optional')}</span>
          <input name="display_name" defaultValue={student?.display_name} maxLength={100} />
        </label>
        {!group && !student && (
          <label>
            {t('Group')}
            <select name="group_id">
              <option value="">{t('No group yet')}</option>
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
        <button className="button primary">{student ? t('Save student') : t('Add student')}</button>
      </form>
    </Modal>
  )
}
function Codes({ rows, close }: { rows: StudentCode[]; close: () => void }) {
  const { t } = useTranslation()
  return (
    <Modal
      title={rows.length === 1 ? t('Student access code') : t('Student access codes')}
      close={close}
    >
      <p className="subtle">
        {t('Share each code privately with its student. Save this list before closing.')}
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
          <Download size={17} /> {t('Download codes')}
        </button>
        <button className="button primary" onClick={close}>
          {t('Done')}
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
  const { t } = useTranslation()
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
          aria-label={t('Search students')}
          placeholder={t('Search students…')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="checkbox-label">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />{' '}
          {t('Show archived')}
        </label>
      </div>
      <Alert>{error}</Alert>
      {shown.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('Student')}</th>
                <th>{t('Character')}</th>
                <th>{t('Enrolled')}</th>
                <th>{t('Status')}</th>
                {group && <th>{t('Membership')}</th>}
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
                      {s.archived || s.membership_archived ? t('Archived') : t('Active')}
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
                        {s.membership_archived ? t('Restore membership') : t('Archive membership')}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title={t('No students to display')} />
      )}
    </>
  )
}
export function Students() {
  const { t } = useTranslation()
  const list = useResource<Student[]>('/students')
  const [add, setAdd] = useState(false)
  const [codes, setCodes] = useState<StudentCode[]>([])
  return (
    <>
      <Header
        title={t('Students')}
        description={t('Manage permanent student profiles and private access codes.')}
        actions={
          <button className="button primary" onClick={() => setAdd(true)}>
            <Plus size={17} /> {t('Add student')}
          </button>
        }
      />
      <section className="panel">
        <Alert>{list.error}</Alert>
        {list.data ? (
          <StudentTable students={list.data} />
        ) : (
          !list.error && <p role="status">{t('Loading students…')}</p>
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
export function RosterImport({
  group,
  close,
  done,
}: {
  group: Group
  close: () => void
  done: (students: StudentCode[]) => void
}) {
  const { t } = useTranslation()
  const [error, setError] = useState('')
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<unknown[]>()
  const [preview, setPreview] = useState<{counts: Record<string, number>; rows: { row: number; status: string }[]}>()
  const [saved, setSaved] = useState<{ counts: Record<string, number>; added: StudentCode[] }>()
  return (
    <Modal title={t('Import students')} close={close}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!file) return
          setError('')
          setBusy(true)
          try {
            if (pending) {
              const result = await api<{ counts: Record<string, number>; added: StudentCode[] }>('/students/import', 'POST', {
                group_id: group.id, students: pending, report: true,
              })
              setSaved(result)
              return
            }
            if (file.size > 1_000_000) throw new Error(t('Choose a CSV under 1 MB.'))
            const parsed = Papa.parse(await file.text(), {
              header: true,
              skipEmptyLines: 'greedy',
              transformHeader: (header) => header.trim(),
            })
            if (parsed.errors.length) throw new Error(parsed.errors[0].message)
            const summary = await api<NonNullable<typeof preview>>('/students/import/preview', 'POST', {
              group_id: group.id, students: parsed.data,
            })
            setPreview(summary)
            setPending(parsed.data)
          } catch (error) {
            setError((error as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <p>{t('Import first names, last names, and optional display names from a CSV.')}</p>
        <button
          type="button"
          className="text-button"
          onClick={() =>
            saveFile(
              'byterival-roster-template.csv',
              'first_name,last_name,display_name\nArpi,Cloudvale,Arpi C.\n',
            )
          }
        >
          {t('Download roster template')}
        </button>
        <label>
          {t('Roster CSV')}
          <input
            type="file"
            accept=".csv,text/csv"
            required
            onChange={(e) => { setFile(e.target.files?.[0]); setPending(undefined); setPreview(undefined); setSaved(undefined) }}
          />
        </label>
        <Alert>{error}</Alert>
        {(saved || preview) && <section aria-label={t('CSV import preview')}>
          <h3>{t(saved ? 'Import complete' : 'CSV import preview')}</h3>
          <ul>{Object.entries((saved ?? preview)!.counts).map(([key, count]) => <li key={key}>
            {t(key === 'new' ? saved ? 'Created' : 'New students' : key === 'existing' ? 'Existing students' : key === 'repeated' ? 'Repeated rows' : key === 'review' ? 'Needs review' : 'Invalid rows')} · {count}
          </li>)}</ul>
          {!saved && preview?.rows.some((row) => row.status === 'review' || row.status === 'invalid') && <p>
            {t('Review CSV rows {0}.', preview.rows.filter((row) => row.status === 'review' || row.status === 'invalid').map((row) => row.row).join(', '))}
          </p>}
        </section>}
        {saved ? <button type="button" className="button primary" onClick={() => { close(); done(saved.added) }}>{t('Done')}</button>
          : <button className="button primary" disabled={busy || !file || Boolean(preview && !preview.counts.new)}>
            <FileUp size={17} /> {busy ? t('Please wait…') : t(preview ? 'Import roster' : 'Preview import')}
          </button>}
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
  const { t } = useTranslation()
  const list = useResource<Student[]>('/students')
  const active = new Set(roster.filter((s) => !s.membership_archived).map((s) => s.id))
  const available = list.data?.filter((s) => !s.archived && !active.has(s.id)) ?? []
  const [error, setError] = useState('')
  return (
    <Modal title={t('Enroll an existing student')} close={close}>
      <Alert>{list.error}</Alert>
      {list.data && !available.length ? (
        <Empty title={t('All active students are enrolled')} />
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
            {t('Student')}
            <select name="student" required>
              <option value="">{t('Select a student')}</option>
              {available.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.display_name}
                </option>
              ))}
            </select>
          </label>
          <Alert>{error}</Alert>
          <button className="button primary">{t('Enroll student')}</button>
        </form>
      )}
    </Modal>
  )
}
export function GroupPage() {
  const { t } = useTranslation()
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
      <Empty title={t('Group unavailable')} description={resource.error} />
    ) : (
      <p role="status">{t('Loading group…')}</p>
    )
  const { group, students, assignments, sessions, leaders, difficulty, discovery } = resource.data
  const course = data.courses.find((c) => c.id === group.course_id)
  const available = !group.archived && !course?.archived
  const completed = sessions.filter((s) => s.completed)
  const active = sessions.filter((s) => !s.completed && s.phase !== 'CANCELLED')
  const tabs = [
    ['overview', t('Overview')],
    ['students', t('Students')],
    ['quizzes', t('Quizzes')],
    ['history', t('Quiz History')],
    ['leaderboard', t('Leaderboard')],
    ['analytics', t('Analytics')],
    ['settings', t('Settings')],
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
            <Link to="/courses">{t('Courses')}</Link>
            <ChevronRight size={14} />
            <Link to={`/courses/${group.course_id}`}>{group.course}</Link>
          </>
        }
        actions={
          available && (
            <>
              <ShareLeaderboard group={group.id} name={group.name} course={group.course} />
              <Link to={createLink} className="button secondary">
                <Plus size={17} /> {t('Create quiz')}
              </Link>
              <Link to={hostLink} className="button primary">
                <Radio size={17} /> {t('Host quiz')}
              </Link>
            </>
          )
        }
      />
      <nav className="tabs" aria-label={t('Group sections')}>
        {tabs.map(([key, label]) => (
          <button
            type="button"
            aria-current={tab === key ? 'page' : undefined}
            key={key}
            className={tab === key ? 'selected' : ''}
            onClick={() => setSearch(key === 'overview' ? {} : { tab: key })}
          >
            {t(label)}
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
                <span>{t('Students')}</span>
              </div>
            </article>
            <article className="metric">
              <span className="metric-icon blue">
                <ClipboardList size={20} />
              </span>
              <div>
                <strong>{group.completed}</strong>
                <span>{t('Completed sessions')}</span>
              </div>
            </article>
            <article className="metric">
              <span className="metric-icon teal">
                <Target size={20} />
              </span>
              <div>
                <strong>{percent(group.accuracy)}</strong>
                <span>{t('Average accuracy')}</span>
              </div>
            </article>
          </div>
          <div className="workspace-insights section">
            <section className="panel">
              <div className="section-head">
                <h2>{t('Recent activity')}</h2>
              </div>
              {active.length || completed.length ? (
                <SessionRows rows={[...active, ...completed.slice(0, 4)]} />
              ) : (
                <Empty title={t('No recent activity')} />
              )}
            </section>
            <section className="panel">
              <div className="section-head">
                <h2>{t('Group Top 5')}</h2>
                <SeeAll to={`/leaderboards/${group.id}`}>{t('Leaderboard')}</SeeAll>
              </div>
              {leaders.length ? (
                <LeaderRows rows={leaders.slice(0, 5)} profile />
              ) : (
                <Empty title={t('No ranked results yet')} />
              )}
            </section>
          </div>
        </>
      )}
      {tab === 'students' && (
        <section className="panel">
          <div className="section-head">
            <h2>{t('Group roster')}</h2>
            <div className="header-actions">
              <a className="button secondary" href={`/api/groups/${group.id}/roster.csv`}>
                <Download size={17} /> {t('Export')}
              </a>
              {available && (
                <>
                  <button className="button secondary" onClick={() => setModal('import')}>
                    <FileUp size={17} /> {t('Import CSV')}
                  </button>
                  <button className="button secondary" onClick={() => setModal('enroll')}>
                    {t('Enroll existing')}
                  </button>
                  <button className="button primary" onClick={() => setModal('add')}>
                    <Plus size={17} /> {t('Add student')}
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
            <h2>{t('Assigned quizzes')}</h2>
            <Link className="button secondary" to={hostLink}>
              {t('Quiz library')}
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
                  <Badge tone={a.status === 'published' ? 'live' : 'neutral'}>{t(a.status)}</Badge>
                  <ChevronRight size={16} />
                </Link>
              ))}
            </div>
          ) : (
            <Empty title={t('No quiz assignments')} />
          )}
        </section>
      )}
      {tab === 'history' && (
        <section className="panel">
          <div className="section-head">
            <h2>{t('Quiz history')}</h2>
          </div>
          {completed.length ? (
            <SessionRows rows={completed} />
          ) : (
            <Empty title={t('No completed sessions')} />
          )}
        </section>
      )}
      {tab === 'leaderboard' && <LeaderboardContent group={group} />}
      {tab === 'analytics' && (
        <>
          <Analytics sessions={completed} />
          {completed.length > 0 && (
            <div className="analytics-grid section">
              <BarChart
                title={t('Most challenging questions')}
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
                    <h2>{t('Historical top performers')}</h2>
                    <p>
                      {completed.length} {t('completed sessions ·')}{' '}
                      {percent(completed.length / Math.max(1, sessions.length))} {t('completion')}
                    </p>
                  </div>
                </div>
                {leaders.length ? (
                  <LeaderRows rows={leaders.slice(0, 5)} profile />
                ) : (
                  <Empty title={t('No ranked results yet')} />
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
              <h2>{t('Group settings')}</h2>
              <p>
                {group.timezone} {group.start_date && `· Started ${date(group.start_date)}`}
              </p>
            </div>
          </div>
          {available && <label className="field">{t('Group discovery')}
            <select value={discovery} onChange={async event=>{
              try {
                setError('')
                await api('/groups/'+group.id+'/discovery','PUT',{visibility:event.target.value})
                resource.refresh()
              } catch (failure) { setError((failure as Error).message) }
            }}>
              <option value="private">{t('Private group')}</option>
              <option value="closed">{t('Enrollment closed')}</option>
              <option value="open">{t('Accept enrollment requests')}</option>
            </select>
          </label>}
          <div className="header-actions">
            {course && (
              <button className="button secondary" onClick={() => setModal('edit')}>
                <Pencil size={16} /> {t('Edit group')}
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
              {group.archived ? t('Restore group') : t('Archive group')}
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
  const { t } = useTranslation()
  const latest = [...sessions].slice(0, 12).reverse()
  return latest.length ? (
    <section className="analytics-grid">
      <BarChart
        title={t('Participation by session')}
        rows={latest.map((x) => ({
          name: date(x.completed!),
          value: x.players,
          detail: t('{0} students', x.players),
        }))}
      />
      <BarChart
        title={t('Accuracy over time')}
        rows={latest.map((x) => ({
          name: date(x.completed!),
          value: x.accuracy * 100,
          detail: percent(x.accuracy),
        }))}
        max={100}
      />
      <BarChart
        title={t('Average score progression')}
        rows={latest.map((x) => ({
          name: date(x.completed!),
          value: x.average,
          detail: t('{0} pts', number(x.average)),
        }))}
      />
    </section>
  ) : (
    <Empty title={t('Analytics will appear after the first session')} />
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
  const { t } = useTranslation()
  const { id } = useParams()
  const { refresh } = useWorkspace()
  const resource = useResource<StudentProfile>(`/students/${id}`)
  const [edit, setEdit] = useState(false)
  const [group, setGroup] = useState('')
  const [codes, setCodes] = useState<StudentCode[]>([])
  const [error, setError] = useState('')
  if (!resource.data)
    return resource.error ? (
      <Empty title={t('Student unavailable')} description={resource.error} />
    ) : (
      <p role="status">{t('Loading student…')}</p>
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
    [t('First Quiz'), scope.length > 0],
    [t('First Victory'), wins > 0],
    [t('Perfect Score'), scope.some((x) => x.questions > 0 && x.correct === x.questions)],
    [t('Five Correct in a Row'), scope.some((x) => x.streak >= 5)],
    [t('Ten Correct in a Row'), scope.some((x) => x.streak >= 10)],
    [t('Five Quizzes Completed'), scope.length >= 5],
    [t('Consistent Performer'), scope.length >= 3 && accuracy >= 0.75],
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
        description={t('Enrolled {0} · Student ID {1}', date(student.created), student.id)}
        breadcrumb={<Link to="/students">{t('Students')}</Link>}
        actions={
          <>
            <button className="button secondary" onClick={() => setEdit(true)}>
              <Pencil size={16} /> {t('Edit profile')}
            </button>
            <a className="button primary" href={`/api/students/${student.id}/results.csv`}>
              <Download size={16} /> {t('Export results')}
            </a>
          </>
        }
      />
      <section className="panel student-hero">
        <Avatar value={student.avatar} size={104} animate />
        <div>
          <h2>{avatarNames[student.avatar]}</h2>
          <p>{student.archived ? t('Archived student') : t('Student character')}</p>
        </div>
        <div className="header-actions">
          <button className="button secondary" onClick={() => void change('avatar', 'POST')}>
            <Sparkles size={16} /> {t('Regenerate character')}
          </button>
          <button
            className="button secondary"
            onClick={() => {
              if (
                confirm(
                  t(
                    'Replace this student’s access code? The previous code will stop working for new joins.',
                  ),
                )
              )
                void change('code', 'POST')
            }}
          >
            {t('Reset access code')}
          </button>
          <button
            className="button secondary"
            onClick={() => void change('archive', 'PATCH', { archived: !student.archived })}
          >
            {student.archived ? t('Restore student') : t('Archive student')}
          </button>
        </div>
      </section>
      <Alert>{error}</Alert>
      <section className="panel section">
        <div className="section-head">
          <div>
            <h2>{t('Group performance')}</h2>
            <p>{t('Statistics for the selected group.')}</p>
          </div>
          {activeGroup && (
            <select
              aria-label={t('Student group')}
              value={activeGroup.id}
              onChange={(e) => setGroup(e.target.value)}
            >
              {groups.map((g) => (
                <option value={g.id} key={g.id}>
                  {g.course} · {g.name}
                  {g.archived ? t(' (archived)') : ''}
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
                <span>{t('Ranked points')}</span>
              </div>
              <div>
                <strong>{activeGroup.rank ? `#${activeGroup.rank}` : '—'}</strong>
                <span>{t('Group rank')}</span>
              </div>
              <div>
                <strong>{scope.length}</strong>
                <span>{t('Quizzes played')}</span>
              </div>
              <div>
                <strong>{percent(accuracy)}</strong>
                <span>{t('Accuracy')}</span>
              </div>
              <div>
                <strong>{wins}</strong>
                <span>{t('Wins')}</span>
              </div>
              <div>
                <strong>{number(Math.max(0, ...scope.map((x) => x.score)))}</strong>
                <span>{t('Best score')}</span>
              </div>
              <div>
                <strong>{scope.reduce((a, x) => a + x.correct, 0)}</strong>
                <span>{t('Correct answers')}</span>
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
          <Empty title={t('This student is not enrolled in a group')} />
        )}
      </section>
      {scope.length > 0 && (
        <section className="section">
          <BarChart
            title={t('Score progression')}
            rows={[...scope]
              .reverse()
              .slice(-12)
              .map((s) => ({
                name: date(s.completed),
                value: s.score,
                detail: t('{0} pts', number(s.score)),
              }))}
          />
          <article className="panel section">
            <h2>{t('Quiz history')}</h2>
            <div className="flex-list">
              {scope.map((s) => (
                <Link key={s.id} className="file-row" to={`/reports/${s.id}`}>
                  <CalendarDays size={18} />
                  <span>
                    <strong>{s.title}</strong>
                    <small>
                      {date(s.completed)} {t('· Rank')} {s.rank}
                    </small>
                  </span>
                  <strong>
                    {number(s.score)} {t('pts')}
                  </strong>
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
  const { t } = useTranslation()
  const { data } = useWorkspace()
  const { id } = useParams()
  const navigate = useNavigate()
  const active = data.groups.find((g) => g.id === id) ?? data.groups.find((g) => !g.archived)
  return (
    <>
      <Header
        title={t('Group leaderboards')}
        description={t('Track cumulative ranked performance for each classroom.')}
        actions={
          active && (
            <select
              className="group-select"
              aria-label={t('Leaderboard group')}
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
        <Empty title={t('Add a group to get started')} />
      )}
    </>
  )
}
export function LeaderboardContent({ group }: { group: Group }) {
  const { t } = useTranslation()
  const [period, setPeriod] = useState('all')
  const [metric, setMetric] = useState<LeaderboardMetric>('points')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const query = new URLSearchParams({ period, metric, ...(period === 'custom' && { from, to }) })
  const path = `/groups/${group.id}/leaderboard`
  const ready = period !== 'custom' || Boolean(from && to && from <= to)
  const result = useResource<Leader[]>(ready ? `${path}?${query}` : `${path}?period=all`)
  const rows = ready ? result.data : undefined
  return (
    <section>
      <div className="panel board-tools">
        <div>
          <h2>
            {group.name} {t('standings')}
          </h2>
          <p>
            {group.course} · {group.timezone}
          </p>
        </div>
        <div className="header-actions">
          {!group.archived && <ShareLeaderboard group={group.id} name={group.name} course={group.course} />}
          <select
            aria-label={t('Leaderboard period')}
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            <option value="all">{t('All time')}</option>
            <option value="week">{t('This week')}</option>
            <option value="month">{t('This month')}</option>
            <option value="custom">{t('Custom dates')}</option>
          </select>
          {period === 'custom' && (
            <>
              <input
                aria-label={t('From date')}
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
              <input
                aria-label={t('Through date')}
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </>
          )}
          {ready && (
            <a className="button secondary" href={`/api${path}.csv?${query}`}>
              <Download size={17} /> {t('Export CSV')}
            </a>
          )}
        </div>
      </div>
      <BoardMetricControl value={metric} change={setMetric} />
      <Alert>{ready && result.error}</Alert>
      {!ready ? (
        <Empty title={t('Choose a start and end date')} />
      ) : rows?.length ? (
        <>
          <div className="top-five section">
            {(metric === 'accuracy' ? rows.filter((row) => row.rank <= 5) : rows.slice(0, 5)).map((row) => (
              <article key={row.id} className={`top-five-card place-${row.rank}`}>
                <span className={`rank-chip rank-${row.rank}`}>#{row.rank}</span>
                <Avatar value={row.avatar} size={66} />
                <Link to={`/students/${row.id}`}>{row.name}</Link>
                <strong>
                  <BoardValue row={row} metric={metric} />
                </strong>
                <span>
                  {row.played} {t('quizzes ·')} {percent(row.correct / Math.max(1, row.questions))}{' '}
                  {t('accuracy')}
                </span>
                <span>
                  {row.wins} {t('wins ·')}{' '}
                  {row.movement > 0
                    ? `↑ ${row.movement}`
                    : row.movement < 0
                      ? `↓ ${-row.movement}`
                      : t('Rank unchanged')}
                </span>
              </article>
            ))}
          </div>
          <div className="panel section">
            <h2>{t('Full rankings')}</h2>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('Rank')}</th>
                    <th>{t('Student')}</th>
                    <th>{t('Points')}</th>
                    <th>{t('Quizzes')}</th>
                    <th>{t('Accuracy')}</th>
                    {metric === 'accuracy' && <th>{t('Eligible questions')}</th>}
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
                      {metric === 'accuracy' && <td>{row.correct}/{row.questions}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : rows ? (
        <Empty title={t('No ranked scores for this period')} />
      ) : (
        !result.error && <p role="status">{t('Loading leaderboard…')}</p>
      )}
    </section>
  )
}
