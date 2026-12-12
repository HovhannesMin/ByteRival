import { CoachPanel } from './learning-coach-panel'
import { AuroraHero } from './aurora-experience'
import { useState } from 'react'
import { Download, GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { date, percent, saveFile } from './api'
import { useResource } from './state'
import { Alert, Empty } from './ui'
import { useLearningFlags } from './learning-context'
import { useTranslation } from './i18n'
import type { groupLearning, learnerAnalytics } from '../server/learning-analytics'
import './learning-workspace.css'

type Learner = Awaited<ReturnType<typeof learnerAnalytics>> & {coach:boolean;externalCoach?:boolean}
type Group = Awaited<ReturnType<typeof groupLearning>>
type Topics = Learner['classroom']['topics']

function useDates() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const params = new URLSearchParams()
  if (from) params.set('from', String(Date.parse(from + 'T00:00:00+04:00')))
  if (to) params.set('to', String(Date.parse(to + 'T00:00:00+04:00') + 86_400_000))
  return { from, setFrom, to, setTo, query: params }
}
function Dates({ value }: { value: ReturnType<typeof useDates> }) {
  const { t } = useTranslation()
  return <div className="learning-filters">
    <label>{t('From')}<input type="date" value={value.from} max={value.to || undefined} onChange={event => value.setFrom(event.target.value)} /></label>
    <label>{t('To')}<input type="date" value={value.to} min={value.from || undefined} onChange={event => value.setTo(event.target.value)} /></label>
  </div>
}
function TopicRows({ rows }: { rows: Topics }) {
  const { t } = useTranslation()
  if (!rows.length) return <p>{t('No topic evidence in this period.')}</p>
  return <ul className="learning-bars">{rows.map(row => <li key={JSON.stringify([row.topic,row.subtopic,row.difficulty])}>
    <span>{row.topic || t('Unspecified')}{row.subtopic && ' · ' + row.subtopic}{row.difficulty && ' · ' + t(row.difficulty)}</span>
    <progress max={Math.max(1,row.attempts)} value={row.correct} aria-label={row.topic || t('Unspecified')} />
    <span>{row.correct}/{row.attempts} {row.attempts < 3 && t('Insufficient data')}</span>
  </li>)}</ul>
}
function DifficultyRows({rows}:{rows:Topics}) {
  const {t}=useTranslation()
  const values=new Map<string,{attempts:number;correct:number}>()
  for(const row of rows){
    const difficulty=row.difficulty||'Unspecified'
    const metric=values.get(difficulty)??{attempts:0,correct:0}
    metric.attempts+=Number(row.attempts);metric.correct+=Number(row.correct)
    values.set(difficulty,metric)
  }
  return values.size>0 && <><h3>{t('Difficulty performance')}</h3><ul className="learning-bars">
    {[...values].map(([difficulty,row])=><li key={difficulty}><span>{t(difficulty)}</span>
      <progress max={Math.max(1,row.attempts)} value={row.correct} aria-label={t(difficulty)}/><span>{row.correct}/{row.attempts}</span></li>)}
  </ul></>
}
function ScoreSummary({ data }: { data: {participations:number; correct:number;questions:number; averageMs:number|null} }) {
  const { t } = useTranslation()
  return <dl className="learning-stats">
    <div><dt>{t('Completed quizzes')}</dt><dd>{data.participations}</dd></div>
    <div><dt>{t('Correct answers')}</dt><dd>{data.correct}</dd></div>
    <div><dt>{t('Accuracy')}</dt><dd>{data.questions ? percent(data.correct/data.questions) : '—'}</dd></div>
    <div><dt>{t('Average response time')}</dt><dd>{data.averageMs === null ? '—' : (data.averageMs/1000).toFixed(2) + ' s'}</dd></div>
  </dl>
}

