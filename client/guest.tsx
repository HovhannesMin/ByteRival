import { useCallback, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, BrainCircuit, ChevronLeft, ChevronRight, CirclePlay, Clock3, GraduationCap, Layers, LogOut, Radio, Search, Sparkles, Trophy, Zap } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { guestDifficulties, type GuestCatalog, type GuestQuiz, type GuestReview, type GuestState } from '../shared/guest'
import { lightningTimes, practiceModes, type PracticeMode } from '../shared/practice'
import { api, number } from './api'
import { Brand, BrandLoading } from './brand'
import { AnimatedGuestAuroraHero } from './guest-aurora'
import { GuestEntryButton } from './guest-entry'
import { useTranslation } from './i18n'
import { InteractionSolution } from './interactive'
import { LightningField, NeuralNetwork, PracticeConfetti, PracticeStages } from './practice-effects'
import { attachMedia, PracticeQuestion, solution } from './practice-question'
import { useResource } from './state'
import { modeName } from './student'
import { ThemeControl } from './theme'
import { Alert, Empty, LanguageSelector } from './ui'

const modeIcons = { classic: BookOpen, lightning: Zap, level: Layers, neural: BrainCircuit }
const modeDescriptions = {
  classic: 'Play the quiz with its original rules.',
  lightning: 'Answer short questions against a faster timer.',
  level: 'Progress through the available difficulty stages.',
  neural: 'Activate a network node with each correct answer.',
}
const library = '/guest/library'
const solo = '/guest/solo/'
const isolated = 'Guest results are for practice only and do not affect official academic rankings.'

export function GuestShell() {
  const { t } = useTranslation()
  const session = useResource<{ active: boolean }>('/guest/session')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  return <div className="universe guest">
    <a className="skip-link" href="#guest-main">{t('Skip to content')}</a>
    <header className="universe-bar guest-bar">
      <Brand to="/" />
      <nav className="guest-nav" aria-label={t('Guest navigation')}>
        <NavLink to="/guest" end>{t('Guest Workspace')}</NavLink>
        <NavLink to={library}>{t('Quiz Library')}</NavLink>
        <NavLink to="/guest/join">{t('Join Friends')}</NavLink>
      </nav>
      <div className="universe-tools"><LanguageSelector /><ThemeControl /></div>
    </header>
    <main id="guest-main" className="guest-content">
      {session.error ? <Empty title={t('ByteRival could not connect')} description={t(session.error)}>
        <button className="button secondary" onClick={session.refresh}>{t('Retry')}</button>
      </Empty> : !session.data ? <BrandLoading>{t('Loading ByteRival…')}</BrandLoading>
        : session.data.active ? <div className="guest-scene" key={location.pathname}><Outlet /></div>
          : <AnimatedGuestAuroraHero title="Challenge your mind" description="Explore quizzes. Test your knowledge. No account required.">
            <GuestEntryButton onEnter={session.refresh} />
          </AnimatedGuestAuroraHero>}
      <Alert>{t(error)}</Alert>
    </main>
    <footer className="guest-footer">
      <Link to="/student">{t('Student sign in')}</Link>
      <Link to="/student/activate">{t('Create a Student Account')}</Link>
      {session.data?.active && <button type="button" className="button secondary" disabled={busy} onClick={async () => {
        setBusy(true)
        setError('')
        try { await api('/guest/session', 'DELETE'); navigate('/') }
        catch (failure) { setError((failure as Error).message) }
        finally { setBusy(false) }
      }}><LogOut size={16} aria-hidden="true" />{t('Leave Guest Mode')}</button>}
    </footer>
  </div>
}

export function GuestWorkspace() {
  const { t } = useTranslation()
  return <div className="guest-stack">
    <AnimatedGuestAuroraHero title="Challenge your mind" description="Explore quizzes. Test your knowledge. No account required." />
    <div className="guest-actions">
      {([
        [library, 'Play Solo', 'Choose a public quiz, pick a game mode, and practice at your pace.', CirclePlay, 'lavender'],
        ['/guest/join', 'Join Friends', 'Enter a PIN or follow a QR link to join a guest-enabled practice room.', Radio, 'mint'],
        ['/student/activate', 'Create a Student Account', 'Activate your access to your classroom and academic results.', GraduationCap, 'pink'],
      ] as const).map(([to, title, description, Icon, color], index) =>
        <Link className="guest-action" key={to} to={to} data-accent={color} style={{ '--guest-order': index } as CSSProperties}>
          <span className="guest-icon"><Icon size={25} aria-hidden="true" /></span>
          <span><strong>{t(title)}</strong><small>{t(description)}</small></span>
          <ArrowRight size={19} aria-hidden="true" />
        </Link>)}
    </div>
    <GuestTopics />
  </div>
}

