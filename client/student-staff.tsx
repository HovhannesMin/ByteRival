import { BoardMetricControl, BoardValue } from './ranking'
import type { LeaderboardMetric } from '../shared/ranking'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, date } from './api'
import { LeaderRows } from './admin'
import { RosterImport } from './academy'
import { useTranslation } from './i18n'
import { ShareLeaderboard } from './leaderboard-share'
import { useResource, useWorkspace } from './state'
import { Alert, Copy, Empty, Header, Modal } from './ui'
import type { Leader } from '../shared/model'

const invitationStates: Record<string,string> = {
  none:'Not invited', pending:'Invitation pending', verifying:'Email verification pending',
  active:'Account active', expired:'Invitation expired', revoked:'Invitation revoked',
}
type AccountRow = { id:string; name:string; email:string|null; archived:number; verified_account:string|null;
  invitation_status:string; recipient:string|null }
export function StudentAccounts() {
  const { t } = useTranslation()
  const source = useResource<AccountRow[]>('/student-accounts')
  const [selected,setSelected] = useState<AccountRow>()
  const [invite,setInvite] = useState<AccountRow>()
  const [link,setLink] = useState('')
  const [search,setSearch] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [selection,setSelection] = useState<string[]>([])
  const [batch,setBatch] = useState(false)
  const [links,setLinks] = useState<{student:string;link:string}[]>([])
  function run(work:() => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    void work().catch((failure) => setError((failure as Error).message)).finally(() => setBusy(false))
  }
  function updateLink(row:AccountRow, data?:object) {
    run(async () => {
      await api('/student-accounts/'+row.id+'/verification',data?'PUT':'DELETE',data)
      setSelected(undefined)
      source.refresh()
    })
  }
  function openInvite(row:AccountRow) { setLink(''); setError(''); setInvite(row) }
  const visible = source.data?.filter((student) => student.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  const chosen = (source.data ?? []).filter((student) => selection.includes(student.id))
  return <div className="universe-stack">
    <Header title={t('Student Accounts')} description={t('Invite students to activate their roster account or link an existing account with their consent.')} />
    <label>{t('Search')}<input value={search} onChange={(e) => setSearch(e.target.value)} /></label>
    <Alert>{t((!selected && !invite && !batch && error) || source.error || '')}</Alert>
    <button className="button secondary" type="button" disabled={!selection.length || selection.length>20}
      onClick={() => { setError('');setLinks([]);setBatch(true) }}>{t('Create selected invitations')} ({selection.length})</button>
    <ul className="panel universe-card universe-list">{visible?.map((student) =>
      <li key={student.id}>
        <div><strong>{student.name}</strong><small>{student.archived ? t('Archived') : student.verified_account ? t('Verified account') : student.email ?? t(invitationStates[student.invitation_status] ?? 'Not invited')}</small>
          {student.verified_account && <code>{student.verified_account}</code>}
        </div>
        {!student.archived && !student.email && <div className="universe-tools">
          {student.verified_account ? <button className="button secondary" disabled={busy} onClick={() => {
            if (window.confirm(t('Remove the account link?'))) updateLink(student)
          }}>{t('Remove verification')}</button> : <>
            <label className="checkbox-label"><input type="checkbox" checked={selection.includes(student.id)}
              aria-label={t('Select student {0}',student.name)}
              onChange={(event) => setSelection(event.target.checked?[...selection,student.id]:selection.filter((id) => id!==student.id))} />{t('Select')}</label>
            <button className="button secondary" disabled={busy} onClick={() => openInvite(student)}>
              {t(student.recipient ? 'Manage invitation' : 'Invite student')}
            </button>
            <button className="button primary" disabled={busy} onClick={() => { setError('');setSelected(student) }}>{t('Link student ID')}</button>
          </>}
        </div>}
      </li>)}</ul>
    {selected && <Modal title={t('Link student ID')} close={() => setSelected(undefined)}>
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault()
        updateLink(selected,Object.fromEntries(new FormData(event.currentTarget)))
      }}>
        <strong>{selected.name}</strong>
        <label>{t('Student account ID')}<input name="accountId" required minLength={36} maxLength={36} autoComplete="off" /></label>
        <label>{t('Student linking code')}<input name="linkCode" required minLength={43} maxLength={43} autoComplete="off" /></label>
        <Alert>{t(error)}</Alert>
        <button className="button primary" disabled={busy}>{t('Verify student account')}</button>
      </form>
    </Modal>}
    {invite && <Modal title={t('Student invitation')} close={() => setInvite(undefined)}>
      <strong>{invite.name}</strong>
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const submitter = (event.nativeEvent as SubmitEvent).submitter
        run(async () => {
          const result = await api<{link:string;sent:boolean}>('/student-accounts/'+invite.id+'/invitation','POST',
            {email:data.get('email'),send:submitter?.getAttribute('value')==='send'})
          setLink(result.link)
          setInvite({...invite, recipient:String(data.get('email')), invitation_status:'pending'})
          source.refresh()
        })
      }}>
        <label>{t('Student email address')}<input name="email" type="email" defaultValue={invite.recipient ?? ''} required autoComplete="off" /></label>
        <div className="universe-tools">
          <button className="button primary" disabled={busy}>{t('Generate activation link')}</button>
          <button className="button secondary" value="send" disabled={busy}>{t(invite.recipient ? 'Resend invitation' : 'Send invitation email')}</button>
        </div>
      </form>
      {link && <div className="account-invite"><label>{t('Activation link')}<input readOnly value={link} /></label><Copy value={link} label={t('Copy activation link')} /></div>}
      {invite.recipient && invite.invitation_status!=='revoked' && <button className="button secondary" disabled={busy} onClick={() => {
        run(async () => {
          await api('/student-accounts/'+invite.id+'/invitation','DELETE')
          setInvite(undefined);source.refresh()
        })
      }}>{t('Revoke invitation')}</button>}
      <Alert>{t(error)}</Alert>
    </Modal>}
    {batch && <Modal title={t('Create selected invitations')} close={() => setBatch(false)}>
      {links.length ? <div className="account-invite">{links.map((row) => <div key={row.student}>
        <strong>{chosen.find((student) => student.id===row.student)?.name}</strong> <Copy value={row.link} label={t('Copy activation link')} />
      </div>)}</div> : <form className="form-stack" onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        run(async () => {
          setLinks(await api('/student-accounts/invitations','POST',{
            invitations:chosen.map((row) => ({student:row.id,email:data.get(row.id)})),
          }))
          source.refresh()
        })
      }}>
        {chosen.map((row) => <label key={row.id}>{row.name}<input name={row.id} type="email" defaultValue={row.recipient ?? ''} required /></label>)}
        <button className="button primary" disabled={busy}>{t('Generate activation links')}</button>
      </form>}
      <Alert>{t(error)}</Alert>
    </Modal>}
  </div>
}
export function PracticePermissions() {
  const { t } = useTranslation()
  const { data } = useWorkspace()
  const publicSource = useResource<{ quiz_id: string; changed: number }[]>('/public-practice')
  const guestSource = useResource<string[]>('/guest-permissions')
  const source = useResource<{ quiz_id: string; group_id: string; solo: number; multiplayer: number; changed: number }[]>('/practice-permissions')
  const [quiz, setQuiz] = useState('')
  const [group, setGroup] = useState('')
  const [mode, setMode] = useState('none')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = data.quizzes.find((item) => item.id === quiz)
  const current = source.data?.find((row) => row.quiz_id === quiz && row.group_id === group)
  const publicGrant = publicSource.data?.find((row) => row.quiz_id === quiz)
  const guestGranted = Boolean(guestSource.data?.includes(quiz))
  async function updateGuest(enabled: boolean) {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      await api('/guest-permissions/' + quiz, 'PUT', { enabled })
      guestSource.refresh()
      setStatus(t(enabled ? 'Guest access enabled.' : 'Guest access removed.'))
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  const groups = data.groups.filter((item) => item.course_id === selected?.course_id && !item.archived)
  return <div className="universe-stack">
    <Header title={t('Practice Permissions')} description={t('Practice shares questions and answers with eligible students. Keep future assessments classroom-only.')} />
    <form className="panel universe-card" onSubmit={async (event) => {
      event.preventDefault()
      setError('')
      setStatus('')
      setBusy(true)
      try {
        await api('/practice-permissions/' + quiz + '/' + group, 'PUT', {
          solo: mode === 'solo' || mode === 'both', multiplayer: mode === 'private' || mode === 'both',
        })
        setStatus(t('Practice permission saved.'))
        source.refresh()
      } catch (error) { setError((error as Error).message) }
      finally { setBusy(false) }
    }}>
      <div className="universe-filters">
        <label>{t('Quiz')}<select required value={quiz} onChange={(event) => { setQuiz(event.target.value); setGroup(''); setStatus(''); setMode('none') }}>
          <option value="">{t('Choose quiz')}</option>{data.quizzes.filter((item) => item.status === 'published').map((item) =>
            <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></label>
        <label>{t('Group')}<select required value={group} onChange={(event) => {
          setGroup(event.target.value)
          const row = source.data?.find((item) => item.quiz_id === quiz && item.group_id === event.target.value)
          setMode(row?.solo ? row.multiplayer ? 'both' : 'solo' : row?.multiplayer ? 'private' : 'none')
          setStatus('')
        }}>
          <option value="">{t('Choose group')}</option>{groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>{t('Practice access')}<select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="none">{t('Classroom Only')}</option><option value="solo">{t('Allow Solo Practice')}</option>
          <option value="private">{t('Allow Student Private Rooms')}</option><option value="both">{t('Allow Both Practice Modes')}</option>
        </select></label>
      </div>
      {Boolean(current?.changed) && <p>{t('Publish practice access again to share the updated quiz version.')}</p>}
      <Alert>{error || source.error}</Alert><p role="status">{status}</p>
      <button className="button primary" disabled={!quiz || !group || busy}>{t('Save practice access')}</button>
    </form>
    {quiz && <section className="panel universe-card">
      <h2>{t('Public practice library')}</h2>
      <p>{t('Share this quiz for solo practice with students who do not belong to a group.')}</p>
      <div className="universe-tools">
        <button className="button secondary" disabled={busy || Boolean(publicGrant && !publicGrant.changed)} onClick={async () => {
          setBusy(true)
          setError('')
          try { await api('/public-practice/' + quiz, 'PUT', { enabled: true }); publicSource.refresh() }
          catch (error) { setError((error as Error).message) }
          finally { setBusy(false) }
        }}>{t(publicGrant?.changed ? 'Publish updated practice quiz' : 'Allow public solo practice')}</button>
        {publicGrant && <button className="button secondary" disabled={busy} onClick={async () => {
          setBusy(true)
          setError('')
          try { await api('/public-practice/' + quiz, 'PUT', { enabled: false }); publicSource.refresh() }
          catch (error) { setError((error as Error).message) }
          finally { setBusy(false) }
        }}>{t('Remove public practice access')}</button>}
      </div>
      <Alert>{publicSource.error}</Alert>
    </section>}
    {quiz && <section className="panel universe-card">
      <h2>{t('Public Guest Practice')}</h2>
      <p>{t('Share this published quiz with anyone in Guest Mode. Edits require renewed approval.')}</p>
      <div className="universe-tools">
        <button className="button secondary" disabled={busy || guestGranted || !guestSource.data}
          onClick={() => void updateGuest(true)}>{t('Allow Guest Mode access')}</button>
        <button className="button secondary" disabled={busy || !guestSource.data}
          onClick={() => void updateGuest(false)}>{t('Remove Guest Mode access')}</button>
        {guestGranted && <strong>{t('Guest access enabled.')}</strong>}
      </div>
      <Alert>{guestSource.error}</Alert>
    </section>}
  </div>
}
export function PracticeRooms() {
  const { t } = useTranslation()
  const source = useResource<{ id: string; title: string; group: string; kind: string; mode: string; phase: string; created: number; players: number }[]>('/practice-rooms')
  return <div className="universe-stack">
    <Header title={t('Practice Rooms')} description={t('Recent practice sessions in your groups.')} actions={<button className="button secondary" onClick={source.refresh}>{t('Refresh')}</button>} />
    <Alert>{source.error}</Alert>
    {source.data?.length === 0 && <Empty title={t('No practice sessions yet')} />}
    <ul className="panel universe-card universe-list">{source.data?.map((row) => <li key={row.id}>
      <div><strong>{row.title}</strong><small>{row.group} · {date(row.created)}</small></div>
      <span>{t(row.kind === 'solo' ? 'Solo Practice' : 'Private Room')} · {t(row.phase)} · {row.players} {t('players')}</span>
    </li>)}</ul>
  </div>
}
type Archive = { id: string; name: string; kind: string }
type Deletion = { allowed: boolean; references: { name: string; count: number }[] }
export function ArchiveTrash() {
  const { t } = useTranslation()
  const workspace = useWorkspace()
  const source = useResource<Archive[]>('/archive')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [check, setCheck] = useState<(Archive & Deletion)>()
  const [entry, setEntry] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(work: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try { await work(); source.refresh(); workspace.refresh() }
    catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  const items = source.data?.filter((row) => (!kind || row.kind === kind) && row.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  return <div className="universe-stack">
    <Header title={t('Archive & Trash')} />
    <div className="universe-filters">
      <label>{t('Search')}<input value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <label>{t('Type')}<select value={kind} onChange={(event) => setKind(event.target.value)}>
        <option value="">{t('All types')}</option>
        {['Students', 'Groups', 'Courses', 'Quizzes'].map((key) => <option key={key} value={key.toLowerCase()}>{t(key)}</option>)}
      </select></label>
    </div>
    <Alert>{!check && error || source.error}</Alert>
    {items?.length === 0 && <Empty title={t('No archived records')} />}
    <ul className="panel universe-card universe-list">{items?.map((row) => <li key={row.id}>
      <strong>{row.name}</strong>
      <div className="universe-tools">
        <button className="button secondary" disabled={busy} onClick={() => void save(() =>
          api('/' + row.kind + '/' + row.id + '/archive', 'PATCH', { archived: false }))}>{t('Restore')}</button>
        <button className="button secondary" disabled={busy} onClick={() => void save(async () => {
          setEntry('')
          setCheck({ ...row, ...await api<Deletion>('/archive/' + row.kind + '/' + row.id) })
        })}>{t('Permanent Delete')}</button>
      </div>
    </li>)}</ul>
    {check && <Modal title={t('Permanent Delete')} close={() => { setCheck(undefined); setError('') }}>
      <div className="form-stack"><strong>{check.name}</strong>
        {check.allowed ? <>
          <p>{t('This action cannot be undone.')}</p>
          <label>{t('Type DELETE to confirm')}<input value={entry} onChange={(event) => setEntry(event.target.value)} /></label>
          <button className="button danger" disabled={entry !== 'DELETE' || busy} onClick={() => void save(async () => {
            await api('/archive/' + check.kind + '/' + check.id, 'DELETE', { confirmation: entry })
            setCheck(undefined)
          })}>{t('Permanent Delete')}</button>
        </> : <>
          <p>{t('This record has dependencies and must remain archived.')}</p>
          <ul>{check.references.map((ref) => <li key={ref.name}>{t(ref.name)} · {ref.count}</li>)}</ul>
        </>}
        <Alert>{error}</Alert>
      </div>
    </Modal>}
  </div>
}
export function ImportStudents() {
  const { t } = useTranslation()
  const { data, refresh } = useWorkspace()
  const [groupId, setGroup] = useState('')
  const [open, setOpen] = useState(false)
  const [codes, setCodes] = useState<{ display_name: string; code: string }[]>([])
  const group = data.groups.find((row) => row.id === groupId)
  return <div className="universe-stack">
    <Header title={t('Import Students')} description={t('Preview duplicates and rows requiring review before saving a roster.')} />
    <div className="panel universe-card">
      <label>{t('Group')}<select value={groupId} onChange={(event) => { setGroup(event.target.value); setCodes([]) }}>
        <option value="">{t('Choose group')}</option>
        {data.groups.filter((row) => !row.archived).map((row) => <option key={row.id} value={row.id}>{row.course} · {row.name}</option>)}
      </select></label>
      <button className="button primary" disabled={!group} onClick={() => setOpen(true)}>{t('Import CSV')}</button>
    </div>
    {group && open && <RosterImport group={group} close={() => setOpen(false)} done={(students) => { setCodes(students); refresh() }} />}
    {codes.length > 0 && <section className="panel universe-card">
      <h2>{t('Student access codes')}</h2><ul className="universe-list">{codes.map((row) => <li key={row.code}>
        <strong>{row.display_name}</strong><Copy value={row.code} label={row.code} /></li>)}</ul>
    </section>}
  </div>
}

export function StaffMonthly() {
  const { t } = useTranslation()
  const { data } = useWorkspace()
  const [choice, setChoice] = useState('')
  const [selection, setSelection] = useState('')
  const group = data.groups.find((row) => row.id === choice) ?? data.groups.find((row) => !row.archived)
  const month = selection || new Intl.DateTimeFormat('en-CA', { timeZone: group?.timezone ?? 'Asia/Yerevan', year: 'numeric', month: '2-digit' })
    .format(new Date()).slice(0, 7)
  return <div className="universe-stack">
    <Header title={t('Monthly Leaderboard')} description={t('Points are credited to the month the classroom session finishes.')} />
    <div className="universe-filters">
      <label>{t('Group')}<select value={group?.id ?? ''} onChange={(event) => setChoice(event.target.value)}>
        {data.groups.map((row) => <option key={row.id} value={row.id}>{row.course} · {row.name}</option>)}
      </select></label>
      <label>{t('Month')}<input type="month" value={month} onChange={(event) => setSelection(event.target.value)} /></label>
      {group && !group.archived && <ShareLeaderboard key={group.id + month} group={group.id} name={group.name} course={group.course} month={month} />}
    </div>
    {group ? <MonthlyRows group={group.id} month={month} /> : <Empty title={t('Add a group to get started')} />}
    <Link to="/leaderboards">{t('All-time')}</Link>
  </div>
}
function MonthlyRows({ group, month }: { group: string; month: string }) {
  const { t } = useTranslation()
  const [metric, setMetric] = useState<LeaderboardMetric>('points')
  const query = new URLSearchParams({ month, metric })
  const source = useResource<Leader[]>('/groups/' + group + '/leaderboard?' + query)
  return <section className="panel">
    <BoardMetricControl value={metric} change={setMetric} />
    <Alert>{source.error}</Alert>
    {source.data?.length ? <><div className="universe-grid universe-card">{source.data.filter((row) => row.rank <= 3).map((row) =>
      <div className="universe-mode" key={row.id}><strong>#{row.rank} {row.name}</strong><BoardValue row={row} metric={metric} /></div>)}</div>
      <LeaderRows rows={source.data} metric={metric} profile /></>
      : source.data && <Empty title={t('No ranked results for this period')} />}
  </section>
}
