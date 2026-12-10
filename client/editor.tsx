import { RankingModeSelector } from './ranking'
import { defaultRankingMode, type RankingMode } from '../shared/ranking'
import { lightningTimes, practiceModes, type PracticeMode } from '../shared/practice'
import { modeName } from './student'
import { monitoringModes, type MonitoringMode } from '../shared/integrity'
import { codeLanguages, isInteractive } from '../shared/model'
import { InteractiveEditor, InteractionSolution, interactiveTitles, newInteraction, QuestionMetadata } from './interactive'
import { arenaThemes, arenaThemeIds, type ArenaTheme } from '../shared/arena-style'
import { useTranslation } from './i18n'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  CirclePlay,
  ClipboardList,
  Copy as CopyIcon,
  FileUp,
  GripVertical,
  Plus,
  Save,
  Trash2,
} from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Papa from 'papaparse'
import {
  pointPresets,
  questionSchema,
  quizIssue,
  shapes,
  times,
  type Assignment,
  type Group,
  type Question,
  type Quiz,
  type QuizInput,
} from '../shared/model'
import { api, date, saveFile, uid } from './api'
import type { PublicationAccess, PublicationResult } from '../shared/publication'
import { PublicationBadges, PublishDialog } from './quiz-publication'
import { useResource, useWorkspace } from './state'
import { Alert, Badge, CourseArt, Empty, Header, Modal, QuestionCode, QuizMedia, UploadInput } from './ui'

const newAnswer = (text = '', correct = false) => ({ id: uid(), text, correct })
export const newQuestion = (): Question => ({
  id: uid(),
  text: '',
  type: 'single',
  seconds: 20,
  points: 1000,
  mode: 'speed',
  shuffle: false,
  explanation: '',
  code: '',
  answers: [newAnswer('', true), newAnswer(), newAnswer(), newAnswer()],
})
function chooseDefault(groups: Group[], groupId?: string | null) {
  return groups.find((g) => g.id === groupId && !g.archived)?.id ?? ''
}
export function answerSet(q: Question, type: Question['type']): Question {
  if (q.type === type) return q
  if (type === 'puzzle' || type === 'typed' || type === 'match')
    return { ...q, type, answers: [], interaction: newInteraction(type) }
  if (isInteractive(q.type)) q = { ...q, interaction: undefined, answers: newQuestion().answers }
  if (type === 'boolean') return { ...q, type, answers: [newAnswer('True', true), newAnswer('False')] }
  if (type === 'multiple') return { ...q, type }
  if (type === 'poll') return { ...q, type, answers: q.answers.map((a) => ({ ...a, correct: false })) }
  const correct = q.answers.find((a) => a.correct)?.id ?? q.answers[0].id
  return { ...q, type, ...(type === 'code' ? { language: q.language ?? 'JavaScript' as const } : {}),
    answers: q.answers.map((a) => ({ ...a, correct: a.id === correct })) }
}
function rekey(q: Question) {
  return { ...q, id: uid(), answers: q.answers.map((a) => ({ ...a, id: uid() })) }
}

