import { useState, type FormEvent } from 'react'
import { Archive, CopyPlus, FileDown, Plus, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { difficulties, types, type Question, type Quiz } from '../shared/model'
import type { BankEntry } from '../server/question-bank'
import { api, date, saveFile, uid } from './api'
import { answerSet, newQuestion } from './editor'
import { InteractiveEditor, InteractionSolution, interactiveTitles, QuestionMetadata } from './interactive'
import { useTranslation } from './i18n'
import { useResource, useWorkspace } from './state'
import { Alert, Badge, Empty, Header, Modal, QuestionCode, QuizMedia, UploadInput } from './ui'

export const questionTitles: Record<Question['type'], string> = {
  single: 'Single choice', boolean: 'True or false', multiple: 'Multiple correct', code: 'Code Challenge', poll: 'Fun Poll', ...interactiveTitles,
}

export function QuestionBank() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data } = useWorkspace()
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Record<string, BankEntry>>({})
  const [editing, setEditing] = useState<BankEntry | 'new'>()
  const [preview, setPreview] = useState<BankEntry>()
  const [destination, setDestination] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const resource = useResource<{ rows: BankEntry[]; hasMore: boolean }>('/question-bank?page=' + page + '&' + filter)
  const quizzes = useResource<Quiz[]>(destination ? '/quizzes' : '/health')
  const keys = Object.keys(selected)
  const courses = data.courses.filter((course) => !course.archived)
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setFilter(new URLSearchParams([...form].flatMap(([key, value]) => value ? [[key, String(value)]] : [])).toString())
    setPage(1)
  }
  async function mutate(work: () => Promise<unknown>) {
    setError('')
    setBusy(true)
    try { await work(); resource.refresh() }
    catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  return <>
    <Header title={t('Question Bank')} description={t('Create and reuse questions across your courses.')} actions={<>
      <button className="button secondary" onClick={() => setImportOpen(true)}>{t('Import JSON')}</button>
      <button className="button primary" onClick={() => setEditing('new')}><Plus size={17} />{t('New question')}</button>
    </>} />
    <form className="panel qa-filters" onSubmit={applyFilters}>
      <label>{t('Search questions')}<input name="search" maxLength={120} /></label>
      <label>{t('Course')}<select name="course"><option value="">{t('All courses')}</option>{data.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
      <label>{t('Topic')}<input name="topic" maxLength={100} /></label>
      <label>{t('Tag')}<input name="tag" maxLength={40} /></label>
      <label>{t('Difficulty')}<select name="difficulty"><option value="">{t('All')}</option>{difficulties.map((level) => <option key={level} value={level}>{t(level)}</option>)}</select></label>
      <label>{t('Question type')}<select name="kind"><option value="">{t('All')}</option>{types.map((kind) => <option key={kind} value={kind}>{t(questionTitles[kind])}</option>)}</select></label>
      <label>{t('Sort results')}<select name="sort"><option value="updated">{t('Recently updated')}</option>
        <option value="created">{t('Recently created')}</option><option value="title">{t('Question text')}</option></select></label>
      <label>{t('Status')}<select name="archived"><option value="0">{t('Active')}</option><option value="1">{t('Archived')}</option></select></label>
      <button className="button secondary"><Search size={16} />{t('Apply filters')}</button>
    </form>
    <Alert>{error || resource.error}</Alert>
    {keys.length > 0 && <div className="panel qa-selection">
      <strong>{t('{0} selected', keys.length)}</strong>
      <button className="button primary" onClick={() => setDestination(true)}>{t('Use selected questions')}</button>
      <button className="button secondary" onClick={() =>
        saveFile('byterival-question-bank.json', JSON.stringify(Object.values(selected).map(({ question }) => question), null, 2), 'application/json')}>
        <FileDown size={16} />{t('Export selected')}</button>
      <button className="text-button" onClick={() => setSelected({})}>{t('Clear selection')}</button>
    </div>}
    {!resource.data && !resource.error && <p role="status">{t('Loading questions…')}</p>}
    {resource.data?.rows.length === 0 && <Empty title={t('No matching questions')} description={t('Change the filters or create a question.')} />}
    <div className="bank-grid">
      {resource.data?.rows.map((entry) => {
        const question = entry.question
        return <article className="panel bank-card" key={entry.id}>
          <div className="header-actions">
            {!entry.archived && <label className="checkbox-label"><input type="checkbox" checked={Boolean(selected[entry.id])}
              onChange={(event) => setSelected((current) => {
                const next = { ...current }
                if (event.target.checked) next[entry.id] = entry
                else delete next[entry.id]
                return next
              })} /> {t('Select')}</label>}
            <Badge tone={entry.archived ? 'neutral' : 'purple'}>{t(entry.archived ? 'Archived' : questionTitles[question.type])}</Badge>
          </div>
          <p className="eyebrow">{question.topic || data.courses.find((course) => course.id === entry.course_id)?.title || t('Unspecified')}</p>
          <h2>{question.text}</h2>
          {question.image && <QuizMedia src={question.image} alt={question.imageAlt || t('Question illustration')} />}
          <p>{t(question.difficulty ?? 'unspecified')} · {question.seconds}s · {question.points} {t('pts')}</p>
          <div className="header-actions">{question.tags?.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div>
          <small>{t('Created')} {date(entry.created)} · {t('Updated')} {date(entry.updated)} · {t('Revision')} {entry.revision}</small>
          <div className="header-actions">
            <button className="button secondary" onClick={() => setPreview(entry)}>{t('Preview')}</button>
            {!entry.archived && <button className="button secondary" onClick={() => setEditing(entry)}>{t('Edit')}</button>}
            <button className="icon-button" disabled={busy} aria-label={t('Duplicate')} onClick={() => void mutate(() =>
              api('/question-bank', 'POST', [{ course_id: entry.course_id, question }]))}><CopyPlus size={18} /></button>
            <button className="text-button" disabled={busy} onClick={() => void mutate(async () => {
              await api('/question-bank/' + entry.id + '/archive', 'PATCH', { archived: !entry.archived })
              setSelected((old) => { const next = { ...old }; delete next[entry.id]; return next })
            })}><Archive size={16} /> {t(entry.archived ? 'Restore' : 'Archive')}</button>
          </div>
        </article>
      })}
    </div>
    <div className="header-actions qa-pagination">
      <button className="button secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('Previous')}</button>
      <span>{t('Page {0}', page)}</span>
      <button className="button secondary" disabled={!resource.data?.hasMore} onClick={() => setPage(page + 1)}>{t('Next')}</button>
    </div>
    {editing && <BankAuthor entry={editing === 'new' ? undefined : editing} courses={courses}
      close={() => setEditing(undefined)} save={async (record) => {
        if (editing === 'new') await api('/question-bank', 'POST', [record])
        else {
          const updated = await api<BankEntry>('/question-bank/' + editing.id, 'PUT', { ...record, revision: editing.revision })
          if (selected[updated.id]) setSelected({ ...selected, [updated.id]: updated })
        }
        setEditing(undefined)
        resource.refresh()
      }} />}
    {preview && <Modal title={t('Question preview')} close={() => setPreview(undefined)}>
      <QuestionPreview question={preview.question} />
    </Modal>}
    {destination && <Modal title={t('Use selected questions')} close={() => setDestination(false)}>
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        void mutate(async () => {
          const quiz = form.get('quiz')
          const result = await api<{ id: string }>('/question-bank/apply', 'POST', {
            ids: keys, quiz: quiz || undefined, course: form.get('course') || undefined, title: form.get('title') || undefined,
          })
          navigate('/quizzes/' + result.id + '/edit')
        })
      }}>
        <p>{t('{0} selected', keys.length)}</p>
        <label>{t('Add to draft quiz')}<select name="quiz"><option value="">{t('Create a new quiz')}</option>
          {Array.isArray(quizzes.data) && quizzes.data.filter((q) => q.status === 'draft').map((q) => <option key={q.id} value={q.id}>{q.title}</option>)}</select></label>
        <label>{t('New quiz title')}<input name="title" maxLength={120} /></label>
        <label>{t('Course for new quiz')}<select name="course"><option value="">{t('Choose a course')}</option>
          {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}</select></label>
        <Alert>{error}</Alert>
        <button className="button primary" disabled={busy || keys.length > 100}>{t('Open quiz editor')}</button>
      </form>
    </Modal>}
    {importOpen && <Modal title={t('Import JSON')} close={() => setImportOpen(false)}>
      <a className="text-button" href="/examples/interactive-questions.json" download>{t('Interactive question examples')}</a>
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault()
        const file = new FormData(event.currentTarget).get('file')
        void mutate(async () => {
          if (!(file instanceof File) || file.size > 3_000_000) throw new Error(t('Choose a file under 3 MB.'))
          const questions: unknown = JSON.parse(await file.text())
          if (!Array.isArray(questions)) throw new Error(t('Provide a file with at least one question.'))
          await api('/question-bank', 'POST', questions.map((question) => ({ question })))
          setImportOpen(false)
        })
      }}>
        <label>{t('Questions file')}<input name="file" type="file" accept=".json" required /></label>
        <Alert>{error}</Alert>
        <button className="button primary" disabled={busy}>{t('Import questions')}</button>
      </form>
    </Modal>}
    {!courses.length && <Link to="/courses">{t('Courses')}</Link>}
  </>
}

