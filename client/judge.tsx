import { useState, useEffect } from 'react'
import { Play, Send, Terminal, LoaderCircle, CheckCircle2, History } from 'lucide-react'
import { api } from './api'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { battleSeats, pending, type Language, type Job, type Status, type Dashboard } from '../shared/judge'
import './judge.css'
export type Mode = {
  role: 'student' | 'lecturer'
  slug?: string
  initial?: Language
  version?: string
  card?: number
  room?: string
  examples?: { input: string; output: string }[]
  languages?: Language[]
}
export function TerminalPanel({
  ctx,
  source,
  lang,
  restore,
  onVerdict,
}: {
  onVerdict?: () => void
  ctx: Mode
  source: string
  lang: Language
  restore: (l: Language, v: string) => void
}) {
  const hy = useTranslation().language === 'hy',
    base = '/learning/judge/' + ctx.role
  const access = useResource<Status>(base),
    history = useResource<Job[]>(base + '/history')
  const [stdin, change] = useState(ctx.examples?.[0]?.input || ''),
    [job, set] = useState<Job>(),
    [key, track] = useState(''),
    [error, fail] = useState(''),
    [sending, send] = useState(false)
  const version = ctx.version || access.data?.catalog.find((v) => v.slug === ctx.slug)?.version
  const busy = !!key || sending
  const refresh = history.refresh
  useEffect(() => {
    if (!key) return
    let live = true,
      handle: number
    async function poll() {
      try {
        const next = await api<Job>(base + '/' + key)
        if (!live) return
        set(next)
        if (pending(next.status)) {
          const delay = next.status === 'Queued' ? Math.min(8000, 1000 + (next.position ?? 1) * 120) : 1000
          handle = window.setTimeout(poll, delay + Math.random() * 200)
        } else {
          track('')
          if(next.kind==='submit')onVerdict?.()
          refresh()
        }
      } catch (e) {
        if (live) {
          fail((e as Error).message)
          track('')
        }
      }
    }
    void poll()
    return () => {
      live = false
      clearTimeout(handle)
    }
  }, [base, key, refresh,onVerdict])
  async function submit(kind: string) {
    send(true)
    fail('')
    set(undefined)
    try {
      const r = await api<{ id: string }>(base, 'POST', {
        request: crypto.randomUUID(),
        kind,
        language: lang,
        source,
        stdin,
        version,
        card: ctx.card,
        room: ctx.room,
      })
      track(r.id)
    } catch (e) {
      fail((e as Error).message)
      access.refresh()
    } finally {
      send(false)
    }
  }
  const result = job?.diagnostic ? JSON.parse(job.diagnostic) : undefined
  const ready = access.data?.ready,
    enabled = ready && !busy && !!source.trim() && (!ctx.room || !!version)
  return (
    <section className="judge-terminal">
      <div className="bs-line">
        <b>
          <Terminal size={17} /> {hy ? 'Մուտք' : 'Standard input'}
        </b>
        <div className="bs-bar">
          {ctx.examples?.map((x, i) => (
            <button type="button" key={i} onClick={() => change(x.input)}>
              {hy ? 'Օրինակ' : 'Example'} {i + 1}
            </button>
          ))}
        </div>
      </div>
      <textarea
        rows={3}
        aria-label="stdin"
        spellCheck={false}
        maxLength={4096}
        value={stdin}
        onChange={(e) => change(e.target.value)}
      />
      {!ready && (
        <p role="status">
          {access.error || access.data?.reason || '…'}{' '}
          <button type="button" onClick={access.refresh}>
            {hy ? 'Թարմացնել' : 'Refresh'}
          </button>
        </p>
      )}
      <div className="bs-bar">
        <button disabled={!enabled} onClick={() => void submit('run')}>
          <Play size={15} />
          {hy ? 'Գործարկել' : 'Run Code'}
        </button>
        {(ctx.slug || ctx.room) && (
          <button
            className="bs-main"
            disabled={!enabled || !version}
            onClick={() => void submit('submit')}
          >
            <Send size={15} />
            {hy ? 'Ուղարկել լուծումը' : 'Submit Solution'}
          </button>
        )}
        {!ctx.room && job?.status === 'Queued' && key && (
          <button onClick={() => void api(base + '/' + key, 'DELETE').catch((e) => fail(e.message))}>
            {hy ? 'Չեղարկել' : 'Cancel'}
          </button>
        )}
      </div>
      <small>
        {hy
          ? 'Գործարկումը միավոր չի տալիս։ Մի ուղարկեք գաղտնի տվյալներ։ Կոդը պահվում է մինչև 90 օր։'
          : 'Runs do not score. Keep secrets out of your code. Source retained for up to 90 days.'}
      </small>
      {error && <p role="alert">{error}</p>}
      <div className="judge-result" data-result={job?.status} aria-live="polite">
        <strong>
          {busy ? (
            <LoaderCircle className="judge-spin" size={18} />
          ) : job?.status === 'Accepted' ? (
            <CheckCircle2 size={18} />
          ) : (
            <Terminal size={16} />
          )}{' '}
          {job?.status || (busy ? '…' : 'Console')}
          {job?.position ? (hy ? ' · Հերթում №' : ' · Queue #') + job.position : ''} {job?.total ? job.passed + ' / ' + job.total : ''}
        </strong>
        {result && (
          <>
            <pre>
              stdout{'\n'}
              {result.stdout || '—'}
            </pre>
            {result.stderr && (
              <pre>
                stderr{'\n'}
                {result.stderr}
              </pre>
            )}
            <small>
              Exit {result.exit ?? '—'} · {result.wall ?? '—'} ms
            </small>
          </>
        )}
      </div>
      {!ctx.slug&&<details>
        <summary>
          <History size={16} /> {hy ? 'Իմ ուղարկած լուծումները' : 'My submissions'}
        </summary>
        {history.data
          ?.filter((j) => j.room === (ctx.room || null) && j.version === (version || null))
          .map((j) => (
            <button
              key={j.id}
              disabled={busy}
              type="button"
              onClick={() => {
                track(j.id)
                fail('')
              }}
            >
              {new Date(j.received).toLocaleString()} · {j.language} · {j.status}
            </button>
          ))}
        {job?.source && (
          <button onClick={() => restore(job.language, job.source!)}>
            {hy ? 'Բեռնել կոդը' : 'Load code into editor'}
          </button>
        )}
      </details>}
    </section>
  )
}
export function JudgeAdmin() {
  const path = '/admin/learning/wasi',
    view = useResource<Dashboard>(path)
  const [cfg, edit] = useState<Dashboard['cfg']>(),
    [reason, why] = useState(''),
    [message, say] = useState(''),
    [busy, wait] = useState(false)
  const v = view.data,
    x = cfg || v?.cfg
  if (!v || !x) return <p>{view.error || '…'}</p>
  async function run(test?: string) {
    wait(true)
    try {
      const r = await api<{ message: string }>(
        path,
        test ? 'POST' : 'PUT',
        test ? { test } : { cfg: x, reason },
      )
      say(r.message)
      edit(undefined)
      view.refresh()
    } catch (e) {
      say((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <section className="panel learning-panel" aria-label="WASI Online Judge">
      <h2>ByteRival · Online Judge</h2>
      <p>
        {v.ready ? 'Ready' : v.reason} · {v.pin}
      </p>
      <p>
        {v.catalog.length} problems · {v.daily}/{v.cfg.daily} jobs in 24h · {v.busy ? 'Busy' : 'Idle'} ·{' '}
        {v.last ? new Date(v.last).toLocaleString() : 'No successful jobs in 24h'}
      </p>
      <p>
        C11 · C++17 · Python ·{' '}
        {v.ready
          ? 'Online Judge, Code Battle & CTF · ' + battleSeats(v.cfg) + ' seats'
          : 'Competition launches paused'}{' '}
        · {v.rateLimited} throttled since restart
      </p>
      <div className="bs-bar">
        {v.counts.map((c) => (
          <p key={c.status}>
            {c.status} · {c.n} · {Math.round(c.latency || 0)} ms
          </p>
        ))}
      </div>
      <div className="learning-filters">
        {['Connection', 'C', 'C++', 'Python', 'Judge'].map((s) => (
          <button
            className="button secondary"
            type="button"
            key={s}
            disabled={busy}
            onClick={() => void run(s)}
          >
            Test {s}
          </button>
        ))}
        <button className="button secondary" type="button" onClick={view.refresh}>
          Refresh
        </button>
      </div>
      <div className="learning-filters">
        {(['daily', 'perMinute', 'queue', 'seats', 'maxTests', 'maxSource', 'maxOutput'] as const).map(
          (k) => (
            <label key={k}>
              {k}
              <input type="number" value={x[k]} onChange={(e) => edit({ ...x, [k]: +e.target.value })} />
            </label>
          ),
        )}
        <label>
          <input
            type="checkbox"
            checked={x.enabled}
            onChange={(e) => edit({ ...x, enabled: e.target.checked })}
          />
          Allow verified execution
        </label>
        <label>
          Reason
          <input value={reason} onChange={(e) => why(e.target.value)} />
        </label>
        <button
          type="button"
          className="button primary"
          disabled={busy || reason.trim().length < 5}
          onClick={() => void run()}
        >
          Save judge limits
        </button>
      </div>
      <p role="status">{message}</p>
    </section>
  )
}
