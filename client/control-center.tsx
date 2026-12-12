import { LearningControl } from './learning-control'
import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Activity, BarChart3, Bell, BookOpen, Building2, ClipboardCheck, FileClock, Gamepad2, GraduationCap,
  LayoutDashboard, LockKeyhole, LogOut, Mail, Menu, Radio, Settings, ShieldCheck, Users } from 'lucide-react'
import { api, date, number, saveFile } from './api'
import { Brand } from './brand'
import { PasswordFields } from './account-entry'
import { ControlDialog, DetailsDialog, controlEditor, rowActions, settingsForm, settingsLabels, type ControlForm, type Row } from './control-forms'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { ThemeControl } from './theme'
import { Alert, LanguageSelector } from './ui'
import './control-center.css'

const navigation = [
  { title:'Platform', views:[
    ['overview','Overview',LayoutDashboard], ['analytics','Analytics',BarChart3], ['organizations','Organizations',Building2],
    ['lecturers','Lecturers',GraduationCap], ['users','Users',Users], ['courses','Courses & Groups',BookOpen],
    ['enrollment','Enrollment Requests',ClipboardCheck],
  ] },
  { title:'Operations', views:[
    ['quizzes','Quizzes',Gamepad2], ['rooms','Live Rooms',Radio], ['email','Email Center',Mail],
    ['announcements','Announcements',Bell],
  ] },
  { title:'Administration', views:[
    ['security','Security',LockKeyhole], ['audit','Audit Logs',FileClock], ['health','System Health',Activity], ['learning','Learning Modules',BookOpen], ['settings','Settings',Settings],
  ] },
] as const
type User={email:string;recent:boolean;recovery:boolean}
type Report={summary:Record<string,number>;series:{day:number;registrations:number;rooms:number;enrollments:number}[];recent:Row[]}
type PageRows={rows:Row[];more:boolean}
const columns:Record<string,[string,string][]> = {
  organizations:[['name','Organization'],['visibility','Visibility'],['suspended','Suspended'],['archived','Archived'],['lecturers','Lecturers'],['courses','Courses']],
  lecturers:[['name','Lecturer'],['email','Email address'],['blocked','Account status'],['courses','Courses'],['sessions','Sessions']],
  applications:[['name','Applicant'],['email','Email address'],['organization','Organization'],['status','Status'],['created','Submitted'],['verified','Verified']],
  users:[['name','Name'],['email','Email address'],['verified_at','Verified'],['created','Created'],['blocked','Account status'],['memberships','Approved groups'],['duplicate_email','Possible duplicate email']],
  pending:[['email','Email address'],['first_name','First name'],['last_name','Last name'],['created','Requested'],['expires','Expires']],
  courses:[['title','Course'],['lecturer','Lecturer'],['organization','Organization'],['groups','Groups'],['archived','Archived']],
  groups:[['name','Group'],['course','Course'],['lecturer','Lecturer'],['members','Members'],['visibility','Visibility'],['archived','Archived']],
  enrollment:[['applicant','Applicant'],['organization','Organization'],['course','Course'],['name','Group'],['lecturer','Lecturer'],['status','Status'],['created','Submitted'],['reviewed','Reviewed']],
  quizzes:[['title','Quiz'],['lecturer','Lecturer'],['status','Status'],['guests','Guest access'],['student_live','Student Live Hosting'],['solo','Solo practice'],['updated','Updated']],
  rooms:[['name','Room'],['owner','Host'],['kind','Room type'],['phase','Phase'],['participants','Participants'],['connected','Connected'],['started','Started']],
  announcements:[['title','Title'],['audience','Audience'],['publish_at','Publish time'],['archived','Archived']],
  events:[['action','Action'],['actor','Actor'],['target','Target'],['success','Outcome'],['reason','Administrative reason'],['created','Time']],
}
const filters:Record<string,string[]> = {
  organizations:['active','suspended','archived'],lecturers:['active','suspended'],applications:['pending','unverified','approved','rejected'],
  users:['verified','unverified','suspended'],courses:['active','archived'],groups:['active','archived'],
  enrollment:['pending','approved','rejected','cancelled'],quizzes:['published','draft','archived'],announcements:['draft','scheduled','archived'],
}
const metricLabels:Record<string,string>={
  registered:'Registered users',verified:'Verified accounts',unverified:'Unverified accounts',pending_verification:'Pending verification',
  independent:'Independent users',academic:'Academic students',lecturers:'Lecturers',organizations:'Organizations',
  courses:'Courses',groups:'Groups',published:'Published quizzes',drafts:'Draft quizzes',archived_quizzes:'Archived quizzes',
  live_rooms:'Active rooms',active_participants:'Active participants',classrooms:'Classroom sessions',student_rooms:'Student-hosted sessions',
  lecturer_requests:'Pending lecturer applications',enrollment_requests:'Pending enrollment requests',newly_verified:'Newly verified accounts',
}
const metricIcons=[Users,ShieldCheck,GraduationCap,Building2] as const
const dateColumns=new Set(['verified','verified_at','created','reviewed','updated','expires','publish_at','started'])
const yesNo=new Set(['archived','suspended','duplicate_email','guests','student_live','solo'])
const badges=new Set(['status','phase','kind','visibility','blocked','success'])