function QuestionPreview({ question }: { question: Question }) {
  const { t } = useTranslation()
  return <div className="form-stack">
    <h3>{question.text}</h3>
    {question.image && <QuizMedia src={question.image} alt={question.imageAlt || t('Question illustration')} caption={question.caption} />}
    {question.code && <QuestionCode code={question.code} language={question.language} />}
    {question.interaction ? <InteractionSolution value={question.interaction} language={question.language} />
      : <ol>{question.answers.map((a) => <li key={a.id}>{a.text}{a.code && <QuestionCode code={a.code} language={question.language} />}
        {a.image && <QuizMedia src={a.image} alt={a.imageAlt || t('Answer illustration')} caption={a.caption} />}
        {a.correct && question.type !== 'poll' && <Badge>{t('Correct')}</Badge>}</li>)}</ol>}
    {question.explanation && <p>{question.explanation}</p>}
  </div>
}
function BankAuthor({ entry, courses, close, save }: {
  entry?: BankEntry; courses: { id: string; title: string }[]; close: () => void;
  save: (input: { question: Question; course_id: string | null }) => Promise<void>
}) {
  const { t } = useTranslation()
  const [question, setQuestion] = useState(entry?.question ?? newQuestion())
  const [course, setCourse] = useState(entry?.course_id ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const patch = (fields: Partial<Question>) => setQuestion({ ...question, ...fields })
  return <Modal title={t(entry ? 'Edit question' : 'New question')} close={close}>
    <form className="form-stack" onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError('')
      try { await save({ question, course_id: course || null }) }
      catch (error) { setError((error as Error).message) }
      finally { setBusy(false) }
    }}>
      <label>{t('Question text')}<textarea required maxLength={1500} value={question.text} onChange={(e) => patch({ text: e.target.value })} /></label>
      <label>{t('Question type')}<select value={question.type} onChange={(e) => setQuestion(answerSet(question, e.target.value as Question['type']))}>
        {types.map((kind) => <option key={kind} value={kind}>{t(questionTitles[kind])}</option>)}</select></label>
      <label>{t('Course')}<select value={course} onChange={(e) => setCourse(e.target.value)}>
        <option value="">{t('Unspecified')}</option>{courses.map((c) => <option value={c.id} key={c.id}>{c.title}</option>)}</select></label>
      <QuestionMetadata question={question} update={setQuestion} />
      <div className="qa-filters">
        <label>{t('Time limit (seconds)')}<input type="number" min={3} max={300} value={question.seconds} onChange={(e) => patch({ seconds: +e.target.value })} /></label>
        {question.type !== 'poll' && <label>{t('Maximum points')}<input type="number" min={0} max={10000} value={question.points} onChange={(e) => patch({ points: +e.target.value })} /></label>}
        {question.type !== 'poll' && <label>{t('Scoring mode')}<select value={question.mode} onChange={(e) => patch({ mode: e.target.value as Question['mode'] })}>
          <option value="speed">{t('Speed + accuracy')}</option><option value="accuracy">{t('Accuracy only')}</option></select></label>}
      </div>
      {question.interaction ? <InteractiveEditor key={question.type} question={question} update={setQuestion} /> : question.answers.map((answer, index) => {
        const edit = (fields: Partial<typeof answer>) => patch({ answers: question.answers.map((option) => option.id === answer.id ? { ...option, ...fields } : option) })
        return <section className="form-stack bank-answer" key={answer.id}>
          <label>{t('Answer {0}', index + 1)}<input value={answer.text} maxLength={500} onChange={(e) => edit({ text: e.target.value })} /></label>
          {question.type !== 'poll' && <label className="checkbox-label"><input name="correct-bank" type={question.type === 'multiple' ? 'checkbox' : 'radio'}
            checked={answer.correct} onChange={(e) => question.type === 'multiple' ? edit({ correct: e.target.checked })
              : patch({ answers: question.answers.map((option) => ({ ...option, correct: option.id === answer.id })) })} /> {t('Correct')}</label>}
          <details><summary>{t('Question media and explanation')}</summary>
            <UploadInput label={t('Image for answer {0}', index + 1)} value={answer.image} onChange={(image) => edit({ image, imageAlt: answer.imageAlt ?? '' })} />
            {answer.image && <>
              <label>{t('Accessible description')}<input maxLength={300} value={answer.imageAlt ?? ''} onChange={(e) => edit({ imageAlt: e.target.value })} /></label>
              <label>{t('Media caption')}<input maxLength={300} value={answer.caption ?? ''} onChange={(e) => edit({ caption: e.target.value })} /></label>
            </>}
            <label>{t('Code for answer {0}', index + 1)}<textarea className="monospace" maxLength={4000} value={answer.code ?? ''} onChange={(e) => edit({ code: e.target.value })} /></label>
          </details>
          {question.type !== 'boolean' && <button type="button" className="text-button" disabled={question.answers.length <= 2}
            onClick={() => patch({ answers: question.answers.filter((option) => option.id !== answer.id) })}>{t('Remove answer')}</button>}
        </section>
      })}
      {!question.interaction && question.type !== 'boolean' && <button type="button" className="button secondary" disabled={question.answers.length >= 6}
        onClick={() => patch({ answers: [...question.answers, { id: uid(), text: '', correct: false }] })}>{t('Add answer')}</button>}
      <details>
        <summary>{t('Question media and explanation')}</summary>
        <UploadInput label={t('Question image')} value={question.image} onChange={(image) => patch({ image })} />
        {question.image && <>
          <label>{t('Accessible description')}<input maxLength={300} value={question.imageAlt ?? ''} onChange={(e) => patch({ imageAlt: e.target.value })} /></label>
          <label>{t('Media caption')}<input maxLength={300} value={question.caption ?? ''} onChange={(e) => patch({ caption: e.target.value })} /></label>
        </>}
        <label>{t('Programming code')}<textarea className="monospace" maxLength={6000} value={question.code} onChange={(e) => patch({ code: e.target.value })} /></label>
        <label>{t('Answer explanation')}<textarea maxLength={2000} value={question.explanation} onChange={(e) => patch({ explanation: e.target.value })} /></label>
      </details>
      {preview && <QuestionPreview question={question} />}
      <Alert>{error}</Alert>
      <div className="header-actions">
        <button type="button" className="button secondary" onClick={() => setPreview(!preview)}>{t('Preview')}</button>
        <button className="button primary" disabled={busy}>{t('Save question')}</button>
      </div>
    </form>
  </Modal>
}
