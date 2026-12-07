import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, Building2, GraduationCap, Radio, Users } from 'lucide-react'
import { api, date } from './api'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { Alert, Header } from './ui'
import './enrollment.css'

type Choice = { organization_id: string; organization: string; course_id: string; course: string; group_id: string; group_name: string; visibility: string }
type Request = { id: string; status: string; created: number; reviewed?: number; reason?: string; organization?: string; course: string; group_name: string }
type Review = Request & { email: string; name: string; verified: number | null }
const labels: Record<string, string> = { pending: 'Pending approval', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' }

export function Enrollment() {
  const { t } = useTranslation()
  const groups = useResource<Choice[]>('/student/enrollment/groups')
  const requests = useResource<Request[]>('/student/enrollment/requests')
  const [organization,setOrganization] = useState('')
  const [course,setCourse] = useState('')
  const [group,setGroup] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const rows = groups.data ?? []
  const organizations = new Map(rows.map(row => [row.organization_id,row.organization]))
  const courses = new Map(rows.filter(row => row.organization_id===organization).map(row=>[row.course_id,row.course]))
  const eligible = rows.filter(row => row.course_id===course && row.organization_id===organization)
  const choice = eligible.find(row=>row.group_id===group)
  async function update(request?: string) {
    setBusy(true);setError('')
    try {
      if (request) await api('/student/enrollment/requests/'+request,'DELETE')
      else await api('/student/enrollment/requests','POST',{group})
      requests.refresh()
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  return <div className="universe-stack enrollment">
    <section className="panel enrollment-hero">
      <div><p className="guest-eyebrow"><GraduationCap size={18} /> {t('Student Universe')}</p>
      <h1>{t('Join your classroom')}</h1><p>{t('Find a group and request access from its lecturer.')}</p></div>
      <Link className="button secondary" to="/student/practice"><BookOpen size={17} />{t('Continue to practice')}</Link>
    </section>
    <div className="enrollment-columns">
      <section className="panel universe-card">
        <h2><Building2 size={20} /> {t('Join a Group')}</h2>
        {!groups.data && !groups.error && <p role="status">{t('Loading ByteRival…')}</p>}
        {groups.data?.length===0 && <p>{t('No organizations are currently accepting student requests.')}</p>}
        <form className="form-stack" onSubmit={(event)=> {event.preventDefault(); void update()}}>
          <label>{t('Organization')}<select aria-label={t('Organization')} value={organization} onChange={e=>{setOrganization(e.target.value);setCourse('');setGroup('')}}>
            <option value="">{t('Choose an organization')}</option>
            {[...organizations].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          <label>{t('Course')}<select aria-label={t('Course')} value={course} disabled={!organization} onChange={e=>{setCourse(e.target.value);setGroup('')}}>
            <option value="">{t('Choose a course')}</option>
            {[...courses].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          <label>{t('Group')}<select aria-label={t('Group')} value={group} disabled={!course} onChange={e=>setGroup(e.target.value)}>
            <option value="">{t('Choose a group')}</option>
            {eligible.map(row=><option key={row.group_id} value={row.group_id}>{row.group_name}{row.visibility==='closed'?' · '+t('Enrollment closed'):''}</option>)}</select></label>
          <button className="button primary" disabled={busy || choice?.visibility!=='open'}>{t('Send join request')}</button>
        </form>
      </section>
      <section className="panel universe-card">
        <h2><Users size={20} /> {t('Enrollment Requests')}</h2>
        {requests.data?.length===0 && <p>{t('Your enrollment requests will appear here.')}</p>}
        <ul className="universe-list">{requests.data?.map(row=><li key={row.id}>
          <div><strong>{row.group_name}</strong><small>{[row.organization,row.course].filter(Boolean).join(' · ')} · {date(row.created)}</small>
            {row.reason && <p>{row.reason}</p>}</div>
          <div><span className="enrollment-status" data-status={row.status}>{t(labels[row.status]??row.status)}</span>
            {row.status==='pending' && <button className="button secondary" disabled={busy} onClick={()=>void update(row.id)}>{t('Cancel request')}</button>}</div>
        </li>)}</ul>
        <button className="button secondary" onClick={()=>requests.refresh()}>{t('Refresh requests')}</button>
      </section>
    </div>
    <Alert>{t(error||groups.error||requests.error||'')}</Alert>
  </div>
}

export function StudentRequests() {
  const { t } = useTranslation()
  const data = useResource<{requests:Review[];roster:{id:string;name:string}[]}>('/student-requests')
  const [search,setSearch] = useState('')
  const [status,setStatus] = useState('pending')
  const [active,setActive] = useState<string>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const refresh = data.refresh
  useEffect(()=>{ const timer=window.setInterval(()=>{ if (!document.hidden) refresh() },8000);return()=>window.clearInterval(timer) },[refresh])
  const rows = data.data?.requests ?? []
  const shown=rows.filter(row=>(!status || row.status===status) && [row.name,row.email,row.group_name,row.course].some(value=>value.toLowerCase().includes(search.trim().toLowerCase())))
  async function review(event:FormEvent<HTMLFormElement>, id:string) {
    event.preventDefault()
    const fields=new FormData(event.currentTarget)
    const decision=((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value
    setBusy(true);setError('')
    try {
      await api('/student-requests/'+id,'PUT', decision==='reject'?{decision,reason:fields.get('reason')}:
        {decision:'approve',record:fields.get('record')||undefined,create:fields.get('create')==='yes',
          confirmAmbiguous:fields.get('confirmAmbiguous')==='yes',
          linkCode:fields.get('linkCode')||undefined})
      setActive(undefined);refresh()
    } catch (failure) { setError((failure as Error).message) }
    finally {setBusy(false)}
  }
  return <div className="universe-stack enrollment">
    <Header title={t('Student Requests')} description={t('Review verified requests for groups you manage.')} />
    <section className="panel universe-card">
      <div className="enrollment-toolbar">
        <strong>{t('Pending approval')} · {rows.filter(row=>row.status==='pending').length}</strong>
        <label>{t('Search')}<input value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <label>{t('Status')}<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">{t('All')}</option>
          {Object.entries(labels).map(([key,name])=><option value={key} key={key}>{t(name)}</option>)}</select></label>
      </div>
      {!shown.length && data.data && <p>{t('No requests match these filters.')}</p>}
      <Alert>{t(error||data.error||'')}</Alert>
      <ul className="universe-list">{shown.map(row=><li className="enrollment-review" key={row.id}>
        <div><strong>{row.name}</strong><small>{row.email} · {t(row.verified?'Email verified':'Email unverified')}</small>
          <small>{[row.organization,row.course,row.group_name].filter(Boolean).join(' · ')} · {date(row.created)}</small>
          {row.reason && <p>{row.reason}</p>}</div>
        <span className="enrollment-status" data-status={row.status}>{t(labels[row.status]??row.status)}</span>
        {row.status==='pending' && <button className="button secondary" onClick={()=>{setActive(active===row.id?undefined:row.id);setError('')}}>{t('Review request')}</button>}
        {active===row.id && <form className="form-stack enrollment-review-form" onSubmit={e=>void review(e,row.id)}>
          <p>{t('Use the student’s existing record when available. Creating a new record requires your confirmation.')}</p>
          <label>{t('Existing academic record')}<select name="record" aria-label={t('Existing academic record')}><option value="">{t('Use the existing link if already verified')}</option>
            {data.data?.roster.map(person=><option key={person.id} value={person.id}>{person.name} · {person.id.slice(0,8)}</option>)}</select></label>
          <label>{t('Student linking code')}<input name="linkCode" maxLength={43} autoComplete="off"/></label>
          <label className="checkbox-label"><input type="checkbox" name="create" value="yes"/>{t('I confirmed this student needs a new academic record')}</label>
          {data.data?.roster.some(person=>person.name.toLowerCase().trim()===row.name.toLowerCase().trim()) &&
            <label className="checkbox-label"><input type="checkbox" name="confirmAmbiguous" value="yes"/>{t('I checked the matching names and confirmed they are different people')}</label>}
          <label>{t('Rejection reason (optional)')}<input name="reason" maxLength={300}/></label>
          <div className="universe-tools"><button className="button primary" value="approve" disabled={busy}>{t('Approve')}</button>
          <button className="button secondary" value="reject" disabled={busy}>{t('Reject')}</button></div>
        </form>}
      </li>)}</ul>
    </section>
  </div>
}
type Organization = { id:string;name:string;description:string;archived:number;manager:number }
export function Organizations() {
  const { t }=useTranslation()
  const data=useResource<{organizations:Organization[];courses:{id:string;title:string;organization_id:string|null}[];
    groups:{id:string;name:string;course:string;visibility:string}[];admin:boolean}>('/organization-management')
  const [selected,setSelected]=useState<Organization>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  async function task(path:string, payload:object, method='PUT') {
    setBusy(true);setError('')
    try {await api(path,method,payload);data.refresh()} catch (e) {setError((e as Error).message)}
    finally{setBusy(false)}
  }
  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields=new FormData(event.currentTarget)
    void task('/organization-management'+(selected?'/'+selected.id:''),{name:fields.get('name'),description:fields.get('description'),archived:fields.get('archived')==='on'},selected?'PUT':'POST')
  }
  const catalog=data.data?.organizations??[]
  return <div className="universe-stack enrollment">
    <Header title={t('Organizations')} />
    <Alert>{t(error||data.error||'')}</Alert>
    <div className="enrollment-columns">
      <section className="panel universe-card">
        <h2>{t(selected?'Edit organization':'Create organization')}</h2>
        {selected && <button className="button secondary" onClick={()=>setSelected(undefined)}>{t('Done')}</button>}
        {(data.data?.admin || selected?.manager) && <form key={selected?.id??'new'} className="form-stack" onSubmit={save}>
          <label>{t('Organization name')}<input name="name" required maxLength={100} defaultValue={selected?.name}/></label>
          <label>{t('Description')}<textarea name="description" maxLength={300} defaultValue={selected?.description}/></label>
          {selected && <label className="checkbox-label"><input type="checkbox" name="archived" defaultChecked={Boolean(selected.archived)}/>{t('Archived')}</label>}
          <button className="button primary" disabled={busy}>{t('Save')}</button>
        </form>}
        <ul className="universe-list">{catalog.map(row=><li key={row.id}><strong>{row.name}</strong>
          {!!row.manager && <button className="button secondary" onClick={()=>setSelected(row)}>{t('Edit')}</button>}</li>)}</ul>
        {!!selected?.manager && <form className="form-stack" onSubmit={event=>{
          event.preventDefault()
          const fields=new FormData(event.currentTarget)
          void task('/organization-management/'+selected.id+'/lecturers',{email:fields.get('email'),role:fields.get('role')})
        }}>
          <h3>{t('Manage organization lecturers')}</h3>
          <label>{t('Lecturer email')}<input name="email" type="email" required/></label>
          <label>{t('Role')}<select name="role"><option value="lecturer">{t('Lecturer')}</option>
            {data.data?.admin && <option value="manager">{t('Organization manager')}</option>}<option value="remove">{t('Remove access')}</option></select></label>
          <button className="button secondary" disabled={busy}>{t('Save')}</button>
        </form>}
      </section>
      <section className="panel universe-card">
        <h2>{t('Course and group discovery')}</h2>
        <div className="form-stack">
          {data.data?.courses.map(course=><label key={course.id}>{course.title}
            <select disabled={busy} value={course.organization_id??''} onChange={e=>void task('/courses/'+course.id+'/organization',{organization:e.target.value||null})}>
              <option value="">{t('No organization')}</option>{catalog.filter(row=>!row.archived||row.id===course.organization_id).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
            </select></label>)}
          {data.data?.groups.map(group=><label key={group.id}>{group.course} · {group.name}
            <select value={group.visibility} disabled={busy} onChange={e=>void task('/groups/'+group.id+'/discovery',{visibility:e.target.value})}>
              <option value="private">{t('Private group')}</option><option value="closed">{t('Enrollment closed')}</option>
              <option value="open">{t('Accept enrollment requests')}</option></select></label>)}
        </div>
      </section>
    </div>
  </div>
}

export function StudentLive() {
  const {t}=useTranslation()
  const source=useResource<{quizzes:{id:string;title:string;guests:number}[];rooms:{id:string;title:string;pin:string;phase:string;host:number}[]}>('/student/live')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  async function create(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields=new FormData(event.currentTarget)
    setBusy(true);setError('')
    try {const room=await api<{id:string}>('/student/live','POST',{quiz:fields.get('quiz'),audience:fields.get('audience')})
      window.location.assign('/student-host/'+room.id)
    } catch (failure) {setError((failure as Error).message)} finally {setBusy(false)}
  }
  return <div className="universe-stack enrollment">
    <section className="panel enrollment-hero"><div><p className="guest-eyebrow"><Radio size={18}/> {t('Practice Arena')}</p>
      <h1>{t('Host a Live Quiz')}</h1><p>{t('Practice results do not affect official academic points.')}</p></div></section>
    <Alert>{t(error||source.error||'')}</Alert>
    <section className="panel universe-card">
      {source.data?.quizzes.length ? <form className="form-stack" onSubmit={e=>void create(e)}>
        <label>{t('Quiz')}<select name="quiz" aria-label={t('Quiz')} required><option value="">{t('Choose a quiz')}</option>
          {source.data.quizzes.map(quiz=><option key={quiz.id} value={quiz.id}>{quiz.title}{quiz.guests?' · '+t('Guests allowed'):''}</option>)}</select></label>
        <label>{t('Room access')}<select name="audience" aria-label={t('Room access')}><option value="registered">{t('Verified students')}</option>
          <option value="guest">{t('Allow guests')}</option></select></label>
        <button className="button primary" disabled={busy}>{t('Create practice room')}</button>
      </form>:<p>{t('No public quizzes allow student hosting yet.')}</p>}
      <Link to="/student/practice">{t('Find group practice quizzes')}</Link>
    </section>
    <section className="panel universe-card"><h2>{t('My Live Rooms')}</h2><ul className="universe-list">
      {source.data?.rooms.map(room=><li key={room.id}><Link to={(room.host?'/student-host/':'/play/')+room.id}>{room.title}</Link><span>{t(room.phase)}</span></li>)}</ul></section>
  </div>
}
