import { useTranslation } from './i18n'
import { date } from './api'
import { judgeLanguages } from '../shared/learning-code'
import type { executionStatus } from '../server/execution'
import { Terminal, Activity, RefreshCw } from 'lucide-react'

type View=Awaited<ReturnType<typeof executionStatus>>
type Settings=View['settings']
const controls=[
  ['concurrency','Concurrent requests',2],['queue','Queue limit',40],
  ['perMinute','Requests per learner per minute',8],['globalPerMinute','Total requests per minute',8],
] as const

export function ExecutionPanel({value,settings,setSettings,disabled,test,refresh}:{
  value:View;settings:Settings;setSettings:(next:Settings)=>void;disabled:boolean
  test:(key:string)=>void;refresh:()=>void
}){
  const {t}=useTranslation()
  const {health:h,verified}=value
  const metrics=[
    ['Active requests',h.active],['Queued',h.queued],['Completed executions',h.completed],
    ['Failed requests',h.failed],['Program errors',h.programFailures],['Rate-limit events',h.rateLimited],
    ['Last request',h.latencyMs===null?'—':h.latencyMs+' ms'],
    ['Last successful execution',h.lastSuccess?date(h.lastSuccess):'—'],
  ] as const
  return <section className="panel learning-panel execution-panel" aria-label="Wandbox">
    <div className="learning-filters">
      <h2><Terminal aria-hidden/> Wandbox</h2>
      <span role="status"><Activity size={16}/> {t(h.blockedUntil?'Cooling down':h.connected===null?'Not verified':h.connected?'Verified connection':'Unavailable')}</span>
      <button className="button secondary" type="button" onClick={refresh}><RefreshCw size={16}/>{t('Refresh status')}</button>
    </div>
    <p>{t('Process statistics since restart. Request latency includes the network.')}</p>
    <dl className="learning-stats">{metrics.map(([label,count])=><div key={label}><dt>{t(label)}</dt><dd>{count}</dd></div>)}</dl>
    {h.lastError&&<p className="learning-notice">{t(h.lastError)} {h.blockedUntil&&date(h.blockedUntil)}</p>}
    {h.lastProgramError&&<p>{t('Last program error')} · {t(h.lastProgramError)}</p>}
    <h3>{t('Compilers')}</h3>
    <div className="execution-languages">
      {judgeLanguages.map(lang=>{
        const pin=verified.find(row=>row.language===lang)
        return <div key={lang} className="panel learning-panel">
          <strong>{lang} · {pin?pin.id:t('Not verified')}</strong>
          {pin&&<small>{pin.version} · {date(pin.checked)}</small>}
          <button className="button secondary" disabled={disabled} onClick={()=>test(lang)}>{t('Test')} {lang}</button>
        </div>
      })}
    </div>
    <p>{t('Enter a reason and confirm below before testing. Test each language before enabling it.')}</p>
    <div className="learning-filters">
      <button className="button secondary" disabled={disabled} onClick={()=>test('refresh')}>{t('Test connection')} · {t('Refresh compilers')}</button>
      {h.lastRefresh&&<small>{date(h.lastRefresh)}</small>}
    </div>
    {!!h.compilers.length&&<details><summary>{t('Available compilers')} · {h.compilers.length}</summary>
      <ul>{h.compilers.map(row=><li key={row.id}>{row.language} · {row.id} · {row.version}</li>)}</ul></details>}
    <h3>{t('Public practice')} · {t('Code Battle')} · {t(value.available?'Enabled':'Disabled')}</h3>
    <p>{t('Wandbox may log submitted code and inputs. Use only public integer exercises. Never include personal or confidential information.')}</p>
    <fieldset disabled={value.activeBattles} className="execution-options">
      <label className="learning-checkbox"><input type="checkbox" checked={settings.enabled} disabled={!verified.length&&!settings.enabled}
        onChange={e=>setSettings({...settings,enabled:e.target.checked,battles:e.target.checked&&settings.battles})}/>{t('Enable Wandbox')}</label>
      <label className="learning-checkbox"><input type="checkbox" checked={settings.battles} disabled={!settings.enabled}
        onChange={e=>setSettings({...settings,battles:e.target.checked})}/>{t('Enable two-player Code Battle')}</label>
      <div className="learning-filters">{controls.map(([key,label,max])=>
        <label key={key}>{t(label)}<input type="number" min={1} max={max} value={settings[key]}
          onChange={e=>setSettings({...settings,[key]:Number(e.target.value)})}/></label>)}</div>
    </fieldset>
    {value.activeBattles&&<p>{t('Wait for active battles to finish before changing compilers.')}</p>}
  </section>
}