function Cell({column,value}:{column:string;value:Row[string]}) {
  const {t}=useTranslation()
  if(column==='blocked') return <span className="control-pill" data-status={value?'suspended':'active'}>{t(value?'Suspended':'Active')}</span>
  if(column==='success') return <span className="control-pill" data-status={value?'active':'suspended'}>{t(value?'Success':'Failed')}</span>
  if(column==='actor') return t(value?'Super Admin':'System')
  if(value===undefined||value===null||value==='') return <span className="muted">{t('Unavailable')}</span>
  if(yesNo.has(column)) return t(value?'Yes':'No')
  if(dateColumns.has(column)) return date(Number(value))
  if(badges.has(column)) return <span className="control-pill" data-status={value}>{t(String(value))}</span>
  return typeof value==='number'?number(value):t(String(value))
}

function ControlTable({view,data,onForm,onDetail}:{view:string;data:Row[];onForm:(form:ControlForm)=>void;onDetail?:(row:Row)=>void}) {
  const {t}=useTranslation()
  const specs=columns[view]??columns.events
  return <div className="control-table-wrap"><table className="control-table">
    <thead><tr>{specs.map(([key,label])=><th scope="col" key={key}>{t(label)}</th>)}
      {view!=='events'&&<th scope="col">{t('Actions')}</th>}</tr></thead>
    <tbody>{data.map((row,index)=>{
      const actions=rowActions(view,row)
      return <tr key={String(row.id??row.created??'row')+'-'+index}>
        {specs.map(([key,label])=><td key={key} data-label={t(label)}><Cell column={key} value={row[key]}/></td>)}
        {view!=='events'&&<td data-label={t('Actions')}><div className="control-row-actions">
          {onDetail&&<button type="button" onClick={()=>onDetail(row)}>{t('Details')}</button>}
          {actions.map(form=><button type="button" className={form.danger?'control-risk':''} key={form.label} onClick={()=>onForm(form)}>{t(form.label)}</button>)}
        </div></td>}
      </tr>
    })}</tbody>
  </table></div>
}

function SignalChart({data}:{data:Report['series']}) {
  const {t}=useTranslation()
  const [series,setSeries]=useState<'registrations'|'rooms'|'enrollments'>('registrations')
  const [selected,setSelected]=useState<number>()
  const names={registrations:'New registrations',rooms:'Rooms created',enrollments:'Enrollment requests'}
  const values=data.map(day=>day[series])
  const max=Math.max(1,...values)
  const active=data.find(point=>point.day===selected)??data.at(-1)
  return <section className="panel control-chart">
    <header><div><h2>{t('Platform activity')}</h2>
      {active&&<p aria-live="polite">{date(active.day*86_400_000)} · <strong>{number(active[series])}</strong> {t(names[series])}</p>}</div>
      <div className="control-chart-tabs" aria-label={t('Chart series')}>
        {(Object.keys(names) as (keyof typeof names)[]).map(key=><button type="button" key={key} aria-pressed={key===series} onClick={()=>setSeries(key)}>
          {t(names[key])}</button>)}
      </div>
    </header>
    {data.length?<div className="control-chart-area" role="group" aria-label={t(names[series])}>{data.map(point=><button
      key={point.day} type="button" className="control-bar" aria-pressed={active?.day===point.day}
      aria-label={date(point.day*86_400_000)+' · '+number(point[series])} onClick={()=>setSelected(point.day)}
      onMouseEnter={()=>setSelected(point.day)} onFocus={()=>setSelected(point.day)}
      style={{'--bar':Math.max(2,point[series]/max*100)+'%'} as CSSProperties}><span/></button>)}</div>:
      <p className="control-empty">{t('No activity in the selected period.')}</p>}
  </section>
}

