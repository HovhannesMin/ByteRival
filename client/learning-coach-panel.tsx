import { useState } from 'react'
import { api } from './api'
import { Alert } from './ui'
import { useTranslation } from './i18n'

export function CoachPanel({path,payload,title,description,code=false,external=false}:{
  path:string;payload:Record<string,unknown>;title:string;description:string;code?:boolean;external?:boolean
}){
  const {t,language}=useTranslation()
  const [consent,setConsent]=useState(false)
  const [topic,setTopic]=useState('syntax')
  const [answer,setAnswer]=useState<{result:{guidance:string};provider:string}>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  async function request(){
    setBusy(true);setError('')
    try{setAnswer(await api(path,'POST',{...payload,language,consent:true,processing:external?'external-education-v1':undefined,...(code?{topic}:{})}))}
    catch(error){setError((error as Error).message)}
    finally{setBusy(false)}
  }
  return <details className="panel learning-panel">
    <summary>{t(title)}</summary>
    {external?<label className="learning-checkbox"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)}/>
      {language==='hy'?'Թույլ եմ տալիս Groq-ին կամ Cloudflare-ին մշակել միայն հանրային թեմաների անվանումներն ու ինքնուրույն վարժանքի մոտավոր մակարդակները։ Այլ թեմաների անունները փոխարինվում են համարներով։':
      'I allow Groq or Cloudflare to use public topic names and broad practice levels. Other topics are identified by number.'}</label>:<p>{t(description)}</p>}
    {code&&<label>{t('Hint focus')}<select value={topic} onChange={e=>setTopic(e.target.value)}>
      <option value="syntax">{t('Syntax')}</option><option value="algorithm">{t('Algorithm')}</option>
      <option value="debugging">{t('Debugging')}</option>
    </select></label>}
    <button type="button" className="button secondary" disabled={busy||external&&!consent} onClick={()=>void request()}>
      {t(busy?'Working…':external?'AI study guidance':'Send to local AI')}
    </button>
    <Alert>{t(error)}</Alert>
    {answer&&<div aria-live="polite"><p>{answer.result.guidance}</p>{answer.provider==='mock'&&<small>{t('Mock provider. These are fictional preview examples.')}</small>}</div>}
  </details>
}