function GuestTopics() {
  const { t } = useTranslation()
  const source = useResource<GuestCatalog>('/guest/library')
  if (!source.data?.topics.length) return null
  const icons = [Layers, BrainCircuit, BookOpen, Zap]
  return <section aria-labelledby="guest-topics">
    <h2 id="guest-topics">{t('Explore by topic')}</h2>
    <div className="guest-topics">
      {source.data.topics.slice(0, 8).map((topic, index) => {
        const Icon = icons[index % icons.length]
        return <Link key={topic} to={library + '?' + new URLSearchParams({ topic })}
          style={{ '--guest-order': index } as CSSProperties}><Icon size={19} aria-hidden="true" />{topic}</Link>
      })}
    </div>
  </section>
}

export function GuestLibrary() {
  const { t } = useTranslation()
  const [filters, setFilters] = useSearchParams()
  const search = filters.get('search') ?? ''
  const topic = filters.get('topic') ?? ''
  const difficulty = filters.get('difficulty') ?? ''
  const page = Number(filters.get('page') ?? '1')
  const source = useResource<GuestCatalog>('/guest/library' + (filters.size ? '?' + filters : ''))
  function filter(key: string, value: string) {
    const next = new URLSearchParams(filters)
    if (key !== 'page') next.delete('page')
    if (value) next.set(key, value)
    else next.delete(key)
    setFilters(next)
  }
  return <div className="guest-stack">
    <section className="guest-page-heading">
      <Link className="guest-back" to="/guest"><ArrowLeft size={17} />{t('Guest Workspace')}</Link>
      <h1>{t('Public Quiz Library')}</h1>
      <p>{t('Choose a quiz shared by a lecturer and practice at your pace.')}</p>
    </section>
    <form key={search} className="guest-filters panel" role="search" onSubmit={(e) => {
      e.preventDefault()
      filter('search', String(new FormData(e.currentTarget).get('search')).trim())
    }}>
      <label>{t('Search quizzes')}<input name="search" defaultValue={search} maxLength={100} /></label>
      <button className="button secondary"><Search size={17} aria-hidden="true" />{t('Search')}</button>
      <label>{t('Topic')}<select value={topic} onChange={(e) => filter('topic', e.target.value)}>
        <option value="">{t('All topics')}</option>
        {topic && !source.data?.topics.includes(topic) && <option>{topic}</option>}
        {source.data?.topics.map((value) => <option key={value}>{value}</option>)}
      </select></label>
      <label>{t('Difficulty')}<select value={difficulty} onChange={(e) => filter('difficulty', e.target.value)}>
        <option value="">{t('All difficulties')}</option>
        {guestDifficulties.map((value) => <option key={value} value={value}>{t(value)}</option>)}
      </select></label>
    </form>
    {source.error ? <Empty title={t('Quiz library unavailable')} description={t(source.error)}>
      <Link className="button secondary" to="/guest">{t('Guest Workspace')}</Link>
    </Empty> : !source.data ? <BrandLoading>{t('Loading quizzes…')}</BrandLoading>
      : !source.data.quizzes.length ? <Empty title={t(filters.size ? 'No quizzes match your filters' : 'No public quizzes yet')}
        description={t(filters.size ? 'Try a different search or clear your filters.' : 'Quizzes approved for Guest Mode will appear here. You can still join a friend with a PIN.')}>
        {filters.size ? <button className="button secondary" onClick={() => setFilters({})}>{t('Clear filters')}</button>
          : <Link className="button secondary" to="/guest/join">{t('Join Friends')}</Link>}
      </Empty> : <>
        <div className="guest-quiz-grid">{source.data.quizzes.map((quiz, index) =>
          <Link className="panel guest-quiz-card" key={quiz.id} to={library + '/' + quiz.id} style={{ '--guest-order': index } as CSSProperties}>
            <span className="guest-icon"><BookOpen size={23} aria-hidden="true" /></span>
            <h2>{quiz.title}</h2>
            {quiz.description && <p>{quiz.description}</p>}
            <div className="guest-tags">{quiz.topics.slice(0, 3).map((value) => <span key={value}>{value}</span>)}
              {quiz.difficulties.filter((level) => level !== 'unspecified').map((value) => <span key={value}>{t(value)}</span>)}</div>
            <div className="guest-meta"><span>{t('{0} questions', quiz.questions)}</span><span><Clock3 size={15} aria-hidden="true" />{t('About {0} min', Math.max(1, Math.ceil(quiz.seconds / 60)))}</span></div>
            <div className="guest-modes">{practiceModes.filter((mode) => !quiz.modes[mode]).map((mode) => <span key={mode}>{t(modeName[mode])}</span>)}</div>
          </Link>)}</div>
        {(page > 1 || source.data.more) && <nav className="guest-pager" aria-label={t('Quiz library pages')}>
          <button className="button secondary" disabled={page <= 1} onClick={() => filter('page', String(page - 1))}><ChevronLeft size={15} />{t('Previous')}</button>
          <span>{t('Page {0}', page)}</span>
          <button className="button secondary" disabled={!source.data.more || page >= 100} onClick={() => filter('page', String(page + 1))}>{t('Next')}<ChevronRight size={15} /></button>
        </nav>}
      </>}
  </div>
}

