import { useEffect, useState, type FormEvent } from 'react'
import {
  BookOpen,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CirclePlay,
  ClipboardList,
  FilePlus2,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Radio,
  Settings2,
  Sparkles,
  Sun,
  Target,
  Trophy,
  Users,
  Zap,
} from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { api, date, number, percent } from './api'
import { Alert, Avatar, Badge, Brand, CourseArt, Empty, Header, SeeAll } from './ui'
import { useResource, useWorkspace, WorkspaceContext } from './state'
import {
  type Course,
  type Dashboard,
  type Leader,
  type Lecturer,
  type Preferences,
  type SessionSummary,
} from '../shared/model'

type Auth = { user: Lecturer | null; needsSetup: boolean; demo: boolean }
const pages = [
  { title: 'Overview', to: '/', icon: LayoutDashboard },
  { title: 'Courses', to: '/courses', icon: BookOpen },
  { title: 'My Groups', to: '/groups', icon: Users },
  { title: 'Students', to: '/students', icon: GraduationCap },
  { title: 'Quiz Library', to: '/quizzes', icon: ClipboardList },
  { title: 'Create Quiz', to: '/quizzes/new', icon: FilePlus2 },
  { title: 'Live Sessions', to: '/sessions', icon: Radio },
  { title: 'Leaderboards', to: '/leaderboards', icon: Trophy },
  { title: 'Reports & Analytics', to: '/reports', icon: ChartNoAxesCombined },
  { title: 'Settings', to: '/settings', icon: Settings2 },
]

function Login({ auth, onLogin }: { auth: Auth; onLogin: (user: Lecturer) => void }) {
  const [setup, setSetup] = useState(auth.needsSetup && !auth.demo)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const demoEmail = 'lecturer@quizarena.local'
  const demoPassword = 'QuizArena-Demo-2026!'
  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    const form = event ? new FormData(event.currentTarget) : null
    setBusy(true)
    setError('')
    try {
      const result = await api<{ user: Lecturer }>(
        setup ? '/setup' : '/login',
        'POST',
        form ? Object.fromEntries(form) : { email: demoEmail, password: demoPassword },
      )
      onLogin(result.user)
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login-layout">
      <section className="login-story">
        <Brand />
        <div>
          <p className="eyebrow">Live classroom quizzes</p>
          <h1>
            Bring the whole
            <br />
            class into play.
          </h1>
          <p>Host live quizzes and see how each group progresses over time.</p>
          <img src="/assets/hero.svg" alt="" />
        </div>
        <Link className="button translucent" to="/join">
          <Zap size={17} /> Join as a student
        </Link>
      </section>
      <section className="login-form">
        <div>
          <h2>{setup ? 'Set up QuizArena' : 'Welcome back'}</h2>
          <p>
            {setup
              ? 'Create the lecturer account for this workspace.'
              : 'Sign in to your lecturer workspace.'}
          </p>
          <form className="form-stack" onSubmit={submit}>
            {setup && (
              <label>
                Your name
                <input name="name" autoComplete="name" required maxLength={120} />
              </label>
            )}
            <label>
              Email address
              <input
                type="email"
                name="email"
                autoComplete="username"
                placeholder="you@example.com"
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                minLength={setup ? 12 : undefined}
                maxLength={128}
                autoComplete={setup ? 'new-password' : 'current-password'}
                required
              />
            </label>
            {setup && (
              <label>
                Setup token <span className="subtle">If configured</span>
                <input name="setupToken" type="password" autoComplete="off" />
              </label>
            )}
            <Alert>{error}</Alert>
            <button className="button primary" disabled={busy}>
              {busy ? 'Please wait…' : setup ? 'Create lecturer account' : 'Sign in'}
            </button>
          </form>
          {auth.demo && !setup && (
            <button
              className="button secondary demo-login"
              disabled={busy}
              onClick={() => void submit()}
            >
              <Sparkles size={18} /> Explore the demo workspace
            </button>
          )}
          {auth.needsSetup && (
            <button
              className="text-button login-switch"
              onClick={() => {
                setSetup(!setup)
                setError('')
              }}
            >
              {setup ? 'Back to sign in' : 'Set up a separate classroom workspace'}
            </button>
          )}
        </div>
      </section>
    </main>
  )
}

