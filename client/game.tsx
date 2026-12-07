import type { AnswerInput, AnswerReceipt } from '../shared/answer-policy'
import { AnswerSaveStatus, PartialFeedback, useAnswerDraft, type AnswerDraft } from './answer-draft'
import { BoardMetricControl, BoardValue, RankingModeBadge } from './ranking'
import { accuracyRatio, type RankingMode, type LeaderboardMetric } from '../shared/ranking'
import { Brand, BrandLogo } from './brand'
import { ThemeControl } from './theme'
import { useFocusSignals } from './integrity'
import { useIntegrityObserver } from './integrity-observer'
import { InteractivePlay } from './interactive'
import { PersonalAwards } from './awards'
import { ShareLeaderboard } from './leaderboard-share'
import { arenaThemes } from '../shared/arena-style'
import { useTranslation } from './i18n'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CirclePlay,
  Crown,
  Flag,
  Lock,
  Maximize,
  Medal,
  Music2,
  Radio,
  ShieldCheck,
  Trophy,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { io, type Socket } from 'socket.io-client'
import { api, number, percent } from './api'
import { Alert, Avatar, Badge, Copy, LanguageSelector, QuestionCode, QuizMedia } from './ui'
import { useResource } from './state'
import { LightningField, NeuralNetwork, PracticeStages } from './practice-effects'
import { modeName } from './student'
import {
  defaultPreferences,
  shapes,
  type GameState,
  type HostAction,
  type Leader,
  type Lecturer,
  type Preferences,
  type Ranking,
} from '../shared/model'

type Feedback = { ok: boolean; error?: string; receipt?: AnswerReceipt }
function useRoom(room: string, role: 'host' | 'student') {
  const [state, setState] = useState<GameState>()
  const [connection, setConnection] = useState<'connecting' | 'live' | 'lost'>('connecting')
  const [error, setError] = useState('')
  const [offset, setOffset] = useState(0)
  const ref = useRef<Socket | null>(null)
  useEffect(() => {
    const socket = io({ auth: { room, role }, timeout: 8000 })
    ref.current = socket
    socket.on('connect', () => {
      setConnection('live')
      setError('')
    })
    socket.on('disconnect', () => setConnection('lost'))
    socket.on('connect_error', (error: Error) => {
      setConnection('lost')
      setError(error.message === 'xhr poll error' ? 'Reconnecting to ByteRival…' : error.message)
    })
    socket.on('room:error', (error: string) => setError(error))
    socket.on('room:state', (value: GameState) => {
      setOffset(value.now - Date.now())
      setState(value)
      setConnection('live')
    })
    return () => {
      socket.disconnect()
      ref.current = null
    }
  }, [room, role])
  return { state, connection, error, offset, socket: ref }
}
function useClock(deadline: number | null, offset: number) {
  const [tick, setTick] = useState(Date.now)
  useEffect(() => {
    if (!deadline) return
    setTick(Date.now())
    const timer = setInterval(() => setTick(Date.now()), 90)
    return () => clearInterval(timer)
  }, [deadline, offset])
  return deadline === null ? 0 : Math.max(0, deadline - (tick + offset))
}
function Timer({ state, offset }: { state: GameState; offset: number }) {
  const { t } = useTranslation()
  const running = useClock(state.pausedAt ? null : state.deadline, offset)
  const remaining = state.pausedAt && state.deadline !== null ? Math.max(0, state.deadline - state.pausedAt) : running
  const duration = Math.max(
    1,
    state.deadline !== null && state.started !== null ? state.deadline - state.started : 1,
  )
  const ring = Math.min(100, (remaining / duration) * 100)
  return (
    <div
      className={`clock ${remaining < 3500 ? 'urgent' : ''}`}
      style={{ '--time': ring + '%' } as CSSProperties}
      aria-label={t('Seconds remaining')}
    >
      <span>
        {Math.ceil(remaining / 1000)}
        <small>{t('s')}</small>
      </span>
    </div>
  )
}
function Intro({ state, offset }: { state: GameState; offset: number }) {
  const { t } = useTranslation()
  const remaining = useClock(state.deadline, offset)
  return (
    <div className="arena-center round-intro">
      <p className="eyebrow">
        {t('Question')} {state.index + 1} {t('of')} {state.total}
      </p>
      <div className="intro-number" key={Math.ceil(remaining / 1000)}>
        {Math.max(1, Math.ceil(remaining / 1000))}
      </div>
      <h1>{t('Get ready')}</h1>
    </div>
  )
}

const fanfare = [523.25, 659.25, 783.99, 1046.5]
function useSound(preferences: Preferences, state: GameState | undefined) {
  const context = useRef<AudioContext | null>(null)
  const old = useRef('')
  const unlock = () => {
    try {
      context.current ??= new AudioContext()
      void context.current.resume().catch(() => {})
    } catch {
      /* Audio is optional. */
    }
  }
  const notes = (list: number[], volume: number, spacing = 0.125) => {
    const audio = context.current
    if (!audio || audio.state !== 'running' || !volume) return
    list.forEach((pitch, i) => {
      const oscillator = audio.createOscillator()
      const envelope = audio.createGain()
      const start = audio.currentTime + i * spacing
      oscillator.type = i % 2 ? 'sine' : 'triangle'
      oscillator.frequency.value = pitch
      envelope.gain.setValueAtTime(0.001, start)
      envelope.gain.exponentialRampToValueAtTime(Math.max(0.0011, volume * 0.12), start + 0.025)
      envelope.gain.exponentialRampToValueAtTime(0.001, start + spacing + 0.13)
      oscillator.connect(envelope).connect(audio.destination)
      oscillator.start(start)
      oscillator.stop(start + spacing + 0.18)
    })
  }
  const generate = useRef(notes)
  generate.current = notes
  useEffect(() => {
    if (!state) return
    const key = `${state.phase}-${state.index}`
    if (key === old.current) return
    if (old.current) {
      if (state.phase === 'FINAL_PODIUM') generate.current(fanfare, preferences.effects, 0.19)
      if (state.phase === 'ROUND_LEADERBOARD')
        generate.current([392, 523.25, 659.25], preferences.effects)
      if (state.phase === 'QUESTION_INTRO')
        generate.current([330, 392, 523.25], preferences.effects, 0.6)
      if (state.phase === 'ANSWER_REVEAL')
        generate.current(
          state.me?.correct === false ? [293.66, 246.94] : [523.25, 659.25],
          preferences.effects,
        )
    }
    old.current = key
  }, [state, preferences.effects])
  useEffect(() => {
    if (!preferences.music || state?.phase !== 'LOBBY') return
    const play = () =>
      generate.current([220, 261.63, 329.63, 293.66, 261.63], preferences.music * 0.55, 0.33)
    play()
    const timer = setInterval(play, 3400)
    return () => clearInterval(timer)
  }, [preferences.music, state?.phase])
  return { unlock, submit: () => notes([440, 587.33], preferences.effects) }
}

