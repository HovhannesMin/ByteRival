import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { BrainCircuit, Check, Globe, GraduationCap, LoaderCircle, Rocket, Users } from 'lucide-react'
import { quizIssue, quizSchema, type Group, type QuizInput, type QuizStatus } from '../shared/model'
import type { PublicationAccess, PublicationInfo, PublicationResult } from '../shared/publication'
import { useAmbientMotion } from './ambient-motion'
import { BrandLogo } from './brand'
import { useTranslation } from './i18n'
import { NeuralConstellation } from './neural-decoration'
import { Alert, Badge, Modal } from './ui'
import './quiz-publication.css'

const labels = {
  official: 'Official Classroom', student: 'Student Solo Practice',
  private: 'Student Private Rooms', guest: 'Public Guest Access',
} as const

export function PublicationBadges({ access }: { access?: PublicationInfo }) {
  const { t } = useTranslation()
  const enabled = [
    [(access?.official ?? true), labels.official],
    [access?.registeredSolo || access?.groups.some((g) => g.solo), labels.student],
    [access?.groups.some((g) => g.private), labels.private],
    [access?.guest, labels.guest],
  ] as const
  return <div className="publication-badges" aria-label={t('Quiz access')}>
    {enabled.map(([active, title]) => active && <Badge key={title}>{t(title)}</Badge>)}
    {!enabled.some(([active]) => active) && <span>{t('Access disabled')}</span>}
  </div>
}

function uploadOrValidationMessage(message: string) {
  const zod = /^questions\.(\d+)(?:\.[^:]+)?: (.*)$/.exec(message)
  return zod ? 'Question ' + (Number(zod[1]) + 1) + ': ' + zod[2] : message
}
function localIssue(quiz: QuizInput) {
  const parsed = quizSchema.safeParse(quiz)
  if (!parsed.success) {
    const { path, message } = parsed.error.issues[0]
    if (path[0] === 'questions' && typeof path[1] === 'number') return 'Question ' + (path[1] + 1) + ': ' + message
    return !quiz.title.trim() ? 'Give the quiz a title.' : message
  }
  return quizIssue(parsed.data)
}

function Permission({ name, detail, checked, toggle, icon, children }: {
  name: string; detail: string; checked: boolean; toggle: (checked: boolean) => void; icon: ReactNode; children?: ReactNode
}) {
  const { t } = useTranslation()
  const detailId = useId()
  return <section className="publication-permission" data-checked={checked}>
    <label className="publication-switch-row">
      <span className="publication-switch-icon">{icon}</span>
      <span><strong>{t(name)}</strong><small id={detailId}>{t(detail)}</small></span>
      <input className="publication-switch" type="checkbox" role="switch" aria-label={t(name)} aria-describedby={detailId}
        checked={checked} onChange={(event) => toggle(event.target.checked)} />
    </label>
    {checked && children}
  </section>
}