export function Admin() {
  const auth = useResource<Auth>('/auth')
  const [override, setOverride] = useState<Lecturer | null | undefined>(undefined)
  const user = override === undefined ? auth.data?.user : override
  useEffect(() => {
    document.documentElement.dataset.theme = user?.preferences.theme ?? 'light'
    document.documentElement.dataset.motion = user?.preferences.reduceMotion ? 'reduced' : 'full'
    return () => {
      document.documentElement.dataset.theme = 'light'
      document.documentElement.dataset.motion = 'full'
    }
  }, [user])
  if (auth.error)
    return (
      <main className="center-screen">
        <Empty title="QuizArena could not connect" description={auth.error}>
          <button className="button primary" onClick={auth.refresh}>
            Retry
          </button>
        </Empty>
      </main>
    )
  if (!auth.data)
    return (
      <div className="center-screen" role="status">
        Loading QuizArena…
      </div>
    )
  if (!user) return <Login auth={auth.data} onLogin={setOverride} />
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
  const { data, error, refresh } = useResource<Dashboard>('/dashboard')
  const [menu, setMenu] = useState(false)
  const [account, setAccount] = useState(false)
  const location = useLocation()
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
    <div className="app-shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      {menu && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={`sidebar ${menu ? 'open' : ''}`}>
        <Brand />
        <div className="workspace-name">
          <span className="workspace-icon">
            <GraduationCap size={19} />
          </span>
          <span>
            <strong>Academy Workspace</strong>
            <small>Lecturer workspace</small>
          </span>
        </div>
        <nav aria-label="Main navigation">
          <div className="nav-label">Workspace</div>
          {pages.slice(0, 6).map(({ title, to, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/' || to === '/quizzes'}
              onClick={() => setMenu(false)}
            >
              <Icon size={18} />
              {title}
            </NavLink>
          ))}
          <div className="nav-label split-nav">Classroom</div>
          {pages.slice(6).map(({ title, to, icon: Icon }) => (
            <NavLink key={to} to={to} onClick={() => setMenu(false)}>
              <Icon size={18} />
              {title}
            </NavLink>
          ))}
        </nav>
        <aside className="sidebar-bottom">
          <Link className="join-shortcut" to="/join">
            <span>
              <Zap size={16} />
            </span>
            <span>
              <strong>Student join</strong>
              <small>Open the PIN entry screen</small>
            </span>
            <ChevronRight size={15} />
          </Link>
        </aside>
      </aside>
      <div className="shell-main">
        <div className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button menu-toggle"
              aria-label="Open navigation"
              onClick={() => setMenu(!menu)}
            >
              <Menu size={22} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{page?.title ?? 'Overview'}</strong>
          </div>
          <div className="topbar-actions">
            {user.demo && <Badge tone="purple">Demo workspace</Badge>}
            <button
              className="icon-button theme-toggle"
              aria-label="Toggle theme"
              onClick={() =>
                void preferences({
                  ...user.preferences,
                  theme: user.preferences.theme === 'light' ? 'dark' : 'light',
                })
              }
            >
              {user.preferences.theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <div className="account">
              <button
                className="account-button"
                onClick={() => setAccount(!account)}
                aria-expanded={account}
              >
                <span className="initials">{initials}</span>
                <span className="account-label">
                  <strong>{user.name}</strong>
                  <small>Lecturer</small>
                </span>
                <ChevronDown size={15} />
              </button>
              {account && (
                <section className="account-menu">
                  <Link to="/settings" onClick={() => setAccount(false)}>
                    <Settings2 size={17} /> Settings
                  </Link>
                  <button onClick={() => void signOut()}>
                    <LogOut size={17} /> Sign out
                  </button>
                </section>
              )}
            </div>
          </div>
        </div>
        <main className="workspace-main" id="main">
          {error ? (
            <Empty title="Workspace could not load" description={error}>
              <button className="button primary" onClick={refresh}>
                Retry
              </button>
            </Empty>
          ) : data ? (
            <WorkspaceContext.Provider value={{ user, data, refresh, signOut, preferences }}>
              <Outlet />
            </WorkspaceContext.Provider>
          ) : (
            <div role="status" className="loading">
              Loading your workspace…
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export function CourseCard({ course }: { course: Course }) {
  return (
    <article className="course-card">
      <Link
        to={`/courses/${course.id}`}
        className="course-card-cover"
        aria-label={`Open ${course.title}`}
      >
        <CourseArt course={course} />
      </Link>
      <div className="course-card-body">
        <div className="course-card-title">
          <h3>
            <Link to={`/courses/${course.id}`}>{course.title}</Link>
          </h3>
          {course.archived > 0 && <Badge>Archived</Badge>}
        </div>
        <p>{course.description}</p>
        <div className="course-card-footer">
          <span>
            <Users size={15} />
            {course.groups} groups
          </span>
          <span>
            <GraduationCap size={15} />
            {course.students} students
          </span>
          <span>
            <ClipboardList size={15} />
            {course.quizzes} quizzes
          </span>
        </div>
        <Link
          className="course-open see-all"
          to={`/courses/${course.id}`}
          aria-label={`Open course: ${course.title}`}
        >
          Open course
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
] as const

export function Overview() {
  const { data, user } = useWorkspace()
  const active = data.sessions.filter((s) => !s.completed && s.phase !== 'CANCELLED')
  const completed = data.sessions.filter((s) => s.completed)
  const drafts = data.quizzes.filter((q) => q.status === 'draft')
  return (
    <>
      <Header
        title={`Welcome back, ${user.name.split(' ')[0]}`}
        description="Here’s what’s happening across your courses and classrooms."
        actions={
          <Link to="/quizzes/new" className="button primary">
            <Plus size={18} /> Create quiz
          </Link>
        }
      />
      <section className="welcome-hero">
        <img src="/assets/hero.svg" alt="" />
        <div className="hero-content">
          <span className="hero-kicker">
            <Zap size={14} /> LIVE CLASSROOM
          </span>
          <h2>Ready to play?</h2>
          <p>Pick a quiz, invite your students, and bring your next lesson to life.</p>
          <Link className="button hero-button" to="/quizzes">
            <CirclePlay size={18} /> Host a live quiz
          </Link>
        </div>
      </section>
      <section className="metric-grid" aria-label="Workspace metrics">
        {metrics.map(({ label, key, icon: Icon, color }) => (
          <article className="metric" key={key}>
            <div className={`metric-icon ${color}`}>
              <Icon size={22} />
            </div>
            <div>
              <strong>{number(data.metrics[key])}</strong>
              <span>{label}</span>
            </div>
          </article>
        ))}
      </section>
      <section className="section">
        <div className="section-head">
          <div>
            <h2>Your courses</h2>
            <p>Manage groups, quizzes, and results for each course.</p>
          </div>
          <SeeAll to="/courses">View all courses</SeeAll>
        </div>
        <div className="course-grid">
          {data.courses
            .filter((c) => !c.archived)
            .map((course) => (
              <CourseCard course={course} key={course.id} />
            ))}
        </div>
        {!data.metrics.courses && (
          <Empty title="Add your first course">
            <Link className="button primary" to="/courses">
              Manage courses
            </Link>
          </Empty>
        )}
      </section>
      <section className="workspace-insights section">
        <article className="panel">
          <div className="section-head">
            <div>
              <h2>Recent sessions</h2>
              <p>
                {number(data.metrics.completed)} completed · {percent(data.metrics.accuracy)} average
                accuracy
              </p>
            </div>
            <SeeAll to="/reports">All reports</SeeAll>
          </div>
          {active.length > 0 && (
            <div className="live-preview">
              <Badge tone="live">{active.length} live</Badge>
              <Link to={`/host/${active[0].id}`}>{active[0].title}</Link>
            </div>
          )}
          {completed.length ? (
            <SessionRows rows={completed.slice(0, 4)} />
          ) : (
            <Empty
              title="No completed sessions yet"
              description="Classroom sessions appear here after the podium."
            />
          )}
        </article>
        <article className="panel">
          <div className="section-head">
            <div>
              <h2>Group leaders</h2>
              <p>
                {data.leaderGroup
                  ? `${data.leaderGroup.course} · ${data.leaderGroup.name}`
                  : 'Most active group'}
              </p>
            </div>
            {data.leaderGroup && (
              <SeeAll to={`/leaderboards/${data.leaderGroup.id}`}>Leaderboard</SeeAll>
            )}
          </div>
          {data.leaders.length ? (
            <LeaderRows rows={data.leaders} />
          ) : (
            <Empty
              title="No ranked results yet"
              description="Complete a ranked session to see your group’s leaders."
            />
          )}
        </article>
      </section>
      <section className="panel section">
        <div className="section-head">
          <div>
            <h2>Draft quizzes</h2>
            <p>Pick up where you left off.</p>
          </div>
          <SeeAll to="/quizzes?status=draft">Quiz library</SeeAll>
        </div>
        {drafts.length ? (
          <div className="flex-list">
            {drafts.slice(0, 4).map((q) => (
              <Link className="file-row" key={q.id} to={`/quizzes/${q.id}/edit`}>
                <ClipboardList size={19} />
                <span>
                  <strong>{q.title}</strong>
                  <small>
                    {q.questions.length} questions · {date(q.updated)}
                  </small>
                </span>
                <ChevronRight size={16} />
              </Link>
            ))}
          </div>
        ) : (
          <Empty title="No open drafts" />
        )}
      </section>
    </>
  )
}
export function SessionRows({ rows }: { rows: SessionSummary[] }) {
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
              {s.invalidated ? 'Excluded' : s.ranked ? 'Ranked' : 'Practice'}
            </Badge>
          ) : (
            <Badge tone={s.phase === 'CANCELLED' ? 'neutral' : 'live'}>
              {s.phase === 'CANCELLED' ? 'Cancelled' : 'Live'}
            </Badge>
          )}
          <ChevronRight size={15} />
        </Link>
      ))}
    </div>
  )
}
export function LeaderRows({ rows, profile = false }: { rows: Leader[]; profile?: boolean }) {
  return (
    <ol className="leader-rows">
      {rows.map((row) => (
        <li key={row.id}>
          <span className={`rank-chip rank-${row.rank}`}>{row.rank}</span>
          <Avatar value={row.avatar} size={34} />
          <span>{profile ? <Link to={`/students/${row.id}`}>{row.name}</Link> : row.name}</span>
          <strong>
            {number(row.score)} <small>pts</small>
          </strong>
        </li>
      ))}
    </ol>
  )
}

