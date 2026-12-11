import { CoachPanel } from './learning-coach-panel'
import { AuroraHero } from './aurora-experience'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Code2, Search } from 'lucide-react'
import { api, date, percent } from './api'
import { useResource } from './state'
import { Alert, Empty } from './ui'
import { useTranslation } from './i18n'
import { useLearningFlags } from './learning-context'
import { judgeLanguages } from '../shared/learning-code'
import './learning-workspace.css'

type Language = typeof judgeLanguages[number]
type Item = { id:string;slug:string;title:string;difficulty:string;topics:string[] }
type Exercise = Item & { description:string;inputFormat:string;outputFormat:string;constraints:string;examples:{input:string;output:string}[];
  starter:Partial<Record<Language,string>>;timeMs:number;memoryKb:number }
type Submission = { id:string;language:Language;status:string;created:number;time_ms:number|null;memory_kb:number|null;diagnostic:string|null;
  mode:'run'|'submit';title:string }
type History = {records:Submission[]; stats:{language:string;difficulty:string;attempts:number;accepted:number}[];
  progress:{attempted:number;solved:number}}
type Assignment = {id:string;title:string;slug:string;deadline:number;name:string;completed:number}
const catalog = '/learning/code'
const root = '/student/code'
const CodeEditor=lazy(()=>import('./learning-code-editor'))