export function StudentAnalytics() {
  const { t } = useTranslation()
  const flags = useLearningFlags()
  return flags.analytics ? <StudentAnalyticsBody /> : <Empty title={t('This module is unavailable.')} />
}
function StudentAnalyticsBody() {
  const { t } = useTranslation()
  const dates = useDates()
  const {data,error} = useResource<Learner>('/learning/me?' + dates.query)
  return <div className="learning-space aurora2-workspace">
    <AuroraHero scene="analytics" title={t('Learning Analytics')} description={t('Compare classroom results and independent practice over time.')} />
    <Dates value={dates} />
    <Alert>{error && t(error)}</Alert>
    {data && <>
      <div className="learning-columns">
        {(['classroom','practice'] as const).map(source => <section className="panel learning-panel" key={source}>
          <h2>{t(source === 'classroom' ? 'Official classroom results' : 'Independent practice')}</h2>
          <ScoreSummary data={data[source]} />
          <KnowledgeMap rows={data[source].topics} /><ActivityChart rows={data[source].history}/><DifficultyRows rows={data[source].topics}/>
          <h3>{t('Recent results')}</h3>
          <ul className="learning-bars">{data[source].history.map(row => <li key={row.id}>
            <span>{row.title} · {date(row.date)}</span><progress max={Math.max(1,row.questions)} value={row.correct} aria-label={row.title} />
            <span>{row.correct}/{row.questions}</span>
          </li>)}</ul>
        </section>)}
      </div>
      <div className="learning-columns">
        <section className="panel learning-panel"><h2>{t('Recent practice mistakes')}</h2>
          {data.recentMistakes.length?<ul>{data.recentMistakes.map(row=><li key={row.id}>{row.prompt} · {date(row.date)}</li>)}</ul>:<p>{t('No recent practice mistakes are available.')}</p>}
        </section>
        <section className="panel learning-panel"><h2>{t('Frequently missed practice questions')}</h2>
          {data.frequentMistakes.length?<ul>{data.frequentMistakes.map(row=><li key={row.id}>{row.prompt} · {row.attempts}</li>)}</ul>:<p>{t('No recent practice mistakes are available.')}</p>}
        </section>
      </div>
      {data.coach && data.practice.topics.some(row=>row.attempts>=3&&row.topic) && <CoachPanel key={dates.query.toString()}
        path="/learning/me/coach" external={data.externalCoach} payload={{range:Object.fromEntries(dates.query)}} title="AI study guidance"
        description="This sends only your selected period’s practice topic totals to local AI."/>}
      <section className="panel learning-panel"><h2>{t('Recommended practice')}</h2>
        {data.recommendations.length ? <ul>{data.recommendations.map(row => <li key={row.topic}>
          {row.topic} · {percent(row.accuracy)} ({row.attempts}) <Link to="/student/library">{t('Browse practice quizzes')}</Link>
        </li>)}</ul> : <p>{t('Recommendations appear after enough graded attempts.')}</p>}
      </section>
    </>}
  </div>
}

