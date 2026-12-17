import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { Check, Circle, CircleDashed, History, RotateCcw, FileCode2, Sparkles } from 'lucide-react'
import {
  problemState,
  type PersonalRecord,
  type PersonalJob,
  type Progress,
} from '../shared/problem-progress'
import type { Language, Job } from '../shared/judge'
import { useResource } from './state'
import { useTranslation } from './i18n'
import { api } from './api'
import './problem-progress.css'

type Role = 'student' | 'lecturer'
export const endpoint = (role: Role) => '/learning/judge/' + role
export function useProgress(role: Role) {
  const { data, error, refresh } = useResource<Progress>(endpoint(role) + '/progress', 0, true)
  useEffect(() => {
    const socket = io('/problem-progress', { auth: { role } })
    const sync = () => {
      if (!document.hidden) refresh()
    }
    socket.on('connect', sync).on('refresh', sync)
    const timer = window.setInterval(sync, 45000)
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      socket.disconnect()
      clearInterval(timer)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [role, refresh])
  const bySlug = new Map(data?.records.map((r) => [r.slug, r]))
  return { data, error, refresh, bySlug }
}
export function StatusMark({ record, label = false }: { record?: PersonalRecord; label?: boolean }) {
  const hy = useTranslation().language === 'hy'
  const state = problemState(record)
  const text = {
    solved: hy ? 'Լուծված' : 'Solved',
    attempted: hy ? 'Փորձված' : 'Attempted',
    todo: hy ? 'Չլուծված' : 'Not attempted',
  }[state]
  const Icon = state === 'solved' ? Check : state === 'attempted' ? CircleDashed : Circle
  return (
    <span className={'br-mark br-' + state} role="img" title={text} aria-label={text}>
      <Icon size={18} aria-hidden="true" />
      {label && text}
    </span>
  )
}
export function SolveNotice({ record }: { record?: PersonalRecord }) {
  const hy = useTranslation().language === 'hy'
  const solved = !!record?.accepted
  const prev = useRef(solved)
  const [show, set] = useState(false)
  useEffect(() => {
    const first = solved && !prev.current
    prev.current = solved
    if (first) {
      set(true)
      const t = setTimeout(() => set(false), 4400)
      return () => clearTimeout(t)
    }
  }, [solved])
  return (
    <div role="status">
      {show && (
        <div className="br-first">
          <Sparkles size={20} />
          {hy ? 'Առաջին հաջող լուծումը։' : 'First solve!'} <strong>+1</strong>
        </div>
      )}
    </div>
  )
}
export function percent(a: number, b: number) {
  return b ? ((100 * a) / b).toLocaleString('en', { maximumFractionDigits: 1 }) + '%' : '—'
}
export function ProgressPanel({
  problems,
  records,
}: {
  problems: { slug: string; difficulty: string }[]
  records: Map<string, PersonalRecord>
}) {
  const hy = useTranslation().language === 'hy'
  const t = (en: string, am: string) => (hy ? am : en)
  const entries = problems.map((p) => records.get(p.slug))
  const solved = entries.filter((r) => r?.accepted).length
  const attempts = entries.reduce((n, r) => n + (r?.attempts ?? 0), 0)
  const accepted = entries.reduce((n, r) => n + (r?.accepted ?? 0), 0)
  const count = problems.length
  const stats = [
    [t('Attempted', 'Փորձված'), entries.filter((r) => problemState(r) === 'attempted').length],
    [t('Submissions', 'Ուղարկումներ'), attempts],
    [t('Accepted', 'Ընդունված'), accepted],
    [t('Acceptance', 'Ընդունման տոկոս'), percent(accepted, attempts)],
  ]
  return (
    <section className="br-progress" aria-label={t('My Progress', 'Իմ առաջընթացը')}>
      <div className="br-complete">
        <div className="br-ring">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="44" />
            <circle
              pathLength="100"
              cx="50"
              cy="50"
              r="44"
              strokeDasharray="100"
              strokeDashoffset={100 - (100 * solved) / (count || 1)}
            />
          </svg>
          <strong>{percent(solved, count)}</strong>
        </div>
        <div>
          <h2>{t('My Progress', 'Իմ առաջընթացը')}</h2>
          <b>
            {solved} / {count}
          </b>{' '}
          <small>{t('solved', 'լուծված')}</small>
        </div>
      </div>
      <div className="br-difficulty">
        {['easy', 'medium', 'hard'].map((level, i) => {
          const set = problems.filter((p) => p.difficulty === level),
            n = set.filter((p) => records.get(p.slug)?.accepted).length
          return (
            <div key={level}>
              <div>
                {(hy ? ['Հեշտ', 'Միջին', 'Դժվար'] : ['Easy', 'Medium', 'Hard'])[i]}
                <b>
                  {n} / {set.length}
                </b>
              </div>
              <div className="br-track">
                <div className={level} style={{ width: (100 * n) / (set.length || 1) + '%' }} />
              </div>
            </div>
          )
        })}
      </div>
      <dl>
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export type Detail = { record?: PersonalRecord; restricted: boolean; refresh: () => void }
export function SolutionHistory({
  role,
  slug,
  personal,
  restore,
}: {
  role: Role
  slug: string
  personal: Detail
  restore: (l: Language, v: string) => void
}) {
  const hy = useTranslation().language === 'hy'
  const t = (en: string, am: string) => (hy ? am : en)
  const { record, restricted } = personal
  const [pages, change] = useState<number[]>([])
  const [opened, open] = useState<Job>()
  const [error, fail] = useState('')
  const [loading, wait] = useState(false)
  const cursor = pages.at(-1)
  const path = endpoint(role)
  const history = useResource<{ rows: PersonalJob[]; more: boolean }>(
    path + '/submissions/' + slug + (cursor ? '?before=' + cursor : ''),
    record?.attempts,
  )
  const date = (time: number) =>
    new Date(time).toLocaleString(hy ? 'hy-AM' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  useEffect(() => {
    if (restricted) open(undefined)
  }, [restricted])
  async function inspect(id: string) {
    wait(true)
    fail('')
    open(undefined)
    try {
      const job = await api<Job>(path + '/' + id)
      if (!job.source)
        throw Error(
          t(
            'Source unavailable or restricted during a competition.',
            'Կոդը հասանելի չէ կամ փակ է մրցույթի ընթացքում։',
          ),
        )
      open(job)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <section className="br-history">
      <div className="bs-line">
        <h3>
          <History size={18} /> {t('Submission History', 'Ուղարկումների պատմություն')}
        </h3>
        {record?.last_solution && (
          <button disabled={restricted || loading} onClick={() => void inspect(record.last_solution!)}>
            <FileCode2 size={16} />
            {t('Last Accepted Solution', 'Վերջին ընդունված լուծումը')}
          </button>
        )}
      </div>
      {restricted && (
        <p>
          {t('Previous code is hidden during competition.', 'Մրցույթի ընթացքում նախկին կոդը փակ է։')}
        </p>
      )}
      {opened?.source && !restricted && (
        <div className="br-source">
          <div className="bs-line">
            <b>
              {opened.language} · {opened.status}
            </b>
            <button
              onClick={() => {
                restore(opened.language, opened.source!)
                open(undefined)
              }}
            >
              <RotateCcw size={15} />
              {t('Restore in editor', 'Բեռնել խմբագրիչում')}
            </button>
            <button onClick={() => open(undefined)}>{t('Close', 'Փակել')}</button>
          </div>
          <pre>{opened.source}</pre>
        </div>
      )}
      {(error || history.error) && <p role="alert">{error || history.error}</p>}
      {history.data?.rows.map((j) => (
        <div key={j.id} className="br-job">
          <div>
            <strong className={j.status === 'Accepted' ? 'br-ok' : ''}>{j.status}</strong>
            <small>
              {date(j.received)} · {j.language}
            </small>
          </div>
          <div>
            {j.passed} / {j.total} {t('tests', 'թեստ')}
            <small>
              {j.duration != null ? t('Judging', 'Ստուգում') + ' ' + j.duration + ' ms · ' : ''}v
              {j.version.slice(0, 8)}
            </small>
          </div>
          <button disabled={restricted || loading || !j.retained} onClick={() => void inspect(j.id)}>
            {j.retained ? t('View code', 'Դիտել կոդը') : t('Expired', 'Ժամկետն անցել է')}
          </button>
        </div>
      ))}
      {history.data && !history.data.rows.length && (
        <small>{t('No graded submissions yet.', 'Դեռ ստուգված լուծումներ չկան։')}</small>
      )}
      {(cursor || history.data?.more) && (
        <div className="bs-line">
          <button disabled={!cursor} onClick={() => change(pages.slice(0, -1))}>
            {t('Newer', 'Ավելի նոր')}
          </button>
          <button
            disabled={!history.data?.more}
            onClick={() => change([...pages, history.data!.rows.at(-1)!.ordinal])}
          >
            {t('Older', 'Ավելի հին')}
          </button>
        </div>
      )}
    </section>
  )
}
