import {JudgeAdmin} from './judge'
import { ExecutionPanel } from './execution-panel'
import { useState, type FormEvent } from 'react'
import { api, date } from './api'
import { useResource } from './state'
import { Alert, Modal } from './ui'
import { useTranslation } from './i18n'
import { learningModules, type LearningModule } from '../shared/learning-modules'
import type { learningControl } from '../server/learning-control'
import { AuroraHero } from './aurora-experience'
import './learning-workspace.css'

type View = Awaited<ReturnType<typeof learningControl>>
const moduleNames:Record<LearningModule,string>={pwa:'Installable app',analytics:'Learning Analytics',quizAi:'AI Quiz Generator',interview:'AI Interview',code:'ByteRival Code'}
const formExample = {slug:'original-problem',title:'Original problem',difficulty:'easy',
  public:{description:'Problem statement',inputFormat:'Input format',outputFormat:'Output format',constraints:'Limits',
    topics:['Arithmetic'],examples:[{input:'',output:''}],starter:{Python:'def main():\n    pass\n'},timeMs:1000,memoryKb:65536},
  private:{tests:[{input:'',output:''}],reference:{}}}
const endpoint='/admin/learning'
const providerNames = {ollama:'Ollama',llamacpp:'llama.cpp',openrouter:'OpenRouter',cloudflare:'Cloudflare Workers AI',groq:'GroqCloud'} as const
const strategyNames={balanced:'Balanced',auto:'Best available',quality:'Best quality',fastest:'Fastest eligible',
  conserve:'Quota conservation',structured:'Structured output priority',coding:'Coding priority',manual:'Manual order'}
const checks={connection:'Test connection',hy:'Test Armenian',en:'Test English',coding:'Test coding',interview:'Test interview',stream:'Test streaming',json:'Test structured JSON',fallback:'Test fallback'}
const taskNames = {quiz:'AI Quiz Studio',interview:'AI Interview Arena',code:'AI practice hint',analytics:'AI study guidance',ask:'Ask AI'} as const