function ControlOverview({analytics}:{analytics:boolean}) {
  const {t}=useTranslation()
  const [days,setDays]=useState(30)
  const source=useResource<Report>('/admin/overview?days='+days)
  const report=source.data
  return <>
    <section className="control-hero">
      <div className="control-hero-art" aria-hidden="true"/>
      <div><span className="control-hero-icon"><ShieldCheck size={28}/></span>
        <h1>{t(analytics?'Analytics':'ByteRival Control Center')}</h1>
        <p>{t(analytics?'Review activity across registrations, enrollments, and live rooms.':'Manage platform access, academic resources, and live activity.')}</p></div>
      <label>{t('Date range')}<select value={days} onChange={event=>setDays(Number(event.target.value))}>
        <option value={7}>{t('Last 7 days')}</option><option value={30}>{t('Last 30 days')}</option><option value={90}>{t('Last 90 days')}</option>
      </select></label>
    </section>
    <Alert>{t(source.error??'')}</Alert>
    {!report&&!source.error&&<p role="status">{t('Loading ByteRival…')}</p>}
    {report&&<>
      <div className="control-metrics">
        {Object.entries(report.summary).map(([key,value],index)=>{
          const Icon=metricIcons[index%metricIcons.length]
          return <div className="panel control-metric" key={key}><span><Icon size={19}/></span>
            <div><strong>{number(value)}</strong><small>{t(metricLabels[key]??key)}</small></div></div>
        })}
      </div>
      <SignalChart data={report.series}/>
      {!analytics&&<section className="panel control-panel"><h2>{t('Recent security events')}</h2>
        {report.recent.length?<ControlTable view="events" data={report.recent} onForm={()=>{}}/>:
          <p className="control-empty">{t('No recorded events.')}</p>}</section>}
    </>}
  </>
}

function Explorer({view,label,onForm,revision,showTitle=true}:{view:string;label:string;onForm:(form:ControlForm)=>void;revision:number;showTitle?:boolean}) {
  const {t}=useTranslation()
  const [page,setPage]=useState(1)
  const [input,setInput]=useState('')
  const [search,setSearch]=useState('')
  const [status,setStatus]=useState('')
  const [detail,setDetail]=useState<Row>()
  const eventView=['security','audit','email-events','system'].includes(view)
  const query=new URLSearchParams({q:search,status,page:String(page)})
  const path=view==='rooms'?'/admin/rooms':eventView?'/admin/events/'+(view==='email-events'?'email':view):'/admin/list/'+view
  const result=useResource<PageRows>(path+'?'+query,revision)
  const create=controlEditor(view)
  return <section className="panel control-panel">
    {(showTitle||create)&&<div className={'control-section-title'+(!showTitle?' control-actions-only':'')}>
      {showTitle&&<h2>{t(label)}</h2>}{create&&<button className="button primary" onClick={()=>onForm(create)}>{t(create.label)}</button>}
    </div>}
    {view!=='rooms'&&<form className="control-filters" onSubmit={e=>{e.preventDefault();setPage(1);setSearch(input)}}>
      <label>{t('Search')}<input value={input} onChange={e=>setInput(e.target.value)} maxLength={100}/></label>
      {filters[view]&&<label>{t('Status')}<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}>
        <option value="">{t('All statuses')}</option>{filters[view].map(value=><option key={value} value={value}>{t(value)}</option>)}
      </select></label>}<button className="button secondary">{t('Search')}</button>
    </form>}
    <Alert>{t(result.error??'')}</Alert>
    {!result.data&&!result.error&&<p role="status">{t('Loading ByteRival…')}</p>}
    {result.data&&<>
      {result.data.rows.length?<ControlTable view={eventView?'events':view} data={result.data.rows} onForm={onForm}
        onDetail={['users','organizations'].includes(view)?setDetail:undefined}/>:<p className="control-empty">{t('No records match these filters.')}</p>}
      <div className="control-pager">
        <button className="button secondary" disabled={page===1} onClick={()=>setPage(page-1)}>{t('Previous')}</button>
        <span>{t('Page {0}',page)}</span>
        <button className="button secondary" disabled={!result.data.more} onClick={()=>setPage(page+1)}>{t('Next')}</button>
      </div>
    </>}
    {detail&&<DetailsDialog view={view} row={detail} onClose={()=>setDetail(undefined)}/>}
  </section>
}

