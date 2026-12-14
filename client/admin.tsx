import { BoardValue } from './ranking'
import type { LeaderboardMetric } from '../shared/ranking'
import { useTranslation } from './i18n'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CirclePlay,
  ClipboardList,
  FilePlus2,
  FileUp,
  GraduationCap,
  Presentation,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Radio,
  Settings2,
  SquareTerminal,
  Target,
  Trophy,
  Users,
  Zap,
} from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { api, date, number, percent } from './api'
import { Alert, Avatar, Badge, CourseArt, Empty, Header, LanguageSelector, SeeAll } from './ui'
import { Brand, BrandLoading, BrandLogo } from './brand'
import { AuroraArtwork, AuroraCount } from './aurora'
import { ThemeControl } from './theme'
import { AccessLink, GuestEntryButton } from './guest-entry'
import { useAccountCapabilities } from './account-entry'
import { useResource, useWorkspace, WorkspaceContext } from './state'
import {
  type Course,
  type Dashboard,
  type Leader,
  type Lecturer,
  type Preferences,
  type SessionSummary,
} from '../shared/model'

type Auth = { user: Lecturer | null }
const basePages = [
  { title: 'Overview', to: '/', icon: LayoutDashboard },
  { title: 'Courses', to: '/courses', icon: BookOpen },
  { title: 'My Groups', to: '/groups', icon: Users },
  { title: 'Students', to: '/students', icon: GraduationCap },
  { title: 'Question Bank', to: '/question-bank', icon: ClipboardList },
  { title: 'Quiz Library', to: '/quizzes', icon: ClipboardList },
  { title: 'Create Quiz', to: '/quizzes/new', icon: FilePlus2 },
  { title: 'Live Sessions', to: '/sessions', icon: Radio },
  { title: 'Leaderboards', to: '/leaderboards', icon: Trophy },
  { title: 'Question Analytics', to: '/question-analytics', icon: ChartNoAxesCombined },
  { title: 'Reports & Analytics', to: '/reports', icon: ChartNoAxesCombined },
  { title: 'Settings', to: '/settings', icon: Settings2 },
  { title: 'Live competitions', to: '/sprints', icon: SquareTerminal },
  { title: 'Code Universe', to: '/universe', icon: SquareTerminal },
  { title: 'Code Battle', to: '/code-battle', icon: SquareTerminal },
  { title: 'Student Accounts', to: '/student-accounts', icon: GraduationCap },
  { title: 'Student Requests', to: '/student-requests', icon: GraduationCap },
  { title: 'Practice Permissions', to: '/practice-permissions', icon: BookOpen },
  { title: 'Practice Rooms', to: '/practice-rooms', icon: Radio },
  { title: 'Monthly Leaderboard', to: '/monthly-leaderboard', icon: Trophy },
  { title: 'Archive & Trash', to: '/archive', icon: Archive },
  { title: 'Import Students', to: '/import-students', icon: FileUp },
]
const navigationGroups = [
  { title: 'Quizzes', paths: ['/quizzes/new', '/quizzes/ai', '/quizzes', '/question-bank', '/sessions', '/question-analytics'] },
  { title: 'Student Experience', paths: ['/sprints','/universe','/code-battle', '/coding-assignments', '/student-accounts', '/student-requests', '/practice-permissions', '/practice-rooms'] },
  { title: 'Analytics', paths: ['/leaderboards', '/monthly-leaderboard', '/reports', '/learning-analytics'] },
  { title: 'Management', paths: ['/archive', '/import-students', '/settings'] },
]