export function LearningControl({recent}:{recent:boolean}) {
  const source=useResource<View>(endpoint)
  const {t}=useTranslation()
  return source.data?<ControlBody key={JSON.stringify([source.data.flags,source.data.ai,source.data.routing,source.data.careers,source.data.judge,source.data.askAi,source.data.execution.settings])}
    value={source.data} refresh={source.refresh} recent={recent}/>:<Alert>{t(source.error || '')}</Alert>
}
function ControlBody({value,refresh,recent}:{value:View;refresh:()=>void;recent:boolean}) {
  const {t}=useTranslation()
  const [execution,setExecution]=useState(value.execution.settings)
  const [flags,setFlags]=useState(value.flags)
  const [ai,setAi]=useState(value.ai)
  const [routing,setRouting]=useState(value.routing)
  const [probe,setProbe]=useState<{source:string;provider:string;model:string;elapsed:number;updates:number}>()
  const [careers,setCareers]=useState(value.careers.join('\n'))
  const [judge,setJudge]=useState(value.judge)
  const [askAi,setAskAi]=useState(value.askAi)
  const [reason,setReason]=useState('')
  const [confirm,setConfirm]=useState(false)
  const [error,setError]=useState('')
  const [note,setNote]=useState('')
  const [pending,setPending]=useState(false)
  const [editor,setEditor]=useState<{id?:string;json:string}>()
  const [reauth,setReauth]=useState(!recent)
  async function run(work:()=>Promise<unknown>,message:string){
    setPending(true);setError('');setNote('')
    try{await work();setNote(message);refresh()}
    catch(error){const msg=(error as Error).message;setError(msg);if(msg.includes('authenticator'))setReauth(true)}
    finally{setPending(false)}
  }
  const approved=reason.trim().length>=5&&confirm
  function validate(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const data=new FormData(event.currentTarget)
    void run(async()=>{await api('/admin/reauthenticate','POST',{password:data.get('password'),code:data.get('code')});setReauth(false)},'Identity confirmed')
  }
  const formatCost=(value:number|null)=>value===null?'—':'$'+(value/1_000_000).toFixed(5)
  return <div className="learning-space aurora2-workspace">
    <AuroraHero scene="gateway" title={t('Multi-AI Engine')} state={t('Free-only routing')}
      description={t('Control which providers can handle each task and inspect actual request activity.')}/>
    <div className="learning-filters">
      <button type="button" className="button secondary" disabled={pending} onClick={refresh}>{t('Refresh configured models')}</button>
      <small>{t('Test fallback skips the selected provider and sends one real quiz check to an eligible alternative.')}</small>
    </div>
    <section className="aurora2-provider-network" aria-label={t('Provider network')}>
      {value.providers.map(node=><article className="panel learning-panel" key={node.provider} data-active={node.active>0}>
        <h2>{providerNames[node.provider]}</h2>
        <span role="status">{t(node.blocked?'Credential rejected':node.active?'Processing request':node.models.some(entry=>entry.usage?.last_success)?'Verified connection':node.models.length?'Configured; connection not yet verified':'Not configured')}</span>
        {node.errors.length>0&&<details><summary>{t('Errors over 30 days')}</summary>
          {node.errors.map(row=><p key={row.status}>{row.status} · {row.total}</p>)}</details>}
        {node.fingerprint&&<p>{t('Key fingerprint')} · <code>{node.fingerprint}</code></p>}
        {node.budget&&node.models.length>0&&<div className="ai-budget">
          <span>{t('Daily attempt budget')} · {node.budget.used}/{node.budget.cap}</span>
          <progress aria-label={t('Daily attempt budget')} max={node.budget.cap} value={node.budget.used}/>
          <small>Ask AI · {node.budget.ask}/{node.budget.askCap}</small>
        </div>}
        {node.models.map(entry=>{
          const key=node.provider+':'+entry.model
          return <div key={entry.model}><label className="learning-checkbox"><input type="checkbox"
            checked={!routing.disabledModels.includes(key)} onChange={event=>setRouting({...routing,disabledModels:event.target.checked
              ?routing.disabledModels.filter(item=>item!==key):[...routing.disabledModels,key]})}/><code>{entry.model}</code></label>
          <p>{entry.cooldown&&entry.cooldown>Date.now()?t('Cooldown'):entry.usage?.last_success?t('Last success')+' '+date(entry.usage.last_success):t('No successful requests recorded')}</p>
          {entry.usage&&<p>{entry.usage.successes}/{entry.usage.requests} · {entry.usage.latency===null?'—':Math.round(entry.usage.latency)+' ms'}</p>}
          {entry.benchmark&&<details><summary>{t('Model benchmark')} · 2026-12-13</summary>
            <p>EN {entry.benchmark.en}/9 · HY {entry.benchmark.hy}/9 · {t('Code')} {entry.benchmark.code}/3</p>
            <p>{t('Armenian language check')} · {t(entry.benchmark.armenian?'Passed':'Failed')}</p>
            <small>{t('Two samples per model')} · {entry.benchmark.latency} ms</small>
          </details>}</div>
        })}
        {!!node.models.length&&<div className="learning-filters">{Object.entries(checks).map(([test,label])=>{
          if(test==='stream'&&node.provider!=='groq'||test==='interview'&&node.provider==='openrouter')return null
          return <button type="button" key={test} className="button secondary" disabled={!approved||pending||node.blocked}
            onClick={()=>void run(async()=>{
              setProbe(undefined)
              const checked=await api<{provider:string;model:string;elapsed:number;updates:number}>(endpoint+'/providers/test','POST',{provider:node.provider,test,reason,confirm})
              setProbe({...checked,source:node.provider})
            },'Real provider response validated')}>{t(label)}</button>
        })}</div>}
        {probe?.source===node.provider&&<output>{probe.source!==probe.provider&&probe.source+' → '}{probe.provider} · {probe.model} · {probe.elapsed} ms{probe.updates?' · '+probe.updates+' '+t('Updates'):''}</output>}
      </article>)}
    </section>
    {reauth && <form className="panel learning-panel" onSubmit={validate}>
      <h2>{t('Confirm your identity')}</h2>
      <label>{t('Password')}<input name="password" type="password" required autoComplete="current-password"/></label>
      <label>{t('Authenticator code')}<input name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"/></label>
      <button className="button secondary" disabled={pending}>{t('Confirm')}</button>
    </form>}
    <div className="learning-columns">
      <section className="panel learning-panel"><h2>{t('Feature Management')}</h2>
        {learningModules.map(key=><label className="learning-checkbox" key={key}><input type="checkbox" checked={flags[key]}
          onChange={event=>setFlags({...flags,[key]:event.target.checked})}/>{t(moduleNames[key])}</label>)}
        <h3>{t('Ask AI')}</h3>
        {([['enabled','Enable Ask AI'],['students','Enrolled students'],['independent','Independent students'],['lecturers','Lecturers'],['admin','Super Admin']] as const).map(([key,label])=>
          <label className="learning-checkbox" key={key}><input type="checkbox" checked={askAi[key]}
            onChange={event=>setAskAi({...askAi,[key]:event.target.checked})}/>{t(label)}</label>)}
        {([['dailyUser','Daily requests per user',50],['dailyTotal','Daily platform requests',1000],['retentionDays','Conversation retention days',90]] as const).map(([key,label,max])=>
          <label key={key}>{t(label)}<input type="number" min={1} max={max} value={askAi[key]}
            onChange={event=>setAskAi({...askAi,[key]:Number(event.target.value)})}/></label>)}
        <h3>{t('Interview Management')}</h3><label>{t('Career fields, one per line')}<textarea rows={5} value={careers} onChange={event=>setCareers(event.target.value)}/></label>
        <ul>{value.interviews.map(item=><li key={item.state}>{t(item.state)} · {item.total}</li>)}</ul>
      </section>
      <section className="panel learning-panel"><h2>{t('AI Management')}</h2><p>{t('Provider status')} · {value.provider}</p>
        {([
          ['dailyUser','Daily requests per user',1,60],['dailyTotal','Daily platform requests',1,500],
        ] as const).map(([key,label,min,max])=><label key={key}>{t(label)}<input type="number" min={min} max={max}
          value={ai[key]} onChange={e=>setAi({...ai,[key]:Number(e.target.value)})}/></label>)}
        <label>{t('Routing strategy')}<select value={routing.strategy} onChange={event=>setRouting({...routing,strategy:event.target.value as typeof routing.strategy})}>
          {Object.entries(strategyNames).map(([key,name])=><option key={key} value={key}>{t(name)}</option>)}</select></label>
        <label className="learning-checkbox"><input type="checkbox" checked={routing.fallback}
          onChange={event=>setRouting({...routing,fallback:event.target.checked})}/>{t('Automatic fallback')}</label>
        <label>{t('Maximum daily share for Ask AI (%)')}<input type="number" min={1} max={60}
          value={routing.askShare} onChange={event=>setRouting({...routing,askShare:Number(event.target.value)})}/></label>
        <label>{t('Concurrent AI requests')}<input type="number" min={1} max={2}
          value={routing.concurrency} onChange={e=>setRouting({...routing,concurrency:Number(e.target.value)})}/></label>
        {(Object.keys(taskNames) as (keyof typeof taskNames)[]).map(task=><fieldset key={task} className="aurora2-routing">
          <legend>{t(taskNames[task])}</legend>
          {value.providers.map(({provider,budget,models,blocked})=>{
            const order=routing[task]
            const index=order.indexOf(provider)
            const eligible=task==='quiz'||task==='ask'||provider==='ollama'||provider==='llamacpp'||
              (task!=='code'&&provider!=='openrouter')
            const available=models.filter(item=>!routing.disabledModels.includes(provider+':'+item.model))
            const exhausted=budget&&(budget.used>=budget.cap||task==='ask'&&budget.ask>=budget.askCap)
            const status=!eligible?'Policy restricted':!models.length?'Not configured':blocked?'Credential rejected':
              index<0||!available.length?'Disabled':exhausted?'Quota exhausted':
              available.every(entry=>entry.cooldown&&entry.cooldown>Date.now())?'Cooldown':
              available.some(entry=>entry.usage?.last_success)?'Verified connection':'Not verified'
            return <div key={provider} className="learning-filters">
              <label className="learning-checkbox"><input type="checkbox" disabled={!eligible} checked={index>=0&&eligible} onChange={event=>{
                setRouting({...routing,[task]:event.target.checked?[...order,provider]:order.filter(item=>item!==provider)})
              }}/>{providerNames[provider]}</label><small>{t(status)}</small>
              {eligible&&index>=0&&<button type="button" className="button secondary" disabled={index===0}
                aria-label={t('Move up')+' · '+providerNames[provider]} onClick={()=>{
                  const keys=[...order]
                  const before=keys[index-1]
                  keys[index-1]=provider;keys[index]=before
                  setRouting({...routing,[task]:keys})
                }}>{index+1} ↑</button>}
            </div>
          })}
        </fieldset>)}
        <h3>{t('Fallback over 30 days')}</h3>
        {!value.transitions.length&&<p>{t('No fallback attempts recorded')}</p>}
        {value.transitions.map(row=><div className="ai-budget" key={row.source+row.destination+row.reason}>
          <span>{row.source} → {row.destination} · {row.reason}</span>
          <progress aria-label={t('Recovered requests')} max={row.attempts} value={row.recovered}/>
          <small>{t('Recovered requests')} · {row.recovered}/{row.attempts}</small>
        </div>)}
        <h3>{t('AI usage over 30 days')}</h3><ul>{value.usage.map(row=><li key={row.purpose+row.model+row.status}>
          {row.model} · {row.purpose} · {row.status} · {row.requests} · {row.input_tokens??'—'}/{row.output_tokens??'—'} · {formatCost(row.cost_microusd)}</li>)}</ul>
      </section>
    </div>
    <JudgeAdmin/>
    <ExecutionPanel value={value.execution} settings={execution} setSettings={setExecution} refresh={refresh}
      disabled={!approved||pending} test={test=>void run(async()=>{
        try{await api(endpoint+'/execution/test','POST',{test,reason,confirm})}
        catch(error){refresh();throw error}
      },'Wandbox · '+test+' ✓')}/>
    <section className="panel learning-panel">
      <h2>{t('Coding Management')} · {t('Private judge')}</h2>
      <p>{t(value.judgeConfigured?'External judge configured':'Isolated code execution is disabled.')}</p>
      <div className="learning-filters"><label>{t('Queue limit')}<input type="number" min={1} max={40} value={judge.queue} onChange={e=>setJudge({...judge,queue:Number(e.target.value)})}/></label>
        <label>{t('Submissions per minute')}<input type="number" min={1} max={8} value={judge.perMinute} onChange={e=>setJudge({...judge,perMinute:Number(e.target.value)})}/></label></div>
      <ul>{value.coding.map(row=><li key={row.status}>{t(row.status)} · {row.total}</li>)}</ul>
      <button className="button secondary" onClick={()=>setEditor({json:JSON.stringify(formExample,null,2)})}>{t('Create coding problem')}</button>
      <div className="learning-table"><table><thead><tr><th>{t('Problem')}</th><th>{t('Status')}</th><th>{t('Actions')}</th></tr></thead><tbody>
        {value.problems.map(row=><tr key={row.id}><td>{row.title}</td><td>{t(row.status)}</td><td><div className="learning-filters">
          <button className="button secondary" disabled={pending} onClick={()=>void run(async()=>{
            const detail=await api<{id:string;status:string}&typeof formExample>(endpoint+'/problems/'+row.id)
            const {id:record,status:_status,...payload}=detail
            setEditor({id:record,json:JSON.stringify(payload,null,2)})
          },'')}>{t(row.status==='published'?'View':'Edit')}</button>
          {row.status!=='archived' && <button className="button secondary" disabled={!approved||pending} onClick={()=>void run(()=>
            api(endpoint+'/problems/'+row.id,'PATCH',{action:'archive',reason,confirm}),'Coding problem archived')}>{t('Archive')}</button>}
          {row.status==='draft' && <button className="button primary" disabled={!approved||pending||!value.judgeConfigured} onClick={()=>void run(()=>
            api(endpoint+'/problems/'+row.id,'PATCH',{action:'publish',reason,confirm}),'Coding problem published')}>{t('Verify and publish')}</button>}
        </div></td></tr>)}</tbody></table></div>
    </section>
    <section className="panel learning-panel"><h2>{t('Learning Analytics')}</h2><p>{value.mastery?.attempts??0} · {t('Measured attempts')} · {value.mastery?.learners??0} {t('Learners')}</p></section>
    <section className="panel learning-panel">
      <h2>{t('Confirm changes')}</h2><label>{t('Reason')}<input value={reason} maxLength={240} onChange={e=>setReason(e.target.value)}/></label>
      <label className="learning-checkbox"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>{t('I confirm this administrative change.')}</label>
      <button className="button primary" disabled={!approved||pending} onClick={()=>void run(async()=>{
        await api(endpoint,'PUT',{execution,flags,ai,askAi,routing,careers:careers.split('\n').map(x=>x.trim()).filter(Boolean),judge,reason,confirm})
        window.dispatchEvent(new Event('byterival-learning-settings'))
      },'Learning settings saved')}>{t('Save settings')}</button>
      <Alert>{t(error)}</Alert>{note && <p role="status">{t(note)}</p>}
    </section>
    {editor&&<Modal title={t('Coding problem')} close={()=>setEditor(undefined)}><form className="form-stack" onSubmit={e=>{
      e.preventDefault()
      void run(async()=>{
        await api(endpoint+'/problems','POST',{id:editor.id,problem:JSON.parse(editor.json),reason,confirm})
        setEditor(undefined)
      },'Coding problem saved')
    }}>
      <p>{t('Reference solutions and hidden tests are restricted to the Control Center.')}</p>
      <textarea rows={22} aria-label={t('Problem configuration')} maxLength={150_000} value={editor.json} onChange={e=>setEditor({...editor,json:e.target.value})}/>
      <Alert>{t(error)}</Alert><button className="button primary" disabled={!approved||pending}>{t('Save Draft')}</button>
    </form></Modal>}
  </div>
}