function SettingsPage({revision,onForm}:{revision:number;onForm:(form:ControlForm)=>void}) {
  const {t}=useTranslation()
  const result=useResource<Row>('/admin/settings',revision)
  return <section className="panel control-panel">
    <div className="control-section-title"><h2>{t('Platform settings')}</h2>{result.data&&<button className="button primary"
      onClick={()=>onForm(settingsForm(result.data!))}>{t('Edit settings')}</button>}</div>
    <Alert>{t(result.error??'')}</Alert>{!result.data&&!result.error&&<p role="status">{t('Loading ByteRival…')}</p>}
    <dl className="control-properties">{Object.entries(result.data??{}).map(([key,value])=><div key={key}>
      <dt>{t(settingsLabels[key]??key)}</dt><dd>{typeof value==='boolean'?t(value?'Enabled':'Disabled'):String(value)}</dd></div>)}</dl>
  </section>
}

const healthLabels:Record<string,string>={status:'Backend status',database:'Database',size:'Database size',databaseLatencyMs:'Database latency',
  databaseConnections:'Database connections',apiP95Ms:'API latency p95',samples:'Recent API calls',sockets:'Socket.IO connections',
  players:'Connected players',version:'Application version',commit:'Deployment commit',emailConfigured:'Email provider configured'}
function HealthPage() {
  const {t}=useTranslation()
  const result=useResource<Row & {errors:Row[]}>('/admin/health')
  return <>
    <section className="panel control-panel"><div className="control-section-title"><h2>{t('Service status')}</h2>
      <button className="button secondary" onClick={()=>result.refresh()}>{t('Refresh')}</button></div>
      <Alert>{t(result.error??'')}</Alert>
      {!result.data&&!result.error&&<p role="status">{t('Loading ByteRival…')}</p>}
      <dl className="control-properties">{Object.entries(result.data??{}).filter(([key])=>key!=='errors').map(([key,value])=><div key={key}>
        <dt>{t(healthLabels[key]??key)}</dt><dd>{value===null?t('Unavailable'):typeof value==='boolean'?t(value?'Yes':'No'):
          key==='size'?number(Number(value)/2**20)+' MiB':key.endsWith('Ms')?String(value)+' ms':String(value)}</dd></div>)}</dl>
    </section>
    <section className="panel control-panel"><h2>{t('Operational errors in the past 24 hours')}</h2>
      {result.data?.errors.length?<ul>{result.data.errors.map(row=><li key={String(row.action)}>{t(String(row.action))} · {row.count}</li>)}</ul>:
        result.data&&<p>{t('No recorded events.')}</p>}</section>
  </>
}

function EmailPage({revision,onForm}:{revision:number;onForm:(form:ControlForm)=>void}) {
  const {t}=useTranslation()
  const result=useResource<{configured:boolean;provider:string|null;status:Row|null;counters:Row[];pending:{student:number;lecturer:number}}>('/admin/email',revision)
  const info=result.data
  return <>
    <section className="panel control-panel"><h2>{t('Transactional email')}</h2>
      <Alert>{t(result.error??'')}</Alert>
      {!info&&!result.error&&<p role="status">{t('Loading ByteRival…')}</p>}
      {info&&<>
        <dl className="control-properties"><div><dt>{t('Email provider')}</dt><dd>{info.provider??t('Unavailable')}</dd></div>
          <div><dt>{t('Pending student verification')}</dt><dd>{info.pending.student}</dd></div>
          <div><dt>{t('Pending lecturer verification')}</dt><dd>{info.pending.lecturer}</dd></div>
          <div><dt>{t('Last provider event')}</dt><dd>{info.status?t(String(info.status.action)):t('Unavailable')}</dd></div></dl>
        <h3>{t('Past 7 days')}</h3>
        <ul>{info.counters.map(row=><li key={String(row.action)+row.success}>{t(String(row.action))} · {t(row.success?'Success':'Failed')} · {row.count}</li>)}</ul>
      </>}
    </section>
    <Explorer view="pending" label="Pending student verification" revision={revision} onForm={onForm}/>
    <Explorer view="email-events" label="Email activity" revision={revision} onForm={onForm}/>
  </>
}