function Login({ onLogin }: { onLogin: (user: Lecturer) => void }) {
  const { t } = useTranslation()
  const capabilities = useAccountCapabilities()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await api<{ user: Lecturer }>('/login', 'POST', Object.fromEntries(form))
      onLogin(result.user)
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="aurora-landing">
      <header className="aurora-nav">
        <Brand />
        <div className="aurora-nav-tools">
          <LanguageSelector />
          <ThemeControl />
          <Link className="button secondary" to="/student/practice">{t('Student Portal')}</Link>
          <Link className="button secondary landing-nav-join" to="/join">{t('Join a Quiz')} <ArrowUpRight size={16} /></Link>
        </div>
      </header>
      <div className="aurora-entry">
        <section className="aurora-intro">
          <div className="aurora-intro-copy">
            <span className="aurora-tagline"><span aria-hidden="true" />{t('Intelligence Through Education')}</span>
            <h1>{t('Learn. Compete.')}<br /><em>{t('Level Up.')}</em></h1>
            <p>{t('Bring live quizzes, programming questions, and student progress into one classroom workspace.')}</p>
            <div className="access-actions">
              <GuestEntryButton description="No account needed. Explore and play." />
              <div className="access-grid">
                <AccessLink title="Student Portal" description="Practice with your student account." to="/student/practice" icon={GraduationCap} />
                <a className="access-link" href="#lecturer-login"><Presentation size={20} aria-hidden="true" />
                  <span><strong>{t('Lecturer Sign In')}</strong><small>{t('Manage your classroom.')}</small></span>
                  <ArrowUpRight size={15} aria-hidden="true" /></a>
              </div>
            </div>
          </div>
          <div className="aurora-visual">
            <AuroraArtwork mark />
            <span className="aurora-caption">{t('Think Without Boundaries.')}</span>
          </div>
        </section>
        <section className="lecturer-entry" id="lecturer-login" aria-labelledby="lecturer-title">
          <BrandLogo symbol />
          <span className="aurora-tagline">{t('Lecturer workspace')}</span>
          <h2 id="lecturer-title">{t('Welcome back')}</h2>
          <p>{t('Sign in to your lecturer workspace.')}</p>
          <form className="form-stack" onSubmit={submit}>
            <label>
              {t('Email address')}
              <input
                type="email"
                name="email"
                autoComplete="username"
                placeholder="you@example.com"
                required
              />
            </label>
            <label>
              {t('Password')}
              <input
                type="password"
                name="password"
                maxLength={128}
                autoComplete="current-password"
                required
              />
            </label>
            <Alert>{error}</Alert>
            <button className="button primary" disabled={busy}>
              {busy ? t('Please wait…') : t('Sign in')}
            </button>
          </form>
          <div className="access-actions">
            <Link to="/account/forgot/lecturer">{t('Forgot password')}</Link>
            {capabilities.data?.lecturerApplications && <Link to="/account/lecturer/apply">{t('Apply as a lecturer')}</Link>}
          </div>
        </section>
      </div>
      <footer className="aurora-footer">{t('Learn. Play. Code. Grow.')}</footer>
    </main>
  )
}

import { useLearningFlags } from './learning-context'

import { AskAi } from './ask-ai'

export function Admin() {
  const { t } = useTranslation()
  const auth = useResource<Auth>('/auth')
  const [override, setOverride] = useState<Lecturer | null | undefined>(undefined)
  const user = override === undefined ? auth.data?.user : override
  useEffect(() => {
    document.documentElement.dataset.motion = user?.preferences.reduceMotion ? 'reduced' : 'full'
    return () => {
      document.documentElement.dataset.motion = 'full'
    }
  }, [user])
  if (auth.error)
    return (
      <main className="center-screen">
        <Empty title={t('ByteRival could not connect')} description={auth.error}>
          <button className="button primary" onClick={auth.refresh}>
            {t('Retry')}
          </button>
        </Empty>
      </main>
    )
  if (!auth.data)
    return (
      <BrandLoading>{t('Loading ByteRival…')}</BrandLoading>
    )
  if (!user) return <Login onLogin={setOverride} />
  return (
    <Shell
      user={user}
      update={setOverride}
      signOut={async () => {
        await api('/logout', 'POST')
        setOverride(null)
        auth.refresh()
      }}
    />
  )
}

