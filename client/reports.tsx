import { useState } from 'react'
import { ChevronRight, Download, Radio, Trophy } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { type SessionReport, type SessionSummary } from '../shared/model'
import { api, date, number, percent } from './api'
import { SessionRows } from './admin'
import { Analytics, BarChart } from './academy'
import { useResource, useWorkspace } from './state'
import { Alert, Avatar, Badge, Empty, Header, Modal } from './ui'

export function Reports({ live = false }: { live?: boolean }) {
  const [search, setSearch] = useSearchParams()
  const { data } = useWorkspace()
  const reports = useResource<SessionSummary[]>('/reports')
  const query = search.get('q') ?? ''
  const group = search.get('group') ?? ''
  const quiz = search.get('quiz') ?? ''
  const [tab, setTab] = useState<'history' | 'analytics'>('history')
  const set = (key: string, value: string) =>
    setSearch((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    })
  const filtered =
    reports.data?.filter(
      (r) =>
        (!group || r.group_id === group) &&
        (!quiz || r.quiz_id === quiz) &&
        `${r.title} ${r.course} ${r.group_name}`.toLowerCase().includes(query.toLowerCase()),
    ) ?? []
  const active = filtered.filter((r) => !r.completed && r.phase !== 'CANCELLED')
  const completed = filtered.filter((r) => r.completed)
  return (
    <>
      <Header
        title={live ? 'Live Sessions' : 'Reports & Analytics'}
        description={
          live
            ? 'Open your active classroom rooms and host new quizzes.'
            : 'Review completed games, participation, and question performance.'
        }
        actions={
          live ? (
            <Link className="button primary" to="/quizzes?status=published">
              <Radio size={17} /> Host a live quiz
            </Link>
          ) : undefined
        }
      />
      {!live && (
        <div className="filter-bar">
          <input
            aria-label="Search sessions"
            placeholder="Search session titles…"
            value={query}
            onChange={(e) => set('q', e.target.value)}
          />
          <select aria-label="Filter group" value={group} onChange={(e) => set('group', e.target.value)}>
            <option value="">All groups</option>
            {data.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.course} · {g.name}
              </option>
            ))}
          </select>
          <select aria-label="Filter quiz" value={quiz} onChange={(e) => set('quiz', e.target.value)}>
            <option value="">All quizzes</option>
            {data.quizzes.map((q) => (
              <option key={q.id} value={q.id}>
                {q.title}
              </option>
            ))}
          </select>
        </div>
      )}
      <Alert>{reports.error}</Alert>
      {!reports.data && !reports.error && <p role="status">Loading sessions…</p>}
      {reports.data && live && (
        <section className="panel">
          <div className="section-head">
            <h2>Active rooms</h2>
            <Badge tone={active.length ? 'live' : 'neutral'}>{active.length} live</Badge>
          </div>
          {active.length ? (
            <SessionRows rows={active} />
          ) : (
            <Empty
              title="No active rooms"
              description="Choose a published quiz to start a private room."
            />
          )}
        </section>
      )}
      {reports.data && (
        <section className={live ? 'section' : ''}>
          {!live && (
            <div className="tabs" aria-label="Report view">
              <button className={tab === 'history' ? 'selected' : ''} onClick={() => setTab('history')}>
                Session history
              </button>
              <button
                className={tab === 'analytics' ? 'selected' : ''}
                onClick={() => setTab('analytics')}
              >
                Analytics
              </button>
            </div>
          )}
          {tab === 'history' ? (
            <div className="panel">
              <div className="section-head">
                <h2>{live ? 'Recently completed' : 'Completed sessions'}</h2>
              </div>
              {completed.length ? (
                <SessionRows rows={live ? completed.slice(0, 8) : completed} />
              ) : (
                <Empty title="No completed sessions match" />
              )}
            </div>
          ) : (
            <Analytics sessions={completed} />
          )}
        </section>
      )}
    </>
  )
}
export function ReportPage() {
  const { id } = useParams()
  const { refresh } = useWorkspace()
  const result = useResource<SessionReport>(`/reports/${id}`)
  const [eligibility, setEligibility] = useState(false)
  const [error, setError] = useState('')
  if (!result.data)
    return result.error ? (
      <Empty title="Report unavailable" description={result.error} />
    ) : (
      <p role="status">Loading session report…</p>
    )
  const { session, rankings, questions, answers } = result.data
  const lowest = rankings.at(-1)?.score ?? 0
  const highest = rankings[0]?.score ?? 0
  const difficult = [...questions]
    .filter((q) => !q.skipped)
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 5)
  const incorrect = questions
    .flatMap((q) =>
      q.skipped ? [] : q.options.filter((o) => !o.correct).map((o) => ({ ...o, question: q.text })),
    )
    .filter((o) => o.count)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
  return (
    <>
      <Header
        title={session.title}
        description={`${session.course} · ${session.group_name} · ${date(session.completed!)}`}
        breadcrumb={
          <>
            <Link to="/reports">Reports & Analytics</Link>
            <ChevronRight size={14} /> Session report
          </>
        }
        actions={
          <>
            <Link className="button secondary" to={`/host/${session.id}`}>
              <Trophy size={17} /> View podium
            </Link>
            <a className="button primary" href={`/api/reports/${session.id}.csv`}>
              <Download size={17} /> Export CSV
            </a>
          </>
        }
      />
      <section className="panel">
        <div className="stat-line">
          {[
            ['Participants', session.players],
            ['Average score', number(session.average)],
            ['Average accuracy', percent(session.accuracy)],
            ['Highest score', number(highest)],
            ['Lowest score', number(lowest)],
          ].map(([label, value]) => (
            <div key={label}>
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="report-eligibility">
          <Badge tone={session.invalidated ? 'amber' : session.ranked ? 'live' : 'neutral'}>
            {session.invalidated
              ? 'Excluded from group rankings'
              : session.ranked
                ? 'Ranked session'
                : 'Practice session'}
          </Badge>
          {session.ranked === 1 && (
            <button className="text-button" onClick={() => setEligibility(true)}>
              {session.invalidated ? 'Restore eligibility' : 'Exclude from group rankings'}
            </button>
          )}
        </div>
      </section>
      <section className="section panel">
        <h2>Session rankings</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Student</th>
                <th>Score</th>
                <th>Correct</th>
                <th>Answered</th>
                <th>Correct response time</th>
              </tr>
            </thead>
            <tbody>
              {rankings.map((r) => (
                <tr key={r.id}>
                  <td>#{r.rank}</td>
                  <td>
                    <span className="table-person">
                      <Avatar value={r.avatar} size={38} />
                      {r.student ? <Link to={`/students/${r.student}`}>{r.name}</Link> : r.name}
                    </span>
                  </td>
                  <td>{number(r.score)}</td>
                  <td>{r.correct}</td>
                  <td>{r.answered}</td>
                  <td>{(r.correctTime / 1000).toFixed(2)}s</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="section analytics-grid">
        <BarChart
          title="Most difficult questions"
          rows={difficult.map((q) => ({
            name: q.text,
            value: q.accuracy * 100,
            detail: percent(q.accuracy),
          }))}
          max={100}
        />
        <BarChart
          title="Common incorrect choices"
          rows={incorrect.map((o) => ({
            name: `${o.text} · ${o.question}`,
            value: o.count,
            detail: `${o.count} votes`,
          }))}
        />
      </section>
      <section className="section panel">
        <h2>Question performance</h2>
        <div className="report-questions">
          {questions.map((q) => (
            <details key={q.index}>
              <summary>
                {q.index + 1}. {q.text}
                <Badge tone={q.skipped ? 'neutral' : 'purple'}>
                  {q.skipped ? 'Skipped' : percent(q.accuracy)}
                </Badge>
              </summary>
              <ul>
                {q.options.map((o) => (
                  <li key={o.id}>
                    {o.text} {o.correct && <Badge tone="live">Correct</Badge>}
                    <strong>{o.count} votes</strong>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>
      <section className="section panel">
        <h2>Student answers</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Question</th>
                <th>Selected</th>
                <th>Result</th>
                <th>Response time</th>
                <th>Points</th>
              </tr>
            </thead>
            <tbody>
              {answers.map((a, i) => (
                <tr key={i}>
                  <td>{a.name}</td>
                  <td>{a.question}</td>
                  <td>{a.selected.join(', ')}</td>
                  <td>{a.skipped ? 'Skipped' : a.correct ? 'Correct' : 'Incorrect'}</td>
                  <td>{(a.elapsed / 1000).toFixed(2)}s</td>
                  <td>{a.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {eligibility && (
        <Modal
          title={session.invalidated ? 'Restore ranked eligibility' : 'Exclude ranked session'}
          close={() => {
            setEligibility(false)
            setError('')
          }}
        >
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const reason = new FormData(e.currentTarget).get('reason')
              try {
                await api(`/reports/${session.id}/eligibility`, 'PATCH', {
                  invalidated: !session.invalidated,
                  reason,
                })
                result.refresh()
                refresh()
                setEligibility(false)
              } catch (error) {
                setError((error as Error).message)
              }
            }}
          >
            <p>The change updates cumulative standings and records its reason in the audit log.</p>
            <label>
              Reason
              <textarea name="reason" rows={3} required maxLength={500} />
            </label>
            <Alert>{error}</Alert>
            <button className="button primary">Confirm change</button>
          </form>
        </Modal>
      )}
    </>
  )
}