export function LecturerLearningAnalytics() {
  const { t } = useTranslation()
  return useLearningFlags().analytics ? <LecturerBody /> : <Empty title={t('This module is unavailable.')} />
}
function LecturerBody() {
  const { t } = useTranslation()
  const groups = useResource<{id:string;name:string}[]>('/groups')
  const [selected, select] = useState('')
  const dates = useDates()
  const group = selected || groups.data?.[0]?.id || ''
  return <div className="learning-space aurora2-workspace">
    <AuroraHero scene="analytics" title={t('Learning Analytics')} description={t('View official classroom activity within your groups.')} />
    <div className="learning-filters"><label>{t('Group')}<select value={group} onChange={event => select(event.target.value)}>
      {(groups.data ?? []).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select></label><Dates value={dates} /></div>
    <Alert>{groups.error}</Alert>
    {group && <GroupAnalytics key={group} group={group} query={dates.query.toString()} />}
  </div>
}
function GroupAnalytics({ group, query }: { group:string;query:string }) {
  const { t } = useTranslation()
  const {data,error} = useResource<Group>('/learning/groups/' + encodeURIComponent(group) + '?' + query)
  function download(value: Group) {
    const text = (s: string | number) => {
      const raw = String(s)
      return '"' + (/^\s*[=+\-@]/.test(raw) ? "'" + raw : raw).replaceAll('"','""') + '"'
    }
    const rows = [['Student','Participations','Correct','Scored questions','Points'],
      ...value.students.map(row => [row.name,row.participations,row.correct,row.questions,row.points])]
    saveFile('byterival-group-learning.csv','\ufeff' + rows.map(row => row.map(text).join(',')).join('\r\n'))
  }
  if (!data) return <Alert>{error && t(error)}</Alert>
  return <><section className="panel learning-panel"><h2>{data.group.name}</h2><ScoreSummary data={data} /></section>
    <div className="learning-columns">
      <section className="panel learning-panel"><KnowledgeMap rows={data.topics} /><DifficultyRows rows={data.topics}/></section>
      <section className="panel learning-panel"><h2>{t('Classroom trends')}</h2><ActivityChart rows={data.trend}/>
        <ul className="learning-bars">{data.trend.map(row => <li key={row.id}><span>{row.title} · {date(row.date)}</span>
          <progress max={Math.max(1,row.questions)} value={row.correct} aria-label={row.title} /><span>{row.correct}/{row.questions}</span></li>)}</ul>
        <h3>{t('Performance distribution')}</h3>
        <ul className="learning-bars">{data.distribution.map((n,i) => <li key={i}><span>{i*20}–{i*20+20}%</span>
          <progress max={Math.max(1,data.students.length)} value={n} aria-label={i*20 + '%'} /><span>{n}</span></li>)}</ul>
      </section>
    </div>
    <section className="panel learning-panel"><h2>{t('Questions to revisit')}</h2>
      {data.missedQuestions.length?<ul>{data.missedQuestions.map(row=><li key={row.id}>
        {row.prompt} · {row.missed}/{row.attempts} {t('Incorrect')}
      </li>)}</ul>:<p>{t('No scored question totals in this period.')}</p>}
    </section>
    <section className="panel learning-panel"><header className="learning-filters"><GraduationCap />
      <h2>{t('Individual results')}</h2><button className="button secondary" onClick={() => download(data)}><Download size={16}/>{t('Export CSV')}</button></header>
      <div className="learning-table"><table><thead><tr><th>{t('Student')}</th><th>{t('Completed quizzes')}</th><th>{t('Accuracy')}</th><th>{t('Points')}</th></tr></thead>
        <tbody>{data.students.map(row => <tr key={row.student}><td>{row.name}</td><td>{row.participations}</td>
          <td>{row.questions ? percent(row.correct/row.questions) : '—'}</td><td>{row.points}</td></tr>)}</tbody></table></div>
    </section>
  </>
}

function KnowledgeMap({rows}:{rows:Topics}){
  const {t}=useTranslation()
  const [selected,setSelected]=useState<string>()
  const topics=[...new Set(rows.map(row=>row.topic))]
  const current=selected!==undefined&&topics.includes(selected)?selected:topics[0]
  return <div className="learning-space">
    <h3>{t('Knowledge Map')}</h3>
    {topics.length>0&&<div className="aurora2-map" aria-label={t('Topic mastery')}>
      {topics.map(topic=><button type="button" className="button secondary" key={topic} aria-pressed={topic===current}
        onClick={()=>setSelected(topic)}>{topic||t('Unspecified')}</button>)}
    </div>}
    <TopicRows rows={rows.filter(row=>row.topic===current)}/>
  </div>
}
function ActivityChart({rows}:{rows:{id:string;title:string;date:number;correct:number;questions:number}[]}){
  const {t}=useTranslation()
  const [selected,setSelected]=useState<string>()
  const points=rows.filter(row=>row.questions>0).slice(0,12).reverse()
  const active=points.find(row=>row.id===selected)??points.at(-1)
  if(!active)return null
  return <figure className="aurora2-trend">
    <figcaption>{t('Accuracy trend')} · {active.title} · {date(active.date)} · {percent(active.correct/active.questions)}</figcaption>
    <div className="aurora2-bars">{points.map(row=><button type="button" key={row.id} aria-pressed={row.id===active.id}
      aria-label={row.title+' · '+date(row.date)+' · '+percent(row.correct/row.questions)} onClick={()=>setSelected(row.id)}>
      <progress max={row.questions} value={row.correct} aria-hidden="true"/>
    </button>)}</div>
  </figure>
}