function Shell({
  user,
  update,
  signOut,
}: {
  user: Lecturer
  update: (user: Lecturer) => void
  signOut: () => Promise<void>
}) {
  const { t } = useTranslation()
  const learning = useLearningFlags()
  const pages = [...basePages,
    ...(learning.analytics ? [{ title: 'Learning Analytics', to: '/learning-analytics', icon: ChartNoAxesCombined }] : []),
    ...(learning.quizAi ? [{ title: 'AI Quiz Generator', to: '/quizzes/ai', icon: FilePlus2 }] : []),
    ...(learning.code ? [{ title: 'Coding assignments', to: '/coding-assignments', icon: ClipboardList }] : []),
  ]
  const { data, error, refresh } = useResource<Dashboard>('/dashboard')
  const [menu, setMenu] = useState(false)
  const [account, setAccount] = useState(false)
  const location = useLocation()
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!menu) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenu(false); menuButton.current?.focus() }
    }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest('.grouped-nav')) setMenu(false)
    }
    document.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', outside)
    }
  }, [menu])
  const navLink = ({ title, to, icon: Icon }: typeof pages[number]) =>
    <NavLink key={to} to={to} end={to === '/' || to === '/quizzes'} onClick={() => {
      setMenu(false)
      menuButton.current?.focus()
    }}><Icon size={17} /> {t(title)}</NavLink>
  const page =
    pages.find((p) => p.to === location.pathname) ??
    pages.filter((p) => p.to !== '/').find((p) => location.pathname.startsWith(p.to + '/'))
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
  const preferences = async (value: Preferences) => {
    const saved = await api<Preferences>('/preferences', 'PUT', value)
    update({ ...user, preferences: saved })
  }
  return (
    <div className="app-shell workspace-top-shell">
      <a href="#main" className="skip-link">
        {t('Skip to content')}
      </a>
      <div className="shell-main">
        <div className="topbar">
          <div className="topbar-left">
            <div className="grouped-nav">
              <button type="button" className="button secondary workspace-menu-button" ref={menuButton}
                aria-expanded={menu} aria-controls="workspace-navigation" onClick={() => setMenu(!menu)}>
                <Menu size={18} /> {t('Menu')}
              </button>
              {menu && <nav className="panel grouped-nav-panel" id="workspace-navigation" aria-label={t('Main navigation')}>
                <div className="grouped-nav-direct">{pages.slice(0, 4).map(navLink)}</div>
                {navigationGroups.map((group) => <details key={group.title}>
                  <summary>{t(group.title)} <ChevronDown size={16} /></summary>
                  <div>{group.paths.flatMap(path => pages.filter(item => item.to === path)).map(navLink)}</div>
                </details>)}
                <Link to="/join" onClick={() => setMenu(false)}><Zap size={17} /> {t('Student join')}</Link>
              </nav>}
            </div>
            <Brand />
            <span>{t('Workspace')}</span>
            <ChevronRight size={13} />
            <strong>{t(page?.title ?? 'Overview')}</strong>
          </div>
          <div className="topbar-actions">
            <LanguageSelector />
            {user.demo && <Badge tone="purple">{t('Demo workspace')}</Badge>}
            <ThemeControl />
            <div className="account">
              <button
                className="account-button"
                onClick={() => setAccount(!account)}
                aria-expanded={account}
              >
                <span className="initials">{initials}</span>
                <span className="account-label">
                  <strong>{user.name}</strong>
                  <small>{t('Lecturer')}</small>
                </span>
                <ChevronDown size={15} />
              </button>
              {account && (
                <section className="account-menu">
                  <Link to="/settings" onClick={() => setAccount(false)}>
                    <Settings2 size={17} /> {t('Settings')}
                  </Link>
                  <button onClick={() => void signOut()}>
                    <LogOut size={17} /> {t('Sign out')}
                  </button>
                </section>
              )}
            </div>
          </div>
        </div>
        <main className="workspace-main" id="main">
          {error ? (
            <Empty title={t('Workspace could not load')} description={error}>
              <button className="button primary" onClick={refresh}>
                {t('Retry')}
              </button>
            </Empty>
          ) : data ? (
            <WorkspaceContext.Provider value={{ user, data, refresh, signOut, preferences }}>
              <div className="aurora-page-enter" key={location.pathname}><Outlet /></div>
            </WorkspaceContext.Provider>
          ) : (
            <div role="status" className="loading">
              {t('Loading your workspace…')}
            </div>
          )}
        </main>
      </div>
      <AskAi role="lecturer"/>
    </div>
  )
}

