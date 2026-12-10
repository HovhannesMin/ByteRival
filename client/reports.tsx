import { RankingModeBadge } from './ranking'
import { accuracyRatio } from '../shared/ranking'
import { InteractionSolution } from './interactive'
import { shapes } from '../shared/model'
import { LecturerAwards } from './awards'
import { QuestionCode, QuizMedia } from './ui'
import { ShareLeaderboard } from './leaderboard-share'
import { useTranslation } from './i18n'
import { useState } from 'react'
import { ChevronRight, Download, Radio, Trophy } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { type SessionReport, type SessionSummary, type Student } from '../shared/model'
import { api, date, number, percent } from './api'
import { SessionRows } from './admin'
import { Analytics, BarChart } from './academy'
import { useResource, useWorkspace } from './state'
import { Alert, Avatar, Badge, Empty, Header, Modal } from './ui'

export function Reports({ live = false }: { live?: boolean }) {
  const { t } = useTranslation()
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
        title={live ? t('Live Sessions') : t('Reports & Analytics')}
        description={
          live
            ? t('Open your active classroom rooms and host new quizzes.')
            : t('Review completed games, participation, and question performance.')
        }
        actions={
          live ? (
            <Link className="button primary" to="/quizzes?status=published">
              <Radio size={17} /> {t('Host a live quiz')}
            </Link>
          ) : undefined
        }
      />
      {!live && (
        <div className="filter-bar">
          <input
            aria-label={t('Search sessions')}
            placeholder={t('Search session titles…')}
            value={query}
            onChange={(e) => set('q', e.target.value)}
          />
          <select
            aria-label={t('Filter group')}
            value={group}
            onChange={(e) => set('group', e.target.value)}
          >
            <option value="">{t('All groups')}</option>
            {data.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.course} · {g.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('Filter quiz')}
            value={quiz}
            onChange={(e) => set('quiz', e.target.value)}
          >
            <option value="">{t('All quizzes')}</option>
            {data.quizzes.map((q) => (
              <option key={q.id} value={q.id}>
                {q.title}
              </option>
            ))}
          </select>
        </div>
      )}
      <Alert>{reports.error}</Alert>
      {!reports.data && !reports.error && <p role="status">{t('Loading sessions…')}</p>}
      {reports.data && live && (
        <section className="panel">
          <div className="section-head">
            <h2>{t('Active rooms')}</h2>
            <Badge tone={active.length ? 'live' : 'neutral'}>
              {active.length} {t('live')}
            </Badge>
          </div>
          {active.length ? (
            <SessionRows rows={active} />
          ) : (
            <Empty
              title={t('No active rooms')}
              description={t('Choose a published quiz to start a private room.')}
            />
          )}
        </section>
      )}
      {reports.data && (
        <section className={live ? 'section' : ''}>
          {!live && (
            <div className="tabs" aria-label={t('Report view')}>
              <button className={tab === 'history' ? 'selected' : ''} onClick={() => setTab('history')}>
                {t('Session history')}
              </button>
              <button
                className={tab === 'analytics' ? 'selected' : ''}
                onClick={() => setTab('analytics')}
              >
                {t('Analytics')}
              </button>
            </div>
          )}
          {tab === 'history' ? (
            <div className="panel">
              <div className="section-head">
                <h2>{live ? t('Recently completed') : t('Completed sessions')}</h2>
              </div>
              {completed.length ? (
                <SessionRows rows={live ? completed.slice(0, 8) : completed} />
              ) : (
                <Empty title={t('No completed sessions match')} />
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
  const { t } = useTranslation()
  const { id } = useParams()
  const { refresh } = useWorkspace()
  const navigate = useNavigate()
  const [rematch, setRematch] = useState(false)
  const [rematchBusy, setRematchBusy] = useState(false)
  const [rematchError, setRematchError] = useState('')
  const result = useResource<SessionReport>(`/reports/${id}`)
  const [eligibility, setEligibility] = useState(false)
  const [linking, setLinking] = useState<string | null>(null)
  const [error, setError] = useState('')
  if (!result.data)
    return result.error ? (
      <Empty title={t('Report unavailable')} description={result.error} />
    ) : (
      <p role="status">{t('Loading session report…')}</p>
    )
  const { session, rankings, questions, answers, retainedAnswers } = result.data
  const pollOnly = questions.length > 0 && questions.every((q) => q.poll)
  const linkingResult = rankings.find((row) => row.id === linking)
  const scores = rankings.map((row) => row.score)
  const lowest = scores.length ? Math.min(...scores) : 0
  const highest = scores.length ? Math.max(...scores) : 0
  const difficult = [...questions]
    .filter((q) => !q.skipped && !q.poll)
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 5)
  const incorrect = questions
    .flatMap((q) =>
      q.skipped || q.poll ? [] : q.options.filter((o) => !o.correct).map((o) => ({ ...o, question: q.text })),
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
            <Link to="/reports">{t('Reports & Analytics')}</Link>
            <ChevronRight size={14} /> {t('Session report')}
          </>
        }
        actions={
          <>
            <ShareLeaderboard group={session.group_id} name={session.group_name} course={session.course} />
            <Link className="button secondary" to={`/integrity/${session.id}`}>{t('Historical integrity report')}</Link>
            <Link className="button secondary" to={`/host/${session.id}`}>
              <Trophy size={17} /> {t(rankings.length ? 'View podium' : 'View completion')}
            </Link>
            <button className="button secondary" onClick={() => setRematch(true)}>{t('Rematch')}</button>
            <a className="button primary" href={`/api/reports/${session.id}.csv`}>
              <Download size={17} /> {t('Export CSV')}
            </a>
          </>
        }
      />
      {rematch && <Modal title={t('Rematch')} close={() => { setRematch(false); setRematchError('') }}>
        <form className="form-stack" onSubmit={async (event) => {
          event.preventDefault()
          setRematchBusy(true)
          setRematchError('')
          const rank = new FormData(event.currentTarget).get('rematchRank') === 'on'
          try {
            const room = await api<{ id: string }>('/games/' + session.id + '/rematch', 'POST', { ranked: rank })
            navigate('/host/' + room.id)
          } catch (error) { setRematchError((error as Error).message) }
          finally { setRematchBusy(false) }
        }}>
          <p>{t('Start a new session for this assignment using the current published quiz.')}</p>
          {!pollOnly && <label className="checkbox-label"><input type="checkbox" name="rematchRank" />{t('Enable official ranking for this rematch')}</label>}
          <Alert>{rematchError}</Alert>
          <button className="button primary" disabled={rematchBusy}>{t('Create room')}</button>
        </form>
      </Modal>}
      {!retainedAnswers && <p className="muted">{t('Individual answers are discarded when the session ends. Only linked scores are saved.')}</p>}
      {pollOnly ? (
        <section className="panel">
          <h2>{t('Poll session complete')}</h2>
          <p>{t('Participants')} · {session.players}</p>
        </section>
      ) : <>
      <LecturerAwards report={result.data} />
      {retainedAnswers && <details className="panel">
        <summary>{t('Private performance insights')}</summary>
        <ul>
          {(() => {
            const count = questions.filter((q) => !q.skipped && !q.poll).length
            if (!count || !rankings.length) return null
            const targets = [
              ['Most incorrect answers', [...rankings].sort((a, b) => (b.answered - b.correct) - (a.answered - a.correct))[0], (row: typeof rankings[number]) => row.answered - row.correct],
              ['Most unanswered questions', [...rankings].sort((a, b) => a.answered - b.answered)[0], (row: typeof rankings[number]) => count - row.answered],
              ['Lowest observed accuracy', [...rankings].sort((a, b) => a.correct - b.correct)[0], (row: typeof rankings[number]) => percent(row.correct / count)],
            ] as const
            const valid = answers.filter((a) => !a.skipped)
            const times = new Map<string, { total: number; count: number }>()
            for (const a of valid) {
              const row = times.get(a.name) ?? { total: 0, count: 0 }
              row.total += a.elapsed
              row.count++
              times.set(a.name, row)
            }
            const slow = [...times].filter(([,a]) => a.count >= 3).sort(([,a], [,b]) => b.total / b.count - a.total / a.count)[0]
            return <>
              {targets.map(([label, row, metric]) => <li key={label}>{t(label)}: {row.name} · {metric(row)}</li>)}
              {slow && <li>{t('Longest average observed response time')}: {slow[0]} · {(slow[1].total / slow[1].count / 1000).toFixed(1)}s</li>}
              {difficult.filter((q) => q.accuracy < .65).slice(0, 3).map((q) => <li key={q.index}>{t('Review question {0}', q.index + 1)}: {q.text} · {percent(q.accuracy)}</li>)}
            </>
          })()}
        </ul>
      </details>}
      <section className="panel">
        <div className="stat-line">
          {[
            [t('Participants'), session.players],
            [t('Average score'), number(session.average)],
            [t('Average accuracy'), percent(session.accuracy)],
            [t('Highest score'), number(highest)],
            [t('Lowest score'), number(lowest)],
          ].map(([label, value]) => (
            <div key={label}>
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="report-eligibility">
          {!pollOnly && <RankingModeBadge mode={session.rankingMode} />}
          <Badge tone={session.invalidated ? 'amber' : session.ranked ? 'live' : 'neutral'}>
            {session.invalidated
              ? t('Excluded from group rankings')
              : session.ranked
                ? t('Ranked session')
                : t('Practice session')}
          </Badge>
          {session.ranked === 1 && (
            <button className="text-button" onClick={() => setEligibility(true)}>
              {session.invalidated ? t('Restore eligibility') : t('Exclude from group rankings')}
            </button>
          )}
        </div>
      </section>
      <section className="section panel">
        <h2>{t('Session rankings')}</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('Rank')}</th>
                <th>{t('Player')}</th>
                <th>{t('Student profile')}</th>
                <th>{t('Score')}</th>
                <th>{t('Correct')}</th>
                <th>{t('Accuracy')}</th>
                <th>{t('Answered')}</th>
                <th>{t('Correct response time')}</th>
              </tr>
            </thead>
            <tbody>
              {rankings.map((r) => (
                <tr key={r.id}>
                  <td>#{r.rank}</td>
                  <td>
                    <span className="table-person">
                      <Avatar value={r.avatar} size={38} />
                      {r.name}
                    </span>
                  </td>
                  <td>
                    <div className="result-student">
                      {r.student && (
                        <Link to={`/students/${r.student}`}>
                          {r.linkedStudentName ?? t('Verified profile')}
                        </Link>
                      )}
                      {Boolean(r.guestWorkspace) && <span>{t('Guest practice')}</span>}
                      {retainedAnswers && !r.guestWorkspace && (!r.student || r.linkedStudentName !== null) && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => setLinking(r.id)}
                          aria-label={t(
                            r.student ? 'Change student for {0}' : 'Link {0} to a student',
                            r.name,
                          )}
                        >
                          {r.student ? t('Change link') : t('Link to student')}
                        </button>
                      )}
                    </div>
                  </td>
                  <td>{number(r.score)}</td>
                  <td>{r.correct}/{r.questions}</td>
                  <td>{r.questions ? percent(accuracyRatio(r.correct, r.questions)) : '—'}</td>
                  <td>{r.answered}</td>
                  <td>
                    {(r.correctTime / 1000).toFixed(2)}
                    {t('s')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {retainedAnswers && <section className="section analytics-grid">
        <BarChart
          title={t('Most difficult questions')}
          rows={difficult.map((q) => ({
            name: q.text,
            value: q.accuracy * 100,
            detail: percent(q.accuracy),
          }))}
          max={100}
        />
        <BarChart
          title={t('Common incorrect choices')}
          rows={incorrect.map((o) => ({
            name: `${o.text} · ${o.question}`,
            value: o.count,
            detail: t('{0} votes', o.count),
          }))}
        />
      </section>}
      </>}
      <section className="section panel">
        <h2>{t(retainedAnswers ? 'Question performance' : 'Quiz answers')}</h2>
        <div className="report-questions">
          {questions.map((q) => {
            const votes = q.options.reduce((total, option) => total + option.count, 0)
            return (
            <details key={q.index}>
              <summary>
                {q.index + 1}. {q.text}
                <Badge tone={q.skipped ? 'neutral' : 'purple'}>
                  {q.skipped ? t('Skipped') : q.poll ? t('Fun Poll') : retainedAnswers ? percent(q.accuracy) : t('Quiz question')}
                </Badge>
              </summary>
              {q.image && <QuizMedia src={q.image} alt={q.imageAlt || t('Question illustration')} caption={q.caption} />}
              {q.code && <QuestionCode code={q.code} language={q.language} />}
              {q.interaction && <InteractionSolution value={q.interaction} language={q.language} />}
              <ul>
                {q.options.map((o, index) => (
                  <li key={o.id} className={`answer-${index}`}>
                    <span className="report-option-symbol" aria-hidden="true">{shapes[index]}</span>
                    {o.text} {o.code && <QuestionCode code={o.code} language={q.language} inline />} {o.correct && <Badge tone="live">{t('Correct')}</Badge>}
                    {o.image && <QuizMedia src={o.image} alt={o.imageAlt || t('Answer illustration')} caption={o.caption} />}
                    {retainedAnswers && <strong>
                      {o.count} {t(o.count === 1 ? 'vote' : 'votes')}
                      {q.poll && <> · {percent(votes ? o.count / votes : 0)}</>}
                    </strong>}
                  </li>
                ))}
              </ul>
            </details>
            )
          })}
        </div>
      </section>
      {!pollOnly && retainedAnswers && <section className="section panel">
        <h2>{t('Student answers')}</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('Student')}</th>
                <th>{t('Question')}</th>
                <th>{t('Selected')}</th>
                <th>{t('Result')}</th>
                <th>{t('Response time')}</th>
                <th>{t('Points')}</th>
              </tr>
            </thead>
            <tbody>
              {answers.map((a, i) => (
                <tr key={i}>
                  <td>{a.name}</td>
                  <td>{a.question}</td>
                  <td>{a.selected.join(', ')}</td>
                  <td>{a.skipped ? t('Skipped') : a.correct ? t('Correct') : t('Incorrect')}</td>
                  <td>
                    {(a.elapsed / 1000).toFixed(2)}
                    {t('s')}
                  </td>
                  <td>{a.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>}
      {linkingResult && (
        <LinkStudentResult
          key={linkingResult.id}
          report={result.data}
          participant={linkingResult}
          close={() => setLinking(null)}
          saved={() => {
            setLinking(null)
            result.refresh()
            refresh()
          }}
        />
      )}
      {eligibility && (
        <Modal
          title={session.invalidated ? t('Restore ranked eligibility') : t('Exclude ranked session')}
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
            <p>
              {t('The change updates cumulative standings and records its reason in the audit log.')}
            </p>
            <label>
              {t('Reason')}
              <textarea name="reason" rows={3} required maxLength={500} />
            </label>
            <Alert>{error}</Alert>
            <button className="button primary">{t('Confirm change')}</button>
          </form>
        </Modal>
      )}
    </>
  )
}

function LinkStudentResult({
  report,
  participant,
  close,
  saved,
}: {
  report: SessionReport
  participant: SessionReport['rankings'][number]
  close: () => void
  saved: () => void
}) {
  const { t } = useTranslation()
  const roster = useResource<{ students: Student[] }>(`/groups/${report.session.group_id}`)
  const [selected, setSelected] = useState(participant.student ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const occupied = new Set(
    report.rankings.filter((row) => row.id !== participant.id).map((row) => row.student),
  )
  const available =
    roster.data?.students.filter(
      (student) => !student.archived && !student.membership_archived && !occupied.has(student.id),
    ) ?? []

  async function saveLink(studentId: string | null) {
    setBusy(true)
    setError('')
    try {
      await api(`/reports/${report.session.id}/participants/${participant.id}/student`, 'PUT', {
        studentId,
      })
      saved()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={t('Link {0} to a student', participant.name)} close={close}>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault()
          void saveLink(selected)
        }}
      >
        <p>{t('Choose the student who played under this nickname.')}</p>
        <label>
          {t('Student')}
          <select
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            required
            disabled={busy || !roster.data}
          >
            <option value="">{t('Select a student')}</option>
            {participant.student && !available.some((student) => student.id === participant.student) && (
              <option value={participant.student}>{participant.linkedStudentName}</option>
            )}
            {available.map((student) => {
              const fullName = `${student.first_name} ${student.last_name}`
              return (
                <option key={student.id} value={student.id}>
                  {student.display_name === fullName
                    ? fullName
                    : `${student.display_name} · ${fullName}`}
                </option>
              )
            })}
          </select>
        </label>
        {roster.data && !available.length && (
          <p className="subtle">{t('All active students already have results for this game.')}</p>
        )}
        <Alert>{error || roster.error}</Alert>
        <div className="header-actions">
          <button
            className="button primary"
            disabled={busy || !selected || selected === participant.student}
          >
            {t('Save link')}
          </button>
          {participant.student && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void saveLink(null)}
            >
              {t('Remove link')}
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}