function SignIn({onSuccess,setup,recoveryMode=false}:{onSuccess:()=>void;setup:boolean;recoveryMode?:boolean}) {
  const {t}=useTranslation()
  const [code,setCode]=useState('')
  const [operator,setOperator]=useState('')
  const [enrollment,setEnrollment]=useState<{secret:string;qr:string}>()
  const [recovery,setRecovery]=useState<string[]>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    if(!setup) return
    const supplied=new URLSearchParams(location.hash.slice(1)).get('token')
    if(supplied) {
      setCode(supplied)
      history.replaceState(history.state,'',location.pathname)
    }
  },[setup])
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true);setError('')
    const fields=Object.fromEntries(new FormData(event.currentTarget))
    try {
      if(recoveryMode) {
        const result=await api<{secret:string;qr:string;recovery:string[]}>('/admin/recovery/'+(enrollment?'finish':'prepare'),'POST',fields)
        if(enrollment) setRecovery(result.recovery)
        else setEnrollment(result)
      } else if(!setup) {
        await api('/admin/login','POST',fields)
        onSuccess()
      } else if(!enrollment) setEnrollment(await api('/admin/setup/prepare','POST',{token:code.trim(),operatorCode:operator.trim()}))
      else {
        const result=await api<{recovery:string[]}>('/admin/setup/finish','POST',{...fields,token:code.trim(),operatorCode:operator.trim()})
        setRecovery(result.recovery)
      }
    } catch(failure) {setError((failure as Error).message)}
    finally{setBusy(false)}
  }
  return <div className="control-auth-page">
    <section className="panel control-auth-card">
      <Brand/><ShieldCheck size={27}/><h1>{t(recoveryMode?'Replace your authenticator':setup?'Set up your Super Admin account':'ByteRival Control Center')}</h1>
      {recovery?<><h2>{t('Recovery codes')}</h2><p>{t('Save these single-use recovery codes in a private place.')}</p>
        <ul className="control-recovery">{recovery.map(value=><li key={value}><code>{value}</code></li>)}</ul>
        <button type="button" className="button secondary" onClick={()=>saveFile('byterival-recovery-codes.txt',recovery.join('\n'))}>{t('Download recovery codes')}</button>
        <button className="button primary" onClick={onSuccess}>{t('Open Control Center')}</button>
      </>:<form className="form-stack" onSubmit={e=>void submit(e)}>
        {!setup&&!recoveryMode&&<>
          <label>{t('Email address')}<input type="email" name="email" autoComplete="username" required/></label>
          <label>{t('Password')}<input name="password" type="password" autoComplete="current-password" required/></label>
        </>}
        {recoveryMode&&<label>{t('Password')}<input name="password" type="password" autoComplete="current-password" required/></label>}
        {setup&&!enrollment&&<>
          <label>{t('Code from your setup email')}<input value={code} onChange={e=>setCode(e.target.value)}
            autoCapitalize="none" spellCheck={false} minLength={43} maxLength={43} required/></label>
          <label>{t('Private setup code')}<input type="password" value={operator} onChange={e=>setOperator(e.target.value)}
            minLength={32} maxLength={32} required/></label>
        </>}
        {enrollment&&<><p>{t('Scan the QR code with your authenticator app.')}</p>
          <img src={enrollment.qr} width="232" height="232" alt={t('Authenticator setup QR code')}/>
          <details><summary>{t('Enter the authenticator key manually')}</summary><code>{enrollment.secret}</code></details>
          {!recoveryMode&&<PasswordFields/>}
        </>}
        {((!setup&&!recoveryMode)||enrollment)&&<label>{t(setup||recoveryMode?'Authenticator code':'Authenticator or recovery code')}<input name="code"
          inputMode={enrollment?'numeric':'text'} autoComplete="one-time-code" maxLength={enrollment?6:32}
          pattern={enrollment?'[0-9]{6}':undefined} aria-describedby={enrollment?'control-code-hint':undefined} required/></label>}
        {enrollment&&<small id="control-code-hint">{t('Enter the six digits currently shown in your authenticator app.')}</small>}
        <Alert>{t(error)}</Alert>
        <button className="button primary" disabled={busy}>{t(busy?'Please wait…':setup||recoveryMode?enrollment?'Complete setup':'Continue':'Sign in')}</button>
      </form>}
      {!recovery&&<Link to={setup?'/admin':'/'}>{t(setup?'Back to sign in':'Back to ByteRival')}</Link>}
    </section>
  </div>
}