export function CourseCard({ course }: { course: Course }) {
  const { t } = useTranslation()
  const character = { code: 31, hack: 2, design: 37, app: 39, graphic: 25, ai: 36 }[course.artwork] ?? 0
  return (
    <article className="course-card">
      <Link
        to={`/courses/${course.id}`}
        className="course-card-cover"
        aria-label={t('Open {0}', course.title)}
      >
        <CourseArt course={course} />
        <Avatar value={character} size={48} className="course-character" />
      </Link>
      <div className="course-card-body">
        <div className="course-card-title">
          <h3>
            <Link to={`/courses/${course.id}`}>{course.title}</Link>
          </h3>
          {course.archived > 0 && <Badge>{t('Archived')}</Badge>}
        </div>
        <p>{course.description}</p>
        <div className="course-card-footer">
          <span>
            <Users size={15} />
            {course.groups} {t('groups')}
          </span>
          <span>
            <GraduationCap size={15} />
            {course.students} {t('students')}
          </span>
          <span>
            <ClipboardList size={15} />
            {course.quizzes} {t('quizzes')}
          </span>
        </div>
        <Link
          className="course-open see-all"
          to={`/courses/${course.id}`}
          aria-label={t('Open course: {0}', course.title)}
        >
          {t('Open course')}
          <ChevronRight size={15} />
        </Link>
      </div>
    </article>
  )
}

const metrics = [
  { label: 'Courses', key: 'courses', icon: BookOpen, color: 'violet' },
  { label: 'Active groups', key: 'groups', icon: Users, color: 'blue' },
  { label: 'Students', key: 'students', icon: GraduationCap, color: 'teal' },
  { label: 'Quizzes created', key: 'quizzes', icon: ClipboardList, color: 'orange' },
  { label: 'Completed sessions', key: 'completed', icon: Trophy, color: 'violet' },
] as const

