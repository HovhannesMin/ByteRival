import { useState } from 'react'
import { api } from './api'
import { Alert } from './ui'
import { useTranslation } from './i18n'

export function CoachPanel({path,payload,title,description,code=false}:{
  path:string;payload:Record<string,unknown>;title:string;description:string;code?:boolean
}){
  const {t,language}=useTranslation()
  const [topic,setTopic]=useState('syntax')
  const [answer,setAnswer]=useState<{result:{guidance:string};provider:string}>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  async function request(){
    setBusy(true);setError('')
    try{setAnswer(await api(path,'POST',{...payload,language,consent:true,...(code?{topic}:{})}))}
    catch(error){setError((error as Error).message)}
    finally{setBusy(false)}
  }
  return <details className="panel learning-panel">
    <summary>{t(title)}</summary>
    <p>{t(description)}</p>
    {code&&<label>{t('Hint focus')}<select value={topic} onChange={e=>setTopic(e.target.value)}>
      <option value="syntax">{t('Syntax')}</option><option value="algorithm">{t('Algorithm')}</option>
      <option value="debugging">{t('Debugging')}</option>
    </select></label>}
    <button type="button" className="button secondary" disabled={busy} onClick={()=>void request()}>
      {t(busy?'Working…':'Send to local AI')}
    </button>
    <Alert>{t(error)}</Alert>
    {answer&&<div aria-live="polite"><p>{answer.result.guidance}</p>{answer.provider==='mock'&&<small>{t('Mock provider. These are fictional preview examples.')}</small>}</div>}
  </details>
}
