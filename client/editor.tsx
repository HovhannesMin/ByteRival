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
  type QuizStatus,
} from '../shared/model'
import { api, date, saveFile, uid } from './api'
import { useResource, useWorkspace } from './state'
import { Alert, Badge, CourseArt, Empty, Header, Modal, QuestionCode, UploadInput } from './ui'

const newAnswer = (text = '', correct = false) => ({ id: uid(), text, correct })
const newQuestion = (): Question => ({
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
function answerSet(q: Question, type: Question['type']): Question {
  if (type === 'boolean') return { ...q, type, answers: [newAnswer('True', true), newAnswer('False')] }
  if (type === 'multiple') return { ...q, type }
  const correct = q.answers.find((a) => a.correct)?.id ?? q.answers[0].id
  return { ...q, type, answers: q.answers.map((a) => ({ ...a, correct: a.id === correct })) }
}
function rekey(q: Question) {
  return { ...q, id: uid(), answers: q.answers.map((a) => ({ ...a, id: uid() })) }
}

export function QuizLibrary() {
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
        title="Quiz Library"
        description="Create once, then reuse quizzes across your groups."
        actions={
          <Link
            to={`/quizzes/new${selectedGroup ? `?course=${selectedGroup.course_id}&group=${selectedGroup.id}` : ''}`}
            className="button primary"
          >
            <Plus size={17} /> Create quiz
          </Link>
        }
      />
      <div className="filter-bar">
        <input
          aria-label="Search quizzes"
          placeholder="Search quizzes…"
          value={search.get('q') ?? ''}
          onChange={(e) => set('q', e.target.value)}
        />
        <select
          aria-label="Filter course"
          value={course}
          onChange={(e) => set('course', e.target.value)}
        >
          <option value="">All courses</option>
          {data.courses.map((c) => (
            <option value={c.id} key={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select aria-label="Filter group" value={group} onChange={(e) => set('group', e.target.value)}>
          <option value="">All groups</option>
          {data.groups.map((g) => (
            <option value={g.id} key={g.id}>
              {g.course} · {g.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter status"
          value={status}
          onChange={(e) => set('status', e.target.value)}
        >
          <option value="">Active quizzes</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </select>
        <select
          aria-label="Sort quizzes"
          value={search.get('sort') ?? ''}
          onChange={(e) => set('sort', e.target.value)}
        >
          <option value="">Recently edited</option>
          <option value="oldest">Oldest edited</option>
          <option value="title">Title A–Z</option>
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
                      {q.status}
                    </Badge>
                  </div>
                  <p>
                    {course?.title ?? 'Course'} · {q.questions.length} questions ·{' '}
                    {Math.ceil(duration / 60)} min
                  </p>
                  <p>
                    {q.assignments.length
                      ? `${new Set(q.assignments.map((a) => a.group_id)).size} assigned groups: ${[...new Set(q.assignments.map((a) => a.group))].join(', ')}`
                      : 'No group assignments yet'}
                  </p>
                  <p>
                    Edited {date(q.updated)} · {q.completed} completed
                  </p>
                  <div className="quiz-actions">
                    <Link
                      className="button secondary"
                      to={`/quizzes/${q.id}/edit${group ? `?group=${group}` : ''}`}
                    >
                      Edit
                    </Link>
                    <button
                      className="button secondary"
                      onClick={() => setModal({ quiz: q, mode: 'preview' })}
                    >
                      Preview
                    </button>
                    {q.status === 'published' && (
                      <button
                        className="button primary"
                        onClick={() => setModal({ quiz: q, mode: 'host' })}
                      >
                        <CirclePlay size={16} /> Host live
                      </button>
                    )}
                  </div>
                  <details className="quiz-more">
                    <summary>More actions</summary>
                    <div className="header-actions">
                      {q.status !== 'archived' && (
                        <button
                          className="text-button"
                          onClick={() => setModal({ quiz: q, mode: 'assign' })}
                        >
                          Assign to group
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
                        Duplicate
                      </button>
                      {q.completed > 0 && (
                        <Link className="text-button" to={`/reports?quiz=${q.id}`}>
                          View results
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
                        {q.status === 'archived' ? 'Restore' : 'Archive'}
                      </button>
                    </div>
                  </details>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <Empty title="No quizzes match" description="Adjust your filters or create your first quiz." />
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
  quiz: Pick<Quiz, 'id' | 'title' | 'course_id'>
  mode: 'assign' | 'host'
  defaultGroup?: string | null
  close: () => void
}) {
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
  const [practice, setPractice] = useState(false)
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
          ranked: !practice,
          guests: practice && data.has('guests'),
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
    <Modal title={mode === 'host' ? 'Host a live quiz' : 'Assign quiz to group'} close={close}>
      <p className="subtle">{quiz.title}</p>
      {active.length ? (
        <form className="form-stack" onSubmit={submit}>
          <label>
            Group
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
            Ranked assignment
            <select
              aria-label="Ranked assignment"
              value={selection}
              onChange={(e) => setSelection(e.target.value)}
            >
              <option value="default">
                {available.some((a) => a.name === 'Default')
                  ? 'Default assignment'
                  : 'Create default assignment'}
              </option>
              {available
                .filter((a) => a.name !== 'Default')
                .map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.name}
                  </option>
                ))}
              <option value="new">Create a separate assignment</option>
            </select>
          </label>
          {selection === 'new' && (
            <label>
              Assignment name
              <input name="name" maxLength={120} required placeholder="Week 4 review" />
            </label>
          )}
          {mode === 'host' && (
            <>
              <label>
                Room mode
                <select
                  value={practice ? 'practice' : 'ranked'}
                  onChange={(e) => setPractice(e.target.value === 'practice')}
                >
                  <option value="ranked">Ranked · counts toward group standings</option>
                  <option value="practice">Practice · standings stay unchanged</option>
                </select>
              </label>
              {practice && (
                <label className="checkbox-label">
                  <input name="guests" type="checkbox" /> Allow guest participants
                </label>
              )}
              <p className="subtle">Each student earns cumulative points once per ranked assignment.</p>
            </>
          )}
          <Alert>{error}</Alert>
          <button className="button primary" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'host' ? 'Create private room' : 'Assign quiz'}
          </button>
        </form>
      ) : (
        <Empty title="Create an active group first">
          <Link className="button secondary" to="/groups">
            Manage groups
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
  const [index, setIndex] = useState(0)
  const q = quiz.questions[index]
  return (
    <Modal title={`Preview · ${quiz.title}`} close={close}>
      {q ? (
        <div className="preview-question">
          <p className="subtle">
            Question {index + 1} of {quiz.questions.length} · {q.seconds}s · {q.points} points
          </p>
          <h3>{q.text || 'Untitled question'}</h3>
          {q.image && <img className="question-image" src={q.image} alt="Question illustration" />}
          {q.code && <QuestionCode code={q.code} />}
          <div className="answers preview-answers">
            {q.answers.map((a, i) => (
              <div key={a.id} className={`answer-card answer-${i}`}>
                <span className="answer-symbol">{shapes[i]}</span>
                <strong>{a.text || 'Image answer'}</strong>
                {a.image && <img src={a.image} alt="Answer illustration" />}
                {a.correct && <Check size={19} />}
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
              Previous
            </button>
            <button
              className="button primary"
              disabled={index === quiz.questions.length - 1}
              onClick={() => setIndex(index + 1)}
            >
              Next question
            </button>
          </div>
        </div>
      ) : (
        <Empty title="Add a question to see a preview" />
      )}
    </Modal>
  )
}

export function NewQuiz() {
  const { data, refresh } = useWorkspace()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const active = data.courses.filter((c) => !c.archived)
  const course = active.find((c) => c.id === params.get('course')) ?? active[0]
  const [selected, setSelected] = useState(course?.id ?? '')
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Header title="Create quiz" description="Choose a course and name the quiz to open the editor." />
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
              Quiz title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Design systems review"
                maxLength={120}
                required
                autoFocus
              />
            </label>
            <label>
              Course
              <select value={selected} onChange={(e) => setSelected(e.target.value)}>
                {active.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <Alert>{error}</Alert>
            <button className="button primary" disabled={busy}>
              <Plus size={17} /> {busy ? 'Creating…' : 'Create draft'}
            </button>
          </form>
        </section>
      ) : (
        <Empty title="Create a course first">
          <Link className="button primary" to="/courses">
            Manage courses
          </Link>
        </Empty>
      )}
    </>
  )
}
export function QuizEditor() {
  const { id } = useParams()
  const result = useResource<Quiz>(`/quizzes/${id}`)
  if (!result.data)
    return result.error ? (
      <Empty title="Quiz unavailable" description={result.error} />
    ) : (
      <p role="status">Loading editor…</p>
    )
  return <Editor key={result.data.id} quiz={result.data} />
}
function Editor({ quiz }: { quiz: Quiz }) {
  const [form, setForm] = useState<QuizInput>(() => ({
    title: quiz.title,
    description: quiz.description,
    course_id: quiz.course_id,
    cover: quiz.cover,
    questions: quiz.questions,
  }))
  const [selected, setSelected] = useState(0)
  const [status, setStatus] = useState(quiz.status)
  const [sync, setSync] = useState('Saved')
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<'preview' | 'assign' | 'host' | 'import' | 'details' | null>(null)
  const [params] = useSearchParams()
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
        const result = await api<{ status: QuizStatus }>(`/quizzes/${quiz.id}`, 'PUT', input)
        saved.current = payload
        setStatus(result.status)
        setSync('Saved')
      })
    queue.current = pending
    return pending
  }
  const saveRef = useRef(write)
  saveRef.current = write
  useEffect(() => {
    if (!editable || JSON.stringify(form) === saved.current || !form.title.trim()) return
    const timer = setTimeout(() => {
      void saveRef.current(form).catch((error) => {
        setSync('Unsaved')
        setError(error.message)
      })
    }, 650)
    return () => clearTimeout(timer)
  }, [editable, form])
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
  async function manual(action: 'save' | 'publish' | 'host' | 'assign') {
    setError('')
    try {
      if (!form.title.trim()) throw new Error('Give the quiz a title.')
      if (action === 'publish' || action === 'host') {
        const invalid = quizIssue(form)
        if (invalid) throw new Error(invalid)
      }
      await write(form)
      if (action === 'publish' || action === 'host') {
        const result = await api<{ status: QuizStatus }>(`/quizzes/${quiz.id}/publish`, 'PATCH', {
          published: true,
        })
        setStatus(result.status)
      }
      if (action === 'host' || action === 'assign') setPanel(action)
      refresh()
    } catch (error) {
      setError((error as Error).message)
      setSync('Unsaved')
    }
  }
  return (
    <div className="editor">
      <Header
        title={form.title || 'Untitled quiz'}
        breadcrumb={
          <>
            <Link to="/quizzes">Quiz Library</Link>
            <ChevronRight size={14} /> Editor
          </>
        }
        description={`${status[0].toUpperCase() + status.slice(1)} · ${form.questions.length} questions`}
        actions={
          <>
            <span role="status" className="save-status">
              {sync === 'Saved' && <Check size={15} />} {sync}
            </span>
            {editable && (
              <button className="button secondary" onClick={() => void manual('save')}>
                <Save size={16} /> Save
              </button>
            )}
            <button className="button secondary" onClick={() => setPanel('preview')}>
              Preview
            </button>
            {editable && (
              <button className="button secondary" onClick={() => void manual('publish')}>
                Publish quiz
              </button>
            )}
            {editable && (
              <button className="button primary" onClick={() => void manual('host')}>
                <CirclePlay size={17} /> Host live
              </button>
            )}
          </>
        }
      />
      <Alert>{error}</Alert>
      <div className="editor-toolbar">
        <button className="button secondary" disabled={!editable} onClick={() => setPanel('details')}>
          Quiz details
        </button>
        <button className="button secondary" disabled={!editable} onClick={() => void manual('assign')}>
          Assign to group
        </button>
        <button className="button secondary" disabled={!editable} onClick={() => setPanel('import')}>
          <FileUp size={16} /> Import questions
        </button>
        {!editable && <Badge>Archived</Badge>}
      </div>
      <div className="editor-grid">
        <aside className="panel question-rail">
          <h2>Questions</h2>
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
                    <small>Question {index + 1}</small>
                    <strong>{question.text || 'Untitled question'}</strong>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <button className="button secondary" disabled={!editable} onClick={() => add(newQuestion())}>
            <Plus size={16} /> Add question
          </button>
        </aside>
        {q ? (
          <>
            <section className="panel question-workspace">
              <div className="section-head">
                <h2>Question {selected + 1}</h2>
                <div className="header-actions">
                  <button
                    className="icon-button"
                    disabled={!editable || selected === 0}
                    aria-label="Move question up"
                    onClick={() => reorder(selected, selected - 1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={!editable || selected === form.questions.length - 1}
                    aria-label="Move question down"
                    onClick={() => reorder(selected, selected + 1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={!editable}
                    aria-label="Duplicate question"
                    onClick={() => add(rekey(q), selected + 1)}
                  >
                    <CopyIcon size={17} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={!editable}
                    aria-label="Delete question"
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
                  Question text
                  <textarea
                    rows={3}
                    value={q.text}
                    onChange={(e) => update({ ...q, text: e.target.value })}
                    placeholder="Enter your question…"
                    maxLength={1500}
                  />
                </label>
                <div className="answers editor-answers">
                  {q.answers.map((a, i) => (
                    <div key={a.id} className={`answer-card answer-${i}`}>
                      <span className="answer-symbol" aria-hidden="true">
                        {shapes[i]}
                      </span>
                      <input
                        aria-label={`Answer ${i + 1}`}
                        value={a.text}
                        placeholder={`Answer ${i + 1}`}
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
                      <label className="correct-toggle">
                        <input
                          type={q.type === 'multiple' ? 'checkbox' : 'radio'}
                          name={`correct-${q.id}`}
                          aria-label={`Answer ${i + 1} is correct`}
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
                      </label>
                      {q.answers.length > 2 && q.type !== 'boolean' && (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Remove answer ${i + 1}`}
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
                    <Plus size={16} /> Add answer
                  </button>
                )}
                <details className="media-options">
                  <summary>Question media and explanation</summary>
                  <div className="form-stack">
                    <UploadInput
                      label="Question image"
                      value={q.image}
                      onChange={(image) => update({ ...q, image })}
                    />
                    <label>
                      Programming code
                      <textarea
                        className="monospace"
                        rows={4}
                        value={q.code}
                        onChange={(e) => update({ ...q, code: e.target.value })}
                        maxLength={6000}
                      />
                    </label>
                    {q.code && <QuestionCode code={q.code} />}
                    <label>
                      Answer explanation
                      <textarea
                        rows={3}
                        value={q.explanation}
                        onChange={(e) => update({ ...q, explanation: e.target.value })}
                        maxLength={2000}
                      />
                    </label>
                    {q.answers.map((a, i) => (
                      <UploadInput
                        key={a.id}
                        label={`Answer ${i + 1} image`}
                        value={a.image}
                        onChange={(image) =>
                          update({
                            ...q,
                            answers: q.answers.map((x) => (x.id === a.id ? { ...x, image } : x)),
                          })
                        }
                      />
                    ))}
                  </div>
                </details>
              </fieldset>
            </section>
            <aside className="panel question-settings">
              <h2>Question settings</h2>
              <fieldset className="form-stack" disabled={!editable}>
                <label>
                  Question type
                  <select
                    value={q.type}
                    onChange={(e) => update(answerSet(q, e.target.value as Question['type']))}
                  >
                    <option value="single">Single choice</option>
                    <option value="boolean">True or false</option>
                    <option value="multiple">Multiple correct</option>
                  </select>
                </label>
                <label>
                  Time limit (seconds)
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
                <label>
                  Maximum points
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
                  Scoring mode
                  <select
                    value={q.mode}
                    onChange={(e) => update({ ...q, mode: e.target.value as Question['mode'] })}
                  >
                    <option value="speed">Speed + accuracy</option>
                    <option value="accuracy">Accuracy only</option>
                  </select>
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={q.shuffle}
                    onChange={(e) => update({ ...q, shuffle: e.target.checked })}
                  />{' '}
                  Shuffle answers
                </label>
              </fieldset>
            </aside>
          </>
        ) : (
          <div className="panel">
            <Empty title="Add your first question">
              <button className="button primary" disabled={!editable} onClick={() => add(newQuestion())}>
                <Plus size={16} /> Add question
              </button>
            </Empty>
          </div>
        )}
      </div>
      {panel === 'preview' && <Preview quiz={form} close={() => setPanel(null)} />}
      {(panel === 'assign' || panel === 'host') && (
        <AssignQuiz
          mode={panel}
          quiz={{ ...form, id: quiz.id }}
          defaultGroup={params.get('group')}
          close={() => setPanel(null)}
        />
      )}
      {panel === 'details' && (
        <Modal title="Quiz details" close={() => setPanel(null)}>
          <div className="form-stack">
            <label>
              Quiz title
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                maxLength={120}
              />
            </label>
            <label>
              Description
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={3}
                maxLength={2000}
              />
            </label>
            <label>
              Course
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
            <UploadInput
              label="Quiz cover"
              value={form.cover}
              onChange={(cover) => setForm({ ...form, cover })}
            />
            <button className="button primary" onClick={() => setPanel(null)}>
              Done
            </button>
          </div>
        </Modal>
      )}
      {panel === 'import' && (
        <ImportQuestions
          close={() => setPanel(null)}
          done={(questions) => {
            setSelected(form.questions.length)
            setForm({ ...form, questions: [...form.questions, ...questions] })
            setPanel(null)
          }}
        />
      )}
    </div>
  )
}
function ImportQuestions({ close, done }: { close: () => void; done: (questions: Question[]) => void }) {
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  return (
    <Modal title="Import questions" close={close}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!file) return
          setError('')
          try {
            if (file.size > 3_000_000) throw new Error('Choose a file under 3 MB.')
            const text = await file.text()
            let rows: unknown
            if (file.name.toLowerCase().endsWith('.json')) rows = JSON.parse(text)
            else {
              const parsed = Papa.parse<Record<string, string>>(text, {
                header: true,
                skipEmptyLines: 'greedy',
              })
              if (parsed.errors.length) throw new Error(parsed.errors[0].message)
              rows = parsed.data.map((row) => {
                const correct = new Set(row.correct?.split('|').map(Number))
                return {
                  ...newQuestion(),
                  text: row.question,
                  type: row.type || 'single',
                  seconds: Number(row.seconds || 20),
                  points: Number(row.points || 1000),
                  explanation: row.explanation || '',
                  answers: [1, 2, 3, 4, 5, 6]
                    .filter((i) => row[`answer_${i}`])
                    .map((i) => newAnswer(row[`answer_${i}`], correct.has(i))),
                }
              })
            }
            if (!Array.isArray(rows) || !rows.length)
              throw new Error('Provide a file with at least one question.')
            const questions = rows.map((row, i) => {
              const q = questionSchema.safeParse(row)
              if (!q.success) throw new Error(`Question ${i + 1}: ${q.error.issues[0].message}`)
              return rekey(q.data)
            })
            const issue = quizIssue({ questions })
            if (issue) throw new Error(issue)
            done(questions)
          } catch (error) {
            setError((error as Error).message)
          }
        }}
      >
        <p>Add questions from a CSV or JSON file. The editor appends them to this quiz.</p>
        <div className="header-actions">
          <button
            type="button"
            className="text-button"
            onClick={() =>
              saveFile(
                'quiz-template.csv',
                'question,type,seconds,points,answer_1,answer_2,answer_3,answer_4,correct,explanation\nWhich type holds true or false?,single,20,1000,Boolean,Number,String,Array,1,Booleans have two values.\n',
              )
            }
          >
            CSV template
          </button>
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
            JSON template
          </button>
        </div>
        <label>
          Questions file
          <input
            type="file"
            accept=".csv,.json"
            required
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        </label>
        <Alert>{error}</Alert>
        <button className="button primary" disabled={!file}>
          <FileUp size={16} /> Import questions
        </button>
      </form>
    </Modal>
  )
}
