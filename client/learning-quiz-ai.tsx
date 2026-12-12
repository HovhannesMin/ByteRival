import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Papa from 'papaparse'
import { api, saveFile } from './api'
import { useResource } from './state'
import { Alert, Empty, Modal, QuestionCode } from './ui'
import { useLearningFlags } from './learning-context'
import { useTranslation } from './i18n'
import { difficulties, questionSchema, types, type Course, type Question } from '../shared/model'
import { AuroraHero } from './aurora-experience'
import { catalogQuizTopic, publicQuizTopics } from '../shared/quiz-ai-topics'
import { InteractionSolution } from './interactive'
import './learning-workspace.css'

const labels: Record<Question['type'],string> = { single:'Single Choice',boolean:'True or False',multiple:'Multiple Correct',
  code:'Code Challenge',poll:'Fun Poll',puzzle:'Code Puzzle',typed:'Type the Answer',match:'Match the Pairs' }
type Provider = 'mock' | 'multi' | 'openrouter' | 'ollama' | 'llamacpp' | 'cloudflare' | 'groq' | 'disabled'

function fileContent(file?: File) {
  if (!file) return Promise.resolve(undefined)
  if (file.size > 1_048_576) return Promise.reject(new Error('Upload a file of up to 1 MiB.'))
  return new Promise<{name:string;content:string}>((resolve,reject)=>{
    const reader = new FileReader()
    reader.onload = () => resolve({name:file.name,content:String(reader.result).split(',')[1] ?? ''})
    reader.onerror = () => reject(new Error('File could not be read.'))
    reader.readAsDataURL(file)
  })
}
function exportQuestions(questions: Question[]) {
  return Papa.unparse(questions.map(q=>({
    question_id:q.id,question:q.text,type:q.type,seconds:q.seconds,points:q.points,topic:q.topic ?? '',subtopic:q.subtopic ?? '',
    explanation:q.explanation,difficulty:q.difficulty ?? '',language:q.language ?? '',code:q.code,mode:q.mode,shuffle:q.shuffle,
    interaction_json:q.interaction ? JSON.stringify(q.interaction) : '',tags_json:JSON.stringify(q.tags ?? []),
    ...Object.fromEntries(q.answers.flatMap((a,index)=>[[`answer_${index+1}`,a.text],[`answer_${index+1}_id`,a.id]])),
    correct:q.answers.flatMap((a,index)=>a.correct ? [index+1] : []).join('|'),
  })),{escapeFormulae:true})
}

export function QuizAI() {
  const { t } = useTranslation()
  return useLearningFlags().quizAi ? <Generator /> : <Empty title={t('This module is unavailable.')} />
}

type PersonalQuizDraft = { id: string; title: string; topic: string; questions: Question[]; archived: number }
type Launch = 'solo' | 'private'

export function StudentQuizStudio() {
  const { t } = useTranslation()
  const { quiz } = useParams()
  if (!useLearningFlags().quizAi) return <Empty title={t('This module is unavailable.')} />
  return quiz ? <PersonalQuizEditor key={quiz} quiz={quiz} /> : <QuizComposer key="new-personal" personal />
}

function PersonalQuizEditor({quiz}:{quiz:string}) {
  const { t } = useTranslation()
  const source = useResource<PersonalQuizDraft>('/student/my-quizzes/'+quiz)
  if (!source.data) return source.error ? <Alert>{t(source.error)}</Alert> : <p role="status">{t('Loading…')}</p>
  return <QuizComposer personal initial={source.data} />
}

function Generator() {
  const courses = useResource<Course[]>('/courses')
  return <QuizComposer courses={courses.data} />
}

