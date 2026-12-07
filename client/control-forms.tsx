import { useEffect, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { api, date } from './api'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { Alert } from './ui'

export type Row = Record<string, string|number|boolean|null|undefined>
type Field = { key:string; label:string; kind?:'text'|'textarea'|'checkbox'|'number'|'date'|'file'|'select'
  choices?:[string,string][]; source?:'lecturers'|'organizations'|'courses'|'roster'; target?:string; optional?:boolean; minimum?:number; maximum?:number; value?:string|number|boolean|null }
export type ControlForm = { label:string; action:string; fields:Field[]; id?:string; data?:boolean; preset?:Row; danger?:boolean }
const field=(key:string,label:string,value?:Field['value'],kind?:Field['kind']):Field=>({key,label,value,kind})
const choice=(key:string,label:string,values:[string,string][],value?:Field['value']):Field=>({key,label,choices:values,value,kind:'select'})
const source=(key:string,label:string,view:Field['source'],value?:Field['value'],optional=false):Field=>({key,label,source:view,value,kind:'select',optional})
const checkbox=(key:string,label:string,value?:Field['value'])=>field(key,label,Boolean(value),'checkbox')
const action=(label:string,name:string,fields:Field[],row?:Row,preset?:Row,danger=false):ControlForm=>
  ({label,action:name,fields,id:row?.id?String(row.id):undefined,preset,danger})
const editor=(label:string,name:string,fields:Field[],row?:Row):ControlForm=>({...action(label,name,fields,row),data:true})
const selectVisibility:[string,string][]=[['private','Private'],['public','Public']]
const groupVisibility:[string,string][]=[['private','Private group'],['closed','Enrollment closed'],['open','Accept enrollment requests']]

export function controlEditor(view:string,row?:Row):ControlForm|undefined {
  const archived=checkbox('archived','Archived',row?.archived)
  if(view==='organizations') return editor(row?'Edit organization':'Create organization','organization',[
    field('name','Organization name',row?.name),{...field('description','Description',row?.description,'textarea'),optional:true},
    {...field('website','Website',row?.website),optional:true},choice('visibility','Visibility',selectVisibility,row?.visibility??'private'),
    checkbox('enrollment','Allow enrollment',row?.enrollment),checkbox('suspended','Suspend organization',row?.suspended),archived,
  ],row)
  if(view==='courses') return editor(row?'Edit course':'Create course','course',[
    field('title','Title',row?.title),{...field('description','Description',row?.description,'textarea'),optional:true},
    field('color','Color',row?.color??'#6954b9'),source('lecturer','Lecturer','lecturers',row?.owner),
    source('organization','Organization','organizations',row?.organization_id,true),archived,
  ],row)
  if(view==='groups') return editor(row?'Edit group':'Create group','group',[
    field('name','Group name',row?.name),{...field('description','Description',row?.description,'textarea'),optional:true},
    field('color','Color',row?.color??'#5277aa'),source('course','Course','courses',row?.course_id),
    choice('visibility','Visibility',groupVisibility,row?.visibility??'private'),archived,
  ],row)
  if(view==='announcements') return editor(row?'Edit announcement':'Create announcement','announcement',[
    field('title','Title',row?.title),{...field('title_hy','Title in Armenian',row?.title_hy),optional:true},
    field('message','Message',row?.message,'textarea'),{...field('message_hy','Message in Armenian',row?.message_hy,'textarea'),optional:true},
    choice('audience','Audience',[['all','All users'],['lecturer','Lecturers'],['student','Registered users'],['guest','Guests'],['organization','Selected organization']],row?.audience??'all'),
    source('organization','Organization','organizations',row?.organization_id,true),
    {...field('publishAt','Publish time',row?.publish_at,'date'),optional:true},archived,
  ],row)
}
export function rowActions(view:string,row:Row) {
  const edit=controlEditor(view,row)
  if(edit && view!=='organizations') return [edit]
  if(edit) return [edit,action('Assign or remove lecturer','assignment',[
    source('lecturer','Lecturer','lecturers'),checkbox('assigned','Assign to organization',true),
  ],row),action('Upload logo','logo',[field('logo','Organization logo',null,'file')],row)]
  if(view==='applications' && row.status==='pending') return [
    action('Approve application','application',[],undefined,{email:row.email,decision:'approve'}),
    action('Reject application','application',[],undefined,{email:row.email,decision:'reject'},true)]
  if(view==='applications' && row.status==='unverified' || view==='pending') return [
    action('Resend verification email','verification',[],undefined,{email:row.email,role:view==='pending'?'student':'lecturer'})]
  if(view==='users'||view==='lecturers') {
    const role=view==='users'?'student':'lecturer'
    return [action(row.blocked?'Restore account access':'Suspend account','account',[],row,{role,change:row.blocked?'restore':'suspend'},!row.blocked),
      ...(!row.blocked?[action('Revoke sessions','account',[],row,{role,change:'revoke'},true),
        action('Send recovery email','account',[],row,{role,change:'recovery'})]:[])]
  }
  if(view==='enrollment' && row.status==='pending') return [
    action('Exceptional approval','enrollment',[
      {...source('record','Existing academic record','roster',undefined,true),target:String(row.id)},
      {...field('linkCode','Student linking code'),optional:true},
      checkbox('create','Create a new academic record'),
      checkbox('confirmAmbiguous','Confirm a same-name record belongs to someone else'),
    ],row,{decision:'approve'}),action('Exceptional rejection','enrollment',[{...field('message','Message for student','', 'textarea'),optional:true}],row,{decision:'reject'},true)]
  if(view==='quizzes' && row.status==='published') return [action('Restrict public access','quiz',[],row,{change:'restrict'},true),
    action('Unpublish quiz','quiz',[],row,{change:'unpublish'},true)]
  if(view==='rooms') return [action('Terminate room','room',[],row,undefined,true)]
  return []
}
export const settingsLabels:Record<string,string>={
  independent:'Public student registration',lecturerApplications:'Lecturer applications',guests:'Allow guests',
  studentLive:'Student Live Hosting',discovery:'Organization discovery',enrollment:'Open enrollment requests',
  maintenance:'Maintenance mode',roomPlayers:'Players per room',studentRooms:'Active rooms per student',
}
export function settingsForm(values:Row):ControlForm {
  return action('Save platform settings','settings',Object.entries(settingsLabels).map(([key,label])=>
    typeof values[key]==='number'?{...field(key,label,values[key],'number'),minimum:key==='roomPlayers'?2:1,maximum:key==='roomPlayers'?100:5}:
      checkbox(key,label,values[key])))
}

function RecordSelect({ item }: {item:Field}) {
  const {t}=useTranslation()
  const [search,setSearch]=useState('')
  const [selected,setSelected]=useState(String(item.value??''))
  const path=item.source==='roster'?'/admin/enrollment/'+item.target+'/roster':'/admin/list/'+item.source
  const result=useResource<{rows:Row[]}>(path+'?'+new URLSearchParams({q:search,status:'active'}))
  const choices=result.data?.rows??[]
  return <div className="control-select">
    <label>{t('Search {0}',t(item.label))}<input value={search} onChange={e=>setSearch(e.target.value)} maxLength={100}/></label>
    <label>{t(item.label)}<select name={item.key} value={selected} onChange={e=>setSelected(e.target.value)} required={!item.optional}>
      <option value="">{t(item.optional?'None':'Select a record')}</option>
      {selected&&!choices.some(row=>String(row.id)===selected)&&<option value={selected}>{t('Current selection')}</option>}
      {choices.map(row=><option key={String(row.id)} value={String(row.id)}>{row.title??row.name}</option>)}
    </select></label>
  </div>
}
function dateTime(value:Field['value']) {
  if(typeof value!=='number') return ''
  const local=new Date(value)
  local.setMinutes(local.getMinutes()-local.getTimezoneOffset())
  return local.toISOString().slice(0,16)
}

function FieldInput({item}:{item:Field}) {
  const {t}=useTranslation()
  if(item.source) return <RecordSelect item={item}/>
  if(item.kind==='checkbox') return <label className="checkbox-label"><input type="checkbox" name={item.key} defaultChecked={Boolean(item.value)}/>{t(item.label)}</label>
  if(item.kind==='select') return <label>{t(item.label)}<select name={item.key} defaultValue={String(item.value??'')} required={!item.optional}>
    {item.choices?.map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}</select></label>
  if(item.kind==='textarea') return <label>{t(item.label)}<textarea name={item.key} defaultValue={String(item.value??'')} maxLength={1200} required={!item.optional}/></label>
  if(item.kind==='file') return <label>{t(item.label)}<input name={item.key} type="file" accept="image/png,image/jpeg,image/webp" required /></label>
  return <label>{t(item.label)}<input name={item.key} type={item.kind==='date'?'datetime-local':item.kind==='number'?'number':'text'}
    defaultValue={item.kind==='date'?dateTime(item.value):String(item.value??'')} required={!item.optional} min={item.minimum} max={item.maximum}
    maxLength={item.kind==='date'||item.kind==='number'?undefined:300} spellCheck={item.key!=='linkCode'}/></label>
}

function payload(form:ControlForm,fields:FormData) {
  const values:Row={...form.preset}
  for (const item of form.fields) {
    const value=String(fields.get(item.key)??'').trim()
    if(item.kind==='checkbox') values[item.key]=fields.has(item.key)
    else if(item.kind==='number') values[item.key]=Number(value)
    else if(item.kind==='date') values[item.key]=value?new Date(value).getTime():null
    else if(!value && ['organization','website'].includes(item.key)) values[item.key]=null
    else if(value || !['linkCode','record'].includes(item.key)) values[item.key]=value
  }
  return form.data?{id:form.id,data:values}:{...values,id:form.id}
}

export function ControlDialog({ form,onClose,onSave }: {form:ControlForm;onClose:()=>void;onSave:()=>void}) {
  const {t}=useTranslation()
  const dialog=useRef<HTMLDialogElement>(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [step,setStep]=useState(false)
  useEffect(()=>{ dialog.current?.showModal() },[])
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields=new FormData(event.currentTarget)
    const reason=String(fields.get('reason')??'')
    setBusy(true);setError('')
    try {
      if(step) await api('/admin/reauthenticate','POST',{password:fields.get('password'),code:fields.get('code')})
      if(form.action==='logo') {
        const file=fields.get('logo') as File
        const response=await fetch('/api/admin/organizations/'+form.id+'/logo',{method:'PUT',body:file,
          headers:{'Content-Type':file.type,'X-Admin-Confirm':'true','X-Admin-Reason':encodeURIComponent(reason)}})
        if(!response.ok) throw Error((await response.json()).error)
      } else await api('/admin/changes','POST',{action:form.action,payload:payload(form,fields),
        confirm:fields.has('confirm'),reason})
      onSave()
    } catch(error) {
      const message=(error as Error).message
      if(message==='Confirm your password and authenticator code first.') setStep(true)
      else setError(message)
    } finally {setBusy(false)}
  }
  return <dialog ref={dialog} className="control-dialog" aria-labelledby="control-dialog-title"
    onCancel={event=>{event.preventDefault();if(!busy) onClose()}}>
    <header><h2 id="control-dialog-title">{t(form.label)}</h2><button type="button" className="icon-button"
      aria-label={t('Close')} onClick={onClose} disabled={busy}><X size={20}/></button></header>
    <form className="form-stack" onSubmit={e=>void submit(e)}>
      {form.fields.map(item=><FieldInput key={item.key} item={item}/>)}
      <label>{t('Administrative reason')}<textarea name="reason" minLength={5} maxLength={240} required/></label>
      <label className="checkbox-label"><input type="checkbox" name="confirm" required/>{t('I confirm this administrative action')}</label>
      {step && <fieldset className="control-reauth"><legend>{t('Confirm your identity')}</legend>
        <label>{t('Password')}<input type="password" autoComplete="current-password" name="password" required/></label>
        <label>{t('Authenticator code')}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required/></label>
      </fieldset>}
      <Alert>{t(error)}</Alert>
      <footer><button type="button" className="button secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button>
        <button className={'button '+(form.danger?'danger':'primary')} disabled={busy}>{t(busy?'Please wait…':'Confirm')}</button></footer>
    </form>
  </dialog>
}

export function DetailsDialog({view,row,onClose}:{view:string;row:Row;onClose:()=>void}) {
  const {t}=useTranslation()
  const ref=useRef<HTMLDialogElement>(null)
  const content=useResource<{groups?:Row[];recent?:Row[];assigned?:Row[]}>('/admin/'+view+'/'+row.id)
  useEffect(()=>{ref.current?.showModal()},[])
  return <dialog ref={ref} className="control-dialog" aria-labelledby="control-detail-title" onCancel={event=>{event.preventDefault();onClose()}}>
    <header><h2 id="control-detail-title">{row.name}</h2><button type="button" className="icon-button" onClick={onClose} aria-label={t('Close')}><X size={20}/></button></header>
    {view==='organizations'&&Boolean(row.logo)&&<img alt={t('Organization logo')} className="control-org-image" src={'/api/admin/organizations/'+row.id+'/logo'}/>}
    <Alert>{t(content.error??'')}</Alert>
    {!content.data&&!content.error&&<p role="status">{t('Loading ByteRival…')}</p>}
    {content.data&&<div className="control-detail">
      {view==='users'&&<><h3>{t('Approved groups')}</h3><ul>{content.data.groups?.map(group=><li key={String(group.id)}>{group.course} · {group.name}</li>)}</ul>
        <h3>{t('Account activity')}</h3><ul>{content.data.recent?.map((event,i)=><li key={i}>{t(String(event.action))} · {date(Number(event.created))}</li>)}</ul></>}
      {view==='organizations'&&<><h3>{t('Assigned lecturers')}</h3><ul>{content.data.assigned?.map(person=><li key={String(person.id)}>{person.name} · {person.email}</li>)}</ul></>}
    </div>}
  </dialog>
}
