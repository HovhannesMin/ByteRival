import { BoardMetricControl, BoardValue, RankingModeBadge } from './ranking'
import type { LeaderboardMetric } from '../shared/ranking'
import { createContext, useContext, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, BookOpen, BrainCircuit, Eye, EyeOff, GraduationCap, Layers, LogOut, Presentation, Radio, Trophy, Zap } from 'lucide-react'
import { type PracticeQuiz, type PracticeMode, type StudentBoard, type StudentHome, type StudentIdentity, lightningTimes, practiceModes } from '../shared/practice'
import { demoStudent } from '../shared/student-preview'
import { api, date, number, percent } from './api'
import { AuroraArtwork, AuroraCount } from './aurora'
import { Brand, BrandLoading } from './brand'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { AccessLink, GuestEntryButton } from './guest-entry'
import { AnimatedGuestAuroraHero } from './guest-aurora'
import { ThemeControl } from './theme'
import { Alert, Avatar, Copy, Empty, Header, LanguageSelector, Modal } from './ui'

const StudentContext = createContext<StudentIdentity | null>(null)
export const useStudent = () => useContext(StudentContext)!
export const modeName: Record<PracticeMode, string> = {
  classic: 'Classic', lightning: 'Lightning Round', level: 'Level Up Challenge', neural: 'Neural Challenge',
}
const modeDescriptions: Record<PracticeMode, string> = {
  classic: 'Play the quiz with its original rules.',
  lightning: 'Answer short questions against a faster timer.',
  level: 'Progress through the available difficulty stages.',
  neural: 'Activate a network node with each correct answer.',
}
const modeIcons = { classic: BookOpen, lightning: Zap, level: Layers, neural: BrainCircuit }

import { useLearningFlags } from './learning-context'

