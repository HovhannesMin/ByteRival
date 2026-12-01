import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, date, number } from './api'
import { LeaderRows } from './admin'
import { RosterImport } from './academy'
import { useTranslation } from './i18n'
import { ShareLeaderboard } from './leaderboard-share'
import { useResource, useWorkspace } from './state'
import { Alert, Copy, Empty, Header, Modal } from './ui'
import type { Leader } from '../shared/model'

export function StudentAccounts() {
  const { t } = useTranslation()
  const source = useResource<{ id: string; name: string; email: string | null; archived: number; invitation_expires: number | null }[]>('/student-accounts')
  const [invite, setInvite] = useState<{ url: string; name: string; expires: number }>()
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function inviteStudent(id: string, name: string) {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ code: string; expires: number }>('/student-accounts/' + id + '/invitation', 'POST')
      setInvite({ ...result, url: new URL('/student/activate#code=' + result.code, window.location.origin).href, name })
      source.refresh()
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  return <div className="universe-stack">
    <Header title={t('Student Accounts')} description={t('Invite a student already on your roster. Share their activation link privately.')} />
    <label>{t('Search')}<input value={search} onChange={(e) => setSearch(e.target.value)} /></label>
    <Alert>{error || source.error}</Alert>
    <ul className="panel universe-card universe-list">{source.data?.filter((student) => student.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map((student) =>
      <li key={student.id}>
        <div><strong>{student.name}</strong><small>{student.archived ? t('Archived') : student.email ?? t('Account not activated')}</small></div>
        {!student.archived && <div className="universe-tools">
          <button className="button secondary" disabled={busy} onClick={() => void inviteStudent(student.id, student.name)}>
            {t(student.email ? 'Create reset link' : 'Create invitation')}</button>
          {student.invitation_expires && student.invitation_expires > Date.now() && <button className="button secondary" disabled={busy}
            onClick={async () => {
              try { await api('/student-accounts/' + student.id + '/invitation', 'DELETE'); source.refresh() }
              catch (error) { setError((error as Error).message) }
            }}>{t('Revoke invitation')}</button>}
        </div>}
      </li>)}</ul>
    {invite && <Modal title={t('Student invitation')} close={() => setInvite(undefined)}>
      <div className="form-stack"><strong>{invite.name}</strong><p>{t('This link expires after 24 hours and can be used once.')}</p>
        <label>{t('Activation link')}<input readOnly value={invite.url} onFocus={(e) => e.target.select()} /></label>
        <Copy value={invite.url} label={t('Copy link')} />
      </div>
    </Modal>}
  </div>
}
export function PracticePermissions() {
  const { t } = useTranslation()
  const { data } = useWorkspace()
  const source = useResource<{ quiz_id: string; group_id: string; solo: number; multiplayer: number; changed: number }[]>('/practice-permissions')
  const [quiz, setQuiz] = useState('')
  const [group, setGroup] = useState('')
  const [mode, setMode] = useState('none')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = data.quizzes.find((item) => item.id === quiz)
  const current = source.data?.find((row) => row.quiz_id === quiz && row.group_id === group)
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
  const source = useResource<Leader[]>('/groups/' + group + '/leaderboard?month=' + month)
  return <section className="panel">
    <Alert>{source.error}</Alert>
    {source.data?.length ? <><div className="universe-grid universe-card">{source.data.slice(0, 3).map((row) =>
      <div className="universe-mode" key={row.id}><strong>#{row.rank} {row.name}</strong><span>{number(row.score)} {t('points')}</span></div>)}</div>
      <LeaderRows rows={source.data} profile /></>
      : source.data && <Empty title={t('No ranked results for this period')} />}
  </section>
}
