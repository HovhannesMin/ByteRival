import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, Clock3, Code2, History, Plus, Radio, SquareTerminal, Trash2, Trophy } from 'lucide-react'
import type { BattleLanguage, BattleLobby, BattleProblem, BattleView } from '../shared/code-battle'
import { practiceTemplate, isPracticeInput, isPracticeOutput } from '../shared/practice-template'
import { judgeLanguages } from '../shared/learning-code'
import { api, date } from './api'
import { AuroraHero } from './aurora-experience'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { Alert, Copy } from './ui'
import './learning-workspace.css'
import './code-battle.css'

const CodeEditor = lazy(() => import('./learning-code-editor'))
type Role = 'student' | 'lecturer'
type Space = { role:Role; base:string; path:string }
type Created = {id:string}
type Sample = {input:string; output:string}

export function CodeBattle({role}:{role:Role}) {
  const {t}=useTranslation()
  const {id} = useParams()
  const path = role==='student' ? '/student/code-battle' : '/code-battle'
  const props = {role,path,base:'/learning/battles/'+role}
  const [query]=useSearchParams()
  const judge=useResource<{ready:boolean}>('/learning/judge/'+role+'/availability')
  if(!id&&!query.has('pin')&&!query.has('classic')&&judge.data?.ready)return <Navigate replace to={role==='student'?'/student/sprints?judge=1':'/sprints?judge=1'}/>
  return <div className="learning-space aurora2-workspace battle">
    <Link className="button primary" to={role==='student'?'/student/sprints?judge=1':'/sprints?judge=1'}>Online Judge · {t('Live competitions')} <ArrowRight size={16}/></Link>
    {id ? <Match key={id} {...props} id={id}/> : <Lobby {...props}/>}
  </div>
}