export function LearningCode() {
  const {t}=useTranslation()
  const {id}=useParams()
  if(!useLearningFlags().code)return <Empty title={t('This module is unavailable.')}/>
  return id?<ProblemPage key={id} slug={id}/>:<Library/>
}
function Library() {
  const {t}=useTranslation()
  const [value,setValue]=useState('')
  const [search,setSearch]=useState('')
  const [difficulty,setDifficulty]=useState('')
  const [topic,setTopic]=useState('')
  const [page,setPage]=useState(1)
  const params=new URLSearchParams({q:search,page:String(page)})
  if(difficulty)params.set('difficulty',difficulty)
  if(topic)params.set('topic',topic)
  const data=useResource<{judge:boolean;more:boolean;rows:Item[]}>(catalog+'/catalog?'+params)
  const history=useResource<History>(catalog+'/submissions')
  const assignments=useResource<Assignment[]>(catalog+'/assignments')
  const stats=history.data?.stats
  const attempts=stats?.reduce((sum,row)=>sum+Number(row.attempts),0)??0
  const accepted=stats?.reduce((sum,row)=>sum+Number(row.accepted),0)??0
  return <div className="learning-space aurora2-workspace aurora2-code-workspace">
    <AuroraHero scene="code" title="ByteRival Code" description={t('Practice C, C++ and Python with original programming problems.')}/>
    <Alert>{t(data.error || history.error || '')}</Alert>
    {data.data && !data.data.judge && <p className="learning-notice" role="status">{t('Isolated code execution is disabled. You can still read problems and write solutions.')}</p>}
    <form className="panel learning-panel" onSubmit={e=>{e.preventDefault();setPage(1);setSearch(value)}}>
      <div className="learning-filters">
        <label>{t('Search')}<input value={value} onChange={e=>setValue(e.target.value)} maxLength={80}/></label>
        <label>{t('Difficulty')}<select value={difficulty} onChange={e=>{setDifficulty(e.target.value);setPage(1)}}>
          {['','easy','medium','hard'].map(level=><option value={level} key={level}>{t(level||'All')}</option>)}
        </select></label>
        <label>{t('Topic')}<select value={topic} onChange={e=>{setTopic(e.target.value);setPage(1)}}>
          {['','Arithmetic','Input and Output','Conditions','Arrays','Loops'].map(name=><option value={name} key={name}>{t(name||'All')}</option>)}
        </select></label>
        <button className="button secondary"><Search size={16}/>{t('Search')}</button>
      </div>
    </form>
    <div className="aurora2-problem-list">
      {(data.data?.rows??[]).map(problem=><Link className="panel learning-panel learning-problem" key={problem.id} to={root+'/'+problem.slug}>
        <Code2 size={22}/><h2>{problem.title}</h2><p>{t(problem.difficulty)} · {problem.topics.join(' · ')}</p>
      </Link>)}
    </div>
    {data.data && !data.data.rows.length && <Empty title={t('No coding problems match your filters.')}/>}
    {(page>1||data.data?.more) && <div className="learning-filters">
      <button className="button secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>{t('Previous')}</button>
      <button className="button secondary" disabled={!data.data?.more} onClick={()=>setPage(page+1)}>{t('Next')}</button>
    </div>}
    {!!assignments.data?.length && <section className="panel learning-panel"><h2>{t('Coding assignments')}</h2>
      {assignments.data.map(item=><Link key={item.id} to={root+'/'+item.slug+'?assignment='+encodeURIComponent(item.id)}>{item.title} · {item.name} · {date(item.deadline)} · {t(item.completed?'Completed':'Open')}</Link>)}
    </section>}
    {history.data && <section className="panel learning-panel"><h2>{t('Coding progress')}</h2>
      <dl className="learning-stats"><div><dt>{t('Attempted problems')}</dt><dd>{history.data.progress.attempted}</dd></div>
        <div><dt>{t('Solved problems')}</dt><dd>{history.data.progress.solved}</dd></div>
        <div><dt>{t('Acceptance rate')}</dt><dd>{attempts ? percent(accepted/attempts) : '—'}</dd></div></dl>
      {!!stats?.length && <ul>{stats.map(row=><li key={row.language+row.difficulty}>{row.language} · {t(row.difficulty)} · {row.accepted}/{row.attempts}</li>)}</ul>}
      <HistoryRows rows={history.data.records}/>
    </section>}
  </div>
}
function HistoryRows({rows}:{rows:Submission[]}) {
  const {t}=useTranslation()
  return <ul className="learning-submissions">{rows.map(row=><li key={row.id}><strong>{t(row.status)}</strong> · {row.language} · {row.title}
    {row.time_ms !== null && ' · '+row.time_ms+' ms'}{row.memory_kb !== null && ' · '+row.memory_kb+' KiB'}
    {row.diagnostic && <pre className="learning-safe-json">{row.diagnostic}</pre>}</li>)}</ul>
}
function ProblemPage({slug}:{slug:string}) {
  const {t}=useTranslation()
  const data=useResource<Exercise>(catalog+'/problems/'+encodeURIComponent(slug))
  const setup=useResource<{judge:boolean;coach:boolean}>(catalog+'/catalog')
  const [query]=useSearchParams()
  const assignment=query.get('assignment')
  if(!data.data)return <Alert>{t(data.error||setup.error||'')}</Alert>
  return <div className="learning-space aurora2-workspace aurora2-code-workspace"><Link to={root}>{t('ByteRival Code')}</Link>
    <AuroraHero scene="code" title={data.data.title} description={t(data.data.difficulty)+' · '+data.data.topics.join(' · ')}/>
    <ExerciseBody key={data.data.id+':'+(assignment??'')} exercise={data.data} judge={setup.data?.judge===true} coach={setup.data?.coach===true} assignment={assignment}/>
  </div>
}
function ExerciseBody({exercise,judge,coach,assignment}:{exercise:Exercise;judge:boolean;coach:boolean;assignment:string|null}) {
  const {t}=useTranslation()
  const available=judgeLanguages.filter(name=>Boolean(exercise.starter[name]))
  const [language,setLanguage]=useState<Language>(available[0] ?? 'C')
  const [drafts,setDrafts]=useState<Partial<Record<Language,string>>>({})
  const [input,setInput]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [revision,setRevision]=useState(0)
  const [pending,setPending]=useState('')
  const history=useResource<History>(catalog+'/submissions?problem='+exercise.id,revision)
  const source=drafts[language]??exercise.starter[language]??''
  const submission=history.data?.records.find(row=>row.id===pending)
  const stillQueued=Boolean(pending && (!submission||['Queued','Running'].includes(submission.status)))
  useEffect(()=>{
    if(!stillQueued)return
    const timer=window.setInterval(()=>setRevision(n=>n+1),2400)
    const end=window.setTimeout(()=>setPending(''),155_000)
    return()=>{clearInterval(timer);clearTimeout(end)}
  },[stillQueued])
  function edit(value:string){setDrafts(previous=>({...previous,[language]:value}))}
  async function send(mode:'run'|'submit'){
    setBusy(true);setError('')
    try{
      const result=await api<{id:string}>(catalog+'/submissions','POST',{problem:exercise.id,language,mode,source,input,...(mode==='submit'&&assignment!==null?{assignment}:{})})
      setPending(result.id);setRevision(n=>n+1)
    }catch(error){setError((error as Error).message)}
    finally{setBusy(false)}
  }
  return <div className="learning-columns aurora2-editor-grid">
    <section className="panel learning-panel"><h2>{t('Problem description')}</h2><p>{exercise.description}</p>
      <h3>{t('Input')}</h3><p>{exercise.inputFormat}</p><h3>{t('Output')}</h3><p>{exercise.outputFormat}</p>
      <h3>{t('Constraints')}</h3><p>{exercise.constraints}</p>
      {exercise.examples.map((sample,i)=><div key={i}><h3>{t('Example')} {i+1}</h3>
        <pre className="learning-safe-json">{t('Input')+'\n'+sample.input+'\n'+t('Output')+'\n'+sample.output}</pre></div>)}
    </section>
    <section className="panel learning-panel">
      <label>{t('Programming language')}<select value={language} onChange={e=>setLanguage(e.target.value as Language)}>
        {available.map(name=><option key={name}>{name}</option>)}</select></label>
      <Suspense fallback={<div className="aurora2-editor" role="status">{t('Loading…')}</div>}>
        <CodeEditor source={source} language={language} onChange={edit}/>
      </Suspense>
      <label>{t('Custom input')}<textarea rows={3} maxLength={4096} value={input} onChange={e=>setInput(e.target.value)}/></label>
      {assignment!==null && <p className="learning-notice">{t('Your lecturer can review solutions submitted from this assignment. Runs stay private.')}</p>}
      <div className="aurora2-execution" role="status">
        <strong>{t('Execution status')}</strong><span>{t(judge?(submission?.status??(pending?'Queued':'Ready')):'Isolated code execution is disabled.')}</span>
      </div>
      <Alert>{t(error || history.error || '')}</Alert>
      <div className="learning-filters"><button className="button secondary" disabled={!judge||busy||stillQueued||!source.trim()} onClick={()=>void send('run')}>{t('Run Code')}</button>
        <button className="button primary" disabled={!judge||busy||stillQueued||!source.trim()} onClick={()=>void send('submit')}>{t(assignment===null?'Submit Solution':'Submit to assignment')}</button>
      </div>
      {coach&&assignment===null&&<CoachPanel path={catalog+'/problems/'+exercise.id+'/hint'}
        title="AI practice hint" description="Ask for a hint using the first 4,000 characters of your practice code."
        payload={{codeLanguage:language,source:source.slice(0,4000)}} code/>}
      <h3>{t('Submission history')}</h3><HistoryRows rows={history.data?.records??[]}/>
    </section>
  </div>
}