export function GuestSetup() {
  const { quiz } = useParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const source = useResource<GuestQuiz>('/guest/library/' + encodeURIComponent(quiz ?? ''))
  const [mode, setMode] = useState<PracticeMode>('classic')
  const [seconds, setSeconds] = useState<number>(10)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <div className="guest-stack">
    <section className="guest-page-heading"><Link className="guest-back" to={library}><ArrowLeft size={17} />{t('Public Quiz Library')}</Link>
      <h1>{source.data?.title ?? t('Solo practice')}</h1>{source.data?.description && <p>{source.data.description}</p>}</section>
    {source.error ? <Empty title={t('Quiz unavailable')} description={t(source.error)} /> : !source.data ? <BrandLoading>{t('Loading quiz…')}</BrandLoading>
      : <form className="guest-stack" onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
          const state = await api<GuestState>('/guest/solo', 'POST', { quiz, mode, seconds: mode === 'lightning' ? seconds : undefined })
          navigate(solo + state.id, { state })
        } catch (failure) { setError((failure as Error).message) }
        finally { setBusy(false) }
      }}>
        <fieldset className="guest-mode-grid">
          <legend>{t('Choose a game mode')}</legend>
          {practiceModes.map((value) => {
            const Icon = modeIcons[value]
            const unavailable = source.data!.modes[value]
            return <label className="panel guest-mode-card" key={value} data-selected={mode === value}>
              <input type="radio" name="mode" value={value} checked={mode === value} disabled={Boolean(unavailable)}
                onChange={() => setMode(value)} />
              <Icon size={23} aria-hidden="true" />
              <strong>{t(modeName[value])}</strong><small>{t(unavailable ?? modeDescriptions[value])}</small>
            </label>
          })}
        </fieldset>
        {mode === 'lightning' && <label className="guest-timer-setting">{t('Seconds per question')}
          <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>{lightningTimes.map((value) => <option key={value}>{value}</option>)}</select>
        </label>}
        <p className="subtle">{t(isolated)}</p>
        <Alert>{t(error)}</Alert>
        <div><button className="button primary" disabled={busy}><CirclePlay size={20} aria-hidden="true" />{t('Start solo quiz')}</button></div>
      </form>}
  </div>
}