function QuizComposer({ personal=false, initial, courses=[] }:{personal?:boolean;initial?:PersonalQuizDraft;courses?:Course[]}) {
  const { t, language } = useTranslation()
  const navigate = useNavigate()
  const endpoint = personal ? '/learning/student/quiz-ai' : '/learning/quiz-ai'
  const status = useResource<{provider:Provider;externalMaterial?:boolean;privateMaterial?:boolean;catalogOnly?:boolean}>(endpoint)
  const [title,setTitle] = useState(initial?.title ?? '')
  const [savedId,setSavedId] = useState(initial?.id)
  const [editingError,setEditingError] = useState('')
  const [provider,setProvider] = useState<Provider>()
  const [topic,setTopic] = useState(initial?.topic ?? '')
  const [prompt,setPrompt] = useState('')
  const [objectives,setObjectives] = useState('')
  const [file,setFile] = useState<File>()
  const [consent,setConsent] = useState(false)
  const [locale,setLocale] = useState(language)
  const [difficulty,setDifficulty] = useState<NonNullable<Question['difficulty']>|'mixed'>('medium')
  const [count,setCount] = useState(8)
  const [seconds,setSeconds] = useState(30)
  const [points,setPoints] = useState(1000)
  const [explanations,setExplanations] = useState(true)
  const [kinds,setKinds] = useState<Question['type'][]>([...types])
  const [questions,setQuestions] = useState<Question[]>(initial?.questions ?? [])
  const [selection,setSelection] = useState<string[]>([])
  const [editing,setEditing] = useState<{id:string;json:string}>()
  const [course,setCourse] = useState('')
  const [busy,setBusy] = useState(false)
  const [stage,setStage] = useState<'prepare'|'generate'>()
  const activeRequest=useRef<AbortController>(undefined)
  useEffect(()=>()=>activeRequest.current?.abort(),[])
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const activeCourses = courses.filter(x=>!x.archived)
  const courseId = course || activeCourses[0]?.id || ''
  const [custom,setCustom]=useState(false)
  const external=Boolean(custom&&status.data?.externalMaterial)
  const catalogOnly = status.data?.catalogOnly === true&&!external
  const chosenTopic = catalogQuizTopic(topic)
  const canGenerate = Boolean(status.data && status.data.provider !== 'disabled' &&
    (catalogOnly ? chosenTopic : external || status.data.privateMaterial !== false || !(file || prompt.trim() || objectives.trim())))
  const canSave = personal ? Boolean(title.trim()) && !initial?.archived : Boolean(courseId)

  async function generate(replace: string[] = [], force?: Question['type']) {
    if(activeRequest.current || !canGenerate || !consent)return
    const request=new AbortController()
    activeRequest.current=request
    setBusy(true); setError(''); setNotice('');setStage('prepare')
    try {
      const material=catalogOnly ? undefined : await fileContent(file)
      request.signal.throwIfAborted()
      setStage('generate')
      const targets = replace.map(key=>questions.find(q=>q.id===key)!).filter(Boolean)
      const requested = targets.length ? targets.map(q=>force ?? q.type) : kinds
      const data = await api<{result:Question[];provider:Provider;explanationsWithheld?:number}>(endpoint,'POST',{
        topic:catalogOnly ? chosenTopic : topic,consent,language:locale,difficulty,kinds:requested,seconds,points,
        ...(catalogOnly ? {} : {prompt,objectives,file:material,processing:external?'external-education-v1':undefined}),
        count:targets.length || count,explanations,
      },request.signal)
      const replacements = new Map(targets.map((q,index)=>[q.id,data.result[index]]))
      setQuestions(targets.length ? questions.map(q=>replacements.get(q.id) ?? q) : data.result)
      setSelection([]); setProvider(data.provider)
      if(data.explanationsWithheld) setNotice('Some explanations were withheld because the AI could not confirm that they match the answer keys.')
    } catch (error) {
      if(request.signal.aborted)setNotice('Generation cancelled.')
      else setError((error as Error).message)
    } finally {
      activeRequest.current=undefined
      setStage(undefined);setBusy(false)
    }
  }

  function revise(key:string,values:Partial<Pick<Question,'seconds'|'points'>>){
    setQuestions(current=>current.map(question=>question.id===key?{...question,...values}:question))
  }
  function reorder(index:number,direction:number){
    const destination=index+direction
    if(destination<0||destination>=questions.length)return
    const next=[...questions]
    ;[next[index],next[destination]]=[next[destination],next[index]]
    setQuestions(next)
  }

  async function save(bank = false, launch?:Launch) {
    setBusy(true); setError(''); setNotice('')
    try {
      if (personal) {
        const path = '/student/my-quizzes'
        const saved = await api<{id:string}>(savedId ? path+'/'+savedId : path,savedId ? 'PUT' : 'POST',{
          title,topic:topic.slice(0,100),questions,
        })
        setSavedId(saved.id)
        if (launch) {
          const room = await api<{id:string}>(path+'/'+saved.id+'/play','POST',{kind:launch})
          navigate('/student/room/'+room.id)
        } else navigate('/student/my-quizzes')
      } else if (bank) {
        const selected = selection.length ? questions.filter(q=>selection.includes(q.id)) : questions
        await api('/question-bank','POST',selected.map(question=>({course_id:courseId,question})))
        setNotice('Saved to Question Bank')
      } else {
        const saved = await api<{id:string}>('/quizzes','POST',{
          title:topic.slice(0,120),description:objectives,course_id:courseId,questions,
        })
        navigate('/quizzes/'+saved.id+'/edit')
      }
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }

  const mock = (provider ?? status.data?.provider) === 'mock'
  const stageLabel=stage==='prepare'?'Preparing learning material':stage==='generate'?'Generating and validating questions':questions.length?'Draft ready for review':'Draft configuration'
  return <div className="learning-space aurora2-workspace aurora2-studio-workspace">
    <AuroraHero scene="studio" title={t('AI Quiz Studio')} state={t(stageLabel)}
      description={t(catalogOnly ? 'Create a quiz from a public study topic.' : personal
        ? 'Create a private practice quiz from any topic or study material.'
        : 'Generate questions, review their answer keys, then save a draft for the Quiz Editor.')}>
      {personal && <Link className="button secondary" to="/student/my-quizzes">{t('My Quizzes')}</Link>}
    </AuroraHero>
    <Alert>{status.error && t(status.error)}</Alert>
    {mock && <p className="learning-notice" role="status">{t('Mock provider. These are fictional preview examples.')}</p>}
    {status.data?.provider === 'disabled' && <p role="status">{t('AI has not been configured.')}</p>}
    {!catalogOnly && status.data?.provider !== 'disabled' && !canGenerate && status.data?.privateMaterial === false && <p role="status">{t('AI can use public topics only. Remove private material to generate.')}</p>}
    <form className="panel learning-panel aurora2-studio-form" onSubmit={(event:FormEvent) => { event.preventDefault(); void generate() }}>
      <div className="learning-filters aurora2-studio-settings">
        {personal ? <label>{t('Quiz title')}<input required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></label> : <label>{t('Course')}<select value={courseId} onChange={e=>setCourse(e.target.value)}>
          {activeCourses.map(x=><option value={x.id} key={x.id}>{x.title}</option>)}
        </select></label>}
        <label>{t('Language')}<select value={locale} onChange={e=>setLocale(e.target.value === 'hy' ? 'hy' : 'en')}><option value="en">English</option><option value="hy">Հայերեն</option></select></label>
        <label>{t('Difficulty')}<select value={difficulty} onChange={e=>setDifficulty(e.target.value as typeof difficulty)}>
          {[...difficulties,'mixed'].map(value=><option key={value} value={value}>{t(value === 'mixed' ? 'Mixed' : value)}</option>)}
        </select></label>
        <label>{t('Questions')}<input type="number" min={1} max={12} required value={count} onChange={e=>setCount(Number(e.target.value))}/></label>
        <label>{t('Seconds')}<input type="number" min={3} max={300} required value={seconds} onChange={e=>setSeconds(Number(e.target.value))}/></label>
        <label>{t('Points')}<input type="number" min={0} max={10000} required value={points} onChange={e=>setPoints(Number(e.target.value))}/></label>
      </div>
      <div className="aurora2-studio-material">
      {status.data?.catalogOnly&&status.data.externalMaterial&&<label className="learning-checkbox"><input type="checkbox" checked={custom}
        onChange={event=>{setCustom(event.target.checked);setConsent(false)}}/>{locale==='hy'?'Օգտագործել սեփական թեմա կամ նյութ':'Use my own topic or material'}</label>}
      {catalogOnly ? <label>{t('Public study topic')}<select value={chosenTopic ?? ''} required onChange={event=>setTopic(event.target.value)}>
        <option value="">{t('Choose a topic')}</option>
        {publicQuizTopics.map(value=><option key={value} value={value}>{t(value)}</option>)}
      </select></label> : <>
      <label>{t('Topics, separated by commas')}<input required minLength={2} maxLength={300} value={topic} onChange={e=>setTopic(e.target.value)}/></label>
      <label>{t('Prompt or learning material')}<textarea rows={4} maxLength={12_000} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
      <label>{t('Learning objectives')}<input maxLength={1000} value={objectives} onChange={e=>setObjectives(e.target.value)}/></label>
      <label>{t('Document or source file (up to 1 MiB)')}<input type="file" accept=".pdf,.docx,.txt,.c,.cc,.h,.cpp,.py,.js,.ts,.java,.go,.rs" onChange={e=>setFile(e.target.files?.[0])}/></label>
      </>}
      </div>
      <fieldset className="aurora2-types"><legend>{t('Question types')}</legend>
        {types.map(key=><label className="learning-checkbox" key={key}><input type="checkbox" checked={kinds.includes(key)}
          onChange={e=>setKinds(e.target.checked ? [...kinds,key] : kinds.filter(x=>x!==key))}/>{t(labels[key])}</label>)}
      </fieldset>
      <div className="aurora2-studio-actions">
      <label className="learning-checkbox"><input type="checkbox" checked={explanations} onChange={e=>setExplanations(e.target.checked)}/>{t('Include explanations')}</label>
      <label className="learning-checkbox"><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>
        {external?(locale==='hy'?'Թույլ եմ տալիս Groq-ին կամ Cloudflare-ին մշակել իմ թեման և կցված նյութը։ Անձնական կամ գաղտնի տվյալներ չեմ ներառում։':'I allow Groq or Cloudflare to process my topic and attached material. I have removed personal and confidential information.'):t(catalogOnly ? 'I allow Groq or Cloudflare Workers AI to use the public topic and quiz settings and review the generated questions.'
          : 'I allow educational text to be processed by the configured AI provider. I removed private student and account information.')}</label>
      <div className="learning-filters"><button className="button primary" disabled={busy || !kinds.length || !canGenerate}>{t(busy ? 'Working…' : 'Generate draft')}</button>
        {stage&&<button type="button" className="button secondary" onClick={()=>activeRequest.current?.abort()}>{t('Cancel generation')}</button>}</div>
      </div>
    </form>
    <Alert>{error && t(error)}</Alert>
    {notice && <p role="status">{t(notice)}</p>}
    {questions.length > 0 && <section className="panel learning-panel aurora2-enter aurora2-review">
      <h2>{t('Review draft')}</h2>
      <p>{t(personal ? 'Review the AI-generated questions and answer keys before playing.' : 'AI-generated questions and answer keys can contain errors. Review each question before publishing in Quiz Editor.')}</p>
      <div className="learning-filters">
        <button className="button secondary" disabled={busy || !selection.length || !consent || !canGenerate} onClick={()=>void generate(selection)}>{t('Regenerate selected')}</button>
        {!personal && <button className="button secondary" disabled={busy || !courseId} onClick={()=>void save(true)}>{t('Save to Question Bank')}</button>}
        <button className="button secondary" onClick={()=>saveFile('byterival-ai-draft.json',JSON.stringify(questions,null,2),'application/json')}>{t('Export JSON')}</button>
        <button className="button secondary" onClick={()=>saveFile('byterival-ai-draft.csv',exportQuestions(questions))}>{t('Export CSV')}</button>
        <button className="button primary" disabled={busy || !canSave} onClick={()=>void save()}>{t(personal ? 'Save to My Quizzes' : 'Save Draft')}</button>
        {personal && <>
          <button className="button secondary" disabled={busy || !canSave} onClick={()=>void save(false,'solo')}>{t('Play Solo')}</button>
          <button className="button secondary" disabled={busy || !canSave} onClick={()=>void save(false,'private')}>{t('Play with Friends')}</button>
          {!savedId && <button className="button secondary" disabled={busy} onClick={()=>{setQuestions([]);setSelection([])}}>{t('Delete Draft')}</button>}
        </>}
      </div>
      {questions.map((question,index)=><article className="learning-question panel learning-panel" data-question-kind={question.type} key={question.id}>
        <label className="learning-checkbox"><input type="checkbox" checked={selection.includes(question.id)} onChange={e=>
          setSelection(e.target.checked ? [...selection,question.id] : selection.filter(x=>x!==question.id))}/>{index+1}. {t(labels[question.type])} · {t('AI-generated')}</label>
        <h3>{question.text}</h3>{question.code && <QuestionCode code={question.code} language={question.language}/>}
        {question.answers.length > 0 && <ul className="aurora2-options">{question.answers.map((a,i)=><li key={a.id} data-correct={a.correct}>
          <span aria-hidden="true">{['◆','●','▲','■','⬟','✦'][i]}</span><strong>{a.text}</strong>{a.correct&&<small>{t('Correct')}</small>}
        </li>)}</ul>}
        {question.interaction && <InteractionSolution value={question.interaction} language={question.language}/>}
        <div className="learning-filters">
          <label>{t('Seconds')}<input type="number" min={3} max={300} value={question.seconds} disabled={busy} onChange={event=>{
            const field=event.currentTarget
            if(field.value!==''&&field.validity.valid)revise(question.id,{seconds:field.valueAsNumber})
          }}/></label>
          <label>{t('Points')}<input type="number" min={0} max={10000} value={question.points} disabled={busy} onChange={event=>{
            const field=event.currentTarget
            if(field.value!==''&&field.validity.valid)revise(question.id,{points:field.valueAsNumber})
          }}/></label>
        </div>
        {question.explanation && <p>{question.explanation}</p>}
        <div className="learning-filters">
          <button className="button secondary" onClick={()=>{setEditingError('');setEditing({id:question.id,json:JSON.stringify(question,null,2)})}}>{t('Edit question')}</button>
          <button className="button secondary" disabled={busy || !consent || !canGenerate} onClick={()=>void generate([question.id])}>{t('Regenerate')}</button>
          <label>{t('Change question type')}<select value={question.type} disabled={busy || !consent || !canGenerate} onChange={e=>void generate([question.id],e.target.value as Question['type'])}>
            {types.map(key=><option key={key} value={key}>{t(labels[key])}</option>)}
          </select></label>
          <button className="button secondary" disabled={busy||index===0} onClick={()=>reorder(index,-1)}>{t('Move up')}</button>
          <button className="button secondary" disabled={busy||index===questions.length-1} onClick={()=>reorder(index,1)}>{t('Move down')}</button>
          <button className="button secondary" onClick={()=>{setQuestions(questions.filter(q=>q.id!==question.id));setSelection(selection.filter(key=>key!==question.id))}}>{t('Remove')}</button>
        </div>
      </article>)}
    </section>}
    {editing && <Modal title={t('Edit question')} close={()=>setEditing(undefined)}>
      <form className="form-stack" onSubmit={e=>{
        e.preventDefault()
        try {
          const next = questionSchema.parse({...JSON.parse(editing.json),id:editing.id})
          setQuestions(questions.map(q=>q.id===editing.id ? next : q));setEditing(undefined);setError('')
        } catch {setEditingError('Question configuration does not match its type.')}
      }}><textarea rows={15} aria-label={t('Question configuration')} value={editing.json} maxLength={24_000}
        onChange={e=>setEditing({...editing,json:e.target.value})}/><Alert>{editingError && t(editingError)}</Alert><button className="button primary">{t('Apply')}</button></form>
    </Modal>}
  </div>
}
