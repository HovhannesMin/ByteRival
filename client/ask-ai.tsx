import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Maximize2, MessageSquarePlus, Minimize2, Sparkles, Square, X } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { api } from './api'
import { useTranslation } from './i18n'
import { askAngles, askTopics, type AskAccess, type AskChat, type AskMode, type AskRole, type AskTurn } from '../shared/ask-ai'
import './ask-ai.css'

type Language='en'|'hy'
type Lobby={access:AskAccess;chats:AskChat[];more:boolean}
type Draft={mode:'public';topic:string;angle:string;language:Language;submission:string;consent:true}
  | {mode:'public';processing:'external-education-v1';text:string;language:Language;submission:string;consent:true}
  | {mode:'private';text:string;language:Language;submission:string;consent:true}
const externalDisclosure='I allow Groq or Cloudflare to process this question and recent messages. I will omit personal details, credentials and confidential schoolwork.'
const words={
  [externalDisclosure]:'Թույլ եմ տալիս Groq-ին կամ Cloudflare-ին մշակել իմ հարցն ու այս զրույցի վերջին հաղորդագրությունները։ Չեմ ներառում անձնական տվյալներ, գաղտնաբառեր կամ գաղտնի ուսումնական նյութ։',
  'Write a question or follow up':'Գրեք հարց կամ շարունակեք զրույցը',
  'The provider declined this request.':'Մատակարարը մերժել է այս հարցումը։',
  'Free AI capacity is temporarily exhausted. Try again later.':'Անվճար AI հարցումների սահմանաչափը լրացել է։ Ավելի ուշ կրկին փորձեք։',
  'AI is busy. Try again shortly.':'AI-ն զբաղված է։ Քիչ անց կրկին փորձեք։',
  'The daily AI request limit has been reached.':'AI-ի օրական սահմանաչափը լրացել է։',
  'Ask again':'Կրկին հարցնել',
  'Study chat':'Ուսումնական զրույց',

  'Ask AI':'Հարցրու AI-ին','Learning assistant':'Ուսումնական օգնական','Free · Auto routing':'Անվճար · Ավտոմատ ընտրություն',
  'Your learning workspace':'Քո ուսումնական օգնականը','Ask a study question or choose a topic.':'Գրեք ձեր ուսումնական հարցը կամ ընտրեք թեմա։',
  'History':'Զրույցներ','New chat':'Նոր զրույց','Expand':'Ընդարձակել','Minimize':'Փոքրացնել','Close':'Փակել','Rename':'Վերանվանել',
  'Delete chat':'Ջնջել զրույցը','Clear chat':'Մաքրել զրույցը','Confirm deletion':'Հաստատել ջնջումը','Cancel':'Չեղարկել','Save':'Պահել',
  'Public topics':'Հանրային թեմաներ','Private chat':'Մասնավոր զրույց','Ask a question':'Գրեք ձեր հարցը',
  'Choose a public topic':'Ընտրեք հանրային թեմա','Send question':'Ուղարկել հարցը','Stop generation':'Դադարեցնել ստեղծումը',
  'Copy response':'Պատճենել պատասխանը','Copy code':'Պատճենել կոդը','Copied':'Պատճենվեց','Load older':'Տեսնել հները',
  'Generating a response…':'Պատասխանը ստեղծվում է…','Retry':'Կրկին փորձել','Private inference is unavailable.':'Մասնավոր AI մշակումը հասանելի չէ։',
  'Ask AI is paused during ranked classroom quizzes.':'Վարկանիշային դասարանային խաղի ընթացքում Ask AI-ն դադարեցված է։',
  'Send this public topic to an eligible free AI provider.':'Հանրային թեման ուղարկել հասանելի անվճար AI մատակարարին։',
  'Process this conversation with the private AI provider.':'Այս զրույցը մշակել մասնավոր AI մատակարարով։',
  'Conversation unavailable.':'Զրույցը հասանելի չէ։','The eligible free AI providers are unavailable.':'Հասանելի անվճար AI մատակարար չկա։',
  'The AI provider could not complete this request.':'AI մատակարարը չկարողացավ ավարտել հարցումը։',
} satisfies Record<string,string>