function Connection({ value }: { value: 'connecting' | 'live' | 'lost' }) {
  const { t } = useTranslation()
  return (
    <span className={`connection ${value}`} role="status">
      {value === 'live' ? <Wifi size={16} /> : <WifiOff size={16} />}
      <span>
        {value === 'live'
          ? t('Connected')
          : value === 'connecting'
            ? t('Connecting…')
            : t('Reconnecting…')}
      </span>
    </span>
  )
}
function GameAnswers({
  state,
  host,
  selected,
  choose,
  disabled = false,
}: {
  state: GameState
  host: boolean
  selected: string[]
  choose?: (id: string) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const q = state.question
  if (!q) return null
  const graded = Boolean(state.reveal && !state.reveal.skipped && q.type !== 'poll')
  return (
    <div className="answers game-answers">
      {q.answers.map((a) => {
        const i = a.canonicalIndex
        const confirmed = state.me?.selected?.includes(a.id)
        const chosen = Boolean(confirmed || (!graded && selected.includes(a.id)))
        const correct = graded && Boolean(state.reveal?.correct.includes(a.id))
        const wrong = Boolean(!host && graded && confirmed && !correct)
        const result = host ? undefined : correct ? 'correct' : wrong ? 'incorrect' : undefined
        const count = state.reveal?.counts[a.id]
        const totalVotes = state.submitted
        const fraction = totalVotes ? (count ?? 0) / totalVotes : 0
        const leading = q.type === 'poll' && Boolean(count) && count === Math.max(...Object.values(state.reveal?.counts ?? {}))
        const content = (
          <>
            <span className="answer-symbol" aria-hidden="true">
              {shapes[i]}
            </span>
            <strong>{a.text || t('Option {0}', i + 1)}</strong>
            {a.code && <QuestionCode code={a.code} language={q.language} inline />}
            {a.image && <QuizMedia src={a.image} alt={a.imageAlt || (a.text ? '' : t('Answer illustration'))} caption={a.caption} />}
            {correct && (
              <span className="answer-indicator">
                <Check size={19} aria-hidden="true" />
                {t(host ? 'Correct' : confirmed ? 'Your answer · Correct' : 'Correct answer')}
              </span>
            )}
            {chosen && !correct && (
              <span className="answer-indicator">
                {wrong ? <X size={19} aria-hidden="true" /> : <Check size={19} aria-hidden="true" />}
                {t(wrong ? 'Your answer · Incorrect' : confirmed ? 'Submitted' : 'Selected')}
              </span>
            )}
            {count !== undefined && !state.reveal?.skipped && (
              <small className="answer-count">
                {count} {t(count === 1 ? 'vote' : 'votes')}
                {q.type === 'poll' && <> · {percent(fraction)}{leading && <> · {t('Most popular')}</>}</>}
                {q.type === 'poll' && <span role="presentation" className="poll-vote-track"><span style={{ '--vote': fraction } as CSSProperties} /></span>}
              </small>
            )}
          </>
        )
        const theme = `answer-card answer-${i} ${correct ? 'answer-correct' : ''} ${chosen ? 'answer-selected' : ''} ${graded && !correct && !wrong ? 'answer-dim' : ''}`
        return host || state.phase !== 'QUESTION_ACTIVE' || (state.answerPolicy !== 2 && state.me?.selected) ? (
          <div className={theme} data-answer-result={result} key={a.id}>
            {content}
          </div>
        ) : (
          <button
            type="button"
            className={theme}
            key={a.id}
            aria-pressed={chosen}
            disabled={disabled}
            onClick={() => choose?.(a.id)}
          >
            {content}
          </button>
        )
      })}
    </div>
  )
}
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const reduced =
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced'
  useEffect(() => {
    if (reduced) return
    const start = performance.now()
    let request = 0
    const frame = (at: number) => {
      const part = Math.min(1, (at - start) / 520)
      setShown(Math.round(value * (1 - (1 - part) ** 3)))
      if (part < 1) request = requestAnimationFrame(frame)
    }
    request = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(request)
  }, [value, reduced])
  return <span aria-label={number(value)}>{number(reduced ? value : shown)}</span>
}
function RoundLeaderboard({ rankings, mode }: { rankings: Ranking[]; mode: RankingMode }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const top = rankings.filter((row) => row.rank <= 3)
  return (
    <section className="round-board">
      <div className="arena-title">
        <span className="eyebrow">
          <Trophy size={18} /> {t('Round standings')}
        </span>
        <h1>{expanded ? t('Full rankings') : t('Live Top 3')}</h1>
        <RankingModeBadge mode={mode} />
      </div>
      <ol className="round-ranking">
        {(expanded ? rankings : top).map((p, i) => (
          <li
            className={`round-row place-${p.rank}`}
            key={p.id}
            data-rank-change={Math.sign(p.movement)}
            style={{ '--stagger': `${i * 110}ms` } as CSSProperties}
          >
            <span className="rank-chip">{p.rank}</span>
            <Avatar value={p.avatar} size={54} reaction={p.movement > 0 ? 'rank' : undefined} animate />
            <div className="rank-name">
              <strong>{p.name}</strong>
              <small>
                {p.correct}/{p.questions} {t('correct')} · {percent(accuracyRatio(p.correct, p.questions))}
              </small>
              {p.streak > 1 && <small>{t('{0} correct in a row', p.streak)}</small>}
            </div>
            <div
              className="rank-movement"
              aria-label={
                p.movement > 0
                  ? t('Up {0}', p.movement)
                  : p.movement < 0
                    ? t('Down {0}', -p.movement)
                    : t('Rank unchanged')
              }
            >
              {p.movement > 0 ? `↑ ${p.movement}` : p.movement < 0 ? `↓ ${-p.movement}` : '—'}
            </div>
            <div className="rank-score">
              <strong>
                <CountUp value={p.score} />
              </strong>
              <small>
                +{number(p.latest)} {t('this round')}
              </small>
            </div>
          </li>
        ))}
      </ol>
      {rankings.length > top.length && (
        <button className="button translucent" onClick={() => setExpanded(!expanded)}>
          {expanded ? t('Show Top 3') : t('Show all rankings')}
        </button>
      )}
    </section>
  )
}
function Podium({ rankings, mode }: { rankings: Ranking[]; mode: RankingMode }) {
  const { t } = useTranslation()
  const winners = rankings.filter((row) => row.rank <= 3)
  const tied = new Set(winners.map((row) => row.rank)).size < winners.length
  const podiumOrder = tied ? winners : [winners[1], winners[0], winners[2]].filter(Boolean)
  return (
    <section className="podium-scene">
      <div className="confetti" aria-hidden="true">
        {Array.from({ length: 44 }, (_, i) => (
          <i
            key={i}
            style={
              {
                '--confetti-x': `${(i * 37) % 100}%`,
                '--confetti-delay': `${((i * 13) % 33) / 12}s`,
                '--confetti-turn': `${(i * 73) % 360}deg`,
                '--confetti-color': ['#ffd975', '#b993ff', '#7bf1e0', '#ff8ebe'][i % 4],
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="arena-title">
        <span className="eyebrow">
          <Trophy size={19} /> {t('Final results')}
        </span>
        <h1>{t('Winner podium')}</h1>
        <RankingModeBadge mode={mode} />
      </div>
      <div className={'podium-grid' + (tied ? ' tied-podium' : '')} data-size={winners.length}>
        {podiumOrder.map((p) => (
          <article
            className={`podium-winner podium-${p.rank}`}
            key={p.id}
            style={{ '--stagger': `${(3 - p.rank) * 540}ms` } as CSSProperties}
          >
            <span className="podium-medal">
              {p.rank === 1 ? <Crown size={30} /> : <Medal size={25} />}
            </span>
            <Avatar value={p.avatar} size={103} reaction="win" className="victory-avatar" />
            <strong>{p.name}</strong>
            <span>
              {number(p.score)} {t('pts')}
            </span>
            <small className="podium-accuracy">{p.correct}/{p.questions} {t('correct')} · {percent(accuracyRatio(p.correct, p.questions))}</small>
            <div className="podium-block">{p.rank}</div>
          </article>
        ))}
      </div>
      {!winners.length && <p>{t('No participants finished this session.')}</p>}
    </section>
  )
}
function EditableQuestionScene({ state, offset, connected, send }: {
  state: GameState; offset: number; connected: boolean; send: (input: AnswerInput) => Promise<AnswerReceipt>
}) {
  const draft = useAnswerDraft({ question: state.question!.id, round: state.index,
    active: state.phase === 'QUESTION_ACTIVE' && !state.pausedAt, connected, saved: state.me?.draft, send })
  const selected = draft.selected ?? []
  const choose = (answer: string) => draft.change(state.question?.type === 'multiple'
    ? selected.includes(answer) ? selected.filter((id) => id !== answer) : [...selected, answer] : [answer])
  return <QuestionScene state={state} offset={offset} host={false} selected={selected} choose={choose}
    submit={draft.change} sending={false} disabled={Boolean(state.pausedAt)} draft={draft} />
}

function QuestionScene({
  state,
  offset,
  host,
  selected = [],
  choose,
  submit,
  sending,
  disabled,
  draft,
}: {
  state: GameState
  offset: number
  host: boolean
  selected?: string[]
  choose?: (id: string) => void
  submit?: (answer: string[]) => void
  sending: boolean
  disabled: boolean
  draft?: AnswerDraft
}) {
  const { t } = useTranslation()
  const reveal = state.phase === 'ANSWER_REVEAL'
  const closed = state.phase === 'QUESTION_CLOSED'
  const poll = state.question?.type === 'poll'
  return (
    <section className="question-scene" data-quiz-content data-integrity-content={!host}
      data-copy-protected={!host && (state.integrityPolicy !== 2 || state.monitoring === 'strict')} key={state.question?.id}>
      <div className="question-meta">
        <span>
          {t('Question')} {state.index + 1} {t('of')} {state.total}
        </span>
        {poll && <span className="fun-poll-label">{t('Fun Poll')}</span>}
        {host && (
          <span>
            <Users size={17} /> {state.answerPolicy === 2
              ? state.phase === 'QUESTION_ACTIVE'
                ? t('{0} of {1} answers saved', state.saved ?? 0, state.players.length)
                : t('{0} of {1} answers finalized', state.submitted, state.players.length)
              : <>{state.submitted} / {state.players.length} {t('submitted')}</>}
          </span>
        )}
      </div>
      <progress
        className="question-progress"
        max={state.total}
        value={state.index + 1}
        aria-label={t('Quiz progress')}
      />
      <div className="game-question-head">
        <h1>{state.question?.text}</h1>
        {state.phase === 'QUESTION_ACTIVE' && <Timer state={state} offset={offset} />}
      </div>
      {state.question?.image && (
        <QuizMedia src={state.question.image} className="question-image"
          alt={state.question.imageAlt || t('Question illustration')} caption={state.question.caption} />
      )}
      {state.question?.code && <QuestionCode code={state.question.code} language={state.question.language} />}
      {!!reveal && state.reveal?.skipped && <div className="game-feedback">{t('Question skipped')}</div>}
      {reveal && !host && state.me?.correct && (state.me.streak === 3 || state.me.streak === 5 ||
        state.me.streak === 7 || (state.me.streak >= 10 && state.me.streak % 5 === 0)) && (
        <aside className={`streak-banner streak-${state.me.streak}`} role="status">
          <Avatar value={state.me.avatar} size={62} reaction="streak" />
          <div><strong>{state.me.streak === 3 ? '🔥 ' + t('ON FIRE!') : state.me.streak === 5 ? '💥 ' + t('UNSTOPPABLE!') :
            state.me.streak === 7 ? '⚡ ' + t('DOMINATING!') : '👑 ' + t('LEGENDARY!')}</strong>
            <span>{state.me.streak} {t('correct in a row')} · +<CountUp value={state.me.latest ?? 0} /> {t('pts')}</span></div>
        </aside>
      )}
      {state.pausedAt && <p className="game-feedback" role="status">{t('Question paused')}</p>}
      {draft && reveal && !state.reveal?.skipped && <p>{t(state.me?.selected?.length
        ? 'Answers are closed. Your answer is saved.' : 'Answers are closed. No answer was saved.')}</p>}
      {reveal && !poll && !state.reveal?.skipped && !host && (
        <div className={`game-feedback ${state.me?.correct ? 'positive' : state.me?.partial ? 'partial' : state.me?.selected ? 'negative' : ''}`} role="status">
          {state.me && <Avatar value={state.me.avatar} size={34} reaction={state.me.correct ? 'correct' : 'retry'} />}
          {state.me?.correct ? (
            <>
              <Check size={19} /> {t('Correct! +')}
              {number(state.me.latest ?? 0)} {t('points')}
            </>
          ) : state.me?.partial ? <PartialFeedback partial={state.me.partial} /> : state.me?.selected ? (
            <><X size={19} aria-hidden="true" /> {t('Your answer was incorrect.')}</>
          ) : (
            t('Time’s up. Keep going!')
          )}
          {(state.me?.streak ?? 0) > 1 && (
            <small>
              {state.me?.streak} {t('correct in a row')}
            </small>
          )}
        </div>
      )}
      {state.answerPolicy !== 2 && state.me?.selected && !reveal && (
        <p className="game-feedback positive" role="status">
          <Check size={18} /> {t('Answer locked. Waiting for the reveal.')}
        </p>
      )}
      {closed && host && <p className="game-feedback">{t('Answers closed')}</p>}
      {!host && !reveal && !state.me?.selected && state.question?.type === 'multiple' && (
        <p className="multiple-hint">{t('Select all answers you think are correct.')}</p>
      )}
      {reveal && poll && !state.reveal?.skipped && <p className="game-feedback poll-reveal" role="status">
        {state.submitted === 1 ? t('1 vote submitted')
          : state.submitted ? t('{0} votes submitted', state.submitted) : t('No votes submitted')}
      </p>}
       {state.question?.interaction
        ? <InteractivePlay key={state.question.id} state={state} q={state.question} host={host}
          editable={Boolean(draft)} selected={draft?.selected}
          disabled={disabled || (!draft && Boolean(state.me?.selected)) || state.phase !== 'QUESTION_ACTIVE'} submit={submit} />
        : <GameAnswers host={host} state={state} selected={selected} choose={choose} disabled={disabled} />}
      {draft && state.phase === 'QUESTION_ACTIVE' && !state.pausedAt && <AnswerSaveStatus draft={draft} />}
      {sending && state.phase === 'QUESTION_ACTIVE' && <p role="status">{t('Submitting answer…')}</p>}
      {state.reveal?.explanation && <p className="game-explanation">{state.reveal.explanation}</p>}
    </section>
  )
}
function Lobby({
  state,
  host,
  remove,
}: {
  state: GameState
  host: boolean
  remove?: (id: string) => void
}) {
  const { t } = useTranslation()
  const [image, setImage] = useState('')
  const joinUrl = host ? `${state.joinOrigin || location.origin}/join?pin=${state.pin}${state.guestAccess ? '&guest=1' : ''}` : ''
  useEffect(() => {
    if (!joinUrl) return
    let active = true
    void import('qrcode')
      .then((QRCode) =>
        QRCode.toDataURL(joinUrl, {
          margin: 2,
          width: 244,
          color: { dark: '#1f1546', light: '#ffffff' },
        }),
      )
      .then(
        (result) => {
          if (active) setImage(result)
        },
        () => {
          if (active) setImage('')
        },
      )
    return () => {
      active = false
    }
  }, [joinUrl])
  return (
    <section className="lobby">
      <div className="arena-title">
        <span className="eyebrow">
          <Radio size={17} /> {state.ranked ? t('Private ranked room') : t('Practice room')}
        </span>
        <h1>{host ? state.title : t('You’re in, {0}!', state.me?.name ?? 'player')}</h1>
        <p>
          {state.course} · {state.group}
        </p>
        {!state.pollOnly && <RankingModeBadge mode={state.rankingMode} />}
      </div>
      {host ? (
        <div className="invite-card">
          <div>
            <p>{t('Game PIN')}</p>
            <strong data-testid="room-pin">{state.pin}</strong>
            {state.guestAccess
              ? <a className="guest-invite-link" href={joinUrl}>{new URL(joinUrl).host}/join</a>
              : <span>{new URL(joinUrl).host}/join</span>}
            <div className="invite-actions">
              <Copy value={joinUrl} label={t('Copy join link')} />
              <span title={state.locked ? t('Room locked') : t('Room open')}>
                {state.locked ? <Lock size={19} /> : <Unlock size={19} />}
              </span>
            </div>
          </div>
          {image && <img className="room-qr" src={image} alt={t('Scan the QR code to join')} />}
        </div>
      ) : (
        <div className="player-welcome">
          <Avatar value={state.me?.avatar ?? 0} size={118} animate className="welcome-avatar" />
          <h2>{t('Waiting for the lecturer')}</h2>
          <p>{t('The game will start here automatically.')}</p>
        </div>
      )}
      <div className="lobby-roster">
        <div className="lobby-roster-title">
          <Users size={19} />{' '}
          <strong>
            {state.players.filter((p) => p.connected).length} {t('connected')}
          </strong>
          <span>
            · {state.players.length} {t('joined')}
          </span>
        </div>
        {state.players.length ? (
          <div className="player-grid">
            {state.players.map((p) => (
              <article className={`player-chip ${p.connected ? '' : 'offline'}`} key={p.id}>
                <Avatar value={p.avatar} size={53} animate />
                <strong>{p.name}</strong>
                {!p.connected && <small>{t('Offline')}</small>}
                {host && (
                  <button
                    className="icon-button"
                    onClick={() => remove?.(p.id)}
                    aria-label={t('Remove {0}', p.name)}
                  >
                    <X size={16} />
                  </button>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="subtle-arena">{t('Share the PIN or QR code to invite students.')}</p>
        )}
      </div>
    </section>
  )
}

export function Arena({ role, studentHost = false }: { role: 'host' | 'student'; studentHost?: boolean }) {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const location = useLocation()
  const { state, connection, error, offset, socket } = useRoom(id, role)
  const host = role === 'host'
  const hostHome = studentHost ? '/student/live' : '/sessions'
  const upgraded = !host && state?.integrityPolicy === 2
  const mode = host ? 'off' : state?.monitoring ?? 'off'
  const phase = state?.phase ?? ''
  const monitorFullscreen = Boolean(state?.fullscreenMonitoring)
  const { warning, dismiss } = useFocusSignals(socket, upgraded ? 'off' : mode, phase, state?.index ?? -1, monitorFullscreen, id, !host && !upgraded)
  const liveMonitor = useIntegrityObserver(socket, id, mode, phase, state?.index ?? -1, monitorFullscreen, upgraded)
  const [prefs, setPrefs] = useState<Preferences>(
    host ? defaultPreferences : { ...defaultPreferences, effects: 0 },
  )
  const [audioMenu, setAudioMenu] = useState(false)
  const [localError, setLocalError] = useState('')
  const [selected, setSelected] = useState<{ question: string; options: string[] }>({
    question: '',
    options: [],
  })
  const [pending, setPending] = useState(false)
  const flight = useRef<{ room: string; index: number; question: string; options: string[]; attempts: number; busy: boolean } | undefined>(undefined)
  const [sending, setSending] = useState(false)
  const [acknowledged, setAcknowledged] = useState<{ index: number; options: string[] }>()
  const sound = useSound(prefs, state)
  const [finalBoard, setFinalBoard] = useState(false)
  const [showFull, setShowFull] = useState(false)
  const hostAuth = useResource<{ user: Lecturer | null }>(host && !studentHost ? '/auth' : '/health')
  useEffect(() => {
    if (host && hostAuth.data?.user) setPrefs(hostAuth.data.user.preferences)
  }, [host, hostAuth.data])
  useEffect(() => {
    document.documentElement.dataset.motion = prefs.reduceMotion ? 'reduced' : 'full'
    return () => {
      document.documentElement.dataset.motion = 'full'
    }
  }, [prefs.reduceMotion])
  const action = async (action: HostAction, participant?: string) => {
    sound.unlock()
    setLocalError('')
    setPending(true)
    try {
      await api(studentHost ? `/student/live/${id}/action` : `/games/${id}/action`, 'POST', { action, participant })
    } catch (error) {
      setLocalError((error as Error).message)
    } finally {
      setPending(false)
    }
  }
  const actionRef = useRef(action)
  actionRef.current = action
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (
        !host ||
        event.repeat ||
        event.key !== ' ' ||
        (event.target as HTMLElement).matches('input,select,textarea,button,a')
      )
        return
      if (!state || !['LOBBY', 'ANSWER_REVEAL', 'ROUND_LEADERBOARD'].includes(state.phase)) return
      event.preventDefault()
      void actionRef.current(state.phase === 'LOBBY' ? 'start' : 'next')
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [host, state])
  const question = state?.question
  const chosen = selected.question === question?.id ? selected.options : []
  const lastState = useRef(state)
  lastState.current = state
  function clearFlight() {
    flight.current = undefined
    setSending(false)
    try { sessionStorage.removeItem('qa.pending.' + id) } catch { /* storage is optional */ }
  }
  function transmit() {
    const request = flight.current
    const client = socket.current
    if (!request || request.busy || request.attempts >= 3 || !client?.connected || lastState.current?.question?.id !== request.question) return
    request.busy = true
    client.timeout(2200).emit('room:answer', { question: request.question, selected: request.options, retry: request.attempts++ > 0 },
      (error: Error | null, result?: Feedback) => {
        if (flight.current !== request) return
        request.busy = false
        if (error) {
          if (request.attempts < 3) window.setTimeout(transmit, 300)
          else setLocalError(t('Connection interrupted. Check whether your answer was saved.'))
          return
        }
        clearFlight()
        if (!result?.ok) {
          if (!lastState.current?.me?.selected) setLocalError(result?.error ?? t('This question is closed.'))
          return
        }
        setAcknowledged({ index: request.index, options: request.options })
        sound.submit()
        if (localStorage.getItem('qa.haptics') === 'on') navigator.vibrate?.(30)
      })
  }
  const syncFlight = useRef(() => {})
  syncFlight.current = () => {
    if (host || !state || state.answerPolicy === 2) return
    if (state.me?.selected || (flight.current && state.question?.id !== flight.current.question)) {
      if (flight.current) clearFlight()
      return
    }
    if (!flight.current && state.question && ['QUESTION_ACTIVE', 'QUESTION_CLOSED'].includes(state.phase)) {
      try {
        const saved = JSON.parse(sessionStorage.getItem('qa.pending.' + id) ?? 'null')
        if (saved?.room === id && saved.index === state.index && saved.question === state.question.id &&
          Array.isArray(saved.options) && saved.options.length <= 8 && saved.options.every((v: unknown) => typeof v === 'string')) {
          flight.current = { ...saved, busy: false, attempts: 1 }
          setSending(true)
        }
      } catch { /* storage is optional */ }
    }
    if (connection === 'live' && flight.current) transmit()
  }
  useEffect(() => {
    if (connection === 'live' && flight.current && flight.current.attempts >= 3) flight.current.attempts = 1
    syncFlight.current()
  }, [connection])
  useEffect(() => { syncFlight.current() }, [state])
  function send(options: string[]) {
    if (!question || !state || state.phase !== 'QUESTION_ACTIVE' || state.me?.selected ||
        acknowledged?.index === state.index || !options.length || flight.current || connection !== 'live') return
    sound.unlock()
    setLocalError('')
    flight.current = { room: id, index: state.index, question: question.id, options, attempts: 0, busy: false }
    try { sessionStorage.setItem('qa.pending.' + id, JSON.stringify(flight.current)) } catch { /* storage is optional */ }
    setSending(true)
    transmit()
  }
  function choose(answer: string) {
    if (!question || flight.current || state?.me?.selected || acknowledged?.index === state?.index) return
    const options = question.type === 'multiple'
      ? chosen.includes(answer) ? chosen.filter((option) => option !== answer) : [...chosen, answer] : [answer]
    setSelected({ question: question.id, options })
    if (question.type !== 'multiple') send(options)
  }
  const displayState = state?.me && acknowledged && acknowledged.index === state.index && !state.me.selected &&
    ['QUESTION_ACTIVE', 'QUESTION_CLOSED'].includes(state.phase)
    ? { ...state, me: { ...state.me, selected: acknowledged.options } } : state
  const palette = arenaThemes[state?.arenaTheme ?? 'cyberpunk']
  function savePreferences(value: Preferences) {
    sound.unlock()
    setPrefs(value)
    if (host) void api('/preferences', 'PUT', value).catch((error) => setLocalError(error.message))
  }
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else
      void document.documentElement
        .requestFullscreen?.()
        .catch(() => setLocalError(t('Fullscreen is unavailable in this browser.')))
  }
  const ended = state?.phase === 'FINAL_PODIUM' || state?.phase === 'COMPLETED'
  return (
    <main
      className={`arena game-page ${host ? 'presenter' : 'student-game'}`}
      data-arena-theme={state?.arenaTheme ?? 'cyberpunk'}
      data-game-mode={state?.gameMode ?? 'classic'}
      style={{ '--arena-glow': palette.glow, '--arena-edge': palette.edge, '--arena-base': palette.base, '--arena-accent': palette.accent } as React.CSSProperties}
      onPointerDown={sound.unlock}
    >
      {!host && location.state?.arenaAdmission === id && <div className="neural-arrival" aria-hidden="true">
        <div className="neural-arrival-pulse"><BrandLogo symbol /></div>
      </div>}
      <header className="arena-top">
        <Brand to={host ? hostHome : '/join'} />
        <div className="arena-top-right">
          <LanguageSelector />
          <ThemeControl />
          {state?.me && (
            <div className="arena-me">
              <Avatar value={state.me.avatar} size={39} />
              <span>
                <strong>{state.me.name}</strong>
                <small>
                  {number(state.me.score)} {t('pts')}
                  {state.me.rank ? ` · #${state.me.rank}` : ''}
                </small>
              </span>
            </div>
          )}
          <Connection value={connection} />
          <button
            className="icon-button"
            onClick={() => {
              sound.unlock()
              setAudioMenu(!audioMenu)
            }}
            aria-label={t('Audio and motion settings')}
            aria-expanded={audioMenu}
          >
            {prefs.effects || prefs.music ? <Volume2 size={20} /> : <VolumeX size={20} />}
          </button>
          {host && (
            <button className="icon-button" onClick={fullscreen} aria-label={t('Toggle fullscreen')}>
              <Maximize size={20} />
            </button>
          )}
        </div>
        {audioMenu && (
          <div className="game-audio form-stack">
            <label>
              <Music2 size={16} /> {t('Music')}
              <input
                type="range"
                aria-label={t('Music volume')}
                value={prefs.music}
                min={0}
                max={1}
                step={0.05}
                onChange={(e) => savePreferences({ ...prefs, music: Number(e.target.value) })}
              />
            </label>
            <label>
              <Volume2 size={16} /> {t('Effects')}
              <input
                type="range"
                aria-label={t('Effects volume')}
                value={prefs.effects}
                min={0}
                max={1}
                step={0.05}
                onChange={(e) => savePreferences({ ...prefs, effects: Number(e.target.value) })}
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={prefs.reduceMotion}
                onChange={(e) => savePreferences({ ...prefs, reduceMotion: e.target.checked })}
              />{' '}
              {t('Reduce motion')}
            </label>
            {!host && (
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  defaultChecked={localStorage.getItem('qa.haptics') === 'on'}
                  onChange={(e) => localStorage.setItem('qa.haptics', e.target.checked ? 'on' : 'off')}
                />{' '}
                {t('Answer haptics')}
              </label>
            )}
          </div>
        )}
      </header>
      <div className="arena-body">
        <Alert>{localError || error}</Alert>
        {!state && (
          <div className="arena-center">
            <h1>{error ? t('Room unavailable') : t('Connecting to the room')}</h1>
            {error && (
              <Link className="button translucent" to={host ? hostHome : '/join'}>
                <ArrowLeft size={17} /> {host ? t('Live sessions') : t('Back to join')}
              </Link>
            )}
          </div>
        )}
        {!host && state?.phase === 'LOBBY' && state.monitoring && state.monitoring !== 'off' &&
          <aside className="hint-panel">
            <ShieldCheck size={18} /> {t(upgraded
              ? 'Your lecturer can privately review supported quiz-page activity. It does not affect your score.'
              : 'Quiz-page focus changes are recorded during questions. They do not change your score.')}
            <span>{t(upgraded && mode === 'strict' ? 'Strict Mode requests browser protection for question content.'
              : 'Copy attempts on question screens are recorded.')}</span>
            {state.fullscreenMonitoring && document.fullscreenEnabled && <button type="button" className="button translucent" onClick={fullscreen}>{t('Enter fullscreen')}</button>}
          </aside>}
        {upgraded && !ended && liveMonitor.warning && <aside className="fair-play-warning" role="status">
          <ShieldCheck size={23} aria-hidden="true" />
          <div><strong>{t('Fair Play warning')}</strong>
            <p>{t(liveMonitor.warning === 'return' ? 'Your quiz page was inactive. Please remain on the quiz page.'
              : liveMonitor.warning === 'focus' ? 'The quiz window lost focus. Please remain on the quiz page.'
              : liveMonitor.warning === 'copy' ? 'Strict Mode requested browser protection for this content.'
              : 'Fullscreen mode was exited. Please return to fullscreen if your device supports it.')}</p>
            <small>{t('This activity may be included in your lecturer’s private integrity report.')}</small>
          </div>
          {liveMonitor.warning === 'fullscreen' && document.fullscreenEnabled &&
            <button type="button" className="button translucent" onClick={fullscreen}>{t('Enter fullscreen')}</button>}
          <button type="button" className="button translucent" onClick={liveMonitor.dismiss}>{t('Dismiss')}</button>
        </aside>}
        {!host && !upgraded && state && !ended && warning && <aside className="fair-play-warning" role="status">
          <ShieldCheck size={23} />
          <div>{warning.kind === 'return' ? <>
            <strong>{t('Fair Play warning')}</strong>
            <p>{t('Your quiz page became hidden, and this activity has been recorded.')}</p>
            <p>{t('Please stay on the quiz page. Repeated activity may be reviewed by your lecturer.')}</p>
            <small>{t('Page departures on this device: {0}', warning.exits)}</small>
          </> : <p>{t(warning.kind === 'copy' ? 'Copying questions and answer choices is disabled on this screen.'
            : 'Fullscreen mode was exited. Please return to fullscreen if your device supports it.')}</p>}</div>
          {warning.kind === 'fullscreen' && document.fullscreenEnabled && <button type="button" className="button translucent" onClick={fullscreen}>{t('Enter fullscreen')}</button>}
          <button type="button" className="button translucent" onClick={dismiss}>{t('Dismiss')}</button>
        </aside>}
        {state?.phase === 'LOBBY' && (
          <Lobby
            state={state}
            host={host}
            remove={(id) => {
              if (confirm(t('Remove this participant from the lobby?'))) void action('remove', id)
            }}
          />
        )}
        {state?.gameMode && state.gameMode !== 'classic' && <div className="live-mode-label">
          {t(modeName[state.gameMode])}{state.gameMode === 'lightning' && <LightningField />}
        </div>}
        {state?.levelProgress && <PracticeStages stages={state.levelProgress} />}
        {state?.gameMode === 'neural' && state.me && state.index >= 0 &&
          <NeuralNetwork total={state.total} active={state.me.neuralNodes ?? []} />}
        {state?.phase === 'QUESTION_INTRO' && <Intro state={state} offset={offset} />}
        {state && ['QUESTION_ACTIVE', 'QUESTION_CLOSED', 'ANSWER_REVEAL'].includes(state.phase) && (
          !host && state.answerPolicy === 2 && state.question ? <EditableQuestionScene key={id + ':' + state.index}
            state={state} offset={offset} connected={connection === 'live'} send={async (input) => {
              const client = socket.current
              if (!client?.connected) throw new Error('Disconnected.')
              sound.unlock()
              const result: Feedback = await client.timeout(2200).emitWithAck('room:answer', input)
              if (!result.ok || !result.receipt) throw new Error(result.error)
              return result.receipt
            }} />
            : <QuestionScene state={displayState ?? state} host={host} offset={offset} selected={chosen} choose={choose} submit={send} sending={sending} disabled={sending || connection !== 'live'} />
        )}
        {!host &&
          state?.phase === 'QUESTION_ACTIVE' && state.answerPolicy !== 2 && question?.type === 'multiple' &&
          !displayState?.me?.selected && (
            <div className="arena-controls answer-confirm">
              <span>{t('Once confirmed, your answer cannot be changed.')}</span>
              <button
                className="button arena-primary"
                disabled={!chosen.length || sending || connection !== 'live'}
                onClick={() => send(chosen)}
              >
                {t(sending ? 'Submitting answer…' : 'Confirm answer')}
              </button>
            </div>
          )}
        {state?.phase === 'ROUND_LEADERBOARD' && <RoundLeaderboard rankings={state.rankings ?? []} mode={state.rankingMode} />}
        {state && ended && (
          <>
            {state.pollOnly ? <section className="arena-center poll-finish">
              <span aria-hidden="true">✦</span><h1>{t('Poll session complete')}</h1>
              <p>{t('Thanks for voting. Polls do not award competitive points.')}</p>
            </section> : <Podium rankings={state.rankings ?? []} mode={state.rankingMode} />}
            {!state.pollOnly && !host && state.me && <PersonalAwards room={state.id} />}
            <div className="arena-controls">
              {studentHost ? <>
                <Link className="button arena-primary" to={hostHome}>{t('My Live Rooms')}</Link>
                {!state.pollOnly && <button className="button translucent" onClick={() => setShowFull(!showFull)}>
                  {t(showFull ? 'Hide rankings' : 'Show rankings')}
                </button>}
              </> : host ? (
                <>
                  <ShareLeaderboard group={state.groupId} name={state.group} course={state.course} />
                  <Link className="button arena-primary" to={`/reports/${state.id}`}>
                    {t('View full results')}
                  </Link>
                  <Link className="button translucent" to={`/leaderboards/${state.groupId}`}>
                    {t('Group leaderboard')}
                  </Link>
                  <Link className="button translucent" to={`/groups/${state.groupId}`}>
                    {t('Return to group')}
                  </Link>
                  <Link
                    className="button translucent"
                    to={`/quizzes?group=${state.groupId}&status=published`}
                  >
                    {t('Host another quiz')}
                  </Link>
                  {!state.pollOnly && <button className="button translucent" onClick={() => setShowFull(!showFull)}>
                    {showFull ? t('Hide rankings') : t('Show rankings')}
                  </button>}
                </>
              ) : (
                <>
                  {state.me?.member && (
                    <button className="button arena-primary" onClick={() => setFinalBoard(!finalBoard)}>
                      {finalBoard ? t('Hide group leaderboard') : t('View group leaderboard')}
                    </button>
                  )}
                  <Link className="button translucent" to="/join">
                    {t('Join another game')}
                  </Link>
                </>
              )}
            </div>
            {host && showFull && <RoundLeaderboard rankings={state.rankings ?? []} mode={state.rankingMode} />}
            {!host && finalBoard && <PlayerBoard id={state.id} />}
          </>
        )}
        {state?.phase === 'CANCELLED' && (
          <div className="arena-center">
            <Flag size={38} />
            <h1>{t('Game ended')}</h1>
            <p>{t('This room has closed.')}</p>
            <Link to={host ? hostHome : '/join'} className="button translucent">
              {t('Return')}
            </Link>
          </div>
        )}
        {host && state && !ended && state.phase !== 'CANCELLED' && (
          <div className="arena-controls presenter-controls">
            {state.monitoring && state.monitoring !== 'off' && <Link className="button translucent"
              to={`/integrity/${state.id}`} target="_blank" rel="noopener">{t('Private integrity monitor')}</Link>}
            {state.phase === 'LOBBY' && (
              <>
                <button
                  className="button translucent"
                  disabled={pending}
                  onClick={() => void action('lock')}
                >
                  {state.locked ? <Unlock size={17} /> : <Lock size={17} />}{' '}
                  {state.locked ? t('Unlock room') : t('Lock room')}
                </button>
                <button
                  className="button arena-primary"
                  disabled={pending || !state.players.length}
                  onClick={() => void action('start')}
                >
                  <CirclePlay size={19} /> {t('Start game')}
                </button>
              </>
            )}
            {['QUESTION_INTRO', 'QUESTION_ACTIVE', 'QUESTION_CLOSED'].includes(state.phase) && (
              <>
                <button
                  className="button translucent"
                  disabled={pending}
                  onClick={() => void action('skip')}
                >
                  {t('Skip question')}
                </button>
                {state.phase === 'QUESTION_ACTIVE' && state.answerPolicy === 2 && <button className="button translucent" disabled={pending}
                  onClick={() => void action(state.pausedAt ? 'resume' : 'pause')}>
                  {t(state.pausedAt ? 'Resume question' : 'Pause question')}
                </button>}
                {state.phase !== 'QUESTION_INTRO' && (
                  <button
                    className="button arena-primary"
                    disabled={pending}
                    onClick={() => void action('reveal')}
                  >
                    {t('Reveal answers')}
                  </button>
                )}
              </>
            )}
            {state.phase === 'ANSWER_REVEAL' && (
              <button
                className="button arena-primary"
                disabled={pending}
                onClick={() => void action('next')}
              >
                {question?.type === 'poll'
                  ? t(state.index + 1 === state.total ? 'Finish quiz' : 'Next question')
                  : <><Trophy size={18} /> {t('Show Top 3')}</>}
              </button>
            )}
            {state.phase === 'ROUND_LEADERBOARD' && (
              <button
                className="button arena-primary"
                disabled={pending}
                onClick={() => void action('next')}
              >
                {state.index + 1 === state.total ? t('Reveal final podium') : t('Next question')}
                <ChevronRight size={18} />
              </button>
            )}
            <button
              className="button translucent"
              disabled={pending}
              onClick={() => {
                if (
                  confirm(
                    state.phase === 'LOBBY'
                      ? t('Cancel this room?')
                      : t('End this game early? Ranked results will be saved for played questions.'),
                  )
                )
                  void action(state.phase === 'LOBBY' ? 'cancel' : 'finish')
              }}
            >
              {state.phase === 'LOBBY' ? t('Cancel room') : t('End game')}
            </button>
          </div>
        )}
      </div>
      {host && state && (
        <footer className="arena-foot">
          <ShieldCheck size={16} /> {t('Presenter view')}{' '}
          {state.phase === 'LOBBY' ||
          state.phase === 'ANSWER_REVEAL' ||
          state.phase === 'ROUND_LEADERBOARD'
            ? t('· Space to continue')
            : ''}
        </footer>
      )}
    </main>
  )
}
function PlayerBoard({ id }: { id: string }) {
  const { t } = useTranslation()
  const [month, setMonth] = useState('current')
  const [metric, setMetric] = useState<LeaderboardMetric>('points')
  const result = useResource<{ group: string; month: string | null; rows: (Leader & { you: boolean })[] }>(
    `/player/${id}/leaderboard?month=${month}&metric=${metric}`,
  )
  return (
    <section className="player-board">
      <h2>
        {result.data?.group ?? t('Group')} {t('leaderboard')}
      </h2>
      <div className="universe-tools">
        <button className="button translucent" onClick={() => setMonth('current')}>{t('Current month')}</button>
        <label>{t('Month')}<input type="month" value={month === 'current' ? result.data?.month ?? '' : month === 'all' ? '' : month}
          onChange={(event) => setMonth(event.target.value || 'current')} /></label>
        <button className="button translucent" onClick={() => setMonth('all')}>{t('All-time')}</button>
      </div>
      <BoardMetricControl value={metric} change={setMetric} />
      <Alert>{result.error}</Alert>
      {result.data?.rows.length ? (
        <ol>
          {result.data.rows.map((row) => (
            <li key={row.id}>
              <span>#{row.rank}</span>
              <Avatar value={row.avatar} size={37} />
              <span>
                {row.name} {row.you && <Badge tone="purple">{t('You')}</Badge>}
              </span>
              <strong>
                <BoardValue row={row} metric={metric} />
              </strong>
            </li>
          ))}
        </ol>
      ) : result.data ? (
        <p>{t('No ranked points yet.')}</p>
      ) : (
        !result.error && <p role="status">{t('Loading the leaderboard…')}</p>
      )}
    </section>
  )
}
