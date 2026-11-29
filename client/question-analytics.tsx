import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { QuestionAnalytics } from '../server/question-analytics'
import { difficulties, shapes, types, type Quiz } from '../shared/model'
import { date, number, percent } from './api'
import { InteractionSolution } from './interactive'
import { useTranslation } from './i18n'
import { questionTitles } from './question-bank'
import { useResource, useWorkspace } from './state'
import { Alert, Badge, Empty, Header, QuizMedia } from './ui'

const rate = (part: number, total: number) => total ? percent(part / total) : '—'
const time = (ms: number | null) => ms === null ? '—' : (ms / 1000).toFixed(2) + ' s'

export function QuestionAnalyticsPage() {
  const { t } = useTranslation()
  const { data } = useWorkspace()
  const [filters, setFilters] = useState('')
  const [topic, setTopic] = useState('')
  const [page, setPage] = useState(1)
  const questions = useResource<QuestionAnalytics>('/question-analytics?' + filters)
  const quizzes = useResource<Quiz[]>('/quizzes')
  const content = questions.data
  const visible = (content?.rows ?? []).filter((row) => !topic || row.topic.toLowerCase() === topic.toLowerCase())
  const min = content?.minSample ?? 15
  const topics = content?.topics ?? []
  const withData = topics.filter((row) => row.eligible >= min).sort((a, b) => a.correct / a.eligible - b.correct / b.eligible)
  const difficult = (content?.rows ?? []).filter((q) => q.kind !== 'poll' && !q.skipped && q.eligible >= min)
    .sort((a, b) => a.correct / a.eligible - b.correct / b.eligible).slice(0, 5)
  const totals = content?.total
  const metrics = totals ? [
    ['Completed ranked sessions', number(totals.ranked)], ['Unique roster students', number(totals.uniqueRoster)],
    ['Quiz participations', number(totals.participations)], ['Scored rounds', number(totals.scoredQuestions)],
    ['Correct of eligible', rate(totals.correct, totals.eligible)], ['Correct of submissions', rate(totals.correct, totals.submitted)],
    ['Correct answers', number(totals.correct)], ['Incorrect answers', number(totals.incorrect)], ['Unanswered', number(totals.unanswered)],
    ['Mean response time', time(totals.averageMs)], ['Median response time', time(totals.medianMs)],
  ] : []
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const params = new URLSearchParams()
    for (const [key, raw] of form) {
      if (!raw) continue
      let value = String(raw)
      if (key === 'from' || key === 'to') value = String(new Date(value + (key === 'from' ? 'T00:00:00' : 'T23:59:59.999')).getTime())
      params.set(key, value)
    }
    setTopic('')
    setPage(1)
    setFilters(params.toString())
  }
  return <>
    <Header title={t('Question Analytics')} description={t('Review historical accuracy, response time and topic performance.')} />
    <form className="panel qa-filters" onSubmit={apply} onReset={() => { setFilters(''); setTopic(''); setPage(1) }}>
      <label>{t('Course')}<select name="course"><option value="">{t('All')}</option>
        {data.courses.map((c) => <option value={c.id} key={c.id}>{c.title}</option>)}</select></label>
      <label>{t('Group')}<select name="group"><option value="">{t('All')}</option>
        {data.groups.map((g) => <option value={g.id} key={g.id}>{g.name}</option>)}</select></label>
      <label>{t('Quiz')}<select name="quiz"><option value="">{t('All')}</option>
        {quizzes.data?.map((q) => <option value={q.id} key={q.id}>{q.title}</option>)}</select></label>
      <label>{t('Session ID')}<input name="session" list="analytics-sessions" maxLength={70} />
        <datalist id="analytics-sessions">{content?.sessions.map((s) => <option value={s.id} key={s.id}>{s.title} · {date(s.completed)}</option>)}</datalist>
      </label>
      <label>{t('From')}<input name="from" type="date" /></label>
      <label>{t('To')}<input name="to" type="date" /></label>
      <label>{t('Question type')}<select name="kind"><option value="">{t('All')}</option>
        {types.map((kind) => <option key={kind} value={kind}>{t(questionTitles[kind])}</option>)}</select></label>
      <label>{t('Topic')}<input name="topic" maxLength={100} /></label>
      <label>{t('Difficulty')}<select name="difficulty"><option value="">{t('All')}</option>
        {difficulties.map((level) => <option key={level} value={level}>{t(level)}</option>)}</select></label>
      <div className="header-actions"><button className="button primary">{t('Apply filters')}</button>
        <button className="button secondary" type="reset">{t('Reset filters')}</button></div>
    </form>
    <Alert>{questions.error}</Alert>
    {!content && !questions.error && <p role="status">{t('Loading question analytics…')}</p>}
    {content?.truncated && <p className="panel">{t('Showing the latest 60 matching sessions. Narrow the date range to review older sessions.')}</p>}
    {content && !content.rows.length && <Empty title={t('No completed questions in this range')} />}
    {content && content.rows.length > 0 && <>
      <div className="metric-grid qa-metrics">{metrics.map(([label, value]) => <div className="metric panel" key={label}><div><strong>{value}</strong><span>{t(label)}</span></div></div>)}</div>
      <p className="muted">{t('Eligible counts one place per participant per played round. Submitted accuracy uses accepted answers only. Polls and skipped rounds are excluded from scored metrics.')}</p>
      <div className="qa-charts">
        <section className="panel">
          <h2>{t('Topic performance')}</h2>
          {topics.length ? <ol className="qa-bars">
            {topics.map((row) => <li key={row.topic}>
              <button className="text-button" onClick={() => { setTopic(topic === row.topic ? '' : row.topic); setPage(1) }}>{t(row.topic)}</button>
              <meter min={0} max={Math.max(1, row.eligible)} value={row.correct} aria-label={t(row.topic)} />
              <strong>{rate(row.correct, row.eligible)} · {row.correct}/{row.eligible}</strong>
            </li>)}
          </ol> : <p>{t('No scored topics in this range.')}</p>}
        </section>
        <section className="panel">
          <h2>{t('Teaching insights')}</h2>
          {withData.length ? <>
            <p>{t('Lowest topic accuracy: {0} ({1}).', t(withData[0].topic), rate(withData[0].correct, withData[0].eligible))}</p>
            {withData.length > 1 && <p>{t('Highest topic accuracy: {0} ({1}).', t(withData.at(-1)!.topic), rate(withData.at(-1)!.correct, withData.at(-1)!.eligible))}</p>}
            <ul>{difficult.map((q) => <li key={q.session + ':' + q.index}>{q.prompt} · {rate(q.correct, q.eligible)}</li>)}</ul>
          </> : <p>{t('At least {0} eligible responses are needed for a topic insight.', min)}</p>}
        </section>
      </div>
      {content.trend.length > 1 && <section className="panel section">
        <h2>{t('Accuracy over time')}</h2>
        <svg className="qa-trend" viewBox="0 0 600 105" role="img" aria-label={t('Accuracy from 0 to 100 percent by session')}>
          {[8, 52, 96].map((y) => <line key={y} x1="8" y1={y} x2="592" y2={y} />)}
          <polyline points={content.trend.map((row, i) => (8 + 584 * i / (content.trend.length - 1)) + ',' + (96 - 88 * row.correct / row.eligible)).join(' ')} />
        </svg>
        <details><summary>{t('Session values')}</summary><ol>{content.trend.map((row) => <li key={row.id}>
          {date(row.date)} · <Link to={'/reports/' + row.id}>{row.title}</Link> · {rate(row.correct, row.eligible)}</li>)}</ol></details>
      </section>}
      <section className="panel section">
        <h2>{t('Per-question results')}</h2>
        {topic && <button className="button secondary" onClick={() => { setTopic(''); setPage(1) }}>{t('Clear topic filter')} · {t(topic)}</button>}
        <div className="report-questions">
          {visible.slice((page - 1) * 20, page * 20).map((q) => <QuestionAnalyticsRow key={q.session + ':' + q.index} row={q} />)}
        </div>
        {visible.length > 20 && <div className="header-actions qa-pagination">
          <button className="button secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('Previous')}</button>
          <span>{t('Page {0}', page)}</span>
          <button className="button secondary" disabled={page * 20 >= visible.length} onClick={() => setPage(page + 1)}>{t('Next')}</button>
        </div>}
      </section>
    </>}
  </>
}