function Lobby({role,base,path}:Space) {
  const {t} = useTranslation()
  const navigate = useNavigate()
  const lobby = useResource<BattleLobby>(base)
  const [params] = useSearchParams()
  const [pin,setPin] = useState(() => /^\d{6}$/.test(params.get('pin')||'') ? params.get('pin')! : '')
  const [waiting,setWaiting] = useState('')
  const [error,setError] = useState('')
  const [picked,setPicked] = useState('')
  const [author,setAuthor] = useState(false)
  const [saved,setSaved] = useState('')
  const lecturer = role==='lecturer'
  const data = lobby.data
  const profile = data?.profile
  const external=profile?.provider.toLowerCase()==='wandbox'
  const problem = data?.problems.find(p=>p.id===picked) ?? (external?data?.problems.find(p=>
    !p.hiddenCount&&p.examples.length<=2&&p.examples.every(row=>isPracticeInput(row.input)&&isPracticeOutput(row.output))):null) ?? data?.problems[0]
  const restricted = !!problem?.hiddenCount && !profile?.hidden
  const incompatible=external&&problem&&(problem.examples.length>2||problem.examples.some(row=>!isPracticeInput(row.input)||!isPracticeOutput(row.output)))
  const [languages,setLanguages] = useState<BattleLanguage[]>([...judgeLanguages])
  const supported = judgeLanguages.filter(l => !profile || profile.compilers[l])
  const selected = languages.filter(l=>supported.includes(l))
  async function enter(action:'create'|'join',event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(waiting)return
    const form=new FormData(event.currentTarget)
    setWaiting(action);setError('')
    try {
      const body = action==='join' ? {pin} : {
        problemId:problem?.id, minutes:Number(form.get('minutes')), languages:selected,
        ...(lecturer ? {groupId:form.get('group')} : {}),
      }
      const room=await api<Created>(base+'/'+action,'POST',body)
      navigate(path+'/'+encodeURIComponent(room.id))
    } catch(err) { setError((err as Error).message) }
    finally { setWaiting('') }
  }
  if(!data)return lobby.error ? <Alert>{t(lobby.error)}</Alert> : <p role="status">{t('Loading…')}</p>
  return <>
    <AuroraHero scene="code" title={t('Code Battle')} state={t(profile?'Open for matches':'Matches paused')}
      description={t(lecturer?'Build a coding challenge for your group. Results stay separate from official grades.':
        'Solve one problem together. The earliest correct submission wins, regardless of judge speed.')}/>
    {params.has('classic')?<p>Classic · {t('Code Battle')}</p>:<div className="battle-notice" data-ready={!!profile} role="status">
      <Radio size={21} aria-hidden/>
      <div><strong>{t(profile?'Competition judge available':'Competition judge unavailable')}</strong>
        <p>{profile ? [profile.provider,t('Up to {0} participants',profile.maxPlayers)].join(' · ') :
          t(lecturer?'You can prepare problems and review past matches. Live battles require a verified competition judge.':
            'You can review past matches. Creating and joining battles is paused until a competition judge is available.')}</p>
      </div>
    </div>}
    {external && <WandboxNotice/>}
    <Alert>{t(error||lobby.error||'')}</Alert>
    <div className="battle-grid">
      <form className="panel learning-panel" onSubmit={event=>void enter('create',event)}>
        <h2><SquareTerminal aria-hidden/>{t('Create Battle')}</h2>
        {lecturer && <label>{t('Group')}<select name="group" required>
          {!data.groups.length && <option value="">{t('No active groups')}</option>}
          {data.groups.map(g=><option value={g.id} key={g.id}>{g.name}</option>)}
        </select></label>}
        <label>{t('Problem')}<select value={problem?.id??''} required onChange={e=>setPicked(e.target.value)}>
          {!problem && <option value="">{t('No problems available')}</option>}
          {data.problems.map(p=><option value={p.id} key={p.id}>{p.title} · {t(p.difficulty)}</option>)}
        </select></label>
        {problem && <details className="battle-detail">
          <summary>{t('Preview problem')}</summary><Problem problem={problem}/>
        </details>}
        <label>{t('Duration in minutes')}<input type="number" name="minutes" min={1} max={120} defaultValue={15} required/></label>
        <fieldset className="battle-choices"><legend>{t('Allowed languages')}</legend>
          {supported.map(lang=><label className="learning-checkbox" key={lang}>
            <input type="checkbox" checked={languages.includes(lang)}
              onChange={e=>setLanguages(e.target.checked?[...languages,lang]:languages.filter(l=>l!==lang))}/>{lang}
          </label>)}
        </fieldset>
        {profile && restricted && <p className="learning-notice">{t('This judge cannot receive hidden tests. Choose a problem with public examples only.')}</p>}
        {incompatible && <p className="learning-notice">{t('Choose up to two examples. Each input needs two integers from −100000 to 100000. Output must be an integer, READY or WAIT.')}</p>}
        {!problem?.hiddenCount && problem && <p className="battle-muted">{t('Only the public examples count toward this match.')}</p>}
        <button className="button primary" disabled={!problem||!profile||!!incompatible||restricted||!selected.length||!!waiting||(lecturer&&!data.groups.length)}>
          {t(waiting==='create'?'Creating…':'Create Battle')}<ArrowRight size={17} aria-hidden/>
        </button>
      </form>
      <div className="battle-stack">
        {lecturer ? <section className="panel learning-panel">
          <h2><Code2 aria-hidden/>{t('Problem workshop')}</h2>
          <p className="battle-muted">{t('Create a problem for your own groups. Only the statement and public examples are shown to players.')}</p>
          <button className="button secondary" aria-expanded={author} onClick={()=>{setAuthor(!author);setSaved('')}}>
            {t(author?'Close editor':'New problem')}
          </button>
          {author && <Author base={base} complete={id=>{setAuthor(false);setSaved(id);setPicked(id);lobby.refresh()}}/>}
          {saved && <p role="status">{t('Problem saved')}</p>}
        </section> : <form className="panel learning-panel" onSubmit={e=>void enter('join',e)}>
          <h2><Radio aria-hidden/>{t('Join Battle')}</h2>
          <label>{t('Battle PIN')}<input className="battle-pin-input" type="text" pattern="[0-9]{6}" inputMode="numeric" autoComplete="off"
            placeholder="000000" required value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
          <button className="button primary" disabled={!profile||pin.length!==6||!!waiting}>{t(waiting==='join'?'Joining…':'Join Battle')}</button>
        </form>}
        <section className="panel learning-panel">
          <h2><History aria-hidden/>{t('Battle history')}</h2>
          {!data.history.length && <p className="battle-muted">{t('No battles yet.')}</p>}
          {data.history.map(room=><Link className="battle-row" key={room.id} to={path+'/'+encodeURIComponent(room.id)}>
            <span><strong>{room.title}</strong><small>{date(room.created)} · {t(room.phase)}</small></span><ArrowRight aria-hidden size={18}/>
          </Link>)}
        </section>
      </div>
    </div>
  </>
}