export function PublishDialog({ quiz, status, publication, groups, write, close, goToQuestion, hostAfter }: {
  quiz: QuizInput; status: QuizStatus; publication?: PublicationInfo; groups: Group[];
  write: (access: PublicationAccess | null) => Promise<PublicationResult>;
  close: (host?: boolean) => void; goToQuestion: (index: number) => void; hostAfter: boolean
}) {
  const { t } = useTranslation()
  const [official, setOfficial] = useState(publication?.official ?? true)
  const [guest, setGuest] = useState(publication?.guest ?? false)
  const [live,setLive] = useState(publication?.studentLive?.enabled ?? false)
  const [liveGuests,setLiveGuests] = useState(publication?.studentLive?.guests ?? false)
  const [registered, setRegistered] = useState(publication?.registeredSolo ?? false)
  const [soloGroups, setSoloGroups] = useState(publication?.groups.filter((g) => g.solo).map((g) => g.group) ?? [])
  const [privateGroups, setPrivateGroups] = useState(publication?.groups.filter((g) => g.private).map((g) => g.group) ?? [])
  const [solo, setSolo] = useState(registered || soloGroups.length > 0)
  const [privateRoom, setPrivateRoom] = useState(privateGroups.length > 0)
  const [state, setState] = useState<'ready' | 'validating' | 'publishing' | 'success'>('ready')
  const [saved, setSaved] = useState<PublicationResult>()
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false)
  const pending = useRef(false)
  const exitTimer = useRef<number>(undefined)
  const region = useRef<HTMLElement>(null)
  const motion = useAmbientMotion(region)
  useEffect(() => () => clearTimeout(exitTimer.current), [])
  const activeGroups = groups.filter((group) => !group.archived && group.course_id === quiz.course_id)
  const initialIssue = localIssue(quiz)
  const message = error || initialIssue
  const question = /^Question (\d+)\b/.exec(message ?? '')
  const busy = state === 'validating' || state === 'publishing'
  const version = saved?.publication.version ?? publication?.version
  function leave(action = () => close(state === 'success' && saved?.status === 'published' && hostAfter)) {
    if (pending.current || closing) return
    if (motion.reduced) { action(); return }
    setClosing(true)
    exitTimer.current = window.setTimeout(action, 155)
  }
  function groupChoices(selected: string[], update: (groups: string[]) => void) {
    return <fieldset className="publication-group-list">
      <legend>{t('Eligible groups')}</legend>
      {activeGroups.length ? activeGroups.map((group) => <label className="checkbox-label" key={group.id}>
        <input type="checkbox" checked={selected.includes(group.id)} onChange={(event) =>
          update(event.target.checked ? [...selected, group.id] : selected.filter((id) => id !== group.id))} />{group.name}
      </label>) : <p>{t('This course has no active groups.')}</p>}
    </fieldset>
  }
  async function submit(publish: boolean) {
    if (pending.current) return
    pending.current = true
    setError('')
    setState('validating')
    try {
      if (publish && initialIssue) throw new Error(initialIssue)
      const selected = activeGroups.map(({ id }) => ({
        group: id, solo: solo && soloGroups.includes(id), private: privateRoom && privateGroups.includes(id),
      })).filter((row) => row.solo || row.private)
      if (publish && solo && !registered && !selected.some((row) => row.solo))
        throw new Error('Select an eligible group for Solo Practice or allow all registered students.')
      if (publish && privateRoom && !selected.some((row) => row.private))
        throw new Error('Select an eligible group for Student Private Rooms.')
      setState('publishing')
      setSaved(await write(publish ? { official, guest, registeredSolo: solo && registered, groups: selected,
        studentLive:{enabled:live,guests:live && liveGuests} } : null))
      setState('success')
    } catch (failure) {
      setError(uploadOrValidationMessage(failure instanceof TypeError
        ? 'Could not connect to ByteRival. Try again.' : (failure as Error).message))
      setState('ready')
    } finally { pending.current = false }
  }

  return <Modal title={t('Publish quiz')} className={'publication-dialog' + (closing ? ' publication-closing' : '')} close={() => leave()}>
    <section ref={region} className="publication-hero" data-aurora-running={motion.running}>
      <NeuralConstellation className="publication-constellation" />
      <BrandLogo symbol />
      <div><h3>{quiz.title || t('Untitled quiz')}</h3>
        {quiz.description && <p>{quiz.description}</p>}
        <span>{quiz.questions.length === 1 ? t('1 question') : t('{0} questions', quiz.questions.length)} · {t(saved?.status ?? status)}</span>
        {version && <small>{t('Published version {0}', version.slice(0, 8))}</small>}
      </div>
    </section>
    {state === 'success' ? <section className="publication-success" role="status">
      <span><Check size={24} aria-hidden="true" /></span>
      <strong>{t(saved?.status === 'published' ? 'Quiz published successfully!' : 'Quiz unpublished.')}</strong>
      <p>{t(saved?.status === 'published' ? 'Your selected access is active for this version.' : 'The quiz is now a draft.')}</p>
      <div className="publication-actions"><button className="button primary" type="button" onClick={() => leave()}>
        {t(hostAfter && saved?.status === 'published' ? 'Continue to hosting' : 'Done')}
      </button></div>
    </section> : <>
      <div className="publication-validation" aria-live="polite">
        {state === 'validating' ? t('Validating quiz…') : !initialIssue && <><Check size={16} aria-hidden="true" /> {t('Quiz validation passed')}</>}
      </div>
      {message && <div className="publication-feedback">
        <Alert>{message}</Alert>
        {question && <button className="button secondary" type="button" onClick={() => leave(() => goToQuestion(Number(question[1]) - 1))}>
          {t('Go to question {0}', Number(question[1]))}</button>}
      </div>}
      <form onSubmit={(event) => { event.preventDefault(); void submit(true) }}>
        <fieldset className="publication-options" disabled={busy}>
          <legend>{t('Quiz access')}</legend>
          <Permission name={labels.official} detail="Allow ranked classroom games hosted by a lecturer." checked={official} toggle={setOfficial} icon={<GraduationCap size={20} />} />
          <Permission name={labels.student} detail="Let eligible students play independently for practice." checked={solo} toggle={setSolo} icon={<BrainCircuit size={20} />}>
            <div className="publication-extra">
              <label className="checkbox-label"><input type="checkbox" checked={registered} onChange={(e) => setRegistered(e.target.checked)} />
                {t('Allow all registered students')}</label>
              {groupChoices(soloGroups,setSoloGroups)}
            </div>
          </Permission>
          <Permission name={labels.private} detail="Let verified group members host private practice rooms." checked={privateRoom} toggle={setPrivateRoom} icon={<Users size={20} />}>
            <div className="publication-extra">{groupChoices(privateGroups,setPrivateGroups)}</div>
          </Permission>
          <Permission name="Student Live Hosting" detail="Let all verified students host an unranked practice room." checked={live} toggle={setLive} icon={<Users size={20} />}>
            <div className="publication-extra">
              <label className="checkbox-label"><input type="checkbox" checked={liveGuests} onChange={e=>setLiveGuests(e.target.checked)} />
                {t('Allow guests in student-hosted rooms')}</label>
            </div>
          </Permission>
          <Permission name={labels.guest} detail="List the approved quiz in the public Guest Workspace." checked={guest} toggle={setGuest} icon={<Globe size={20} />}>
            <div className="publication-public-warning">
              <strong>{t('Anyone will be able to access and practice this quiz without creating an account.')}</strong>
              <p>{t('Keep confidential assessments and exams restricted to the classroom.')}</p>
            </div>
          </Permission>
        </fieldset>
        <div className="publication-actions">
          {status === 'published' && <button type="button" className="button secondary publication-unpublish" disabled={busy}
            onClick={() => void submit(false)}>{t('Unpublish quiz')}</button>}
          <button type="button" className="button secondary" onClick={() => leave()} disabled={busy}>{t('Cancel')}</button>
          <button className="button primary" disabled={busy || Boolean(initialIssue)}>
            {busy ? <LoaderCircle className="publication-loader" size={17} aria-hidden="true" /> : <Rocket size={17} aria-hidden="true" />}
            {t(busy ? 'Publishing…' : 'Publish quiz')}
          </button>
        </div>
      </form>
    </>}
  </Modal>
}
