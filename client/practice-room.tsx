import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { io, type Socket } from 'socket.io-client'
import { ArrowRight, BrainCircuit, Radio, Trophy, Zap } from 'lucide-react'
import { shapes, type Interaction, type PublicQuestion } from '../shared/model'
import type { PracticeState } from '../shared/practice'
import { api, number, percent } from './api'
import { BrandLoading } from './brand'
import { useTranslation } from './i18n'
import { InteractivePlay, InteractionSolution } from './interactive'
import { useResource } from './state'
import { Alert, Avatar, Copy, Empty, QuestionCode, QuizMedia } from './ui'
import { modeName } from './student'

type Review = { question: PublicQuestion; selected: string[]; correct: string[]; explanation: string; interaction?: Interaction; solved: boolean }
const imageFor = (url: string | null | undefined, room: string) => url ? url + '?practice=' + room : url

function attachMedia(q: PublicQuestion, room: string): PublicQuestion {
  const match = q.interaction?.kind === 'match' ? {
    ...q.interaction,
    left: q.interaction.left.map((item) => ({ ...item, image: imageFor(item.image, room) })),
    right: q.interaction.right.map((item) => ({ ...item, image: imageFor(item.image, room) })),
  } : q.interaction
  return { ...q, image: imageFor(q.image, room), answers: q.answers.map((answer) => ({ ...answer, image: imageFor(answer.image, room) })), interaction: match }
}
function solution(value: Interaction | undefined, room: string) {
  if (value?.kind !== 'match') return value
  return { ...value, left: value.left.map((item) => ({ ...item, image: imageFor(item.image, room) })),
    right: value.right.map((item) => ({ ...item, image: imageFor(item.image, room) })) }
}
export function StudentPracticeRoom() {
  const { room = '' } = useParams()
  return <Room key={room} room={room} />
}
function Room({ room }: { room: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const path = '/student/practice/' + room
  const { data: state, error: stateError, refresh } = useResource<PracticeState>(path)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState<Review[]>()
  const socket = useRef<Socket | null>(null)
  const live = Boolean(state && state.phase !== 'completed' && state.phase !== 'cancelled')
  useEffect(() => {
    if (!live) return
    const connection = io('/practice', { auth: { room }, timeout: 5_000 })
    socket.current = connection
    connection.on('connect', () => { setConnected(true); refresh() })
    connection.on('disconnect', () => setConnected(false))
    connection.on('connect_error', () => setConnected(false))
    connection.on('changed', refresh)
    return () => { connection.disconnect(); socket.current = null }
  }, [room, refresh, live])
  useEffect(() => {
    if (connected || state?.phase === 'completed' || state?.phase === 'cancelled' || stateError) return
    const timer = window.setInterval(refresh, 2_000)
    return () => window.clearInterval(timer)
  }, [connected, refresh, state?.phase, stateError])

  async function perform(work: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try { await work(); refresh() }
    catch (error) { setError((error as Error).message); refresh() }
    finally { setBusy(false) }
  }
  async function submit(selected: string[]) {
    if (!state?.question || busy || state.selected) return
    const input = { question: state.question.id, selected }
    await perform(async () => {
      const connection = socket.current
      if (connection?.connected) {
        let ack: { ok: boolean; error?: string } | undefined
        try { ack = await connection.timeout(2_000).emitWithAck('answer', input) }
        catch { /* A retry over HTTP is idempotent if the first answer arrived. */ }
        if (ack && !ack.ok) throw new Error(ack.error)
        if (ack) return
      }
      return api(path + '/answer', 'POST', input)
    })
  }
  const action = (action: 'start' | 'next' | 'close') => perform(() => api(path + '/action', 'POST', { action, index: state?.index }))
  if (stateError) return <Empty title={t('Practice room unavailable')} description={stateError}>
    <Link className="button secondary" to="/student/practice">{t('Practice Arena')}</Link>
  </Empty>
  if (!state) return <BrandLoading>{t('Loading Auriqade…')}</BrandLoading>
  const link = state.pin ? new URL('/student/join?pin=' + state.pin, state.joinOrigin ?? window.location.origin).href : ''
  return <div className={'universe-stack universe-room mode-' + state.mode}>
    <div className="universe-tools"><Link to="/student/practice">{t('Practice Arena')}</Link><span>·</span><span>{state.group}</span>
      <span className="universe-connection" role="status">{live ? t(connected ? 'Connected' : 'Reconnecting…') : ''}</span>
    </div>
    <section className="panel universe-card universe-room-title">
      <div><span>{t(modeName[state.mode])}</span><h1>{state.title}</h1></div>
      <p>{t('Practice results do not affect official academic points.')}</p>
    </section>
    <Alert>{error}</Alert>
    {state.phase === 'lobby' && <section className="panel universe-card">
      <div className="universe-tools"><Radio size={24} /><h2>{t('Practice lobby')}</h2></div>
      {state.pin && <PracticeQr link={link} pin={state.pin} />}
      <ul className="universe-players">{state.players.map((player) => <li key={player.id}><Avatar value={player.avatar} size={36} />{player.name}</li>)}</ul>
      {state.host ? <div className="universe-tools">
        <button className="button primary" disabled={busy} onClick={() => void action('start')}>{t('Start practice')}</button>
        <button className="button secondary" disabled={busy} onClick={() => void action('close')}>{t('Close practice room')}</button>
      </div> : <p role="status">{t('Waiting for the host to start.')}</p>}
    </section>}
    {state.mode === 'neural' && state.index >= 0 && state.phase !== 'cancelled' && <Neural total={state.total} active={state.me?.nodes ?? []} />}
    {state.mode === 'level' && state.difficulty && <div className="panel universe-card universe-stage">
      <strong>{t('Difficulty')} · {t(state.difficulty)}</strong>
      <progress max={state.total} value={state.index + 1} />
    </div>}
    {state.question && <Question key={state.question.id} state={state} busy={busy} submit={(value) => void submit(value)} timeout={refresh} />}
    {state.phase === 'reveal' && (state.host ? <button className="button primary" disabled={busy} onClick={() => void action('next')}>
      {t(state.index + 1 === state.total ? 'Finish practice' : 'Next question')} <ArrowRight size={16} />
    </button> : <p role="status">{t('Waiting for the host to continue.')}</p>)}
    {(state.phase === 'question' || state.phase === 'reveal') && state.host && <button className="button secondary" disabled={busy}
      onClick={() => { if (window.confirm(t('Close practice room?'))) void action('close') }}>{t('Close practice room')}</button>}
    {state.standings && state.standings.length > 0 && <section className="panel universe-card">
      <div className="universe-tools"><Trophy size={22} /><h2>{t('Practice Room Leaderboard')}</h2></div>
      <ul className="universe-list">{state.standings.map((row) => <li key={row.id}>
        <div><Avatar value={row.avatar} size={36} /> <strong>#{row.rank} {row.name}{row.you ? ' · ' + t('You') : ''}</strong>
          <small>{row.correct}/{row.questions} {t('Correct')}{row.questions ? ' · ' + percent(row.correct / row.questions) : ''}</small>
        </div>
        <span>{number(row.score)} {t('practice points')}</span>
      </li>)}</ul>
      {state.phase === 'completed' && state.me && <p>{t('Best session streak')} <strong>{state.me.streak}</strong></p>}
      {state.phase === 'completed' && state.mode === 'level' && state.me && <div className="universe-grid">
        {state.me.stages.map((stage) => <div className="universe-mode" key={stage.difficulty}>
          <strong>{t(stage.difficulty)}</strong><span>{stage.correct}/{stage.total} {t('Correct')}</span></div>)}
      </div>}
    </section>}
    {state.phase === 'completed' && <section className="panel universe-card">
      <h2>{t('Practice complete')}</h2>
      <div className="universe-tools">
        {state.host && state.canReview && <button className="button primary" disabled={busy} onClick={() => void perform(async () => {
          const match = await api<{ id: string }>(path + '/rematch', 'POST')
          navigate('/student/room/' + match.id)
        })}>{t('Rematch')}</button>}
        {!state.host && state.rematch && <Link to="/student/join" className="button secondary">{t('Join the rematch with its new PIN')}</Link>}
        {state.canReview && <>
          <button className="button secondary" disabled={busy} onClick={() => void perform(async () => setReview(await api<Review[]>(path + '/review')))}>{t('Review answers')}</button>
          <Link className="button secondary" to={'/student/practice?retry=' + room + '&quiz=' + state.quizId + '&group=' + state.groupId}>{t('Retry incorrect answers')}</Link>
        </>}
        <Link className="button secondary" to="/student/practice">{t('Choose another quiz')}</Link>
        <Link className="button secondary" to="/student">{t('Return to workspace')}</Link>
      </div>
      {review && <ol className="universe-review">{review.map((row) => {
        const q = attachMedia(row.question, room)
        const values = solution(row.interaction, room)
        return <li key={q.id}>
          <h3>{q.text}</h3>{q.image && <QuizMedia src={q.image} alt={q.imageAlt ?? ''} caption={q.caption} />}
          {q.code && <QuestionCode code={q.code} language={q.language} />}
          {values ? <InteractionSolution value={values} selected={row.selected} language={q.language} />
            : <p>{row.correct.map((key) => q.answers.find((answer) => answer.id === key)?.text).filter(Boolean).join(' · ')}</p>}
          {row.explanation && <p>{row.explanation}</p>}
        </li>
      })}</ol>}
    </section>}
    {state.phase === 'cancelled' && <Empty title={t('This practice session has ended.')}>
      <Link className="button secondary" to="/student/practice">{t('Practice Arena')}</Link>
    </Empty>}
  </div>
}
function PracticeQr({ link, pin }: { link: string; pin: string }) {
  const { t } = useTranslation()
  const [qr, setQr] = useState('')
  useEffect(() => {
    let current = true
    void import('qrcode').then(({ default: qrcode }) => qrcode.toDataURL(link, { width: 220 })).then((url) => {
      if (current) setQr(url)
    }).catch(() => {})
    return () => { current = false }
  }, [link])
  return <div className="universe-qr">
    {qr && <img src={qr} width={168} height={168} alt={t('Scan to join the private room')} />}
    <div><span>{t('Room PIN')}</span><strong>{pin.slice(0, 3)} {pin.slice(3)}</strong>
      <Copy value={link} label={t('Copy link')} /></div>
  </div>
}
function Neural({ total, active }: { total: number; active: number[] }) {
  const { t } = useTranslation()
  const nodes = Array.from({ length: total }, (_, i) => ({ id: i, x: 34 + (i % 10) * 44, y: 28 + Math.floor(i / 10) * 38 }))
  const on = new Set(active)
  return <div className="panel universe-card universe-neural">
    <div className="universe-tools"><BrainCircuit size={22} /><strong>{t('Neural network')}</strong>
      <span>{active.length}/{total} {t('nodes activated')} · {percent(active.length / total)}</span></div>
    <svg viewBox={'0 0 466 ' + (54 + (Math.ceil(total / 10) - 1) * 38)} aria-hidden="true">
      {nodes.slice(1).map((node, index) => <line key={node.id} className={on.has(index) && on.has(node.id) ? 'active' : ''}
        x1={nodes[index].x} x2={node.x} y1={nodes[index].y} y2={node.y} />)}
      {nodes.map((node) => <circle key={node.id} cx={node.x} cy={node.y} r="8" className={on.has(node.id) ? 'active' : ''} />)}
    </svg>
  </div>
}
function Question({ state, busy, submit, timeout }: { state: PracticeState; busy: boolean; submit: (selected: string[]) => void; timeout: () => void }) {
  const { t } = useTranslation()
  const q = attachMedia(state.question!, state.id)
  const [choices, setChoices] = useState<string[]>([])
  const disabled = busy || Boolean(state.selected) || state.phase !== 'question'
  const reveal = state.reveal && { ...state.reveal, interaction: solution(state.reveal.interaction, state.id) }
  return <section className="panel universe-card universe-question">
    <div className="universe-tools">
      <strong>{t('Question')} {state.index + 1}/{state.total}</strong>
      {state.phase === 'question' && state.deadline !== null && <Countdown deadline={state.deadline} serverTime={state.serverTime} timeout={timeout} />}
    </div>
    <h2>{q.text}</h2>{q.image && <QuizMedia src={q.image} alt={q.imageAlt ?? ''} caption={q.caption} />}
    {q.code && <QuestionCode code={q.code} language={q.language} />}
    {q.interaction
      ? <InteractivePlay state={{ id: state.id, me: { selected: state.selected }, reveal }} q={q} disabled={disabled} host={false} submit={submit} />
      : <div className="universe-answers">{q.answers.map((answer) => {
        const selected = (state.selected ?? choices).includes(answer.id)
        const correct = reveal?.correct.includes(answer.id)
        return <button key={answer.id} aria-pressed={selected} data-color={answer.canonicalIndex} className={'universe-answer' + (correct ? ' correct' : '')}
          disabled={disabled} onClick={() => q.type === 'multiple'
            ? setChoices((list) => list.includes(answer.id) ? list.filter((a) => a !== answer.id) : [...list, answer.id])
            : submit([answer.id])}>
          <span aria-hidden="true">{shapes[answer.canonicalIndex] ?? '•'}</span>
          <span>{answer.text}{answer.code && <QuestionCode code={answer.code} language={q.language} inline />}{correct && <small> · {t('Correct')}</small>}
          {answer.image && <QuizMedia src={answer.image} alt={answer.imageAlt ?? ''} caption={answer.caption} />}</span>
        </button>
      })}</div>}
    {q.type === 'multiple' && !disabled && <button className="button primary" disabled={!choices.length} onClick={() => submit(choices)}>{t('Submit answer')}</button>}
    {state.selected && state.phase === 'question' && <p role="status">{t('Answer locked')}</p>}
    {reveal && <p role="status">{t(state.selected ? (reveal.yourCorrect === undefined ? 'Answer recorded' : reveal.yourCorrect ? 'Correct' : 'Incorrect') : 'Time is up')}
      {reveal.explanation && ' · ' + reveal.explanation}</p>}
  </section>
}
function Countdown({ deadline, serverTime, timeout }: { deadline: number; serverTime: number; timeout: () => void }) {
  const [remaining, setRemaining] = useState(Math.max(0, Math.ceil((deadline - serverTime) / 1000)))
  useEffect(() => {
    const end = performance.now() + deadline - serverTime
    const timer = setInterval(() => {
      const seconds = Math.ceil((end - performance.now()) / 1000)
      setRemaining(Math.max(0, seconds))
      if (seconds <= 0) { clearInterval(timer); timeout() }
    }, 150)
    return () => clearInterval(timer)
  }, [deadline, serverTime, timeout])
  return <span className="universe-timer"><Zap size={16} aria-hidden="true" /> {remaining}s</span>
}