export function Overview() {
  const { t } = useTranslation()
  const { data, user } = useWorkspace()
  const active = data.sessions.filter((s) => !s.completed && s.phase !== 'CANCELLED')
  const completed = data.sessions.filter((s) => s.completed)
  const drafts = data.quizzes.filter((q) => q.status === 'draft')
  return (
    <>
      <Header
        title={t('Welcome back, {0}', user.name.split(' ')[0])}
        description={t('Here’s what’s happening across your courses and classrooms.')}
        actions={
          <Link to="/quizzes/new" className="button primary">
            <Plus size={18} /> {t('Create quiz')}
          </Link>
        }
      />
      <section className="welcome-hero">
        <AuroraArtwork />
        <div className="hero-content">
          <span className="hero-kicker">
            <Zap size={14} /> {t('LIVE CLASSROOM')}
          </span>
          <h2>{t('Bring your class together')}</h2>
          <p>{t('Pick a quiz, invite your students, and bring your next lesson to life.')}</p>
          <Link className="button hero-button" to="/quizzes">
            <CirclePlay size={18} /> {t('Host a live quiz')}
          </Link>
          <Link className="button hero-student-link" to="/student/practice"><Zap size={17} /> {t('Explore game modes')}</Link>
        </div>
      </section>
      <section className="metric-grid" aria-label={t('Workspace metrics')}>
        {metrics.map(({ label, key, icon: Icon, color }) => (
          <article className="metric" key={key}>
            <div className={`metric-icon ${color}`}>
              <Icon size={22} />
            </div>
            <div>
              <AuroraCount value={data.metrics[key]} />
              <span>{t(label)}</span>
            </div>
          </article>
        ))}
      </section>
      <section className="section">
        <div className="section-head">
          <div>
            <h2>{t('Your courses')}</h2>
            <p>{t('Manage groups, quizzes, and results for each course.')}</p>
          </div>
          <SeeAll to="/courses">{t('View all courses')}</SeeAll>
        </div>
        <div className="course-grid">
          {data.courses
            .filter((c) => !c.archived)
            .map((course) => (
              <CourseCard course={course} key={course.id} />
            ))}
        </div>
        {!data.metrics.courses && (
          <Empty title={t('Add your first course')}>
            <Link className="button primary" to="/courses">
              {t('Manage courses')}
            </Link>
          </Empty>
        )}
      </section>
      <section className="workspace-insights section">
        <article className="panel">
          <div className="section-head">
            <div>
              <h2>{t('Recent sessions')}</h2>
              <p>
                {number(data.metrics.completed)} {t('completed ·')} {percent(data.metrics.accuracy)}{' '}
                {t('average accuracy')}
              </p>
            </div>
            <SeeAll to="/reports">{t('All reports')}</SeeAll>
          </div>
          {active.length > 0 && (
            <div className="live-preview">
              <Badge tone="live">
                {active.length} {t('live')}
              </Badge>
              <Link to={`/host/${active[0].id}`}>{active[0].title}</Link>
            </div>
          )}
          {completed.length ? (
            <SessionRows rows={completed.slice(0, 4)} />
          ) : (
            <Empty
              title={t('No completed sessions yet')}
              description={t('Classroom sessions appear here after the podium.')}
            />
          )}
        </article>
        <article className="panel">
          <div className="section-head">
            <div>
              <h2>{t('Group leaders')}</h2>
              <p>
                {data.leaderGroup
                  ? `${data.leaderGroup.course} · ${data.leaderGroup.name}`
                  : t('Most active group')}
              </p>
            </div>
            {data.leaderGroup && (
              <SeeAll to={`/leaderboards/${data.leaderGroup.id}`}>{t('Leaderboard')}</SeeAll>
            )}
          </div>
          {data.leaders.length ? (
            <LeaderRows rows={data.leaders} />
          ) : (
            <Empty
              title={t('No ranked results yet')}
              description={t('Complete a ranked session to see your group’s leaders.')}
            />
          )}
        </article>
      </section>
      <section className="panel section">
        <div className="section-head">
          <div>
            <h2>{t('Draft quizzes')}</h2>
            <p>{t('Pick up where you left off.')}</p>
          </div>
          <SeeAll to="/quizzes?status=draft">{t('Quiz library')}</SeeAll>
        </div>
        {drafts.length ? (
          <div className="flex-list">
            {drafts.slice(0, 4).map((q) => (
              <Link className="file-row" key={q.id} to={`/quizzes/${q.id}/edit`}>
                <ClipboardList size={19} />
                <span>
                  <strong>{q.title}</strong>
                  <small>
                    {q.questions.length} {t('questions ·')} {date(q.updated)}
                  </small>
                </span>
                <ChevronRight size={16} />
              </Link>
            ))}
          </div>
        ) : (
          <Empty title={t('No open drafts')} />
        )}
      </section>
    </>
  )
}
export function SessionRows({ rows }: { rows: SessionSummary[] }) {
  const { t } = useTranslation()
  return (
    <div className="flex-list">
      {rows.map((s) => (
        <Link className="file-row" to={s.completed ? `/reports/${s.id}` : `/host/${s.id}`} key={s.id}>
          <span className="metric-icon violet">
            <Radio size={17} />
          </span>
          <span>
            <strong>{s.title}</strong>
            <small>
              {s.group_name} · {date(s.completed ?? s.created)}
            </small>
          </span>
          {s.completed ? (
            <Badge tone={s.invalidated ? 'amber' : 'neutral'}>
              {s.invalidated ? t('Excluded') : s.ranked ? t('Ranked') : t('Practice')}
            </Badge>
          ) : (
            <Badge tone={s.phase === 'CANCELLED' ? 'neutral' : 'live'}>
              {s.phase === 'CANCELLED' ? t('Cancelled') : t('Live')}
            </Badge>
          )}
          <ChevronRight size={15} />
        </Link>
      ))}
    </div>
  )
}
export function LeaderRows({ rows, profile = false, metric = 'points' }: { rows: Leader[]; profile?: boolean; metric?: LeaderboardMetric }) {
  return (
    <ol className="leader-rows">
      {rows.map((row) => (
        <li key={row.id}>
          <span className={`rank-chip rank-${row.rank}`}>{row.rank}</span>
          <Avatar value={row.avatar} size={34} />
          <span>{profile ? <Link to={`/students/${row.id}`}>{row.name}</Link> : row.name}</span>
          <strong>
            <BoardValue row={row} metric={metric} />
          </strong>
        </li>
      ))}
    </ol>
  )
}

