import { BookOpen, Play, Plus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from './api'
import { AuroraHero } from './aurora-experience'
import { useTranslation } from './i18n'
import { useLearningFlags } from './learning-context'
import { useResource } from './state'
import { Alert, Empty, Modal } from './ui'
import './learning-workspace.css'

type PersonalQuiz = {id:string;title:string;topic:string;count:number;archived:number;used:number}
const endpoint = '/student/my-quizzes'

export function PersonalQuizLibrary() {
  const { t } = useTranslation()
  return useLearningFlags().quizAi ? <Library /> : <Empty title={t('This module is unavailable.')} />
}

function Library() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const quizzes = useResource<PersonalQuiz[]>(endpoint)
  const [query,setQuery] = useState('')
  const [topic,setTopic] = useState('')
  const [archived,setArchived] = useState(false)
  const [remove,setRemove] = useState<PersonalQuiz>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const visible = (quizzes.data ?? []).filter(quiz => Boolean(quiz.archived) === archived)
  const topics = [...new Set(visible.map(quiz => quiz.topic).filter(Boolean))].sort((a,b)=>a.localeCompare(b))
  const filtered = visible.filter(quiz => (!topic || topic === quiz.topic) &&
    `${quiz.title} ${quiz.topic}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))

  async function perform(action:()=>Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action(); quizzes.refresh() }
    catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }

  async function play(quiz:PersonalQuiz,kind:'solo'|'private') {
    const room = await api<{id:string}>(endpoint+'/'+quiz.id+'/play','POST',{kind})
    navigate('/student/room/'+room.id)
  }

  return <div className="learning-space aurora2-workspace personal-quiz-library">
    <AuroraHero scene="studio" title={t('My Quizzes')}
      description={t('Practice on your own or share a private room PIN with friends.')}>
      <Link className="button primary" to="/student/quiz-studio"><Plus size={17}/>{t('Create a quiz')}</Link>
    </AuroraHero>
    <div className="panel learning-panel learning-filters">
      <label>{t('Search quizzes')}<input value={query} onChange={event=>setQuery(event.target.value)}/></label>
      <label>{t('Topic')}<select value={topic} onChange={event=>setTopic(event.target.value)}>
        <option value="">{t('All topics')}</option>
        {topics.map(value=><option key={value} value={value}>{value}</option>)}
      </select></label>
      <label className="learning-checkbox"><input type="checkbox" checked={archived}
        onChange={event=>{setArchived(event.target.checked);setTopic('')}}/>{t('Show archived')}</label>
    </div>
    <Alert>{(quizzes.error || error) && t(quizzes.error || error)}</Alert>
    {quizzes.data && !filtered.length && <Empty title={t('No quizzes found.')} />}
    <div className="personal-quiz-grid">
      {filtered.map(quiz=><article className="panel learning-panel personal-quiz-card" key={quiz.id}>
        <div className="personal-quiz-heading"><BookOpen size={21} aria-hidden="true"/>
          <div><h2>{quiz.title}</h2><p>{quiz.topic ? quiz.topic+' · ' : ''}{t('{0} questions',quiz.count)}</p></div>
        </div>
        {!archived && <div className="personal-quiz-actions">
          <button className="button primary" disabled={busy} onClick={()=>void perform(()=>play(quiz,'solo'))}><Play size={16}/>{t('Play Solo')}</button>
          <button className="button secondary" disabled={busy} onClick={()=>void perform(()=>play(quiz,'private'))}><Users size={16}/>{t('Play with Friends')}</button>
        </div>}
        <div className="personal-quiz-actions">
          {!archived && <Link className="button secondary" to={'/student/quiz-studio/'+quiz.id}>{t('Edit Quiz')}</Link>}
          <button className="button secondary" disabled={busy} onClick={()=>void perform(()=>api(endpoint+'/'+quiz.id+'/duplicate','POST'))}>{t('Duplicate')}</button>
          <button className="button secondary" disabled={busy} onClick={()=>void perform(()=>api(endpoint+'/'+quiz.id,'PATCH',{archived:!archived}))}>{t(archived ? 'Restore' : 'Archive')}</button>
          {!quiz.used && <button className="button secondary" disabled={busy} onClick={()=>{setError('');setRemove(quiz)}}>{t('Delete Draft')}</button>}
        </div>
      </article>)}
    </div>
    {remove && <Modal title={t('Delete Draft')} close={()=>{if (!busy) setRemove(undefined)}}>
      <p>{t('Permanently delete the unused quiz {0}?',remove.title)}</p>
      <Alert>{error && t(error)}</Alert>
      <div className="personal-quiz-actions">
        <button className="button secondary" disabled={busy} onClick={()=>setRemove(undefined)}>{t('Cancel')}</button>
        <button className="button danger" disabled={busy} onClick={()=>void perform(async ()=>{
          await api(endpoint+'/'+remove.id,'DELETE')
          setRemove(undefined)
        })}>{t('Delete Draft')}</button>
      </div>
    </Modal>}
  </div>
}
