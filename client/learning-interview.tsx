import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, date } from './api'
import { useLearningFlags } from './learning-context'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { Alert, Empty, Modal } from './ui'
import { dimensions, interviewKinds, interviewLevels } from '../shared/learning-interview'
import type { interviewDetail } from '../server/learning-interview'
import { AuroraHero } from './aurora-experience'
import './learning-workspace.css'

type Interview = Awaited<ReturnType<typeof interviewDetail>>
type Listing = { provider:string; careers:string[]; sessions:Omit<Interview,'turns'|'feedback'>[] }
const route = '/learning/interviews'

export function LearningInterview() {
  const {t}=useTranslation()
  return useLearningFlags().interview ? <Workspace /> : <Empty title={t('This module is unavailable.')} />
}
function Workspace() {
  const {t,language}=useTranslation()
  const flags=useLearningFlags()
  const listing=useResource<Listing>(route)
  const [session,setSession]=useState<Interview>()
  const [answer,setAnswer]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [deleting,setDeleting]=useState(false)
  const [consent,setConsent]=useState(false)
  const external=listing.data?.provider==='multi'
  const disclosure=language==='hy'
    ? 'Համաձայն եմ այս փորձնական հարցազրույցի հարցերն ու պատասխանները փոխանցել Groq-ին կամ Cloudflare-ին։ Անձնական կամ գաղտնի տվյալներ չեմ ներառում։'
    : 'I allow Groq or Cloudflare to process this practice interview, including my previous answers. I will omit personal and confidential details.'
  async function perform(work:()=>Promise<Interview | undefined>) {
    setBusy(true);setError('')
    try {
      setSession(await work())
      setAnswer('');listing.refresh()
    } catch(error){setError((error as Error).message)}
    finally{setBusy(false)}
  }

  const orbState=busy?'Processing request':listing.data?.provider==='disabled'?'Provider unavailable':session?.state==='completed'?'Interview completed'
    :session?.state==='paused'?'Interview paused':session?.position?'Follow-up question':session?'Waiting for your answer':'Ready for practice'
  return <div className="learning-space aurora2-workspace aurora2-interview-workspace">
    <AuroraHero scene="interview" title={t('AI Interview Arena')} state={t(orbState)}
      description={t('Practice interviews and receive study feedback. This is an educational simulation.')}/>
    <Alert>{t(error || listing.error || '')}</Alert>
    {(session?.provider ?? listing.data?.provider)==='mock' && <p className="learning-notice" role="status">{t('Mock provider. These are fictional preview examples.')}</p>}
    {listing.data?.provider==='disabled' && <p role="status">{t('AI has not been configured.')}</p>}
    {listing.data && !session && <div className="learning-columns aurora2-interview-setup">
      <form className="panel learning-panel" onSubmit={event=>{
        event.preventDefault()
        const form=new FormData(event.currentTarget)
        void perform(()=>api<Interview>(route,'POST',{
          career:String(form.get('career')),level:String(form.get('level')),kind:String(form.get('kind')),
          language:String(form.get('language')),length:Number(form.get('length')),consent,processing:external&&consent?'external-education-v1':undefined,
        }))
      }}>
        <h2>{t('Start an interview')}</h2>
        <div className="aurora2-fields"><label>{t('Career field')}<select name="career">{listing.data.careers.map(name=><option value={name} key={name}>{t(name)}</option>)}</select></label>
        <label>{t('Experience level')}<select name="level">{interviewLevels.map(level=><option key={level} value={level}>{t(level)}</option>)}</select></label>
        <label>{t('Interview type')}<select name="kind">{interviewKinds.map(kind=><option key={kind} value={kind}>{t(kind)}</option>)}</select></label>
        <label>{t('Language')}<select name="language" defaultValue={language}><option value="en">English</option><option value="hy">Հայերեն</option></select></label>
        <label>{t('Number of questions')}<select name="length">{[3,5,8].map(n=><option key={n} value={n}>{n}</option>)}</select></label></div>
        <label className="learning-checkbox"><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>
          {external?disclosure:t('I allow my practice answers to be processed by the configured AI provider. I will avoid sharing personal information.')}</label>
        <button className="button primary" disabled={busy||listing.data.provider==='disabled'}>{t(busy?'Working…':'Start interview')}</button>
      </form>
      <section className="panel learning-panel"><h2>{t('Interview history')}</h2>
        {listing.data.sessions.length ? listing.data.sessions.map(item=><button className="button secondary" key={item.id} disabled={busy} onClick={()=>
          {setConsent(false);void perform(()=>api<Interview>(route+'/'+item.id))}}>{t(item.career)} · {date(item.updated)} · {t(item.state)}</button>) : <p>{t('No interviews yet.')}</p>}
      </section>
    </div>}
    {session && <section className="panel learning-panel aurora2-conversation">
      <header className="learning-filters"><h2>{t(session.career)} · {t(session.level)}</h2>
        <button className="button secondary" disabled={busy} onClick={()=>setSession(undefined)}>{t('Interview history')}</button>
        {session.state!=='completed' && <button className="button secondary" disabled={busy} onClick={()=>
          void perform(()=>api<Interview>(route+'/'+session.id,'PATCH',{state:session.state==='active'?'paused':'active'}))}>
          {t(session.state==='active'?'Pause interview':'Resume interview')}</button>}
        <button className="button secondary" disabled={busy} onClick={()=>setDeleting(true)}>{t('Delete interview')}</button></header>
      <p>{t(session.state)} · {session.position+1}/{session.length}</p>
      <progress max={session.length} value={session.position+Number(session.state==='completed')} aria-label={t('Interview progress')}/>
      <ol className="interview-turns">{session.turns.map(turn=><li className="aurora2-enter" key={turn.position}><strong>{turn.question}</strong>
        {turn.answer && <p>{turn.answer}</p>}</li>)}</ol>
      {session.state==='active' && <form className="form-stack" onSubmit={event=>{
        event.preventDefault()
        void perform(()=>api<Interview>(route+'/'+session.id+'/answer','POST',{position:session.position,answer,processing:external&&consent?'external-education-v1':undefined}))
      }}>
        {external&&<label className="learning-checkbox"><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>{disclosure}</label>}
        <label>{t('Your answer')}<textarea required minLength={2} maxLength={2000} rows={5} value={answer} onChange={e=>setAnswer(e.target.value)}/></label>
        <button className="button primary" disabled={busy}>{t(busy?'Working…':'Submit answer')}</button>
      </form>}
      {session.feedback && <div className="learning-space aurora2-enter aurora2-feedback">
        <h3>{t('Educational feedback')}</h3><p>{t('AI feedback can contain errors. The rubric uses 1 for missing evidence and 4 for a well-supported answer.')}</p>
        <ul className="learning-bars">{dimensions.map(key=><li key={key}><span>{t(key)} · {session.feedback!.rubric[key].note}</span>
          <progress max={4} value={session.feedback!.rubric[key].score} aria-label={t(key)}/><span>{session.feedback!.rubric[key].score}/4</span></li>)}</ul>
        <h4>{t('Suggested improvements')}</h4><ul>{session.feedback.improvements.map((item,index)=><li key={index}>{item}</li>)}</ul>
        <h4>{t('Example answer')}</h4><p>{session.feedback.example}</p>
        <h4>{t('Study roadmap')}</h4><p>{session.feedback.topics.join(' · ')}</p>
        <ol>{session.feedback.roadmap.map((item,index)=><li key={index}>{item}</li>)}</ol>
        <div className="learning-filters"><Link className="button secondary" to="/student/library">{t('Browse practice quizzes')}</Link>
          {flags.code && <Link className="button secondary" to="/student/code">{t('ByteRival Code')}</Link>}</div>
      </div>}
    </section>}
    {session && deleting && <Modal title={t('Delete interview')} close={()=>setDeleting(false)}>
      <p>{t('This removes the practice conversation and feedback from your history.')}</p>
      <button className="button danger" onClick={()=>{
        setDeleting(false)
        void perform(async()=>{await api(route+'/'+session.id,'DELETE');return undefined})
      }}>{t('Delete interview')}</button></Modal>}
  </div>
}
