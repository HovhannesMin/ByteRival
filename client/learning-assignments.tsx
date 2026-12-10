import { useState, type FormEvent } from 'react'
import { api,date } from './api'
import { useResource } from './state'
import { Alert,Empty,Header,QuestionCode } from './ui'
import { useLearningFlags } from './learning-context'
import { useTranslation } from './i18n'
import type { CodeLanguage } from '../shared/model'
import './learning-workspace.css'

const endpoint='/coding-assignments'
type Data={pool:{id:string;title:string}[];assignments:{id:string;deadline:number;group_name:string;title:string;enrolled:number;completed:number}[]}
export function LecturerCodingAssignments(){
  const {t}=useTranslation()
  return useLearningFlags().code?<Assignments/>:<Empty title={t('This module is unavailable.')}/>
}
function Assignments(){
  const {t}=useTranslation()
  const data=useResource<Data>(endpoint)
  const groups=useResource<{id:string;name:string}[]>('/groups')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [review,setReview]=useState('')
  async function assign(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    setBusy(true);setError('')
    try{
      await api(endpoint,'POST',{group:form.get('group'),problem:form.get('problem'),deadline:Date.parse(String(form.get('deadline'))+'T23:59:59+04:00')})
      data.refresh()
    }catch(error){setError((error as Error).message)}
    finally{setBusy(false)}
  }
  return <div className="learning-space"><Header title={t('Coding assignments')} description={t('Assign a published coding problem. Coding results stay separate from quiz grades.')}/>
    <Alert>{t(error||data.error||groups.error||'')}</Alert>
    <form className="panel learning-panel" onSubmit={e=>void assign(e)}><div className="learning-filters">
      <label>{t('Group')}<select name="group" required>{groups.data?.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      <label>{t('Problem')}<select name="problem" required>{data.data?.pool.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
      <label>{t('Deadline')}<input name="deadline" required type="date"/></label>
      <button className="button primary" disabled={busy||!groups.data?.length||!data.data?.pool.length}>{t('Assign problem')}</button>
    </div></form>
    <section className="panel learning-panel"><h2>{t('Completion tracking')}</h2>
      {(data.data?.assignments??[]).map(row=><div key={row.id} className="learning-filters">
        <strong>{row.title}</strong><span>{row.group_name}</span><span>{date(row.deadline)}</span><span>{row.completed}/{row.enrolled}</span>
        <button type="button" className="button secondary" aria-expanded={review===row.id}
          onClick={()=>setReview(review===row.id?'':row.id)}>{t('Review submissions')}</button>
      </div>)}
      {review && <SubmissionReview key={review} assignment={review}/>}
    </section>
  </div>
}

type ReviewRow = {id:string;display_name:string;language:string;status:string;created:number}
function SubmissionReview({assignment}:{assignment:string}){
  const {t}=useTranslation()
  const [page,setPage]=useState(1)
  const [selected,setSelected]=useState('')
  const url=endpoint+'/'+encodeURIComponent(assignment)+'/submissions'
  const result=useResource<{rows:ReviewRow[];more:boolean}>(url+'?page='+page)
  const navigate=(next:number)=>{setPage(next);setSelected('')}
  return <section>
    <h3>{t('Assignment submissions')}</h3>
    <Alert>{t(result.error??'')}</Alert>
    {result.data?.rows.length===0 && <p>{t('No submitted solutions yet.')}</p>}
    <ul className="learning-submissions">{result.data?.rows.map(row=><li key={row.id}>
      <strong>{row.display_name}</strong> · {row.language} · {t(row.status)} · {date(row.created)}
      {' '}<button type="button" className="button secondary" aria-expanded={selected===row.id}
        onClick={()=>setSelected(selected===row.id?'':row.id)}>{t('View submitted code')}</button>
      {selected===row.id && <SubmittedCode url={url+'/'+encodeURIComponent(row.id)}/>}
    </li>)}</ul>
    {(page>1||result.data?.more) && <div className="learning-filters">
      <button type="button" className="button secondary" disabled={page===1} onClick={()=>navigate(page-1)}>{t('Previous')}</button>
      <button type="button" className="button secondary" disabled={!result.data?.more||page===200} onClick={()=>navigate(page+1)}>{t('Next')}</button>
    </div>}
  </section>
}
function SubmittedCode({url}:{url:string}){
  const {t}=useTranslation()
  const result=useResource<{source:string;language:CodeLanguage}>(url)
  return result.data?<QuestionCode code={result.data.source} language={result.data.language}/>:<Alert>{t(result.error??'')}</Alert>
}