function inline(value:string):ReactNode[] {
  return value.split(/(`[^`]+\x60|\*\*[^*]+\*\*)/u).map((part,i)=>{
    if(part.startsWith('`')&&part.endsWith('`'))return <code key={i}>{part.slice(1,-1)}</code>
    if(part.startsWith('**')&&part.endsWith('**'))return <strong key={i}>{part.slice(2,-2)}</strong>
    return part
  })
}

function highlight(code:string,language:string){
  if(!/^(?:c|c\+\+|cpp|python|py|js|javascript|ts|typescript)$/i.test(language.trim()))return code
  const tokens=code.split(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\/[^\n]*|#[^\n]*|\b(?:if|else|elif|for|while|return|const|def|class|from|import|let|int|void|float|bool|auto|function|in|pass|break|continue|try|except|True|False|None|true|false|new|using)\b|\b\d+(?:\.\d+)?\b)/gu)
  return tokens.map((token,index)=>{
    if(index%2===0)return token
    const kind=/^[#/]/.test(token)?'comment':/^["']/.test(token)?'string':/^\d/.test(token)?'number':'keyword'
    return <span className={'ask-'+kind} key={index}>{token}</span>
  })
}

function Answer({value,copy,label}:{value:string;copy:(value:string)=>void;label:string}){
  const groups=value.split(/(^\x60{3}[^\n]*\n[\s\S]*?^\x60{3}[ \t]*$)/m)
  return groups.map((group,index)=>{
    if(group.startsWith('```')){
      const [language,...lines]=group.slice(3).trimEnd().slice(0,-3).split('\n')
      const code=lines.join('\n').trimEnd()
      return <div className="ask-code" key={index}><header><span>{language.trim()||'Code'}</span>
        <button type="button" onClick={()=>copy(code)}>{label}</button></header><pre><code>{highlight(code,language)}</code></pre></div>
    }
    return group.trim().split(/\n{2,}/).filter(Boolean).map((block,i)=>{
      const lines=block.split('\n')
      if(lines.length>1&&lines[0].includes('|')&&/^\s*\|?\s*:?-{2,}/.test(lines[1])){
        const cells=(line:string)=>line.trim().replace(/^\||\|$/g,'').split('|').map(cell=>cell.trim())
        return <div className="ask-table" key={index+'-'+i}><table><thead><tr>{cells(lines[0]).map((cell,j)=><th scope="col" key={j}>{inline(cell)}</th>)}</tr></thead>
          <tbody>{lines.slice(2).map((line,j)=><tr key={j}>{cells(line).map((cell,k)=><td key={k}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>
      }
      if(lines.every(line=>/^[-*] /.test(line)))return <ul key={index+'-'+i}>{lines.map((line,j)=><li key={j}>{inline(line.slice(2))}</li>)}</ul>
      if(lines.every(line=>/^\d+\. /.test(line)))return <ol key={index+'-'+i}>{lines.map((line,j)=><li key={j}>{inline(line.replace(/^\d+\. /,''))}</li>)}</ol>
      return <div key={index+'-'+i}>{lines.map((line,j)=>/^#{1,6} /.test(line)
        ?<h4 key={j}>{inline(line.replace(/^#{1,6} /,''))}</h4>:<p key={j}>{inline(line)}</p>)}</div>
    })
  })
}

async function askTurn(path:string,draft:Draft,signal:AbortSignal,preview:(value:string)=>void):Promise<AskTurn>{
  if(!('processing' in draft))return api<AskTurn>(path,'POST',draft,signal)
  const response=await fetch('/api'+path,{method:'POST',signal,
    headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify(draft)})
  if(!response.headers.get('Content-Type')?.includes('application/x-ndjson')){
    const data=await response.json().catch(()=>null)
    if(!response.ok||!data?.id)throw new Error(data?.error||'The AI provider could not complete this request.')
    return data
  }
  if(!response.body)throw new Error('The AI provider could not complete this request.')
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending=''
  try{
    for(;;){
      const part=await reader.read()
      if(part.done)break
      const lines=(pending+part.value).split('\n')
      pending=lines.pop()!
      for(const line of lines){
        const frame=JSON.parse(line)
        if(frame.error)throw new Error(frame.error)
        if(frame.turn)return frame.turn
        if(typeof frame.preview==='string')preview(frame.preview)
      }
    }
    throw new Error('The AI provider could not complete this request.')
  }finally{await reader.cancel().catch(()=>{})}
}

export function AskAi({role}:{role:AskRole}) {
  const {language}=useTranslation()
  const t=(label:keyof typeof words)=>language==='hy'?words[label]:label
  const {pathname}=useLocation()
  const blockedPage=/^\/student\/(room\/|live(?:\/|$)|code(?:-battle)?(?:\/|$))/.test(pathname)
  const endpoint='/learning/ask/'+role
  const dialog=useRef<HTMLDialogElement>(null)
  const launcher=useRef<HTMLButtonElement>(null)
  const controller=useRef<AbortController>(undefined)
  const bottom=useRef<HTMLDivElement>(null)
  const [lobby,setLobby]=useState<Lobby>()
  const [open,setOpen]=useState(false)
  const [expanded,setExpanded]=useState(false)
  const [history,setHistory]=useState(false)
  const [page,setPage]=useState(0)
  const [chat,setChat]=useState<AskChat>()
  const [turns,setTurns]=useState<AskTurn[]>([])
  const [older,setOlder]=useState(false)
  const [turnPage,setTurnPage]=useState(0)
  const [mode,setMode]=useState<AskMode>('public')
  const [topic,setTopic]=useState<string>(askTopics[0].id)
  const [angle,setAngle]=useState<string>(askAngles[0].id)
  const [text,setText]=useState('')
  const [consent,setConsent]=useState(false)
  const [busy,setBusy]=useState(false)
  const [preview,setPreview]=useState('')
  const [error,setError]=useState('')
  const [retry,setRetry]=useState<Draft>()
  const [copied,setCopied]=useState(false)
  const [edit,setEdit]=useState<'title'|'delete'|'clear'>()
  const [title,setTitle]=useState('')

  useEffect(()=>{
    const request=new AbortController()
    if(!blockedPage)void api<Lobby>(endpoint,'GET',undefined,request.signal).then(setLobby).catch(()=>{})
    return ()=>request.abort()
  },[endpoint,blockedPage])
  useEffect(()=>{
    if(blockedPage){controller.current?.abort();setOpen(false)}
  },[blockedPage])
  useEffect(()=>()=>controller.current?.abort(),[])
  useEffect(()=>{
    if(open&&!blockedPage&&!dialog.current?.open)dialog.current?.showModal()
    if((!open||blockedPage)&&dialog.current?.open)dialog.current.close()
  },[open,blockedPage])
  useEffect(()=>{if(turnPage===0)bottom.current?.scrollIntoView({block:'nearest'})},[turns,turnPage,open,preview])

  async function refresh(index=0) {
    const next=await api<Lobby>(endpoint+'?page='+index)
    setLobby(next)
    setPage(index)
  }
  function reset(next:AskMode='public'){
    setChat(undefined);setTurns([]);setOlder(false);setTurnPage(0);setMode(next);setError('');setRetry(undefined);setText('');setEdit(undefined);setHistory(false);setConsent(false)
  }
  async function loadChat(entry:AskChat,index=0){
    setError('')
    try{
      const next=await api<{turns:AskTurn[];more:boolean}>(endpoint+'/chats/'+entry.id+'?page='+index)
      setChat(entry);setTurns(current=>index?[...next.turns,...current]:next.turns)
      setOlder(next.more);setTurnPage(index);setMode(entry.mode);setHistory(false);setRetry(undefined)
      if(!index){setConsent(false);setText('')}
    }catch(fault){setError((fault as Error).message)}
  }
  async function send(previous?:Draft){
    if(controller.current||(!previous&&!consent)||lobby?.access.restricted)return
    const draft:Draft=previous??(mode==='public'&&lobby?.access.external&&text.trim()
      ?{mode,text:text.trim(),processing:'external-education-v1',language,submission:crypto.randomUUID(),consent:true}
      :mode==='private'
      ?{mode,text,language,submission:crypto.randomUUID(),consent:true}
      :{mode,topic,angle,language,submission:crypto.randomUUID(),consent:true})
    const request=new AbortController()
    controller.current=request
    setBusy(true);setError('');setCopied(false);setRetry(undefined)
    try {
      const name='processing' in draft?draft.text.slice(0,70):'topic' in draft?(askTopics.find(item=>item.id===draft.topic)?.[language]??t('New chat')):t('Private chat')
      const active=chat??await api<AskChat>(endpoint+'/chats','POST',{mode:draft.mode,title:name},request.signal)
      setChat(active)
      const turn=await askTurn(endpoint+'/chats/'+active.id+'/turns',draft,request.signal,setPreview)
      setTurns(current=>current.some(item=>item.id===turn.id)?current:[...current,turn])
      setText('');setConsent(false);setTurnPage(0)
      void refresh().catch(()=>{})
    }catch(fault){
      if(!request.signal.aborted)setRetry(draft)
      if(!request.signal.aborted)setError((fault as Error).message)
    }finally{
      controller.current=undefined
      setBusy(false);setPreview('')
    }
  }
  async function applyEdit(){
    if(!chat||busy||!edit)return
    const path=endpoint+'/chats/'+chat.id
    setError('')
    try{
      if(edit==='title'){
        const result=await api<{title:string}>(path,'PATCH',{title})
        setChat({...chat,title:result.title})
      }else if(edit==='delete'){await api(path,'DELETE');reset()}
      else{await api(path+'/turns','DELETE');setTurns([]);setOlder(false);setTurnPage(0);setRetry(undefined)}
      setEdit(undefined)
      await refresh()
    }catch(fault){setError((fault as Error).message)}
  }
  function copy(value:string){
    void navigator.clipboard.writeText(value).then(()=>setCopied(true)).catch(()=>setCopied(false))
  }
  function close(){
    setOpen(false)
    launcher.current?.focus()
  }
  if(!lobby||blockedPage)return null
  return <>
    {!open&&<button ref={launcher} type="button" className="ask-launch" aria-label={t('Ask AI')} onClick={()=>{setOpen(true);void refresh().catch(()=>{})}}>
      <Sparkles size={19} aria-hidden/><span>{t('Ask AI')}</span>
    </button>}
    <dialog ref={dialog} className={'ask-panel'+(expanded?' ask-expanded':'')} aria-labelledby="ask-ai-heading" onCancel={close} onClose={close}>
      <header className="ask-header"><div className="ask-orb"><Sparkles aria-hidden size={23}/></div>
        <div><h2 id="ask-ai-heading">{t('Ask AI')}</h2><p>{t('Free · Auto routing')}</p></div>
        <div className="ask-controls">
          <button aria-label={t('History')} type="button" aria-pressed={history} onClick={()=>setHistory(!history)} disabled={busy}>☷</button>
          <button aria-label={t('New chat')} type="button" onClick={()=>reset(mode)} disabled={busy}><MessageSquarePlus size={17}/></button>
          <button aria-label={t(expanded?'Minimize':'Expand')} type="button" onClick={()=>setExpanded(!expanded)}>{expanded?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button>
          <button aria-label={t('Close')} type="button" onClick={close}><X size={18}/></button>
        </div>
      </header>
      {lobby.access.restricted?<p className="ask-state" role="status">{t('Ask AI is paused during ranked classroom quizzes.')}</p>:history?
        <div className="ask-scroll"><h3>{t('History')}</h3>{lobby.chats.map(entry=><button className="ask-history" type="button" key={entry.id} onClick={()=>void loadChat(entry)}>{entry.title}</button>)}
          {page>0&&<button type="button" onClick={()=>void refresh(page-1).catch(()=>{})}>←</button>}
          {lobby.more&&<button type="button" onClick={()=>void refresh(page+1).catch(()=>{})}>{t('Load older')}</button>}</div>:<>
        <div className="ask-scroll" aria-live="polite">
          {!chat?<section className="ask-empty"><span>{t('Learning assistant')}</span><h3>{t('Your learning workspace')}</h3><p>{t('Ask a study question or choose a topic.')}</p></section>:
            <div className="ask-title"><h3>{chat.title}</h3><div>
              <button type="button" disabled={busy} onClick={()=>{setEdit('title');setTitle(chat.title)}}>{t('Rename')}</button>
              <button type="button" disabled={busy} onClick={()=>setEdit('clear')}>{t('Clear chat')}</button>
              <button type="button" disabled={busy} onClick={()=>setEdit('delete')}>{t('Delete chat')}</button>
            </div></div>}
          {edit&&<form className="ask-edit" onSubmit={event=>{event.preventDefault();void applyEdit()}}>
            {edit==='title'?<input aria-label={t('Rename')} maxLength={80} value={title} onChange={event=>setTitle(event.target.value)} required/>:<p>{t('Confirm deletion')}</p>}
            <button type="submit">{t(edit==='title'?'Save':edit==='delete'?'Delete chat':'Clear chat')}</button><button type="button" onClick={()=>setEdit(undefined)}>{t('Cancel')}</button>
          </form>}
          {older&&chat&&<button type="button" onClick={()=>void loadChat(chat,turnPage+1)}>{t('Load older')}</button>}
          {turns.map((turn,index)=><div className="ask-turn" key={turn.id}>
            <p className="ask-prompt">{turn.prompt}</p><div className="ask-reply">
              <Answer value={turn.response} copy={copy} label={t('Copy code')}/><footer><small>{turn.provider} · {turn.model}</small>
                <button type="button" onClick={()=>copy(turn.response)}>{t('Copy response')}</button>
                {index===turns.length-1&&mode==='public'&&lobby.access.external&&<button type="button" disabled={busy} onClick={()=>{
                  setText(turn.prompt);setConsent(false);setError('');setRetry(undefined)
                  dialog.current?.querySelector('textarea')?.focus()
                }}>{t('Ask again')}</button>}</footer>
            </div>
          </div>)}
          {busy&&preview&&<div className="ask-reply" aria-busy="true" style={{whiteSpace:'pre-wrap'}}>{preview}</div>}
          {busy&&!preview&&<p role="status" className="ask-state">{t('Generating a response…')}</p>}
          {error&&<p role="alert" className="ask-error">{words[error as keyof typeof words]?t(error as keyof typeof words):error}</p>}
          {retry&&!busy&&<button type="button" onClick={()=>void send(retry)}>{t('Retry')}</button>}
          {copied&&<small role="status">{t('Copied')}</small>}
          <div ref={bottom}/>
        </div>
        <form className="ask-composer" onSubmit={event=>{event.preventDefault();void send()}}>
          {!chat&&<div className="ask-mode">
            <button type="button" disabled={!lobby.access.public||busy} aria-pressed={mode==='public'} onClick={()=>reset('public')}>{t(lobby.access.external?'Study chat':'Public topics')}</button>
            <button type="button" hidden={!lobby.access.private} disabled={!lobby.access.private||busy} aria-pressed={mode==='private'} onClick={()=>reset('private')}>{t('Private chat')}</button>
          </div>}
          {mode==='public'?<div className="ask-options">
            <select aria-label={t('Choose a public topic')} value={topic} onChange={event=>setTopic(event.target.value)}>
              {askTopics.map(item=><option key={item.id} value={item.id}>{item[language]}</option>)}
            </select><select aria-label={t('Ask a question')} value={angle} onChange={event=>setAngle(event.target.value)}>
              {askAngles.map(item=><option key={item.id} value={item.id}>{item[language]}</option>)}
            </select></div>:<textarea aria-label={t('Ask a question')} placeholder={t('Ask a question')} maxLength={2400}
            required value={text} onChange={event=>setText(event.target.value)}/>}
          {mode==='public'&&lobby.access.external&&<textarea readOnly={busy} aria-label={t('Write a question or follow up')}
            placeholder={t('Write a question or follow up')} maxLength={2400} value={text}
            onChange={event=>{if(Boolean(text.trim())!==Boolean(event.target.value.trim()))setConsent(false);setRetry(undefined);setText(event.target.value)}}/>}
          <div className="ask-send"><label><input type="checkbox" disabled={busy} checked={consent} onChange={event=>{setConsent(event.target.checked);setRetry(undefined)}}/>
            {t(mode==='public'&&text.trim()?externalDisclosure:mode==='public'?'Send this public topic to an eligible free AI provider.':'Process this conversation with the private AI provider.')}</label>
            {busy?<button type="button" aria-label={t('Stop generation')} onClick={()=>controller.current?.abort()}><Square size={16}/></button>:
              <button type="submit" aria-label={t('Send question')} disabled={!consent||(mode==='public'&&text.trim().length===1)||!lobby.access[mode]||(mode==='private'&&text.trim().length<2)}><ArrowUp size={17}/></button>}
          </div>
        </form></>}
    </dialog>
  </>
}
