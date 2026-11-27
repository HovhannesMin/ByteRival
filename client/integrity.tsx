import { useEffect, useRef, useState, type RefObject } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import type { Socket } from 'socket.io-client'
import { reviewLabels, type IntegrityKind, type IntegrityReport, type IntegrityReview, type MonitoringMode } from '../shared/integrity'
import { api } from './api'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { Alert, Avatar, Header } from './ui'

const label = {
  hidden: 'Page hidden', blur: 'Window focus lost', focused: 'Returned to quiz',
  'fullscreen-exit': 'Fullscreen exited', connected: 'Connected', disconnected: 'Connection interrupted',
} satisfies Record<IntegrityKind, string>

export function useFocusSignals(socket: RefObject<Socket | null>, mode: MonitoringMode, active: boolean, room: string) {
  const previous = useRef<{ room: string; exits: number; since?: number }>({ room, exits: 0 })
  const [warning, setWarning] = useState<{ exits: number; ms: number }>()
  useEffect(() => {
    if (previous.current.room !== room) previous.current = { room, exits: 0 }
    if (mode === 'off' || !active) {
      previous.current.since = undefined
      return
    }
    let pending: ReturnType<typeof setTimeout> | undefined
    let last: IntegrityKind | undefined
    let fullscreen = Boolean(document.fullscreenElement)
    const send = (event: IntegrityKind) => {
      if (socket.current?.connected) socket.current.emit('room:integrity', event)
    }
    function sample() {
      const current = previous.current
      const event = document.hidden ? 'hidden' : !document.hasFocus() ? 'blur' : 'focused'
      if (last !== event) {
        send(event)
        last = event
      }
      if (event !== 'focused') {
        if (current.since === undefined) {
          current.since = Date.now()
          current.exits++
        }
      } else if (current.since !== undefined) {
        if (mode === 'strict') setWarning({ exits: current.exits, ms: Date.now() - current.since })
        current.since = undefined
      }
    }
    function schedule() {
      clearTimeout(pending)
      pending = setTimeout(sample, 300)
    }
    function restored() { last = undefined; schedule() }
    function fullChanged() {
      const next = Boolean(document.fullscreenElement)
      if (fullscreen && !next) send('fullscreen-exit')
      fullscreen = next
    }
    document.addEventListener('visibilitychange', schedule)
    document.addEventListener('fullscreenchange', fullChanged)
    const events = ['blur', 'focus', 'pagehide', 'pageshow']
    for (const event of events) window.addEventListener(event, schedule)
    const client = socket.current
    client?.on('connect', restored)
    schedule()
    return () => {
      clearTimeout(pending)
      document.removeEventListener('visibilitychange', schedule)
      document.removeEventListener('fullscreenchange', fullChanged)
      for (const event of events) window.removeEventListener(event, schedule)
      client?.off('connect', restored)
    }
  }, [socket, mode, active, room])
  return { warning, dismiss: () => setWarning(undefined) }
}

export function IntegrityPage() {
  const { t, language } = useTranslation()
  const { id = '' } = useParams()
  const source = useResource<IntegrityReport>('/integrity/' + id)
  const refresh = useRef(source.refresh)
  refresh.current = source.refresh
  const done = ['COMPLETED', 'FINAL_PODIUM', 'CANCELLED'].includes(source.data?.phase ?? '')
  useEffect(() => {
    if (done) return
    const timer = setInterval(() => { if (!document.hidden) refresh.current() }, 3000)
    return () => clearInterval(timer)
  }, [done])
  const [error, setError] = useState('')
  const [sort, setSort] = useState('exits')
  const timestamp = (time: number) => new Intl.DateTimeFormat(language, { dateStyle: 'short', timeStyle: 'medium' }).format(time)
  const rows = [...(source.data?.rows ?? [])].sort((a, b) =>
    sort === 'away' ? b.awayMs - a.awayMs : sort === 'latest' ? (b.latest ?? 0) - (a.latest ?? 0) :
      sort === 'name' ? a.name.localeCompare(b.name) : b.exits - a.exits)
  return <>
    <Header title={t(done ? 'Historical integrity report' : 'Live integrity monitor')} description={source.data?.title} actions={
      done ? <Link to={'/reports/' + id} className="button secondary">{t('Session report')}</Link> : undefined
    } />
    <section className="panel integrity-session">
      <p><ShieldCheck size={18} /> {t('These events indicate observed browser activity. They do not prove cheating.')}</p>
      <Alert>{error || source.error}</Alert>
      {source.data?.mode === 'off' && <p>{t('Monitoring was turned off for this room.')}</p>}
      {source.data?.mode !== 'off' && source.data && <>
        <p>{t('Connected')}: {rows.filter((r) => r.connected).length} · {t('Focused')}: {rows.filter((r) => r.connected && ['Focused','Returned'].includes(r.status)).length} ·
          {' '}{t('Away')}: {rows.filter((r) => r.connected && r.status === 'Away').length} ·
          {' '}{t('With interruptions')}: {rows.filter((r) => r.exits).length} ·
          {' '}{t('Disconnected')}: {rows.filter((r) => !r.connected).length}</p>
        <label>{t('Sort results')} <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="exits">{t('Exit count')}</option>
          <option value="away">{t('Time away')}</option>
          <option value="latest">{t('Latest activity')}</option>
          <option value="name">{t('Student name')}</option>
        </select></label>
        <ol className="award-ranking">
          {rows.map((row) => <li key={row.id}>
            <div className="award-player"><Avatar value={row.avatar} /><strong>{row.name}</strong>
              <span>{t(row.connected || done ? row.status : 'Disconnected')}</span>
              <span>{t('Exit count')}: {row.exits} · {t('Time away')}: ~{Math.round(row.awayMs / 1000)}s</span>
              {row.question !== undefined && row.question >= 0 && <span>{t('Question')} {row.question + 1}</span>}
              {row.latest && <time>{timestamp(row.latest)}</time>}
            </div>
            <details>
              <summary>{t('Review activity')} {row.exits >= 3 ? '· ' + t('Repeated interruptions') : ''}</summary>
              <ol>{row.events.map((event, index) => <li key={index}>
                {timestamp(event.observed)} · {t(label[event.kind])}{event.question_index >= 0 ? ` · ${t('Question')} ${event.question_index + 1}` : ''}
              </li>)}</ol>
              <form className="form-stack" onSubmit={async (e) => {
                e.preventDefault()
                const fields = new FormData(e.currentTarget)
                try {
                  await api('/integrity/' + id + '/' + row.id + '/review', 'PUT', { label: fields.get('label'), note: fields.get('note') })
                  setError('')
                  refresh.current()
                } catch (error) { setError((error as Error).message) }
              }}>
                <label>{t('Private review')} <select name="label" defaultValue={row.review?.label}>
                  {reviewLabels.map((key) => <option key={key} value={key}>{t(({ reviewed: 'Reviewed', technical: 'Technical interruption',
                    explained: 'Explanation provided', 'follow-up': 'Requires further review' } satisfies Record<IntegrityReview, string>)[key])}</option>)}
                </select></label>
                <label>{t('Private note')} <textarea name="note" maxLength={500} defaultValue={row.review?.note} /></label>
                <button className="button secondary">{t('Save review')}</button>
              </form>
            </details>
          </li>)}
        </ol>
      </>}
    </section>
  </>
}