function QuestionAnalyticsRow({ row }: { row: QuestionAnalytics['rows'][number] }) {
  const { t } = useTranslation()
  const poll = row.kind === 'poll'
  const maxVotes = Math.max(0, ...row.options.map((option) => option.count))
  return <details>
    <summary>{row.prompt} <Badge>{row.skipped ? t('Skipped') : poll ? t('Fun Poll') : rate(row.correct, row.eligible)}</Badge></summary>
    <p>{row.course} · {row.group} · <Link to={'/reports/' + row.session}>{row.title}</Link> · {date(row.date)}</p>
    <p>{t(questionTitles[row.kind])} · {t(row.topic)} · {t(row.difficulty)} · {t('Version')} <code>{row.version.slice(0, 8)}</code>
      {row.source && <> · {t('Bank revision')} {row.source.revision}</>}</p>
    {row.skipped ? <p>{t('This round was skipped and is excluded from scoring statistics.')}</p> : <>
      <div className="qa-stats">
        <span>{t('Eligible')} <strong>{row.eligible}</strong></span>
        <span>{t(poll ? 'Total votes' : 'Submitted')} <strong>{row.submitted}</strong></span>
        {!poll && <>
          <span>{t('Correct')} <strong>{row.correct}</strong></span>
          <span>{t('Incorrect')} <strong>{row.incorrect}</strong></span>
          <span>{t('Unanswered')} <strong>{row.unanswered} · {rate(row.unanswered, row.eligible)}</strong></span>
          <span>{t('Correct of submissions')} <strong>{rate(row.correct, row.submitted)}</strong></span>
          <span>{t('Correct of eligible')} <strong>{rate(row.correct, row.eligible)}</strong></span>
          <span>{t('Mean response time')} <strong>{time(row.averageMs)}</strong></span>
          <span>{t('Median response time')} <strong>{time(row.medianMs)}</strong></span>
        </>}
      </div>
      {row.options.length > 0 && <ol className="qa-distributions">
        {row.options.map((option, i) => <li className={`answer-card answer-${i}`} key={option.id}>
          <span aria-hidden="true">{shapes[i]}</span>
          <span>{option.text || t('Option {0}', i + 1)}
            {option.image && <QuizMedia src={option.image} alt={option.alt ?? option.text} />}</span>
          <meter min={0} max={Math.max(1, row.submitted)} value={option.count} aria-label={option.text || t('Option {0}', i + 1)} />
          <strong>{option.count} · {rate(option.count, row.submitted)}</strong>
          {option.correct && <Badge tone="live">{t('Correct')}</Badge>}
          {poll && maxVotes > 0 && option.count === maxVotes && <Badge>{t('Most popular')}</Badge>}
        </li>)}
      </ol>}
      {row.solution && <InteractionSolution value={row.solution} />}
      {row.perPair.length > 0 && <><h3>{t('Pair accuracy')}</h3><ol className="qa-bars">
        {row.perPair.map((pair, i) => <li key={i}><span>{pair.label}</span>
          <meter min={0} max={Math.max(1, row.submitted)} value={pair.correct} aria-label={pair.label} />
          <strong>{rate(pair.correct, row.submitted)}</strong></li>)}
      </ol><p>{t('Mean correct pairs')} · {row.submitted ? (row.perPair.reduce((sum, pair) => sum + pair.correct, 0) / row.submitted).toFixed(2) : '—'}</p></>}
      {row.common.length > 0 && <><h3>{t('Common submissions')}</h3>
        <ul>{row.common.map((variant, i) => <li key={i}><code>{variant.answer.join(' → ')}</code> · {variant.count} · {t(variant.correct ? 'Correct' : 'Incorrect')}</li>)}</ul></>}
    </>}
  </details>
}