export function GuestSolo() {
  const { room } = useParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const path = '/guest/solo/' + encodeURIComponent(room ?? '')
  const [state, setState] = useState<GuestState | undefined>(() => {
    const initial = location.state as GuestState | undefined
    return initial?.id === room ? initial : undefined
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState<GuestReview[]>()
  const source = useResource<GuestState>(path)
  const current = state ?? source.data
  const timeout = useCallback(() => {
    void api<GuestState>(path).then((next) => setState((prior) => {
      if (prior && (prior.index > next.index || prior.phase === 'completed')) return prior
      return next
    }), (failure: Error) => setError(failure.message))
  }, [path])
  async function action(callback: () => Promise<void>) {
    setError('')
    setBusy(true)
    try { await callback() }
    catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  if (source.error || (!current && error)) return <Empty title={t('Guest practice unavailable')} description={t(source.error || error)}>
    <Link className="button secondary" to="/guest">{t('Guest Workspace')}</Link>
  </Empty>
  if (!current) return <BrandLoading>{t('Loading quiz…')}</BrandLoading>
  const completed = current.phase === 'completed'
  const metrics = current.metrics
  return <div className="guest-stack guest-play">
    <section className="guest-page-heading">
      <Link className="guest-back" to={library}><ArrowLeft size={17} />{t('Public Quiz Library')}</Link>
      <span className="guest-kicker"><Sparkles size={15} aria-hidden="true" />{t(modeName[current.mode])}</span>
      <h1>{completed ? t('Practice complete') : current.title}</h1>
      {completed ? <p>{current.title}</p> : <progress aria-label={t('Quiz progress')} value={current.index + Number(current.phase === 'reveal')} max={current.total} />}
    </section>
    {current.progress && <PracticeStages stages={current.progress} />}
    {current.mode === 'neural' && <NeuralNetwork total={current.total} active={metrics.nodes} />}
    {current.mode === 'lightning' && !completed && <LightningField />}
    <Alert>{t(error)}</Alert>
    {current.question && <>
      <PracticeQuestion key={current.question.id} state={current} media="guest" seconds={current.seconds} busy={busy} timeout={timeout}
        submit={(selected) => void action(async () => setState(await api(path + '/answer', 'POST', { question: current.question!.id, selected })))} />
      {current.phase === 'reveal' && <div className="guest-next">
        {metrics.currentStreak >= 2 && current.reveal?.yourCorrect && <span className="guest-streak"><Zap size={17} aria-hidden="true" />{t('{0} in a row', metrics.currentStreak)}</span>}
        <button className="button primary" disabled={busy} onClick={() => void action(async () =>
          setState(await api(path + '/next', 'POST', { index: current.index })))}>
          {t(current.index + 1 === current.total ? 'See results' : 'Next question')}<ArrowRight size={17} aria-hidden="true" /></button>
      </div>}
    </>}
    {completed && <>
      <section className="panel guest-result">
        {metrics.correct > 0 && <PracticeConfetti />}
        <Trophy size={32} aria-hidden="true" />
        <p>{t(isolated)}</p>
        <dl className="guest-metric-grid">{[
          ['Practice points', number(metrics.points)], ['Correct answers', number(metrics.correct)],
          ['Incorrect answers', number(metrics.incorrect)], ['Unanswered', number(metrics.unanswered)],
          ['Accuracy', metrics.accuracy === null ? '—' : t('{0}%', number(metrics.accuracy))],
          ['Longest streak', number(metrics.streak)],
        ].map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>)}</dl>
        <div className="guest-result-actions">
          <button className="button primary" disabled={busy} onClick={() => void action(async () => {
            const state = await api<GuestState>('/guest/solo', 'POST', { quiz: current.quiz, mode: current.mode, seconds: current.seconds })
            navigate(solo + state.id, { replace: true, state })
          })}>{t('Play Again')}</button>
          <Link className="button secondary" to={library}>{t('Choose Another Quiz')}</Link>
          <Link className="button secondary" to="/guest">{t('Return to Guest Workspace')}</Link>
          {!review && <button className="button secondary" disabled={busy}
            onClick={() => void action(async () => setReview(await api(path + '/review')))}>{t('Review answers')}</button>}
        </div>
      </section>
      {review && <section className="panel guest-review">
        <h2>{t('Review answers')}</h2>
        <ol>{review.map((row) => {
          const question = attachMedia(row.question, current.id, 'guest')
          const interaction = solution(row.interaction, current.id, 'guest')
          const answers = question.answers
          return <li key={question.id}><h3>{question.text}</h3>
            {interaction ? <InteractionSolution value={interaction} selected={row.selected} language={question.language} /> : <div>
              {row.selected.length > 0 && <p>{t('Your answer')} · {answers.filter((a) => row.selected.includes(a.id)).map((a) => a.text || a.code).join(' · ')}</p>}
              {!row.selected.length && <p>{t('Unanswered')}</p>}
              {row.correct.length > 0 && <p>{t('Correct answer')} · {answers.filter((a) => row.correct.includes(a.id)).map((a) => a.text || a.code).join(' · ')}</p>}
            </div>}
            {row.explanation && <p>{row.explanation}</p>}
          </li>
        })}</ol>
      </section>}
    </>}
  </div>
}

export function GuestJoin() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const [pin, setPin] = useState(() => (params.get('pin') ?? '').replace(/\D/g, '').slice(0, 6))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  return <div className="guest-stack guest-join">
    <section className="guest-page-heading">
      <Link className="guest-back" to="/guest"><ArrowLeft size={17} />{t('Guest Workspace')}</Link>
      <h1>{t('Join Friends')}</h1><p>{t('Enter the six-digit PIN from the host, or scan their QR code with your camera.')}</p>
    </section>
    <form className="panel guest-join-card form-stack" onSubmit={async (event) => {
      event.preventDefault()
      const nickname = new FormData(event.currentTarget).get('nickname')
      setBusy(true)
      setError('')
      try {
        const { id } = await api<{ id: string }>('/guest/join', 'POST', { pin, nickname })
        navigate('/play/' + id)
      } catch (failure) { setError((failure as Error).message) }
      finally { setBusy(false) }
    }}>
      <Radio size={26} aria-hidden="true" />
      <label>{t('Room PIN')}<input value={pin} required inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={8}
        onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
      <label>{t('Nickname')}<input name="nickname" required maxLength={40} autoComplete="nickname" /></label>
      <Alert>{t(error)}</Alert>
      <button className="button primary" disabled={busy}>{t('Join game')}<ArrowRight size={17} aria-hidden="true" /></button>
      <Link to={'/student' + (pin.length === 6 ? '?livePin=' + pin : '')}>{t('Sign in with your student account')}</Link>
    </form>
  </div>
}