function WandboxNotice(){
  const {t}=useTranslation()
  return <p className="learning-notice">{t('Wandbox may log submitted code and inputs. Use only public integer exercises. Never include personal or confidential information.')}</p>
}

function Author({base,complete}:{base:string;complete:(id:string)=>void}) {
  const {t}=useTranslation()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [examples,setExamples]=useState<Sample[]>([{input:'',output:''}])
  const [hidden,setHidden]=useState<Sample[]>([])
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(busy)return
    if(new Set([...examples,...hidden].map(test=>test.input)).size!==examples.length+hidden.length){
      setError('Use a different input for each test.');return
    }
    const fields=Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true);setError('')
    try {
      const response=await api<Created>(base+'/problems','POST',{...fields,examples,hidden})
      complete(response.id)
    } catch(err){setError((err as Error).message)}
    finally{setBusy(false)}
  }
  return <form className="battle-stack" onSubmit={e=>void save(e)}>
    <label>{t('Problem title')}<input name="title" minLength={2} maxLength={120} required/></label>
    <label>{t('Difficulty')}<select name="difficulty">{['easy','medium','hard'].map(d=><option key={d} value={d}>{t(d)}</option>)}</select></label>
    <label>{t('Problem description')}<textarea name="description" rows={5} required minLength={2} maxLength={6000}
      placeholder={t('Describe the task, input, output and constraints.')}/></label>
    <Cases tests={examples} update={setExamples} hidden={false}/>
    <Cases tests={hidden} update={setHidden} hidden/>
    <Alert>{t(error)}</Alert>
    <button className="button primary" disabled={busy}>{t('Save problem')}</button>
  </form>
}

function Cases({tests,update,hidden}:{tests:Sample[];update:(rows:Sample[])=>void;hidden:boolean}) {
  const {t}=useTranslation()
  return <fieldset className="battle-cases"><legend>{t(hidden?'Hidden tests':'Public examples')}</legend>
    {hidden && <p className="battle-muted">{t('Hidden tests stay private. Wandbox cannot judge these problems.')}</p>}
    {tests.map((sample,i)=><div key={i} className="battle-case">
      <div className="battle-spread"><strong>{t(hidden?'Hidden test {0}':'Example {0}',i+1)}</strong>
        {tests.length>(hidden?0:1)&&<button type="button" className="button secondary" onClick={()=>update(tests.filter((_,n)=>n!==i))}>
          <Trash2 aria-hidden size={15}/>{t('Remove')}
        </button>}</div>
      {(['input','output'] as const).map(key=><label key={key}>{t(key==='input'?'Input':'Expected output')}
        <textarea className="learning-editor" rows={2} maxLength={4096} spellCheck={false} value={sample[key]}
          onChange={e=>update(tests.map((item,n)=>n===i?{...item,[key]:e.target.value}:item))}/>
      </label>)}
    </div>)}
    <button type="button" className="button secondary" disabled={tests.length>=(hidden?20:6)}
      onClick={()=>update([...tests,{input:'',output:''}])}><Plus size={16} aria-hidden/>{t(hidden?'Add hidden test':'Add example')}</button>
  </fieldset>
}

function Problem({problem}:{problem:BattleProblem}) {
  const {t}=useTranslation()
  return <div className="battle-stack">
    <p className="battle-prose">{problem.description}</p>
    {problem.examples.map((sample,i)=><div className="battle-case" key={i}>
      <h3>{t('Example {0}',i+1)}</h3>
      <p>{t('Input')}</p><pre className="learning-safe-json">{sample.input||t('No input')}</pre>
      <p>{t('Expected output')}</p><pre className="learning-safe-json">{sample.output||t('No output')}</pre>
    </div>)}
    {!!problem.hiddenCount && <p>{t('Hidden tests')} · {problem.hiddenCount}</p>}
  </div>
}