export function StudentShell() {
  const learning = useLearningFlags()
  const { t } = useTranslation()
  const auth = useResource<{ user: StudentIdentity | null; preview?: boolean; independent?: boolean }>('/student/auth')
  const location = useLocation()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [visiblePassword, setVisiblePassword] = useState(false)
  const [verification, setVerification] = useState<string>()
  const [activationSent, setActivationSent] = useState(false)
  const [resent, setResent] = useState(false)
  const user = auth.data?.user
  const [navOpen, setNavOpen] = useState(false)
  const activating = location.pathname === '/student/activate'
  const registering = location.pathname === '/student/register'
  const pendingPin = new URLSearchParams(location.search).get('livePin')
  const livePin = pendingPin && /^\d{6}$/.test(pendingPin) ? pendingPin : null
  const liveQuery = livePin ? '?livePin=' + livePin : ''
  const invite = new URLSearchParams(location.hash.slice(1)).get('code') ?? ''
  const verifying = registering && verification !== undefined
  useEffect(() => {
    setVerification(undefined)
    setActivationSent(false)
    setResent(false)
    setVisiblePassword(false)
    setError('')
  }, [location.pathname])
  useEffect(() => {
    if (!user) return
    document.documentElement.dataset.motion = user.reduceMotion ? 'reduced' : 'full'
    return () => { document.documentElement.dataset.motion = 'full' }
  }, [user])
  async function signIn(data: Record<string, FormDataEntryValue>, demo = false) {
    setBusy(true)
    setError('')
    try {
      if (registering && !verifying) {
        if (data.password !== data.confirmPassword) throw new Error('Passwords do not match.')
        await api('/student/register/email', 'POST', data)
        setVerification(String(data.email))
        return
      }
      if (activating) {
        await api('/student/activate', 'POST', { code:data.code,email:data.email })
        setActivationSent(true)
        return
      }
      await api('/student/' + (verifying ? 'register/verify' : 'login'), 'POST', data)
      if (demo && location.pathname === '/student') navigate('/student/practice')
      if (livePin) navigate('/join?pin=' + livePin, { replace: true })
      else if (activating || registering) navigate('/student', { replace: true })
      auth.refresh()
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  async function resendCode() {
    setBusy(true)
    setError('')
    setResent(false)
    try {
      if (!verification) return
      await api('/student/register/email/resend', 'POST', { email: verification })
      setResent(true)
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  if (auth.error) return <Empty title={t('ByteRival could not connect')} description={auth.error}>
    <button className="button secondary" onClick={auth.refresh}>{t('Retry')}</button>
  </Empty>
  if (!auth.data) return <BrandLoading>{t('Loading ByteRival…')}</BrandLoading>
  const registrationClosed = registering && !verifying && !auth.data.independent
  return <div className="universe">
    <a className="skip-link" href="#student-main">{t('Skip to content')}</a>
    <header className="universe-bar">
      <Brand to={user ? '/student' : '/'} />
      <div className="universe-tools"><LanguageSelector /><ThemeControl />
        {user && <button type="button" className="button secondary" onClick={async () => {
          try { await api('/student/logout', 'POST'); auth.refresh() }
          catch (error) { setError((error as Error).message) }
        }}><LogOut size={16} /> {t('Sign out')}</button>}
      </div>
    </header>
    {(!user || activating || registering) ? <main id="student-main" className="universe-content universe-entry">
      <AnimatedGuestAuroraHero label="Student Universe" title="Learn Together. Grow Together."
        description="Practice at your pace, study with classmates, and follow your classroom progress." />
      <section className="panel universe-auth">
        <GraduationCap size={30} />
        <h2>{t(activating ? 'Activate student account' : verifying ? 'Verify your email' : registering ? 'Create your student account' : 'Student sign in')}</h2>
        {activating && <p>{t('Use the one-time invitation from your lecturer to set your password.')}</p>}
        {!activating && !registering && import.meta.env.DEV && auth.data.preview && <button type="button" className="button secondary universe-demo"
          disabled={busy} onClick={() => void signIn({ email: demoStudent.email, password: demoStudent.password }, true)}>
          <Zap size={18} /> {t('Try as a demo student')}
        </button>}
        {registrationClosed && <Alert>{t('Independent student registration is currently closed.')}</Alert>}
        {activationSent && <p role="status">{t('Check your email for an activation link if eligible. If you already have a student account, sign in and ask your lecturer to link it.')}</p>}
        {!registrationClosed && !activationSent && !verifying && <form className="form-stack" key={verifying ? 'verify' : location.pathname} onSubmit={(event) => {
          event.preventDefault()
          void signIn(Object.fromEntries(new FormData(event.currentTarget)))
        }}>
          {activating && <label>{t('Invitation code')}<input name="code" required defaultValue={invite} autoComplete="off" /></label>}
          {registering && <>
            <label>{t('First name')}<input name="first_name" autoComplete="given-name" maxLength={60} required /></label>
            <label>{t('Last name')}<input name="last_name" autoComplete="family-name" maxLength={60} required /></label>
          </>}
          <label>{t('Email address')}<input type="email" name="email" required autoComplete="username" /></label>
          {!activating && <div className="access-password">
            <label htmlFor="student-password">{t('Password')}</label>
            <div><input id="student-password" type={visiblePassword ? 'text' : 'password'} name="password" required maxLength={128}
              minLength={activating || registering ? 12 : undefined} autoComplete={activating || registering ? 'new-password' : 'current-password'} />
              <button type="button" className="icon-button" aria-controls="student-password" aria-label={t(visiblePassword ? 'Hide password' : 'Show password')}
                onClick={() => setVisiblePassword(!visiblePassword)}>{visiblePassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div>
          </div>}
          {registering && <label>{t('Repeat password')}<input type="password" name="confirmPassword" required
            autoComplete="new-password" minLength={12} maxLength={128} /></label>}
          <Alert>{t(error)}</Alert>
          <button className="button primary" disabled={busy}>{t(activating ? 'Send activation email' : registering ? 'Create account' : 'Sign in')}</button>
        </form>}
        {verifying && <div className="form-stack">
          <p role="status">{t('If eligible, check your email for the Verify Email Address button.')}</p>
          <Link className="button secondary" to="/account/verify/student-registration">{t('Enter verification code')}</Link>
          <button className="button secondary" type="button" disabled={busy} onClick={() => void resendCode()}>{t('Resend verification email')}</button>
          {resent && <p>{t('Wait one minute between requests.')}</p>}
          <button className="button secondary" type="button" disabled={busy}
            onClick={() => { setVerification(undefined); setResent(false); setError('') }}>{t('Start again')}</button>
          <Alert>{t(error)}</Alert>
        </div>}
        {activationSent && <button className="button secondary" onClick={() => setActivationSent(false)}>{t('Start again or request a new link')}</button>}
        <div className="access-actions student-access-actions">
          {activating || registering ? <Link to={'/student' + liveQuery}>{t('Student sign in')}</Link> : <>
            <GuestEntryButton to={livePin ? '/join?pin=' + livePin + '&guest=1' : '/guest'} description="No account needed. Explore and play." />
            <div className="access-grid">
                <AccessLink to={livePin ? '/join?pin=' + livePin : '/join'} title="Join a Quiz" description="Enter a game PIN." icon={Radio} />
            </div>
            {auth.data.independent && <Link className="access-staff-link" to={'/student/register' + liveQuery}>{t('Create a student account')}</Link>}
            <Link className="access-staff-link" to="/account/forgot/student">{t('Forgot password')}</Link>
          </>}
          <AccessLink to="/#lecturer-login" title="Lecturer workspace" description="Manage your classroom." icon={Presentation} />
        </div>
      </section>
    </main> : <main id="student-main" className="universe-content">
      {!location.pathname.startsWith('/student/room/') && <div className="universe-navigation" onKeyDown={(event) => {
        if (event.key === 'Escape' && navOpen) { setNavOpen(false); event.currentTarget.querySelector('button')?.focus() }
      }}>
        <button type="button" className="button secondary universe-nav-toggle" onClick={() => setNavOpen(!navOpen)}
          aria-expanded={navOpen} aria-controls="student-navigation">{t('Student navigation')}</button>
        <nav id="student-navigation" className={'universe-tabs' + (navOpen ? ' expanded' : '')} aria-label={t('Student navigation')}>
        {[
          ['Overview', '/student'], ['Quiz Library', '/student/library'], ['Practice Arena', '/student/practice'],
          ['Join a Group', '/student/enrollment'], ['Host a Live Quiz', '/student/live'],
          ['Join private room', '/student/join'], ['Join live class', '/join'], ['Monthly Leaderboard', '/student/leaderboard'],
          ['My Results', '/student/results'], ...(learning.analytics ? [['Learning Analytics', '/student/analytics']] : []),
          ...(learning.interview ? [['AI Interview','/student/interview']] : []),
          ...(learning.code ? [['ByteRival Code','/student/code']] : []), ['Settings', '/student/settings'],
        ].map(([label, path]) => <NavLink key={path} to={path} end onClick={() => setNavOpen(false)}>{t(label)}</NavLink>)}
        </nav>
      </div>}
      <Alert>{error}</Alert>
      <StudentContext.Provider value={user}><div className="aurora-page-enter" key={location.pathname}><Outlet context={auth.refresh} /></div></StudentContext.Provider>
    </main>}
  </div>
}

export function StudentHomePage({ results = false }: { results?: boolean }) {
  const { t } = useTranslation()
  const user = useStudent()
  const source = useResource<StudentHome>('/student/home')
  const data = source.data
  if (!data) return source.error ? <Alert>{source.error}</Alert> : <BrandLoading>{t('Loading ByteRival…')}</BrandLoading>
  const hasClassroom = data.groups.length > 0 || data.officialCount > 0
  return <div className="universe-stack">
    {results ? <Header title={t('My Results')} /> : <>
      <section className="universe-hero">
        <AuroraArtwork mark />
        <div><span className="universe-avatar"><Avatar value={user.avatar} size={48} /> {t('Student Universe')}</span>
          <h1>{user.name}</h1>
          <p>{t('Learn Together. Grow Together.')}</p>
          <div className="universe-tools">
            <Link className="button primary" to="/student/practice">{t('Explore game modes')} <ArrowRight size={16} /></Link>
            <Link className="button secondary" to="/join">{t('Join live class')}</Link>
            <Link className="button secondary" to="/student/enrollment">{t('Join a Group')}</Link>
          </div>
        </div>
      </section>
      <section className="panel universe-card learner-id">
        <div><strong>{t('My student ID')}</strong><p>{t('Give this ID to your lecturer to link the right roster entry.')}</p></div>
        <Copy value={user.id} label={t('Copy student ID')} />
        <code>{user.id}</code>
      </section>
      <div className="universe-grid universe-metrics">
        {([
          ...(hasClassroom ? [
            ['Official Total Points', data.groups.reduce((sum, group) => sum + group.total, 0)],
            ['Official Quizzes Completed', data.officialCount],
            ['Official Accuracy', data.questions ? percent(data.correct / data.questions) : '—'],
          ] as const : []),
          ['Practice Sessions Completed', data.practiceCount],
        ] as const).map(([label, value]) => <article key={label} className="panel universe-card"><span>{t(label)}</span>
          {typeof value === 'number' ? <AuroraCount value={value} /> : <strong>{value}</strong>}</article>)}
      </div>
      <section><h2>{t('My Courses and Groups')}</h2>
        <div className="universe-grid">{data.groups.map((group) => <Link className="panel universe-card" key={group.id} to={'/student/leaderboard?group=' + group.id}>
          <BookOpen size={22} /><strong>{group.name}</strong><span>{group.course}</span>
          <span>{number(group.monthly)} {t('monthly points')} {group.rank ? ' · #' + group.rank : ''}</span>
        </Link>)}</div>
        {!data.groups.length && <Empty title={t('No active groups')} description={t('You can still play quizzes from the public practice library.')} />}
      </section>
    </>}
    {(hasClassroom || results) && <section className="panel universe-card">
      <h2>{t('Official Results')}</h2>
      {data.history.length ? <ul className="universe-list">
        {data.history.slice(0, results ? undefined : 5).map((row) => <li key={row.id}>
          <div><strong>{row.title}</strong><small>{row.group} · {date(row.completed)}</small></div>
          <div><RankingModeBadge mode={row.rankingMode} /><span>#{row.rank} · {number(row.score)} {t('points')}</span></div>
        </li>)}
      </ul> : <p>{t('Your classroom results will appear here.')}</p>}
      {!!data.streak && <p>{t('Best recent official streak')} <strong>{data.streak}</strong></p>}
    </section>}
    {results && <section className="panel universe-card">
      <h2>{t('Official Achievements')}</h2>
      {data.achievements.length ? <ul className="universe-list">{data.achievements.map((row) =>
        <li key={row.id}><strong>{row.title}</strong><span>{row.awarded.map((title) => t(title)).join(' · ')}</span></li>)}</ul>
        : <p>{t('Your classroom awards will appear here.')}</p>}
    </section>}
    <section className="panel universe-card">
      <h2>{t('Practice History')}</h2>
      <p>{t('Practice results do not affect official academic points.')}</p>
      {data.practice.length ? <ul className="universe-list">
        {data.practice.slice(0, results ? undefined : 5).map((row) => <li key={row.id}>
          <Link to={'/student/room/' + row.id}><strong>{row.title}</strong><small>{t(modeName[row.mode])} · {row.group} · {date(row.completed)}</small></Link>
          <span>{number(row.score)} {t('practice points')}</span>
        </li>)}
      </ul> : <Link className="button secondary" to="/student/practice">{t('Start practice')}</Link>}
    </section>
  </div>
}

export function PracticeLibrary({ arena = false }: { arena?: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const source = useResource<PracticeQuiz[]>('/student/library')
  const [search, setSearch] = useState('')
  const [course, setCourse] = useState('')
  const [topic, setTopic] = useState('')
  const [choice, setChoice] = useState<{ quiz: PracticeQuiz; kind: 'solo' | 'private' }>()
  const [mode, setMode] = useState<PracticeMode>('classic')
  const [seconds, setSeconds] = useState<number>(10)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const quizzes = source.data ?? []
  const selectedMode = practiceModes.find((key) => key === params.get('mode'))
  function chooseMode(key?: PracticeMode) {
    const next = new URLSearchParams(params)
    if (key) next.set('mode', key)
    else next.delete('mode')
    setParams(next, { replace: true })
  }
  const filtered = quizzes.filter((q) =>
    (!params.get('quiz') || q.id === params.get('quiz')) && (!params.get('group') || q.groupId === params.get('group'))
    && (!params.get('retry') || q.solo)
    && (!selectedMode || !q.modes[selectedMode])
    && (!course || q.course === course) && (!topic || q.topics.includes(topic))
    && [q.title, q.group, q.course].join(' ').toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  function choose(quiz: PracticeQuiz, kind: 'solo' | 'private') {
    setChoice({ quiz, kind })
    setMode(selectedMode ?? 'classic')
    setError('')
  }
  async function create() {
    if (!choice) return
    setBusy(true)
    setError('')
    try {
      const result = await api<{ id: string }>('/student/practice', 'POST', {
        quiz: choice.quiz.id, group: choice.quiz.groupId, kind: choice.kind, mode,
        seconds: mode === 'lightning' ? seconds : undefined, topic: topic || undefined, retry: params.get('retry') || undefined,
      })
      navigate('/student/room/' + result.id)
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  return <div className="universe-stack">
    <Header title={t(arena ? 'Practice Arena' : 'Quiz Library')} description={t('Practice results do not affect official academic points.')}
      actions={<Link className="button secondary" to="/student/join"><Radio size={17} /> {t('Join private room')}</Link>} />
    {arena && <section className="universe-mode-browser" aria-labelledby="practice-mode-title">
      <div className="universe-mode-heading"><h2 id="practice-mode-title">{t('Choose a game mode')}</h2>
        {selectedMode && <button type="button" className="button secondary" onClick={() => chooseMode()}>{t('Show all quizzes')}</button>}
      </div>
      <div className="universe-mode-grid">
        {practiceModes.map((key) => {
          const Icon = modeIcons[key]
          return <button type="button" className="universe-mode universe-mode-feature" data-mode={key} key={key} aria-pressed={selectedMode === key}
            onClick={() => chooseMode(key === selectedMode ? undefined : key)}>
            <span className="universe-mode-icon"><Icon size={27} /></span>
            <strong>{t(modeName[key])}</strong><span>{t(modeDescriptions[key])}</span>
          </button>
        })}
      </div>
    </section>}
    {params.get('retry') && <p>{t('Choose the same authorized quiz to retry missed questions.')}</p>}
    {arena && <h2 className="universe-quiz-heading">{selectedMode ? t('Quizzes for {0}', t(modeName[selectedMode])) : t('Choose a quiz')}</h2>}
    <div className="universe-filters">
      <label>{t('Search')}<input value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <label>{t('Course')}<select value={course} onChange={(e) => { setCourse(e.target.value); setTopic('') }}>
        <option value="">{t('All courses')}</option>
        {[...new Set(quizzes.map((q) => q.course))].map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <label>{t('Topic')}<select value={topic} onChange={(e) => setTopic(e.target.value)}>
        <option value="">{t('All topics')}</option>
        {[...new Set(quizzes.filter((q) => !course || course === q.course).flatMap((q) => q.topics))].sort().map((name) => <option key={name}>{name}</option>)}
      </select></label>
    </div>
    <Alert>{source.error}</Alert>
    <div className="universe-grid">{filtered.map((quiz) => <article className="panel universe-card" key={quiz.id + ':' + quiz.groupId}>
      <BookOpen size={24} /><span>{quiz.course} · {quiz.group}</span><h2>{quiz.title}</h2>
      <p>{quiz.questions} {t('questions')} · {Math.ceil(quiz.seconds / 60)} {t('min')}</p>
      <div className="universe-tools">
        {quiz.solo && <button className="button primary" onClick={() => choose(quiz, 'solo')}>{t('Practice Alone')}</button>}
        {quiz.multiplayer && !params.get('retry') && <button className="button secondary" onClick={() => choose(quiz, 'private')}>{t('Create Private Room')}</button>}
      </div>
    </article>)}</div>
    {source.data && !filtered.length && <Empty title={t('No quizzes available')} description={t(selectedMode
      ? 'Try another mode or clear the filters to find a compatible quiz.'
      : 'Your lecturer chooses which published quizzes your group can practice.')} />}
    {choice && <Modal close={() => { if (!busy) setChoice(undefined) }} title={choice.quiz.title + ' · ' + t('Game mode')}>
      <div className="form-stack">
        <div className="universe-mode-grid universe-mode-dialog" role="group" aria-label={t('Game mode')}>
          {practiceModes.map((key) => {
            const Icon = modeIcons[key]
            const issue = choice.quiz.modes[key]
            return <button type="button" className="universe-mode" key={key} aria-pressed={mode === key} disabled={Boolean(issue)} onClick={() => setMode(key)}>
              <Icon size={23} /><strong>{t(modeName[key])}</strong><span>{t(issue ?? modeDescriptions[key])}</span>
            </button>
          })}
        </div>
        {mode === 'lightning' && <label>{t('Seconds per question')}<select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
          {lightningTimes.map((value) => <option key={value}>{value}</option>)}
        </select></label>}
        <Alert>{error}</Alert>
        <div className="universe-tools">
          <button className="button primary" disabled={busy} onClick={() => void create()}>{t(choice.kind === 'solo' ? 'Start practice' : 'Create room')}</button>
          <button className="button secondary" onClick={() => setChoice(undefined)}>{t('Cancel')}</button>
        </div>
      </div>
    </Modal>}
  </div>
}

export function StudentJoin() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <section className="panel universe-card universe-auth">
    <Radio size={30} /><h1>{t('Join private room')}</h1>
    <p>{t('Enter the room PIN shared by a classmate in your group.')}</p>
    <form className="form-stack" onSubmit={async (event) => {
      event.preventDefault()
      setBusy(true)
      setError('')
      try {
        const input = Object.fromEntries(new FormData(event.currentTarget))
        const result = await api<{ id: string }>('/student/practice/join', 'POST', input)
        navigate('/student/room/' + result.id)
      } catch (error) { setError((error as Error).message) }
      finally { setBusy(false) }
    }}>
      <label>{t('Room PIN')}<input name="pin" inputMode="numeric" autoComplete="off" required pattern="[0-9]{6}" maxLength={6} defaultValue={params.get('pin') ?? ''} /></label>
      <Alert>{error}</Alert>
      <button className="button primary" disabled={busy}>{t('Join room')}</button>
    </form>
  </section>
}

export function StudentLeaderboard() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const source = useResource<StudentHome>('/student/home')
  const group = params.get('group') ?? source.data?.groups[0]?.id ?? ''
  const month = params.get('month')
  return <div className="universe-stack">
    <Header title={t('Monthly Leaderboard')} description={t('Points are credited to the month the classroom session finishes.')} />
    <label>{t('Group')}<select value={group} onChange={(event) => setParams({ group: event.target.value })}>
      {(source.data?.groups ?? []).map((g) => <option key={g.id} value={g.id}>{g.course} · {g.name}</option>)}
    </select></label>
    {group && <Board group={group} month={month} setMonth={(value) => setParams({ group, ...(value ? { month: value } : {}) })} />}
    {source.data && !group && <Empty title={t('No active groups')} />}
    <Alert>{source.error}</Alert>
  </div>
}
function Board({ group, month, setMonth }: { group: string; month: string | null; setMonth: (month: string) => void }) {
  const { t } = useTranslation()
  const [metric, setMetric] = useState<LeaderboardMetric>('points')
  const query = new URLSearchParams({ metric, ...(month ? { month } : {}) })
  const path = '/student/leaderboard/' + group + '?' + query
  const source = useResource<StudentBoard>(path)
  const refresh = source.refresh
  useEffect(() => {
    const update = () => { if (!document.hidden) refresh() }
    const interval = window.setInterval(update, 15_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', update)
    }
  }, [refresh])
  const rows = source.data?.rows ?? []
  const own = rows.find((row) => row.you)
  return <div className="universe-stack">
    <div className="universe-filters">
      <label>{t('Month')}<input type="month" value={month === 'all' ? '' : month ?? source.data?.month ?? ''}
        onChange={(event) => setMonth(event.target.value)} /></label>
      <div className="universe-tools">
        <button className="button secondary" onClick={() => setMonth('')}>{t('Current month')}</button>
        <button className="button secondary" onClick={() => setMonth('all')}>{t('All-time')}</button>
      </div>
    </div>
    <BoardMetricControl value={metric} change={setMetric} />
    <Alert>{source.error}</Alert>
    {own && <div className="panel universe-card"><strong>{t('Your rank')} #{own.rank}</strong><BoardValue row={own} metric={metric} /></div>}
    <div className="universe-grid">{rows.filter((row) => row.rank <= 3).map((row) => <article key={row.id} className="panel universe-card universe-podium">
      <Trophy size={24} /><Avatar value={row.avatar} size={50} /><strong>#{row.rank} {row.name}</strong><BoardValue row={row} metric={metric} />
    </article>)}</div>
    {rows.length > 0 && <ol className="panel universe-list universe-card">{rows.map((row) =>
      <li key={row.id}><div><Avatar value={row.avatar} size={32} /> <strong>#{row.rank} {row.name}{row.you ? ' · ' + t('You') : ''}</strong></div><BoardValue row={row} metric={metric} /></li>)}</ol>}
    {source.data && !rows.length && <Empty title={t('No ranked results for this period')} />}
  </div>
}

export function StudentSettings() {
  const { t } = useTranslation()
  const user = useStudent()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [reduced, setReduced] = useState(user.reduceMotion)
  const [linkCode, setLinkCode] = useState('')
  const [busy, setBusy] = useState(false)
  return <div className="universe-stack">
    <Header title={t('Settings')} />
    <section className="panel universe-card">
      <div className="universe-avatar"><Avatar value={user.avatar} size={48} /><div><h2>{user.name}</h2><p>{user.email}</p></div></div>
      <label className="checkbox-label"><input type="checkbox" checked={reduced} onChange={async (event) => {
        const enabled = event.target.checked
        try {
          await api('/student/preferences', 'PUT', { reduceMotion: enabled })
          setReduced(enabled)
          document.documentElement.dataset.motion = enabled ? 'reduced' : 'full'
        } catch (error) { setError((error as Error).message) }
      }} />{t('Reduce motion')}</label>
    </section>
    {user.independent && <section className="panel universe-card universe-stack">
      <h2>{t('Link to your academic roster')}</h2>
      <p>{t('Give this one-time linking code only to the lecturer who should connect your account to their roster.')}</p>
      <button className="button secondary" disabled={busy} onClick={async () => {
        setBusy(true);setError('')
        try { setLinkCode((await api<{code:string}>('/student/link-code','POST')).code) }
        catch (failure) { setError(t((failure as Error).message)) }
        finally { setBusy(false) }
      }}>{t('Create linking code')}</button>
      {linkCode && <div><code>{linkCode}</code> <Copy value={linkCode} label={t('Copy linking code')} /></div>}
    </section>}
    <section className="panel universe-card"><h2>{t('Change password')}</h2>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        setBusy(true)
        setError('')
        setMessage('')
        try {
          const data = Object.fromEntries(new FormData(form))
          if (data.password !== data.confirmPassword) throw new Error('Passwords do not match.')
          await api('/student/password', 'PUT', data); form.reset(); setMessage(t('Password changed.'))
        }
        catch (error) { setError((error as Error).message) }
        finally { setBusy(false) }
      }}>
        <label>{t('Current password')}<input type="password" name="current" required autoComplete="current-password" maxLength={128} /></label>
        <label>{t('New password')}<input type="password" name="password" required autoComplete="new-password" minLength={12} maxLength={128} /></label>
        <label>{t('Repeat password')}<input type="password" name="confirmPassword" required autoComplete="new-password" minLength={12} maxLength={128} /></label>
        <button className="button primary" disabled={busy}>{t('Change password')}</button>
      </form>
      <p role="status">{message}</p><Alert>{error}</Alert>
    </section>
  </div>
}