import { AskAi } from './ask-ai'

export function ControlCenter() {
  const {t}=useTranslation()
  const location=useLocation()
  const navigate=useNavigate()
  const auth=useResource<{user:User|null}>('/admin/auth')
  const [revision,setRevision]=useState(0)
  const [form,setForm]=useState<ControlForm>()
  const [menu,setMenu]=useState(false)
  const [sessionFault,setSessionFault]=useState('')
  const page=location.pathname.split('/')[2]||'overview'
  const label=navigation.flatMap(group=>[...group.views]).find(view=>view[0]===page)?.[1]
  const refresh=()=>{setForm(undefined);setRevision(value=>value+1)}
  function entered(){auth.refresh();navigate('/admin',{replace:true})}
  async function logout() {
    try {await api('/admin/logout','POST');auth.refresh();navigate('/admin',{replace:true})}
    catch(error){setSessionFault((error as Error).message)}
  }
  const browsingRecovery=Boolean(auth.data?.user?.recovery)
  const browse=page==='setup'||!auth.data?.user||browsingRecovery
  return <div className="control-center">
    <a className="skip-link" href="#control-main">{t('Skip to content')}</a>
    <header className="control-top">
      <div className="control-bread">
        {!browse&&<button className="button secondary control-menu" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Menu size={18}/>{t('Menu')}</button>}
        <Brand/><strong className="control-top-title">{t('Control Center')}</strong></div>
      <div className="control-tools"><LanguageSelector/><ThemeControl/>
        {auth.data?.user&&<button className="button secondary" onClick={()=>void logout()}><LogOut size={16}/>{t('Sign out')}</button>}</div>
    </header>
    {browse?<main id="control-main"><Alert>{t(auth.error??'')}</Alert>
      {page==='setup'||auth.data?<SignIn key={page==='setup'?'setup':browsingRecovery?'recovery':'login'} setup={page==='setup'} recoveryMode={browsingRecovery} onSuccess={entered}/>:
        !auth.error&&<p role="status" className="control-empty">{t('Loading ByteRival…')}</p>}</main>:
      <div className="control-layout">
        <aside className={'control-sidebar'+(menu?' is-open':'')}>
          <nav aria-label={t('Control Center navigation')}>{navigation.map(group=><section key={group.title}>
            <h2>{t(group.title)}</h2>{group.views.map(([key,name,Icon])=><NavLink key={key} to={key==='overview'?'/admin':'/admin/'+key}
              end={key==='overview'} onClick={()=>{setMenu(false);setForm(undefined)}}><Icon size={17}/>{t(name)}</NavLink>)}
          </section>)}</nav>
          <div className="control-owner"><LockKeyhole size={16}/><span><strong>{t('Super Admin')}</strong><small>{auth.data?.user?.email}</small></span></div>
        </aside>
        <main id="control-main" className="control-content">
          <Alert>{t(sessionFault)}</Alert>
          {(page==='overview'||page==='analytics')?<ControlOverview analytics={page==='analytics'}/>:<>
            <h1>{t(label??'Page unavailable')}</h1>
            {page==='settings'?<SettingsPage revision={revision} onForm={setForm}/>:
              page==='learning'?<LearningControl recent={Boolean(auth.data?.user?.recent)}/>:page==='health'?<HealthPage/>:page==='email'?<EmailPage revision={revision} onForm={setForm}/>:
              page==='lecturers'?<><Explorer view="applications" label="Lecturer applications" revision={revision} onForm={setForm}/>
                <Explorer view="lecturers" label="Lecturer accounts" revision={revision} onForm={setForm}/></>:
              page==='courses'?<><Explorer view="courses" label="Courses" revision={revision} onForm={setForm}/>
                <Explorer view="groups" label="Groups" revision={revision} onForm={setForm}/></>:
              label&&<Explorer key={page} view={page} label={label} revision={revision} onForm={setForm} showTitle={false}/>}
          </>}
        </main>
      </div>}
    {!browse&&<AskAi role="admin"/>}
    {form&&<ControlDialog form={form} onClose={()=>setForm(undefined)} onSave={refresh}/>}
  </div>
}