export function Settings() {
  const { user, preferences, signOut } = useWorkspace()
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const audit =
    useResource<{ action: string; entity: string; detail: string; created: number }[]>('/audit')
  return (
    <>
      <Header title="Settings" description="Manage your workspace appearance and arena audio." />
      <section className="panel settings-panel">
        <div className="section-head">
          <div>
            <h2>Preferences</h2>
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
                theme: data.get('theme') === 'dark' ? 'dark' : 'light',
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
            Appearance
            <select name="theme" defaultValue={user.preferences.theme}>
              <option value="light">Light mode</option>
              <option value="dark">Dark mode</option>
            </select>
          </label>
          <label>
            Music volume
            <input
              type="range"
              min={0}
              max={100}
              name="music"
              defaultValue={user.preferences.music * 100}
            />
          </label>
          <label>
            Sound effects volume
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
            Reduce motion
          </label>
          <Alert>{error}</Alert>
          {saved && (
            <p role="status" className="success-text">
              Preferences saved.
            </p>
          )}
          <button className="button primary">Save preferences</button>
        </form>
      </section>
      <section className="panel section">
        <h2>Ranked score audit</h2>
        {audit.data?.length ? (
          <div className="flex-list">
            {audit.data.map((row, i) => (
              <div className="file-row" key={`${row.entity}-${i}`}>
                <Target size={17} />
                <span>
                  <strong>
                    {row.action === 'exclude_session' ? 'Excluded a session' : 'Restored a session'}
                  </strong>
                  <small>{row.detail}</small>
                </span>
                <small>{date(row.created)}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="subtle">No ranking eligibility changes have been recorded.</p>
        )}
      </section>
      <button className="button secondary section" onClick={() => void signOut()}>
        <LogOut size={16} /> Sign out
      </button>
    </>
  )
}
