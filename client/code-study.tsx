import {TerminalPanel,type Mode} from './judge'
import { lazy, Suspense, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Bookmark, Braces, Download, Expand, Minimize, Search, Shuffle } from 'lucide-react'
import { judgeLanguages } from '../shared/learning-code'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { AuroraHero } from './aurora-experience'
import './code-study.css'

const Editor=lazy(()=>import('./learning-code-editor'))
type Language=typeof judgeLanguages[number]
type Exercise={title:string;hy:string;description:string;armenian:string;input:string;constraints:string;slug:string;topic:string;difficulty:string;examples:{input:string;output:string}[]}
type Book={scope:string;problems:Exercise[]}
const starter:Record<Language,string>={
  C:'#include <stdio.h>\n\nint main(void) {\n    \n    return 0;\n}\n',
  'C++':'#include <iostream>\n\nint main() {\n    \n    return 0;\n}\n',
  Python:'def solve():\n    pass\n\nsolve()\n'
}
const topics=['C fundamentals','Arithmetic','Input and output','Conditions','Data types','Bitwise operations','Binary','Pointers','Structures','Functions','Loops','Arrays','Searching','Strings','Hash maps','Stacks','Queues','Dynamic memory','Memory hierarchy','Sorting','Linked lists','Trees','Greedy','Dynamic programming','Graphs','Binary search trees','Heaps','Recursion']
const translated=['C-ի հիմունքներ','Թվաբանություն','Մուտք և ելք','Պայմաններ','Տվյալների տիպեր','Բիթային գործողություններ','Երկուական համակարգ','Ցուցիչներ','Կառուցվածքներ','Ֆունկցիաներ','Ցիկլեր','Զանգվածներ','Որոնում','Տողեր','Հեշ աղյուսակներ','Ստեկներ','Հերթեր','Դինամիկ հիշողություն','Հիշողության աստիճանակարգ','Տեսակավորում','Կապակցված ցուցակներ','Ծառեր','Ագահ ալգորիթմներ','Դինամիկ ծրագրավորում','Գրաֆներ','Որոնման երկուական ծառեր','Բուրգեր','Ռեկուրսիա']
const levels=['easy','medium','hard']
function useWords(){
 const hy=useTranslation().language==='hy'
 return {hy,t:(en:string,am:string)=>hy?am:en,title:(p:Exercise)=>hy?p.hy:p.title,topic:(s:string)=>hy?translated[topics.indexOf(s)]||s:s,
 level:(s:string)=>hy?['Հեշտ','Միջին','Դժվար'][levels.indexOf(s)]:s}
}
function read(key:string,fallback=''){
 try{return sessionStorage.getItem(key)??fallback}catch{return fallback}
}
function save(key:string,s:string){
 try{sessionStorage.setItem(key,s);return true}catch{return false}
}
export default function CodeStudy({role}:{role:'student'|'lecturer'}){
 const {slug}=useParams(),base=role==='student'?'/student/universe':'/universe'
 const {t,title,topic,level}=useWords()
 const {data,error}=useResource<Book>('/learning/study/'+role)
 const [term,search]=useState(''),[difficulty,filter]=useState(''),[category,pick]=useState(''),[marks,only]=useState(false)
 const [stars,update]=useState<Record<string,boolean>>({})
 const [page,show]=useState(0)
 const [storage,writable]=useState(true)
 if(!data)return <p role="status">{error||t('Opening library…','Գրադարանը բացվում է…')}</p>
 const key='br-study:'+data.scope+':'
 const star=(p:Exercise)=>stars[p.slug]??(read(key+'star:'+p.slug)==='1')
 const found=data.problems.filter(p=>(!marks||star(p))&&(!category||p.topic===category)&&(!difficulty||difficulty===p.difficulty)&&[p.title,p.hy,p.topic,topic(p.topic),p.slug].join(' ').toLowerCase().includes(term.trim().toLowerCase()))
 const start=Math.min(page,Math.max(0,Math.ceil(found.length/15)-1))*15
 const problem=data.problems.find(p=>p.slug===slug)
 if(slug)return <div className="br-study">
  <Link to={base}><ArrowLeft size={18}/>{t('Problem Arena','Խնդիրների գրադարան')}</Link>
  {problem||slug==='playground'?<Desk key={key+slug} prefix={key+slug} p={problem} ctx={{role,slug:problem?.slug,examples:problem?.examples}} />:<p>{t('Problem unavailable.','Խնդիրն անհասանելի է։')}</p>}
 </div>
 return <div className="br-study">
  <AuroraHero scene="code" title="Code Universe" description={t('Explore 150 programming challenges, from your first loop to graph algorithms.','Բացահայտեք ծրագրավորման 150 խնդիր՝ առաջին ցիկլից մինչև գրաֆների ալգորիթմներ։')}>
    <div className="bs-bar"><Link className="bs-main" to={role==='student'?'/student/sprints':'/sprints'}>{t('Live competitions','Ուղիղ մրցույթներ')} <ArrowUpRight size={16}/></Link><Link to={base+'/playground'}><Braces size={18}/>{t('Code editor','Կոդի խմբագրիչ')}</Link>
    <Link to={base+'/'+data.problems[Math.floor(Math.random()*data.problems.length)].slug}><Shuffle size={17}/>{t('Random problem','Պատահական խնդիր')}</Link></div>
  </AuroraHero>
  <div className="bs-line"><h2>{t('Problem Arena','Խնդիրների գրադարան')} · {found.length}</h2>
   <div className="bs-bar">{levels.map(l=><button key={l} aria-pressed={difficulty===l} onClick={()=>{filter(l===difficulty?'':l);show(0)}}><i className={l}/>{level(l)} · {data.problems.filter(p=>p.difficulty===l).length}</button>)}</div>
  </div>
  <div className="bs-filter">
   <label><Search size={17}/><input type="search" aria-label={t('Search','Որոնում')} placeholder={t('Search by title or topic','Որոնել ըստ վերնագրի կամ թեմայի')} value={term} onChange={e=>{search(e.target.value);show(0)}}/></label>
   <select aria-label={t('Topic','Թեմա')} value={category} onChange={e=>{pick(e.target.value);show(0)}}><option value="">{t('All topics','Բոլոր թեմաները')}</option>{topics.map(x=><option key={x} value={x}>{topic(x)}</option>)}</select>
   <button aria-pressed={marks} onClick={()=>{only(!marks);show(0)}}><Bookmark size={16}/>{t('Saved in this tab','Այս ներդիրում պահված')}</button>
  </div>
  {!storage&&<p role="alert">{t('Tab storage unavailable.','Ներդիրում պահպանումն անհասանելի է։')}</p>}
  <div className="bs-list">{found.slice(start,start+15).map(p=><div className="bs-row" key={p.slug}>
    <button aria-label={t('Bookmark ','Պահել ')+title(p)} aria-pressed={star(p)} onClick={()=>{
     const next=!star(p);update({...stars,[p.slug]:next});writable(save(key+'star:'+p.slug,next?'1':'0'))
    }}><Bookmark size={17} fill={star(p)?'currentColor':'none'}/></button>
    <Link to={base+'/'+p.slug}><strong>{title(p)}</strong><small>{topic(p.topic)}</small><span><i className={p.difficulty}/>{level(p.difficulty)}</span><ArrowUpRight size={17}/></Link>
   </div>)}
   {!found.length&&<p>{t('No matches. Try another topic or clear your filters.','Ոչինչ չգտնվեց։ Փոխեք թեման կամ մաքրեք զտիչները։')}</p>}
  </div>
  {found.length>15&&<div className="bs-line"><button disabled={!start} onClick={()=>show(start/15-1)}>{t('Previous','Նախորդ')}</button><span>{start+1} – {Math.min(found.length,start+15)} / {found.length}</span><button disabled={start+15>=found.length} onClick={()=>show(start/15+1)}>{t('Next','Հաջորդ')}</button></div>}
 </div>
}
export function Desk({p,prefix,ctx}:{p?:Exercise;prefix:string;ctx?:Mode}){
 const {t,hy,title,topic,level}=useWords()
 const [lang,select]=useState<Language>(ctx?.languages?.[0]||'Python'),[wide,expand]=useState(false)
 const [sources,set]=useState(()=>Object.fromEntries(judgeLanguages.map(l=>[l,read(prefix+l,starter[l])])))
 const [notes,write]=useState(()=>read(prefix+'notes')),[ok,saved]=useState(true)
 function download(){
  const a=document.createElement('a')
  a.download=(p?.slug||'byterival')+({Python:'.py',C:'.c','C++':'.cpp'})[lang]
  a.href=URL.createObjectURL(new Blob([sources[lang]],{type:'text/plain'}));a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }
 return <section className={'bs-desk'+(wide||!p?' bs-wide':'')}>
  {p&&!wide&&<article>
   <div className="bs-line"><span><i className={p.difficulty}/>{level(p.difficulty)}</span><small>{topic(p.topic)}</small></div>
   <h2>{title(p)}</h2><p>{hy?p.armenian:p.description}</p>
   <b>{t('Input','Մուտք')}</b><pre>{p.input}</pre>
   <b>{t('Constraints','Սահմանափակումներ')}</b><code>{p.constraints}</code>
   {p.examples.map((x,i)=><div key={i}><b>{t('Example','Օրինակ')} {i+1}</b><div className="bs-example"><pre>{x.input}</pre><span aria-label={t('Output','Ելք')}>→</span><pre>{x.output}</pre></div></div>)}
  </article>}
  <article>
   <div className="bs-line"><select aria-label={t('Programming language','Ծրագրավորման լեզու')} value={lang} onChange={e=>select(e.target.value as Language)}>{(ctx?.languages||judgeLanguages).map(l=><option key={l}>{l}</option>)}</select>
   <div className="bs-bar">{p&&<button onClick={()=>expand(!wide)} aria-label={t('Expand editor','Ընդլայնել խմբագրիչը')} aria-pressed={wide}>{wide?<Minimize size={16}/>:<Expand size={16}/>}</button>}
   <button className="bs-main" onClick={download}><Download size={16}/>{t('Download','Ներբեռնել')}</button></div></div>
   <Suspense fallback="…"><Editor key={lang} source={sources[lang]} language={lang} onChange={v=>{set({...sources,[lang]:v});saved(save(prefix+lang,v))}}/></Suspense>
   {ctx&&<TerminalPanel ctx={ctx} source={sources[lang]} lang={lang} restore={(l,v)=>{select(l);set({...sources,[l]:v});saved(save(prefix+l,v))}}/>}
   <label>{t('Notes','Նշումներ')}<textarea rows={4} value={notes} maxLength={4000} onChange={e=>{write(e.target.value);saved(save(prefix+'notes',e.target.value))}}/></label>
   <small role="status">{ok?t('Drafts stay in this tab. Download before closing it.','Սևագրերը պահվում են այս ներդիրում։ Ներբեռնեք մինչև փակելը։'):t('Save failed. Download your file.','Պահպանումը ձախողվեց։ Ներբեռնեք ֆայլը։')}</small>
  </article>
 </section>
}