const completed = (v:BattleView) => v.phase==='finished'||v.phase==='cancelled'
const timeLabel = (ms:number) => {
  const secs=Math.max(0,Math.ceil(ms/1000))
  return Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0')
}

function Match({id,role,base,path}:Space&{id:string}) {
  const {t}=useTranslation()
  const navigate=useNavigate()
  const url=base+'/'+encodeURIComponent(id)
  const [state,setState]=useState<{view:BattleView;received:number}>()
  const [busy,setBusy]=useState('')
  const [error,setError]=useState('')
  const [network,setNetwork]=useState('')
  const [revision,refresh]=useState(0)
  const [confirmCancel,setConfirm]=useState(false)
  const [tick,setTick]=useState(0)
  useEffect(()=>{
    let timer:number
    const controller=new AbortController()
    async function poll(){
      const timeout=AbortSignal.timeout(12000)
      try {
        const view=await api<BattleView>(url,'GET',undefined,AbortSignal.any([controller.signal,timeout]))
        if(controller.signal.aborted)return
        const received=performance.now()
        setState({view,received});setNetwork('')
        if(!completed(view)){
          const until=view.phase==='countdown'?view.starts:view.phase==='running'?view.ends:null
          const delay=view.phase==='lobby'?3000:view.phase==='countdown'?850:2000
          timer=window.setTimeout(poll,until?Math.max(500,Math.min(delay,until-view.now)):delay)
        }
      }catch(err){
        if(controller.signal.aborted)return
        if(timeout.aborted || err instanceof TypeError){
          setNetwork('Connection interrupted. Reconnecting…')
          timer=window.setTimeout(poll,3500)
        }else{
          setState(undefined);setNetwork((err as Error).message)
        }
      }
    }
    void poll()
    return ()=>{controller.abort();clearTimeout(timer)}
  },[url,revision])
  const view=state?.view
  const ticking=view?.phase==='countdown'||view?.phase==='running'
  useEffect(()=>{
    if(!ticking)return
    const timer=window.setInterval(()=>setTick(performance.now()),250)
    return()=>clearInterval(timer)
  },[ticking])
  const pending=useRef(false)
  async function action(kind:string,payload:unknown={}) {
    if(pending.current)return
    pending.current=true;setBusy(kind);setError('')
    try {
      const result=await api<Created>(url+'/'+kind,'POST',payload)
      if(kind==='rematch')navigate(path+'/'+encodeURIComponent(result.id))
      return true
    }catch(err){setError((err as Error).message);return false}
    finally{pending.current=false;setBusy('');refresh(n=>n+1)}
  }
  const back=<Link className="battle-back" to={path}><ArrowLeft size={16} aria-hidden/>{t('Code Battle')}</Link>
  if(!view||!state)return <>{back}
    {network?<><Alert>{t(network)}</Alert><button className="button secondary" onClick={()=>refresh(n=>n+1)}>{t('Retry')}</button></>:<p role="status">{t('Loading…')}</p>}
  </>
  const done=completed(view)
  const mine=view.players.find(p=>p.me)
  const deadline=view.phase==='countdown'?view.starts:view.ends
  const remaining=(deadline??0)-view.now-Math.max(0,tick-state.received)
  const locked=!!busy||!!network
  const winners=view.players.filter(p=>p.winner).map(p=>p.name)
  const reset=()=>setConfirm(false)
  return <>
    <div className="battle-spread">{back}<span className="battle-muted">{t('Practice results do not affect official academic points.')}</span></div>
    <header className="panel learning-panel">
      <div className="battle-spread">
        <div><span className="battle-phase" role="status">{t(view.phase)}</span><h1>{view.title}</h1></div>
        {ticking && <span role="timer" className="battle-timer"><Clock3 size={22} aria-hidden/>
          {view.phase==='countdown'?t('Starts in {0}',timeLabel(remaining)):timeLabel(remaining)}</span>}
      </div>
      <div className="battle-tools">
        <strong>{view.profile.provider}</strong>
        {view.languages.map(lang=><code key={lang}>{lang} · {view.profile.compilers[lang]}</code>)}
      </div>
      {view.phase==='judging'&&<p>{t('Time is up. Waiting for submitted solutions to finish judging.')}</p>}
      {view.phase==='finished'&&<h2><Trophy aria-hidden/>{winners.length ? t('Winner')+' · '+winners.join(', ') : t('No accepted solutions')}</h2>}
      {view.phase==='cancelled'&&<p>{t('Battle cancelled. No winner was recorded.')}</p>}
      {!done && !view.available && <p className="learning-notice">{t('Competition judge unavailable')}</p>}
      <Alert>{t(network||error)}</Alert>
      <div className="battle-tools">
        {view.phase==='lobby'&&mine&&<button className="button primary" disabled={locked||!view.available}
          onClick={()=>void action('ready',{ready:!mine.ready})}><Check size={16} aria-hidden/>{t(mine.ready?'Not ready':'Ready')}</button>}
        {view.phase==='lobby'&&view.host&&<button className="button primary"
          disabled={locked||!view.available||view.players.length<2||!view.players.every(p=>p.ready)}
          onClick={()=>void action('start')}>{t('Start Battle')}</button>}
        {!done&&view.host&&(confirmCancel?<><strong>{t('Cancel this match?')}</strong>
          <button className="button secondary" disabled={locked} onClick={()=>{reset();void action('cancel')}}>{t('Confirm cancellation')}</button>
          <button className="button secondary" onClick={reset}>{t('Keep playing')}</button></>:
          <button className="button secondary" disabled={locked} onClick={()=>setConfirm(true)}>{t('Cancel Battle')}</button>)}
        {done&&view.host&&(!view.rematchId?<button className="button primary" disabled={locked||!view.available}
          onClick={()=>void action('rematch')}>{t('Rematch')}</button>:
          <Link className="button primary" to={path+'/'+encodeURIComponent(view.rematchId)}>{t('Open rematch')}</Link>)}
      </div>
    </header>
    {view.phase==='lobby' && <Share pin={view.pin}/>}
    <div className="battle-grid">
      <div className="battle-stack">
        {view.problem&&<article className="panel learning-panel"><h2>{t('Problem description')}</h2><Problem problem={view.problem}/></article>}
        <section className="panel learning-panel">
          <h2><Trophy aria-hidden/>{t(view.phase==='lobby'?'Players':'Leaderboard')}</h2>
          {view.phase==='lobby'&&<p className="battle-muted">{t('At least two players must be ready before the host can start.')}</p>}
          {!view.players.length&&<p>{t('Waiting for players…')}</p>}
          <ol className="battle-entries">{view.players.map(p=><li key={p.playerId} className="battle-row" data-winner={p.winner}>
            <span>{p.rank!==null&&<strong>#{p.rank} </strong>}{p.name} {p.me&&<small>{t('You')}</small>}</span>
            <strong>{view.phase==='lobby'?t(p.ready?'Ready':'Not ready'):p.solved?
              t('Accepted')+(p.elapsed!==null?' · '+timeLabel(p.elapsed):''):'—'}</strong>
          </li>)}</ol>
        </section>
      </div>
      <div className="battle-stack">
        {view.phase==='running' && mine && view.problem && <Solution view={view} disabled={locked||remaining<=0||!view.available||mine.solved} send={action}/>}
        <section className="panel learning-panel">
          <h2>{t('Submission history')}</h2>
          {!view.submissions.length&&<p className="battle-muted">{t('No submitted solutions yet.')}</p>}
          {view.submissions.map(s=><article className="battle-case" key={s.id}>
            <div className="battle-spread"><strong>{s.name} · {s.language}</strong><span>{t(s.mode==='run'?'Run Code':'Submit Solution')}</span></div>
            <strong className="battle-result" role="status">{t(s.mode==='run'&&s.status==='Accepted'?'Run complete':s.status)}</strong>
            {s.mode==='run'&&<>{s.exit!==undefined&&<small>{t('Exit status')} · {s.exit}</small>}
              {s.stdout!==undefined&&<><span>{t('Output')}</span><pre className="learning-safe-json">{s.stdout||t('No output')}</pre></>}
              {s.stderr&&<><span>{t('Standard error')}</span><pre className="learning-safe-json">{s.stderr}</pre></>}
            </>}
            {role==='lecturer'&&s.mode==='submit'&&s.source&&<details className="battle-detail">
              <summary>{t('View submitted code')}</summary><pre className="learning-safe-json">{s.source}</pre>
            </details>}
          </article>)}
        </section>
      </div>
    </div>
  </>
}

function Share({pin}:{pin:string}) {
  const {t}=useTranslation()
  const [image,setImage]=useState('')
  const [error,setError]=useState(false)
  const link=new URL('/student/code-battle?pin='+encodeURIComponent(pin),window.location.origin).href
  useEffect(()=>{
    let active=true
    void import('qrcode').then(({default:qr})=>qr.toDataURL(link,{width:300,margin:4}))
      .then(src=>{if(active)setImage(src)}).catch(()=>{if(active)setError(true)})
    return()=>{active=false}
  },[link])
  return <section className="panel learning-panel battle-share">
    {image&&<img alt={t('Scan the QR code to join')} width={168} height={168} src={image}/>}
    <div className="battle-stack"><h2>{t('Battle PIN')}</h2>
      <strong className="battle-pin">{pin}</strong>
      {error&&<p>{t('QR code could not be generated.')}</p>}
      <Copy value={link} label={t('Copy invite link')}/>
    </div>
  </section>
}

function submissionId() {
  if(crypto.randomUUID)return crypto.randomUUID()
  // Classroom previews on a local network can lack randomUUID.
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  bytes[6]=(bytes[6]&15)|64
  bytes[8]=(bytes[8]&63)|128
  return Array.from(bytes,(b,i)=>([4,6,8,10].includes(i)?'-':'')+b.toString(16).padStart(2,'0')).join('')
}

function Solution({view,disabled,send}:{view:BattleView;disabled:boolean;send:(kind:string,body:unknown)=>Promise<boolean|undefined>}) {
  const {t}=useTranslation()
  const [language,setLanguage]=useState<BattleLanguage>(view.languages[0])
  const [drafts,setDrafts]=useState<Partial<Record<BattleLanguage,string>>>({})
  const external=view.profile.provider.toLowerCase()==='wandbox'
  const [input,setInput]=useState(external?'5 3':view.problem?.examples[0]?.input??'')
  const [consent,setConsent]=useState(false)
  const words=['READY','WAIT'].includes(view.problem?.examples[0]?.output.trim()??'')
  const source=drafts[language]??(external?practiceTemplate(language,words):'')
  const locked=disabled||!consent||!source.trim()||view.submissions.some(s=>s.status==='Running')
  async function submit(mode:'submit'|'run'){
    if(locked)return
    await send('submit',{mode,source,language,consent:true,submission:submissionId(),
      ...(external?{external:true}:{}),...(mode==='run'?{input}:{})})
  }
  return <section className="panel learning-panel">
    <h2>{t('Your solution')}</h2>
    <label>{t('Programming language')}<select value={language} onChange={e=>setLanguage(e.target.value as BattleLanguage)}>
      {view.languages.map(lang=><option key={lang}>{lang}</option>)}
    </select></label>
    {external && <><WandboxNotice/><p>{t('Keep the starter code and edit only the integer expression.')}
      {' '}<code>{words?'a == b':'a + b'}</code></p></>}
    <Suspense fallback={<p role="status">{t('Loading…')}</p>}>
      <CodeEditor key={language} source={source} language={language}
        onChange={value=>setDrafts(prev=>({...prev,[language]:value}))}/>
    </Suspense>
    <label>{t('Custom input')}<textarea className="learning-editor" rows={3} spellCheck={false} maxLength={external?48:4096} value={input} onChange={e=>setInput(e.target.value)}/></label>
    {external&&<p className="battle-muted">{t('Use two integers from −100000 to 100000 separated by a space.')}</p>}
    <p className="battle-muted">{t('In group battles, your lecturer can review submitted solutions. Custom runs are not shared with your lecturer.')}</p>
    <label className="learning-checkbox"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
      {t(external?'I agree to send code and inputs to Wandbox for this battle.':
        'I agree to send my code and inputs to the competition judge for this battle.')}</label>
    <div className="battle-tools">
      <button className="button secondary" disabled={locked||(external&&!isPracticeInput(input))} onClick={()=>void submit('run')}>{t('Run Code')}</button>
      <button className="button primary" disabled={locked} onClick={()=>void submit('submit')}>{t('Submit Solution')}</button>
    </div>
  </section>
}