export function QuizLibrary() {
  const { t } = useTranslation()
  const { data, refresh } = useWorkspace()
  const [search, setSearch] = useSearchParams()
  const navigate = useNavigate()
  const [modal, setModal] = useState<{ quiz: Quiz; mode: 'preview' | 'assign' | 'host' } | null>(null)
  const [error, setError] = useState('')
  const set = (key: string, value: string) =>
    setSearch((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    })
  const status = search.get('status') ?? ''
  const group = search.get('group') ?? ''
  const course = search.get('course') ?? ''
  const selectedGroup = data.groups.find((g) => g.id === group)
  const visible = data.quizzes.filter(
    (q) =>
      (status ? q.status === status : q.status !== 'archived') &&
      (!course || q.course_id === course) &&
      (!group ||
        q.assignments.some((a) => a.group_id === group) ||
        q.course_id === selectedGroup?.course_id) &&
      q.title.toLowerCase().includes((search.get('q') ?? '').toLowerCase()),
  )
  if (search.get('sort') === 'title') visible.sort((a, b) => a.title.localeCompare(b.title))
  const compare = search.get('sort')
  if (compare === 'oldest') visible.sort((a, b) => a.updated - b.updated)
  return (
    <>
      <Header
        title={t('Quiz Library')}
        description={t('Create once, then reuse quizzes across your groups.')}
        actions={
          <Link
            to={`/quizzes/new${selectedGroup ? `?course=${selectedGroup.course_id}&group=${selectedGroup.id}` : ''}`}
            className="button primary"
          >
            <Plus size={17} /> {t('Create quiz')}
          </Link>
        }
      />
      <div className="filter-bar">
        <input
          aria-label={t('Search quizzes')}
          placeholder={t('Search quizzes…')}
          value={search.get('q') ?? ''}
          onChange={(e) => set('q', e.target.value)}
        />
        <select
          aria-label={t('Filter course')}
          value={course}
          onChange={(e) => set('course', e.target.value)}
        >
          <option value="">{t('All courses')}</option>
          {data.courses.map((c) => (
            <option value={c.id} key={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select
          aria-label={t('Filter group')}
          value={group}
          onChange={(e) => set('group', e.target.value)}
        >
          <option value="">{t('All groups')}</option>
          {data.groups.map((g) => (
            <option value={g.id} key={g.id}>
              {g.course} · {g.name}
            </option>
          ))}
        </select>
        <select
          aria-label={t('Filter status')}
          value={status}
          onChange={(e) => set('status', e.target.value)}
        >
          <option value="">{t('Active quizzes')}</option>
          <option value="published">{t('Published')}</option>
          <option value="draft">{t('Draft')}</option>
          <option value="archived">{t('Archived')}</option>
        </select>
        <select
          aria-label={t('Sort quizzes')}
          value={search.get('sort') ?? ''}
          onChange={(e) => set('sort', e.target.value)}
        >
          <option value="">{t('Recently edited')}</option>
          <option value="oldest">{t('Oldest edited')}</option>
          <option value="title">{t('Title A–Z')}</option>
        </select>
      </div>
      <Alert>{error}</Alert>
      {visible.length ? (
        <div className="course-grid quiz-grid">
          {visible.map((q) => {
            const course = data.courses.find((c) => c.id === q.course_id)
            const duration = q.questions.reduce((sum, x) => sum + x.seconds + 3, 0)
            return (
              <article className="course-card quiz-card" key={q.id}>
                <div className="course-card-cover">
                  {q.cover ? (
                    <img className="course-art" alt="" src={q.cover} />
                  ) : course ? (
                    <CourseArt course={course} />
                  ) : (
                    <ClipboardList size={42} />
                  )}
                </div>
                <div className="course-card-body">
                  <div className="course-card-title">
                    <h3>
                      <Link to={`/quizzes/${q.id}/edit${group ? `?group=${group}` : ''}`}>
                        {q.title}
                      </Link>
                    </h3>
                    <Badge
                      tone={
                        q.status === 'published' ? 'live' : q.status === 'draft' ? 'amber' : 'neutral'
                      }
                    >
                      {t(q.status)}
                    </Badge>
                  </div>
                  <p>
                    {course?.title ?? t('Course')} · {q.questions.length} {t('questions ·')}{' '}
                    {Math.ceil(duration / 60)} {t('min')}
                  </p>
                  <p>
                    {q.assignments.length
                      ? t(
                          '{0} assigned groups: {1}',
                          new Set(q.assignments.map((a) => a.group_id)).size,
                          [...new Set(q.assignments.map((a) => a.group))].join(', '),
                        )
                      : t('No group assignments yet')}
                  </p>
                  <p>
                    {t('Edited')} {date(q.updated)} · {q.completed} {t('completed')}
                  </p>
                  {q.status === 'published' && <PublicationBadges access={q.publication} />}
                  {q.status === 'published' && q.publication?.pending && <p>{t('Draft changes await publication.')}</p>}
                  <div className="quiz-actions">
                    <Link
                      className="button secondary"
                      to={`/quizzes/${q.id}/edit${group ? `?group=${group}` : ''}`}
                    >
                      {t('Edit')}
                    </Link>
                    <button
                      className="button secondary"
                      onClick={() => setModal({ quiz: q, mode: 'preview' })}
                    >
                      {t('Preview')}
                    </button>
                    {q.status !== 'archived' && <Link className="button secondary"
                      to={`/quizzes/${q.id}/edit?publish=1${group ? '&group=' + encodeURIComponent(group) : ''}`}>
                      {t('Publication settings')}
                    </Link>}
                    {q.status === 'published' && (
                      <button
                        className="button primary"
                        onClick={() => setModal({ quiz: q, mode: 'host' })}
                      >
                        <CirclePlay size={16} /> {t('Host live')}
                      </button>
                    )}
                  </div>
                  <details className="quiz-more">
                    <summary>{t('More actions')}</summary>
                    <div className="header-actions">
                      {q.status !== 'archived' && (
                        <button
                          className="text-button"
                          onClick={() => setModal({ quiz: q, mode: 'assign' })}
                        >
                          {t('Assign to group')}
                        </button>
                      )}
                      <button
                        className="text-button"
                        onClick={async () => {
                          try {
                            const copy = await api<{ id: string }>(`/quizzes/${q.id}/duplicate`, 'POST')
                            refresh()
                            navigate(`/quizzes/${copy.id}/edit`)
                          } catch (error) {
                            setError((error as Error).message)
                          }
                        }}
                      >
                        {t('Duplicate')}
                      </button>
                      {q.completed > 0 && (
                        <Link className="text-button" to={`/reports?quiz=${q.id}`}>
                          {t('View results')}
                        </Link>
                      )}
                      <button
                        className="text-button"
                        onClick={async () => {
                          try {
                            await api(`/quizzes/${q.id}/archive`, 'PATCH', {
                              archived: q.status !== 'archived',
                            })
                            refresh()
                          } catch (error) {
                            setError((error as Error).message)
                          }
                        }}
                      >
                        {q.status === 'archived' ? t('Restore') : t('Archive')}
                      </button>
                    </div>
                  </details>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <Empty
          title={t('No quizzes match')}
          description={t('Adjust your filters or create your first quiz.')}
        />
      )}
      {modal?.mode === 'preview' && <Preview quiz={modal.quiz} close={() => setModal(null)} />}
      {modal && modal.mode !== 'preview' && (
        <AssignQuiz
          quiz={modal.quiz}
          defaultGroup={group}
          mode={modal.mode}
          close={() => setModal(null)}
        />
      )}
    </>
  )
}

export function AssignQuiz({
  quiz,
  mode,
  defaultGroup,
  close,
}: {
  quiz: Pick<Quiz, 'id' | 'title' | 'course_id' | 'publication'> & { rankingMode?: RankingMode }
  mode: 'assign' | 'host'
  defaultGroup?: string | null
  close: () => void
}) {
  const { t } = useTranslation()
  const { data, refresh } = useWorkspace()
  const assignments = useResource<Quiz>(`/quizzes/${quiz.id}`)
  const navigate = useNavigate()
  const active = data.groups.filter(
    (g) => !g.archived && data.courses.some((c) => c.id === g.course_id && !c.archived),
  )
  const [group, setGroup] = useState(
    chooseDefault(active, defaultGroup) ||
      active.find((g) => g.course_id === quiz.course_id)?.id ||
      active[0]?.id ||
      '',
  )
  const [selection, setSelection] = useState('default')
  const official = (assignments.data?.publication ?? quiz.publication)?.official ?? true
  const [practice, setPractice] = useState(!official)
  const unranked = practice || !official
  const [allowGuests, setAllowGuests] = useState(false)
  const [gameMode, setGameMode] = useState<PracticeMode>('classic')
  const [rankingOverride, setRankingOverride] = useState<RankingMode>()
  const [lightningSeconds, setLightningSeconds] = useState<number>(10)
  const [accountOnly, setAccountOnly] = useState(false)
  const [monitoring, setMonitoring] = useState<MonitoringMode>('monitoring')
  const [fullscreenMonitoring, setFullscreenMonitoring] = useState(false)
  const preferences = useResource<{ user: import('../shared/model').Lecturer | null }>(mode === 'host' ? '/auth' : '/health')
  const [theme, setTheme] = useState<ArenaTheme>()
  const selectedTheme = theme ?? preferences.data?.user?.preferences.arenaTheme ?? 'cyberpunk'
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const available = assignments.data?.assignments.filter((a) => a.group_id === group) ?? []
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const data = new FormData(event.currentTarget)
    try {
      const assigned = available.find((a) => a.id === selection)
      const assignment =
        assigned ??
        (await api<Pick<Assignment, 'id'>>(`/quizzes/${quiz.id}/assign`, 'POST', {
          group_id: group,
          name: selection === 'new' ? data.get('name') : 'Default',
        }))
      if (mode === 'host') {
        const result = await api<{ id: string }>('/games', 'POST', {
          assignment_id: assignment.id,
          ranked: !unranked,
          guests: unranked && allowGuests && !accountOnly && Boolean(assignments.data?.publication?.guest),
          arenaTheme: selectedTheme,
          monitoring, fullscreenMonitoring, gameMode, lightningSeconds, accountOnly,
          rankingMode: gameMode === 'classic' ? rankingOverride : undefined,
        })
        navigate(`/host/${result.id}`)
      }
      refresh()
      close()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={mode === 'host' ? t('Host a live quiz') : t('Assign quiz to group')} close={close}>
      <p className="subtle">{quiz.title}</p>
      {active.length ? (
        <form className="form-stack" onSubmit={submit}>
          {mode === 'host' && <fieldset className="arena-theme-choices">
            <legend>{t('Quiz theme')}</legend>
            {arenaThemeIds.map((id) => <label key={id} style={{ background: arenaThemes[id].base, borderColor: arenaThemes[id].accent }}>
              <input type="radio" name="arenaTheme" checked={selectedTheme === id} onChange={() => setTheme(id)} />
              {t(arenaThemes[id].label)}
            </label>)}
          </fieldset>}
          {mode === 'host' && <>
            <label>{t('Game format')}<select value={gameMode} onChange={(event) => setGameMode(event.target.value as PracticeMode)}>
              {practiceModes.map((value) => <option value={value} key={value}>{t(modeName[value])}</option>)}
            </select></label>
            {gameMode === 'classic' ? <RankingModeSelector
              value={rankingOverride ?? assignments.data?.publication?.rankingMode ?? quiz.rankingMode ?? 'speed'}
              onChange={setRankingOverride} />
              : <p className="subtle">{t('This format keeps its existing ranking rules.')}</p>}
            {gameMode === 'lightning' && <label>{t('Seconds per question')}<select value={lightningSeconds} onChange={(event) => setLightningSeconds(Number(event.target.value))}>
              {lightningTimes.map((value) => <option value={value} key={value}>{value}</option>)}
            </select></label>}
            <label className="checkbox-label"><input type="checkbox" checked={accountOnly}
              onChange={(event) => setAccountOnly(event.target.checked)} />{t('Require verified student accounts')}</label>
          </>}
          {mode === 'host' && <label>{t('Fair play monitoring')}
            <select value={monitoring} onChange={(event) => {
              const mode = event.target.value as MonitoringMode
              setMonitoring(mode)
              setFullscreenMonitoring(mode === 'strict')
            }}>
              {monitoringModes.map((id) => <option key={id} value={id}>{t(id === 'off' ? 'Off' : id === 'strict' ? 'Strict mode' : 'Monitoring mode')}</option>)}
            </select>
            <small>{t('Copy attempts appear in the private monitor when monitoring is on.')}</small>
          </label>}
          {mode === 'host' && monitoring !== 'off' && <label className="checkbox-label">
            <input type="checkbox" checked={fullscreenMonitoring} onChange={(event) => setFullscreenMonitoring(event.target.checked)} />
            {t('Monitor fullscreen where supported')}
          </label>}
          <label>
            {t('Group')}
            <select
              required
              value={group}
              onChange={(e) => {
                setGroup(e.target.value)
                setSelection('default')
              }}
            >
              {active.map((g) => (
                <option value={g.id} key={g.id}>
                  {g.course} · {g.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Ranked assignment')}
            <select
              aria-label={t('Ranked assignment')}
              value={selection}
              onChange={(e) => setSelection(e.target.value)}
            >
              <option value="default">
                {available.some((a) => a.name === 'Default')
                  ? t('Default assignment')
                  : t('Create default assignment')}
              </option>
              {available
                .filter((a) => a.name !== 'Default')
                .map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.name}
                  </option>
                ))}
              <option value="new">{t('Create a separate assignment')}</option>
            </select>
          </label>
          {selection === 'new' && (
            <label>
              {t('Assignment name')}
              <input name="name" maxLength={120} required placeholder={t('Week 4 review')} />
            </label>
          )}
          {mode === 'host' && (
            <>
              <label>
                {t('Room mode')}
                <select
                  value={unranked ? 'practice' : 'ranked'}
                  onChange={(e) => { setPractice(e.target.value === 'practice'); setAllowGuests(false) }}
                >
                  <option value="ranked" disabled={!official}>{t('Ranked · counts toward group standings')}</option>
                  <option value="practice">{t('Practice · standings stay unchanged')}</option>
                </select>
              </label>
              {unranked && !accountOnly && <label className="checkbox-label">
                <input type="checkbox" checked={allowGuests && Boolean(assignments.data?.publication?.guest)}
                  disabled={!assignments.data?.publication?.guest} onChange={(event) => setAllowGuests(event.target.checked)} />
                <span>{t('Allow guests with the PIN or QR link')}
                  {!assignments.data?.publication?.guest && <small>{t('Enable Public Guest Access on the published quiz first.')}</small>}
                </span>
              </label>}
              <p className="subtle">
                {t(
                  unranked
                    ? 'Nickname players appear in the results for this game.'
                    : 'Verified student results count toward group standings.',
                )}
              </p>
            </>
          )}
          <Alert>{error}</Alert>
          <button className="button primary" disabled={busy}>
            {busy ? t('Please wait…') : mode === 'host' ? t('Create private room') : t('Assign quiz')}
          </button>
        </form>
      ) : (
        <Empty title={t('Create an active group first')}>
          <Link className="button secondary" to="/groups">
            {t('Manage groups')}
          </Link>
        </Empty>
      )}
    </Modal>
  )
}

export function Preview({
  quiz,
  close,
}: {
  quiz: Pick<Quiz, 'title' | 'questions'>
  close: () => void
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const q = quiz.questions[index]
  return (
    <Modal title={t('Preview · {0}', quiz.title)} close={close}>
      {q ? (
        <div className="preview-question">
          <p className="subtle">
            {t('Question')} {index + 1} {t('of')} {quiz.questions.length} · {q.seconds}
            {t('s ·')} {q.points} {t('points')}
          </p>
          <h3>{q.text || t('Untitled question')}</h3>
          {q.interaction && <InteractionSolution value={q.interaction} language={q.language} />}
          {q.image && <QuizMedia className="question-image" src={q.image} alt={q.imageAlt || t('Question illustration')} caption={q.caption} />}
          {q.code && <QuestionCode code={q.code} language={q.language} />}
          <div className="answers preview-answers">
            {q.answers.map((a, i) => (
              <div key={a.id} className={`answer-card answer-${i}`}>
                <span className="answer-symbol">{shapes[i]}</span>
                <strong>{a.text || t('Image answer')}</strong>
                {a.code && <QuestionCode code={a.code} language={q.language} inline />}
                {a.image && <QuizMedia src={a.image} alt={a.imageAlt || t('Answer illustration')} caption={a.caption} />}
                {q.type !== 'poll' && a.correct && <Check size={19} />}
              </div>
            ))}
          </div>
          {q.explanation && <p>{q.explanation}</p>}
          <div className="header-actions">
            <button
              className="button secondary"
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
            >
              {t('Previous')}
            </button>
            <button
              className="button primary"
              disabled={index === quiz.questions.length - 1}
              onClick={() => setIndex(index + 1)}
            >
              {t('Next question')}
            </button>
          </div>
        </div>
      ) : (
        <Empty title={t('Add a question to see a preview')} />
      )}
    </Modal>
  )
}

function MediaFields({ alt, caption, update }: {
  alt?: string; caption?: string; update: (value: { imageAlt?: string; caption?: string }) => void
}) {
  const { t } = useTranslation()
  return <div className="form-stack">
    <label>{t('Accessible description')}<input value={alt ?? ''} maxLength={300}
      onChange={(event) => update({ imageAlt: event.target.value })} /></label>
    <label>{t('Media caption')}<input value={caption ?? ''} maxLength={300}
      onChange={(event) => update({ caption: event.target.value })} /></label>
  </div>
}
export function NewQuiz() {
  const { t } = useTranslation()
  const { data, refresh } = useWorkspace()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const active = data.courses.filter((c) => !c.archived)
  const course = active.find((c) => c.id === params.get('course')) ?? active[0]
  const [selected, setSelected] = useState(course?.id ?? '')
  const [rankingMode, setRankingMode] = useState<RankingMode>(defaultRankingMode)
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Header
        title={t('Create quiz')}
        description={t('Choose a course and name the quiz to open the editor.')}
      />
      {active.length ? (
        <section className="panel settings-panel">
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              setError('')
              try {
                const group = params.get('group')
                const quiz = await api<{ id: string }>('/quizzes', 'POST', {
                  title: title.trim(),
                  course_id: selected,
                  description: '',
                  questions: [newQuestion()],
                  rankingMode,
                  group_id: group ?? undefined,
                })
                refresh()
                navigate(`/quizzes/${quiz.id}/edit${group ? `?group=${group}` : ''}`, { replace: true })
              } catch (error) {
                setError((error as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            <label>
              {t('Quiz title')}
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('e.g. Design systems review')}
                maxLength={120}
                required
                autoFocus
              />
            </label>
            <label>
              {t('Course')}
              <select value={selected} onChange={(e) => setSelected(e.target.value)}>
                {active.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <Alert>{error}</Alert>
            <RankingModeSelector value={rankingMode} onChange={setRankingMode} />
            <button className="button primary" disabled={busy}>
              <Plus size={17} /> {busy ? t('Creating…') : t('Create draft')}
            </button>
          </form>
        </section>
      ) : (
        <Empty title={t('Create a course first')}>
          <Link className="button primary" to="/courses">
            {t('Manage courses')}
          </Link>
        </Empty>
      )}
    </>
  )
}
export function QuizEditor() {
  const { t } = useTranslation()
  const { id } = useParams()
  const result = useResource<Quiz>(`/quizzes/${id}`)
  if (!result.data)
    return result.error ? (
      <Empty title={t('Quiz unavailable')} description={result.error} />
    ) : (
      <p role="status">{t('Loading editor…')}</p>
    )
  return <Editor key={result.data.id} quiz={result.data} />
}
function Editor({ quiz }: { quiz: Quiz }) {
  const { t } = useTranslation()
  const [form, setForm] = useState<QuizInput>(() => ({
    title: quiz.title,
    description: quiz.description,
    course_id: quiz.course_id,
    cover: quiz.cover,
    questions: quiz.questions,
    rankingMode: quiz.rankingMode,
  }))
  const [selected, setSelected] = useState(0)
  const [status, setStatus] = useState(quiz.status)
  const [publication, setPublication] = useState(quiz.publication)
  const [sync, setSync] = useState('Saved')
  const [error, setError] = useState('')
  const [params, setParams] = useSearchParams()
  const [panel, setPanel] = useState<'preview' | 'assign' | 'host' | 'import' | 'details' | 'publish' | null>(
    params.get('publish') === '1' && quiz.status !== 'archived' ? 'publish' : null,
  )
  const [hostAfter, setHostAfter] = useState(false)
  const { data, refresh } = useWorkspace()
  const saved = useRef(JSON.stringify(form))
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const moving = useRef<number | null>(null)
  const editable = status !== 'archived'
  const q = form.questions[selected]
  const write = (input: QuizInput) => {
    const payload = JSON.stringify(input)
    const pending = queue.current
      .catch(() => {})
      .then(async () => {
        if (payload === saved.current) return
        setSync('Saving…')
        const result = await api<PublicationResult>(`/quizzes/${quiz.id}`, 'PUT', input)
        saved.current = payload
        setStatus(result.status)
        setPublication(result.publication)
        setSync('Saved')
      })
    queue.current = pending
    return pending
  }
  const saveRef = useRef(write)
  saveRef.current = write
  useEffect(() => {
    if (!editable || panel === 'publish' || JSON.stringify(form) === saved.current || !form.title.trim()) return
    const timer = setTimeout(() => {
      void saveRef.current(form).catch((error) => {
        setSync('Unsaved')
        setError(error.message)
      })
    }, 650)
    return () => clearTimeout(timer)
  }, [editable, form, panel])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (JSON.stringify(form) !== saved.current) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [form])
  const update = (next: Question) =>
    setForm((current) => ({
      ...current,
      questions: current.questions.map((x) => (x.id === next.id ? next : x)),
    }))
  const add = (question: Question, index = form.questions.length) => {
    setForm({
      ...form,
      questions: [...form.questions.slice(0, index), question, ...form.questions.slice(index)],
    })
    setSelected(index)
  }
  const reorder = (from: number, to: number) => {
    if (from === to || to < 0 || to >= form.questions.length) return
    const next = [...form.questions]
    const [question] = next.splice(from, 1)
    next.splice(to, 0, question)
    setForm({ ...form, questions: next })
    setSelected(to)
  }
  function openPublish(host = false) {
    setError('')
    setHostAfter(host)
    setPanel('publish')
  }
  function closePublication(host = false) {
    setPanel(host ? 'host' : null)
    if (params.has('publish')) {
      const next = new URLSearchParams(params)
      next.delete('publish')
      setParams(next, { replace: true })
    }
  }
  async function confirmPublication(access: PublicationAccess | null) {
    await queue.current.catch(() => {})
    const result = await api<PublicationResult>(`/quizzes/${quiz.id}/publish`, 'PATCH',
      access ? { published: true, quiz: form, access } : { published: false })
    setStatus(result.status)
    setPublication(result.publication)
    if (access) {
      saved.current = JSON.stringify(form)
      setSync('Saved')
    }
    refresh()
    return result
  }
  async function manual(action: 'save' | 'host' | 'assign') {
    setError('')
    if (action === 'host') {
      if (status === 'published') setPanel('host')
      else openPublish(true)
      return
    }
    try {
      if (!form.title.trim()) throw new Error('Give the quiz a title.')
      await write(form)
      if (action === 'assign') setPanel(action)
      refresh()
    } catch (error) {
      setError((error as Error).message)
      setSync('Unsaved')
    }
  }
  return (
    <div className="editor">
      <Header
        title={form.title || t('Untitled quiz')}
        breadcrumb={
          <>
            <Link to="/quizzes">{t('Quiz Library')}</Link>
            <ChevronRight size={14} /> {t('Editor')}
          </>
        }
        description={t(
          '{0} · {1} questions',
          t(status[0].toUpperCase() + status.slice(1)),
          form.questions.length,
        )}
        actions={
          <>
            <span role="status" className="save-status">
              {sync === 'Saved' && <Check size={15} />} {t(sync)}
            </span>
            {editable && (
              <button className="button secondary" onClick={() => void manual('save')}>
                <Save size={16} /> {t('Save')}
              </button>
            )}
            <button className="button secondary" onClick={() => setPanel('preview')}>
              {t('Preview')}
            </button>
            {editable && (
              <button className="button secondary" onClick={() => openPublish()}>
                {t('Publish quiz')}
              </button>
            )}
            {editable && (
              <button className="button primary" onClick={() => void manual('host')}>
                <CirclePlay size={17} /> {t('Host live')}
              </button>
            )}
          </>
        }
      />
      <Alert>{error}</Alert>
      {status === 'published' && publication?.pending && <p className="subtle" role="status">{t('Draft changes await publication.')}</p>}
      <div className="editor-toolbar">
        <button className="button secondary" disabled={!editable} onClick={() => setPanel('details')}>
          {t('Quiz details')}
        </button>
        <button className="button secondary" disabled={!editable} onClick={() => void manual('assign')}>
          {t('Assign to group')}
        </button>
        <button className="button secondary" disabled={!editable} onClick={() => setPanel('import')}>
          <FileUp size={16} /> {t('Import questions')}
        </button>
        <button className="button secondary" type="button" onClick={() =>
          saveFile('byterival-questions.json', JSON.stringify(form.questions, null, 2), 'application/json')}>
          {t('Export JSON')}
        </button>
        <button className="button secondary" type="button" onClick={() => {
          const rows = form.questions.map((question) => ({
            question_id: question.id, question: question.text, type: question.type, seconds: question.seconds, points: question.points,
            interaction_json: question.interaction ? JSON.stringify(question.interaction) : '',
            topic: question.topic ?? '', subtopic: question.subtopic ?? '', tags_json: JSON.stringify(question.tags ?? []), difficulty: question.difficulty ?? '',
            mode: question.mode, shuffle: question.shuffle, language: question.language ?? '', code: question.code,
            image: question.image ?? '', image_alt: question.imageAlt ?? '', caption: question.caption ?? '',
            ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [[`answer_${i + 1}`, question.answers[i]?.text ?? ''],
              [`answer_${i + 1}_id`, question.answers[i]?.id ?? ''],
              [`answer_${i + 1}_code`, question.answers[i]?.code ?? ''],
              [`answer_${i + 1}_image`, question.answers[i]?.image ?? ''],
              [`answer_${i + 1}_alt`, question.answers[i]?.imageAlt ?? ''],
              [`answer_${i + 1}_caption`, question.answers[i]?.caption ?? '']]).flat()),
            correct: question.answers.flatMap((answer, index) => answer.correct ? [index + 1] : []).join('|'),
            explanation: question.explanation,
          }))
          saveFile('byterival-questions.csv', Papa.unparse(rows, { escapeFormulae: true }))
        }}>{t('Export CSV')}</button>

        {!editable && <Badge>{t('Archived')}</Badge>}
      </div>
      <div className="editor-grid">
        <aside className="panel question-rail">
          <h2>{t('Questions')}</h2>
          <ol>
            {form.questions.map((question, index) => (
              <li
                key={question.id}
                draggable={editable}
                onDragStart={(e) => {
                  moving.current = index
                  e.dataTransfer.setData('text/plain', String(index))
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  if (moving.current !== null) reorder(moving.current, index)
                  moving.current = null
                }}
              >
                <button
                  aria-current={index === selected ? 'true' : undefined}
                  className={index === selected ? 'selected' : ''}
                  onClick={() => setSelected(index)}
                >
                  <GripVertical size={14} />
                  <span>
                    <small>
                      {t('Question')} {index + 1}
                    </small>
                    <strong>{question.text || t('Untitled question')}</strong>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <button className="button secondary" disabled={!editable} onClick={() => add(newQuestion())}>
            <Plus size={16} /> {t('Add question')}
          </button>
        </aside>
        {q ? (
          <>
            <section className="panel question-workspace">
              <div className="section-head">
                <h2>
                  {t('Question')} {selected + 1}
                </h2>
                <div className="header-actions">
                  <button
                    className="icon-button"
                    disabled={!editable || selected === 0}
                    aria-label={t('Move question up')}
                    onClick={() => reorder(selected, selected - 1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={!editable || selected === form.questions.length - 1}
                    aria-label={t('Move question down')}
                    onClick={() => reorder(selected, selected + 1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={!editable}
                    aria-label={t('Duplicate question')}
                    onClick={() => add(rekey(q), selected + 1)}
                  >
                    <CopyIcon size={17} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={!editable}
                    aria-label={t('Delete question')}
                    onClick={() => {
                      setForm({ ...form, questions: form.questions.filter((x) => x.id !== q.id) })
                      setSelected(Math.max(0, selected - 1))
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
              <fieldset disabled={!editable} className="form-stack">
                <label>
                  {t('Question text')}
                  <textarea
                    rows={3}
                    value={q.text}
                    onChange={(e) => update({ ...q, text: e.target.value })}
                    placeholder={t('Enter your question…')}
                    maxLength={1500}
                  />
                </label>
                <div className="learning-filters">
                  <label>{t('Topic')}<input value={q.topic ?? ''} maxLength={100} onChange={e => update({ ...q, topic: e.target.value })} /></label>
                  <label>{t('Subtopic')}<input value={q.subtopic ?? ''} maxLength={100} onChange={e => update({ ...q, subtopic: e.target.value })} /></label>
                  <label>{t('Difficulty')}<select value={q.difficulty ?? ''} onChange={e => update({ ...q, difficulty: (e.target.value || undefined) as Question['difficulty'] })}>
                    {['','easy','medium','hard'].map(value => <option key={value} value={value}>{t(value || 'Unspecified')}</option>)}
                  </select></label>
                </div>
                      <button type="button" className="button secondary" onClick={async () => {
                  try {
                    await api('/question-bank', 'POST', [{ course_id: form.course_id, question: q }])
                    setSync('Saved to Question Bank')
                    setError('')
                  } catch (error) { setError((error as Error).message) }
                }}>{t('Save to Question Bank')}</button>
          {q.interaction && <InteractiveEditor key={q.id + q.type} question={q} update={update} />}
                <div className="answers editor-answers">
                  {q.answers.map((a, i) => (
                    <div key={a.id} className={`answer-card answer-${i}`}>
                      <span className="answer-symbol" aria-hidden="true">
                        {shapes[i]}
                      </span>
                      <input
                        aria-label={t('Answer {0}', i + 1)}
                        value={a.text}
                        placeholder={t('Answer {0}', i + 1)}
                        onChange={(e) =>
                          update({
                            ...q,
                            answers: q.answers.map((x) =>
                              x.id === a.id ? { ...x, text: e.target.value } : x,
                            ),
                          })
                        }
                        maxLength={500}
                      />
                      {q.type !== 'poll' && <label className="correct-toggle">
                        <input
                          type={q.type === 'multiple' ? 'checkbox' : 'radio'}
                          name={`correct-${q.id}`}
                          aria-label={t('Answer {0} is correct', i + 1)}
                          checked={a.correct}
                          onChange={(e) =>
                            update({
                              ...q,
                              answers: q.answers.map((x) => ({
                                ...x,
                                correct:
                                  x.id === a.id ? e.target.checked : q.type === 'multiple' && x.correct,
                              })),
                            })
                          }
                        />
                        <Check size={17} />
                      </label>}
                      {q.answers.length > 2 && q.type !== 'boolean' && (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={t('Remove answer {0}', i + 1)}
                          onClick={() =>
                            update({ ...q, answers: q.answers.filter((x) => x.id !== a.id) })
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {q.type !== 'boolean' && q.answers.length < 6 && (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => update({ ...q, answers: [...q.answers, newAnswer()] })}
                  >
                    <Plus size={16} /> {t('Add answer')}
                  </button>
                )}
                {q.type === 'code' && <section className="form-stack code-editor-panel">
                  <label>{t('Programming language')}
                    <select value={q.language ?? 'JavaScript'} onChange={(event) => update({ ...q, language: event.target.value as Question['language'] })}>
                      {codeLanguages.map((language) => <option key={language}>{language}</option>)}
                    </select>
                  </label>
                  <label>{t('Programming code')}
                    <textarea className="monospace" rows={5} maxLength={6000} value={q.code}
                      onChange={(event) => update({ ...q, code: event.target.value })} />
                  </label>
                  {q.code && <QuestionCode code={q.code} language={q.language ?? 'JavaScript'} />}
                  {q.answers.map((option, i) => <label key={option.id}>{t('Code for answer {0}', i + 1)}
                    <textarea className="monospace" rows={2} maxLength={4000} value={option.code ?? ''}
                      onChange={(event) => update({ ...q, answers: q.answers.map((a) => a.id === option.id ? { ...a, code: event.target.value } : a) })} />
                  </label>)}
                </section>}
                <details className="media-options">
                  <summary>{t('Question media and explanation')}</summary>
                  <div className="form-stack">
                    <UploadInput
                      label={t('Question image')}
                      value={q.image}
                      onChange={(image) => update({ ...q, image })}
                    />
                    {q.image && <MediaFields alt={q.imageAlt} caption={q.caption}
                      update={(patch) => update({ ...q, ...patch })} />}
                    <label>
                      {t('Programming code')}
                      <textarea
                        className="monospace"
                        rows={4}
                        value={q.code}
                        onChange={(e) => update({ ...q, code: e.target.value })}
                        maxLength={6000}
                      />
                    </label>
                    {q.code && <QuestionCode code={q.code} language={q.language} />}
                    <label>
                      {t('Answer explanation')}
                      <textarea
                        rows={3}
                        value={q.explanation}
                        onChange={(e) => update({ ...q, explanation: e.target.value })}
                        maxLength={2000}
                      />
                    </label>
                    {q.answers.map((a, i) => (
                      <div className="media-answer-editor" key={a.id}>
                        <UploadInput label={t('Image for answer {0}', i + 1)} value={a.image}
                          onChange={(image) => update({ ...q, answers: q.answers.map((x) =>
                            x.id === a.id ? { ...x, image, imageAlt: x.imageAlt ?? '' } : x) })} />
                        {a.image && <MediaFields alt={a.imageAlt} caption={a.caption}
                          update={(patch) => update({ ...q, answers: q.answers.map((x) => x.id === a.id ? { ...x, ...patch } : x) })} />}
                      </div>
                    ))}
                  </div>
                </details>
              </fieldset>
            </section>
            <aside className="panel question-settings">
              <h2>{t('Question settings')}</h2>
              <fieldset className="form-stack" disabled={!editable}>
                <label>
                  {t('Question type')}
                  <select
                    value={q.type}
                    onChange={(e) => update(answerSet(q, e.target.value as Question['type']))}
                  >
                    {Object.entries(interactiveTitles).map(([key, title]) => <option key={key} value={key}>{t(title)}</option>)}
                    <option value="poll">{t('Fun Poll')}</option>
                    <option value="code">{t('Code Challenge')}</option>
                    <option value="single">{t('Single choice')}</option>
                    <option value="boolean">{t('True or false')}</option>
                    <option value="multiple">{t('Multiple correct')}</option>
                  </select>
                </label>
                <label>
                  {t('Time limit (seconds)')}
                  <input
                    type="number"
                    min={3}
                    max={300}
                    value={q.seconds}
                    list="quiz-timers"
                    onChange={(e) => update({ ...q, seconds: Number(e.target.value) })}
                  />
                </label>
                <datalist id="quiz-timers">
                  {times.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                {q.type !== 'poll' && <>
                <label>
                  {t('Maximum points')}
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={q.points}
                    list="quiz-points"
                    onChange={(e) => update({ ...q, points: Number(e.target.value) })}
                  />
                </label>
                <datalist id="quiz-points">
                  {pointPresets.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
                <label>
                  {t('Scoring mode')}
                  <small>{t('Question points and scoring settings apply in Speed Based and specialized formats.')}</small>
                  <select
                    value={q.mode}
                    onChange={(e) => update({ ...q, mode: e.target.value as Question['mode'] })}
                  >
                    <option value="speed">{t('Speed + accuracy')}</option>
                    <option value="accuracy">{t('Accuracy only')}</option>
                  </select>
                </label>
                </>}
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={q.shuffle}
                    onChange={(e) => update({ ...q, shuffle: e.target.checked })}
                  />{' '}
                  {t('Shuffle answers')}
                </label>
                <QuestionMetadata key={q.id} question={q} update={update} />
              </fieldset>
            </aside>
          </>
        ) : (
          <div className="panel">
            <Empty title={t('Add your first question')}>
              <button className="button primary" disabled={!editable} onClick={() => add(newQuestion())}>
                <Plus size={16} /> {t('Add question')}
              </button>
            </Empty>
          </div>
        )}
      </div>
      {panel === 'publish' && <PublishDialog quiz={form} status={status} publication={publication} groups={data.groups}
        write={confirmPublication} close={closePublication} hostAfter={hostAfter} goToQuestion={(index) => {
          setSelected(index)
          closePublication()
          requestAnimationFrame(() => document.querySelector<HTMLElement>(`.question-rail li:nth-child(${index + 1}) button`)?.focus())
        }} />}
      {panel === 'preview' && <Preview quiz={form} close={() => setPanel(null)} />}
      {(panel === 'assign' || panel === 'host') && (
        <AssignQuiz
          mode={panel}
          quiz={{ ...form, id: quiz.id, publication, ...(panel === 'host' && publication ? {
            title: publication.title, course_id: publication.course, rankingMode: publication.rankingMode,
          } : {}) }}
          defaultGroup={params.get('group')}
          close={() => setPanel(null)}
        />
      )}
      {panel === 'details' && (
        <Modal title={t('Quiz details')} close={() => setPanel(null)}>
          <div className="form-stack">
            <label>
              {t('Quiz title')}
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                maxLength={120}
              />
            </label>
            <label>
              {t('Description')}
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={3}
                maxLength={2000}
              />
            </label>
            <label>
              {t('Course')}
              <select
                value={form.course_id}
                onChange={(e) => setForm({ ...form, course_id: e.target.value })}
              >
                {data.courses
                  .filter((c) => !c.archived || c.id === form.course_id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
              </select>
            </label>
            <RankingModeSelector value={form.rankingMode ?? 'speed'} onChange={(rankingMode) => setForm({ ...form, rankingMode })} />
            <UploadInput
              label={t('Quiz cover')}
              value={form.cover}
              onChange={(cover) => setForm({ ...form, cover })}
            />
            <button className="button primary" onClick={() => setPanel(null)}>
              {t('Done')}
            </button>
          </div>
        </Modal>
      )}
      {panel === 'import' && (
        <ImportQuestions
          close={() => setPanel(null)}
          done={(questions) => {
            const ids = new Set(form.questions.map((question) => question.id))
            const appended = questions.map((question) => {
              const id = ids.has(question.id) ? uid() : question.id
              ids.add(id)
              return { ...question, id }
            })
            setSelected(form.questions.length)
            setForm({ ...form, questions: [...form.questions, ...appended] })
            setPanel(null)
          }}
        />
      )}
    </div>
  )
}
function ImportQuestions({ close, done }: { close: () => void; done: (questions: Question[]) => void }) {
  const { t } = useTranslation()
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  return (
    <Modal title={t('Import questions')} close={close}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!file) return
          setError('')
          try {
            if (file.size > 3_000_000) throw new Error(t('Choose a file under 3 MB.'))
            const text = await file.text()
            let rows: unknown
            if (file.name.toLowerCase().endsWith('.json')) rows = JSON.parse(text)
            else {
              const parsed = Papa.parse<Record<string, string>>(text, {
                header: true,
                skipEmptyLines: 'greedy',
              })
              if (parsed.errors.length) throw new Error(parsed.errors[0].message)
              rows = parsed.data.map((row, index) => {
                if (isInteractive(row.type) && !row.interaction_json?.trim())
                  throw new Error(t('Question {0}: add interaction_json for this question type. See the CSV template.', index + 1))
                const correct = new Set(row.correct?.split('|').map(Number))
                return {
                  ...newQuestion(),
                  interaction: row.interaction_json ? JSON.parse(row.interaction_json) : undefined,
                  topic: row.topic || undefined, subtopic: row.subtopic || undefined, tags: row.tags_json ? JSON.parse(row.tags_json) : undefined,
                  difficulty: row.difficulty || undefined,
                  ...(row.question_id ? { id: row.question_id } : {}),
                  text: row.question,
                  type: row.type || 'single',
                  seconds: Number(row.seconds || 20),
                  points: Number(row.points || 1000),
                  explanation: row.explanation || '',
                  mode: row.mode || 'speed',
                  shuffle: row.shuffle === 'true',
                  code: row.code || '',
                  image: row.image || undefined, imageAlt: row.image_alt || undefined, caption: row.caption || undefined,
                  language: row.language || undefined,
                  answers: [1, 2, 3, 4, 5, 6]
                    .filter((i) => row[`answer_${i}`] || row[`answer_${i}_code`] || row[`answer_${i}_image`])
                    .map((i) => ({ ...newAnswer(row[`answer_${i}`] || '', correct.has(i)), code: row[`answer_${i}_code`] || undefined,
                      ...(row[`answer_${i}_id`] ? { id: row[`answer_${i}_id`] } : {}),
                      image: row[`answer_${i}_image`] || undefined, imageAlt: row[`answer_${i}_alt`],
                      caption: row[`answer_${i}_caption`] || undefined })),
                }
              })
            }
            if (!Array.isArray(rows) || !rows.length)
              throw new Error(t('Provide a file with at least one question.'))
            const questions = rows.map((row, i) => {
              const q = questionSchema.safeParse(row)
              if (!q.success) throw new Error(t('Question {0}: {1}', i + 1, q.error.issues[0].message))
              return { ...q.data, answers: q.data.answers.map((option) => option.image
                ? { ...option, imageAlt: option.imageAlt ?? '' } : option) }
            })
            const issue = quizIssue({ questions })
            if (issue) throw new Error(issue)
            done(questions)
          } catch (error) {
            setError((error as Error).message)
          }
        }}
      >
        <p>{t('Add questions from a CSV or JSON file. The editor appends them to this quiz.')}</p>
        <a className="text-button" href="/examples/interactive-questions.json" download>{t('Interactive question examples')}</a>
        <div className="header-actions">
          <a className="text-button" href="/examples/quiz-all-types.csv" download>
            {t('CSV template')}
          </a>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              const q = newQuestion()
              q.text = 'Which holds true or false?'
              q.answers = [newAnswer('Boolean', true), newAnswer('Number')]
              saveFile('quiz-template.json', JSON.stringify([q], null, 2), 'application/json')
            }}
          >
            {t('JSON template')}
          </button>
        </div>
        <label>
          {t('Questions file')}
          <input
            type="file"
            accept=".csv,.json"
            required
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        </label>
        <Alert>{error}</Alert>
        <button className="button primary" disabled={!file}>
          <FileUp size={16} /> {t('Import questions')}
        </button>
      </form>
    </Modal>
  )
}
