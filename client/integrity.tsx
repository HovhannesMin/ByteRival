import { useEffect, useRef, useState, type RefObject } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import type { Socket } from 'socket.io-client'
import { reviewLabels, type IntegrityKind, type IntegrityReport, type IntegrityReview, type MonitoringMode } from '../shared/integrity'
import { api, uid } from './api'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { Alert, Avatar, Header } from './ui'

const label = {
  hidden: 'Page hidden', visible: 'Page visible', blur: 'Window focus lost', focused: 'Window focus restored',
  'fullscreen-exit': 'Fullscreen exited', 'fullscreen-enter': 'Fullscreen entered',
  'fullscreen-supported': 'Fullscreen supported', 'fullscreen-unavailable': 'Fullscreen unavailable',
  copy: 'Copy attempt', cut: 'Cut attempt', 'context-menu': 'Restricted context menu',
  connected: 'Connected', disconnected: 'Connection interrupted',
  'hidden-delayed': 'Page hidden (reported later)', 'visible-delayed': 'Page visible (reported later)',
} satisfies Record<IntegrityKind, string>

export function useFocusSignals(socket: RefObject<Socket | null>, mode: MonitoringMode, phase: string, question: number, fullscreen: boolean, room: string, student: boolean) {
  const [warning, setWarning] = useState<{ kind: 'return' | 'copy' | 'fullscreen'; exits: number }>()
  const live = useRef({ phase, question })
  live.current = { phase, question }
  const announce = useRef<(kind: IntegrityKind, index?: number) => void>(() => {})
  useEffect(() => {
    if (mode === 'off') return
    const pending: { id: string; kind: IntegrityKind; question?: number; created: number; offline: boolean }[] = []
    let sending = false
    let stopped = false
    let hidden = document.hidden
    let departed = false
    let exits = 0
    let full = Boolean(document.fullscreenElement)
    const client = socket.current
    function flush() {
      if (stopped || sending || !client?.connected || !pending.length) return
      const batch = pending.slice(0, 6)
      sending = true
      void Promise.all(batch.map(({ created, offline, ...event }) => client.timeout(1800).emitWithAck('room:integrity',
        { ...event, delayed: offline || Date.now() - created >= 1800 })))
        .then(() => { pending.splice(0, batch.length); sending = false; flush() })
        .catch(() => { sending = false })
    }
    function send(kind: IntegrityKind, index?: number) {
      if (pending.length === 24) return
      pending.push({ kind, id: uid(), question: index, created: Date.now(), offline: !client?.connected })
      flush()
    }
    function visibility() {
      const value = document.hidden
      if (hidden === value) return
      hidden = value
      if (hidden && live.current.phase === 'QUESTION_ACTIVE') {
        departed = true
        exits++
        send('hidden', live.current.question)
      } else if (!hidden && departed) {
        send('visible', live.current.question)
        setWarning({ kind: 'return', exits })
        departed = false
      } else if (!hidden && live.current.phase === 'QUESTION_ACTIVE') send('visible', live.current.question)
    }
    function blur() { if (live.current.phase === 'QUESTION_ACTIVE') send('blur', live.current.question) }
    function focus() { if (live.current.phase === 'QUESTION_ACTIVE') send('focused', live.current.question) }
    function fullChanged() {
      const next = Boolean(document.fullscreenElement)
      if (next === full) return
      full = next
      send(next ? 'fullscreen-enter' : 'fullscreen-exit')
      if (!next && live.current.phase === 'QUESTION_ACTIVE') setWarning({ kind: 'fullscreen', exits })
    }
    if (fullscreen) send(document.fullscreenEnabled ? 'fullscreen-supported' : 'fullscreen-unavailable')
    announce.current = send
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('blur', blur)
    window.addEventListener('focus', focus)
    if (fullscreen) document.addEventListener('fullscreenchange', fullChanged)
    client?.on('connect', flush)
    const timer = setInterval(flush, 2200)
    return () => {
      stopped = true
      announce.current = () => {}
      clearInterval(timer)
      client?.off('connect', flush)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
      document.removeEventListener('fullscreenchange', fullChanged)
    }
  }, [socket, mode, fullscreen, room])
  useEffect(() => {
    if (!student) return
    const protectedSelector = '[data-copy-protected="true"]'
    const editable = 'input,textarea,select,[contenteditable]'
    const lastAttempt = { copy: 0, cut: 0 }
    function clipboard(event: Event, kind: 'copy' | 'cut') {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest(editable)) return
      const scene = document.querySelector(protectedSelector)
      if (!scene) return
      const selection = window.getSelection()
      const hasSelection = selection && !selection.isCollapsed
      const includesProtectedContent = hasSelection && Array.from({ length: selection.rangeCount }, (_, index) =>
        selection.getRangeAt(index).intersectsNode(scene)).some(Boolean)
      // With text selection disabled, a shortcut can reach the page rather than a question element.
      const unfocusedPage = !hasSelection && (event.target === document || target === document.body || target === document.documentElement)
      if ((!target || !scene.contains(target)) && !includesProtectedContent && !unfocusedPage) return
      event.preventDefault()
      const now = Date.now()
      if ((event instanceof KeyboardEvent && event.repeat) || now - lastAttempt[kind] < 350) return
      lastAttempt[kind] = now
      announce.current(kind, live.current.question)
      setWarning({ kind: 'copy', exits: 0 })
    }
    function key(event: KeyboardEvent) {
      if (event.altKey) return
      const key = event.key.toLowerCase()
      const standard = !event.shiftKey && (event.ctrlKey || event.metaKey)
      if ((standard && key === 'c') || (event.ctrlKey && !event.shiftKey && key === 'insert')) clipboard(event, 'copy')
      if ((standard && key === 'x') || (event.shiftKey && !event.ctrlKey && !event.metaKey && key === 'delete')) clipboard(event, 'cut')
    }
    const copied = (event: Event) => clipboard(event, 'copy')
    const cut = (event: Event) => clipboard(event, 'cut')
    function context(event: Event) {
      const target = event.target
      if (!(target instanceof Element) || target.closest(editable) || !target.closest(protectedSelector)) return
      if (mode !== 'strict' && !(target instanceof HTMLImageElement)) return
      event.preventDefault()
      if (mode === 'strict') announce.current('context-menu', live.current.question)
    }
    function drag(event: DragEvent) {
      if (event.target instanceof HTMLImageElement && event.target.closest(protectedSelector)) event.preventDefault()
    }
    document.addEventListener('copy', copied, true)
    document.addEventListener('cut', cut, true)
    document.addEventListener('contextmenu', context, true)
    document.addEventListener('dragstart', drag, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('copy', copied, true)
      document.removeEventListener('cut', cut, true)
      document.removeEventListener('contextmenu', context, true)
      document.removeEventListener('dragstart', drag, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [student, mode, room])
  useEffect(() => {
    if (mode !== 'off' && phase === 'QUESTION_ACTIVE' && !document.hidden) announce.current('visible', question)
  }, [mode, phase, question])
  return { warning: mode === 'off' && warning?.kind !== 'copy' ? undefined : warning, dismiss: () => setWarning(undefined) }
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
  const [filter, setFilter] = useState('all')
  const timestamp = (time: number) => new Intl.DateTimeFormat(language, { dateStyle: 'short', timeStyle: 'medium' }).format(time)
  const rows = [...(source.data?.rows ?? [])].sort((a, b) =>
    sort === 'away' ? b.awayMs - a.awayMs : sort === 'latest' ? (b.latest ?? 0) - (a.latest ?? 0) :
      sort === 'name' ? a.name.localeCompare(b.name) : sort === 'copies' ? b.copies - a.copies : b.exits - a.exits)
  const visibleRows = rows.filter((r) => filter === 'all' || (filter === 'away' && r.status === 'Away' && r.connected) ||
    (filter === 'activity' && Boolean(r.exits || r.copies || r.fullscreenExits || r.interruptions || r.status === 'Focus changed')) ||
    (filter === 'copies' && r.copies) || (filter === 'fullscreen' && r.fullscreenExits) || (filter === 'network' && r.interruptions))
  return <>
    <Header title={t(done ? 'Historical integrity report' : 'Live integrity monitor')} description={source.data?.title} actions={
      done ? <Link to={'/reports/' + id} className="button secondary">{t('Session report')}</Link> : undefined
    } />
    <section className="panel integrity-session">
      <p><ShieldCheck size={18} /> {t('These events indicate observed browser activity. They do not prove cheating.')}</p>
      <Alert>{error || source.error}</Alert>
      {source.data?.mode === 'off' && <p>{t('Monitoring was turned off for this room.')}</p>}
      {source.data?.mode !== 'off' && source.data && <>
        <div className="metric-grid qa-metrics">
          {([
            ['Participants', rows.length],
            ['Page visible', rows.filter((r) => r.connected && r.visible).length],
            ['Away', rows.filter((r) => r.connected && r.status === 'Away').length],
            ['Recorded activity', rows.filter((r) => r.exits || r.copies || r.fullscreenExits || r.interruptions || r.status === 'Focus changed').length],
            ['Page departures', rows.reduce((sum, r) => sum + r.exits, 0)],
            ['Copy and cut attempts', rows.reduce((sum, r) => sum + r.copies, 0)],
            ['Fullscreen exits', rows.reduce((sum, r) => sum + r.fullscreenExits, 0)],
            ['Connection interruptions', rows.reduce((sum, r) => sum + r.interruptions, 0)],
          ] as const).map(([name, count]) => <div className="metric panel" key={name}><div><strong>{count}</strong><span>{t(name)}</span></div></div>)}
        </div>
        <div className="qa-filters">
          <label>{t('Filter activity')} <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            {[['all', 'All students'], ['away', 'Currently away'], ['activity', 'Recorded activity'], ['copies', 'Copy attempts'],
              ['fullscreen', 'Fullscreen exits'], ['network', 'Connection interruptions']].map(([id, label]) => <option value={id} key={id}>{t(label)}</option>)}
          </select></label>
          <label>{t('Sort results')} <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="exits">{t('Exit count')}</option>
            <option value="away">{t('Time away')}</option>
            <option value="copies">{t('Copy attempts')}</option>
            <option value="latest">{t('Latest activity')}</option>
            <option value="name">{t('Student name')}</option>
          </select></label>
        </div>
        {!visibleRows.length && <p>{t('No students match this filter.')}</p>}
        <ol className="award-ranking">
          {visibleRows.map((row) => <li key={row.id}>
            <div className="award-player"><Avatar value={row.avatar} /><strong>{row.name}</strong>
              <span>{t(row.connected || done ? row.status : 'Disconnected')}</span>
              <span>{t('Page departures')}: {row.exits} · {t('Time away')}: {row.awayMs || !row.incomplete ? '~' + Math.round(row.awayMs / 1000) + 's' : '—'}
                {row.incomplete > 0 && <> · {t('Incomplete intervals: {0}', row.incomplete)}</>}</span>
              <span>{t('Copy attempts')}: {row.copies} · {t('Fullscreen exits')}: {row.fullscreenExits} · {t('Connection interruptions')}: {row.interruptions}</span>
              {row.fullscreenSupported === false && <span>{t('Fullscreen unavailable')}</span>}
              {row.question !== undefined && row.question >= 0 && <span>{t('Question')} {row.question + 1}</span>}
              {row.latest && <time>{timestamp(row.latest)}</time>}
            </div>
            <details>
              <summary>{t('Review activity')} {row.exits >= 3 ? '· ' + t('Repeated interruptions') : ''}</summary>
              <ol className="integrity-timeline">{row.events.map((event, index) => <li key={index}>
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