const auditActions: Record<string, string> = {
  exclude_session: 'Excluded a session',
  restore_session: 'Restored a session',
  link_student_result: 'Linked a result to a student',
  unlink_student_result: 'Removed a student link',
}

export function Settings() {
  const { t } = useTranslation()
  const { user, preferences, signOut } = useWorkspace()
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const audit =
    useResource<{ action: string; entity: string; detail: string; created: number }[]>('/audit')
  return (
    <>
      <div className="universe-tools">
        <Link className="button secondary" to="/account/change/lecturer">{t('Change password')}</Link>
      </div>
      <Header
        title={t('Settings')}
        description={t('Manage your workspace appearance and arena audio.')}
      />
      <section className="panel settings-panel">
        <div className="section-head">
          <div>
            <h2>{t('Preferences')}</h2>
            <p>
              {user.name} · {user.email}
            </p>
          </div>
        </div>
        <form
          className="form-stack"
          onSubmit={async (e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            setError('')
            setSaved(false)
            try {
              await preferences({
                ...user.preferences,
                reduceMotion: data.has('reduceMotion'),
                music: Number(data.get('music')) / 100,
                effects: Number(data.get('effects')) / 100,
              })
              setSaved(true)
            } catch (error) {
              setError((error as Error).message)
            }
          }}
        >
          <label>
            {t('Appearance')}
            <ThemeControl standalone />
          </label>
          <label>
            {t('Music volume')}
            <input
              type="range"
              min={0}
              max={100}
              name="music"
              defaultValue={user.preferences.music * 100}
            />
          </label>
          <label>
            {t('Sound effects volume')}
            <input
              type="range"
              min={0}
              max={100}
              name="effects"
              defaultValue={user.preferences.effects * 100}
            />
          </label>
          <label className="checkbox-label">
            <input name="reduceMotion" type="checkbox" defaultChecked={user.preferences.reduceMotion} />{' '}
            {t('Reduce motion')}
          </label>
          <Alert>{error}</Alert>
          {saved && (
            <p role="status" className="success-text">
              {t('Preferences saved.')}
            </p>
          )}
          <button className="button primary">{t('Save preferences')}</button>
        </form>
      </section>
      <section className="panel section">
        <h2>{t('Results audit')}</h2>
        {audit.data?.length ? (
          <div className="flex-list">
            {audit.data.map((row, i) => (
              <div className="file-row" key={`${row.entity}-${i}`}>
                <Target size={17} />
                <span>
                  <strong>{t(auditActions[row.action] ?? row.action)}</strong>
                  <small>{row.detail}</small>
                </span>
                <small>{date(row.created)}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="subtle">{t('No changes to results have been recorded.')}</p>
        )}
      </section>
      <button className="button secondary section" onClick={() => void signOut()}>
        <LogOut size={16} /> {t('Sign out')}
      </button>
    </>
  )
}
