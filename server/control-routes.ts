import {options as wasiOptions} from '../shared/judge'
import {metrics} from './online-judge'
import {wasi,evaluate} from './judge-gateway'
import { checkExecution } from './execution'
import { aiProvider, generateLearning, requireArmenian } from './learning-ai'
import { providers } from './multi-ai'
import { changeLearningSettings, learningControl, learningControlInput } from './learning-control'
import { codingProblemInput, publishCodingProblem, storeCodingProblem } from './learning-code'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { performance } from 'node:perf_hooks'
import { z } from 'zod'
import { identifiers } from '../shared/model'
import { accountEmail, capability, currentPassword, passwordFields, samePassword } from './credentials'
import { body, limit } from './http'
import { emailReady } from './account-email'
import { beginControlRecovery, controlAudit, controlCookie, controlSession, finishControl, finishControlRecovery, isRecentControl, loginControl, prepareControl, renewControl } from './control-auth'
import { controlEvents, controlList, controlLists, controlOverview, controlUserDetail, enrollmentRoster, listInput, organizationDetail, organizationLogo } from './control-data'
import { changeControl, confirmation, controlChange, withControlChange, type ControlDeps } from './control-ops'
import { activeGames, activePractice, controlSettings } from './control-policy'
import { hash, Problem, required, type DB } from './db'
import { studentGroups } from './student-auth'

const samples:number[]=[]
let position=0
const lastEvent=new Map<string,number>()
export function observeControl(db:DB): express.RequestHandler {
  return (req,res,next)=>{
    const began=performance.now()
    const path=req.path
    res.on('finish',()=>{
      samples[position]=performance.now()-began
      position=(position+1)%512
      const action=res.statusCode>=500?'api-error':res.statusCode===429?'rate-limited':
        res.statusCode===401&&['/login','/student/login'].includes(path)?'sign-in-rejected':
          path.startsWith('/admin')&&[401,403].includes(res.statusCode)?'protected-request-rejected':''
      const now=Date.now()
      if(action && now-(lastEvent.get(action)??0)>2000) {
        lastEvent.set(action,now)
        void controlAudit(db,action==='api-error'?'system':'security',action,false).catch(()=>{})
      }
    })
    next()
  }
}

export async function publicAnnouncements(db:DB,role:'lecturer'|'student'|'guest',account?:string) {
  const memberships=account&&role==='student'?(await studentGroups(db,account)).slice(0,150).map(group=>group.id):[]
  const visible=account&&role==='lecturer'?`OR (a.audience='organization' AND EXISTS (
    SELECT 1 FROM organization_lecturers ol WHERE ol.organization_id=a.organization_id AND ol.lecturer_id=?))`:
    memberships.length?`OR (a.audience='organization' AND EXISTS (
      SELECT 1 FROM course_organizations co JOIN groups g ON g.course_id=co.course_id WHERE co.organization_id=a.organization_id
        AND g.id IN (${memberships.map(()=>'?').join(',')})))`:''
  return db.all(`SELECT a.id,a.title,a.title_hy,a.message,a.message_hy,a.publish_at FROM control_announcements a
    LEFT JOIN organizations o ON o.id=a.organization_id LEFT JOIN control_organization_settings os ON os.organization_id=o.id
    WHERE a.archived=0 AND a.publish_at<=? AND (a.audience='all' OR a.audience=? ${visible})
      AND (a.audience<>'organization' OR (o.archived=0 AND COALESCE(os.suspended,0)=0))
    ORDER BY a.publish_at DESC,a.id LIMIT 4`,Date.now(),role,...(account&&role==='lecturer'?[account]:memberships))
}

async function health(db:DB,deps:ControlDeps) {
  const began=performance.now()
  await db.one('SELECT 1 AS connected')
  const databaseLatencyMs=Math.round(performance.now()-began)
  const postgres=process.env.DATABASE_BACKEND==='postgres'||process.env.NODE_ENV==='production'
  const info=postgres?await db.one<{size:number;connections:number}>(`SELECT pg_database_size(current_database()) AS size,
    (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()) AS connections`).catch(()=>undefined):undefined
  const ordered=samples.slice().sort((a,b)=>a-b)
  const { sockets,players }=deps.connections()
  return {status:'ready',database:'ready',databaseLatencyMs,size:info?.size??null,databaseConnections:info?.connections??null,
    apiP95Ms:ordered.length?Math.round(ordered[Math.ceil(.95*ordered.length)-1]):null,samples:ordered.length,sockets,players,
    emailConfigured:emailReady(),version:'1.0.0',commit:process.env.RENDER_GIT_COMMIT??null,
    errors:await db.all("SELECT action,count(*) AS count FROM control_events WHERE category='system' AND created>? GROUP BY action",Date.now()-86_400_000)}
}

async function rooms(db:DB,deps:ControlDeps,page:number) {
  const now=Date.now()
  const values=await db.all<{id:string;name:string;kind:string;owner:string;started:number|null;phase:string;participants:number}>(`SELECT * FROM (
    SELECT g.id,CASE WHEN r.game_id IS NULL THEN 'classroom' ELSE 'student-live' END AS kind,v.title AS name,
      COALESCE(s.display_name,l.name) AS owner,g.started,g.phase,
      (SELECT count(*) FROM participants p WHERE p.game_id=g.id AND p.removed=0) AS participants
      FROM games g JOIN quiz_versions v ON v.id=g.version_id JOIN assignments a ON a.id=g.assignment_id
      JOIN groups gg ON gg.id=a.group_id JOIN courses c ON c.id=gg.course_id JOIN lecturers l ON l.id=c.owner
      LEFT JOIN student_live_rooms r ON r.game_id=g.id LEFT JOIN students s ON s.id=r.host_id WHERE ${activeGames}
    UNION ALL SELECT p.id,'private-practice',v.title,s.display_name,p.started,p.phase,
      (SELECT count(*) FROM practice_players pp WHERE pp.room_id=p.id) FROM practice_rooms p
      JOIN quiz_versions v ON v.id=p.version_id JOIN students s ON s.id=p.host_id WHERE p.kind='private' AND ${activePractice}
    ) room_rows ORDER BY CASE WHEN started IS NULL THEN 0 ELSE 1 END,started DESC,id LIMIT 25 OFFSET ?`,now-43_200_000,now,(page-1)*24)
  const socket=deps.connections()
  return {rows:values.slice(0,24).map(value=>({...value,connected:socket.connected(value.id)})),more:values.length>24}
}

const stage={token:capability,operatorCode:z.string().regex(/^[a-f0-9]{32}$/)}
const otp=z.string().regex(/^\d{6}$/)
export function controlRouter(db:DB,deps:ControlDeps) {
  const router=express.Router()
  const authLimit=limit(12,60_000,'Too many Control Center attempts. Try again in a minute.')
  router.get('/auth',async(req,res)=>{
    const session=await controlSession(db,req.headers.cookie)
    res.json({user:session?{email:session.email,recent:isRecentControl(session),recovery:session.reauthenticated===0}:null})
  })
  router.post('/setup/prepare',authLimit,async(req,res)=>{
    const {token,operatorCode}=body(z.strictObject(stage),req.body)
    res.json(await prepareControl(db,token,operatorCode))
  })
  router.post('/setup/finish',authLimit,async(req,res)=>{
    const {token,operatorCode,password,code}=body(z.strictObject({...stage,...passwordFields,code:otp}).refine(samePassword,'Passwords do not match.'),req.body)
    const {session,recovery}=await finishControl(db,token,operatorCode,password,code)
    controlCookie(res,session)
    res.json({recovery})
  })
  const accountLimit=rateLimit({limit:12,windowMs:60_000,standardHeaders:'draft-8',legacyHeaders:false,
    keyGenerator:req=>hash(String(req.body?.email??'').trim().slice(0,200).toLowerCase()),
    message:{error:'Too many Control Center attempts. Try again in a minute.'}})
  router.post('/login',authLimit,accountLimit,async(req,res)=>{
    const {email,password,code}=body(z.strictObject({email:accountEmail,password:currentPassword,code:z.string().trim().min(6).max(32)}),req.body)
    try { controlCookie(res,await loginControl(db,email,password,code));res.sendStatus(204) }
    catch(error) {void controlAudit(db,'security','owner-sign-in-rejected',false).catch(()=>{});throw error}
  })
  router.use(async(req,res,next)=>{
    const session=await controlSession(db,req.headers.cookie,req.method==='GET')
    if(!session) throw new Problem(401,'Sign in to the Control Center.')
    res.locals.control=session
    next()
  })
  router.post('/recovery/prepare',authLimit,async(req,res)=>{
    const {password}=body(z.strictObject({password:currentPassword}),req.body)
    res.json(await beginControlRecovery(db,res.locals.control,password))
  })
  router.post('/recovery/finish',authLimit,async(req,res)=>{
    const {password,code}=body(z.strictObject({password:currentPassword,code:otp}),req.body)
    const {session,recovery}=await finishControlRecovery(db,res.locals.control,password,code)
    controlCookie(res,session)
    res.json({recovery})
  })
  router.post('/reauthenticate',authLimit,async(req,res)=>{
    const {password,code}=body(z.strictObject({password:currentPassword,code:otp}),req.body)
    controlCookie(res,await renewControl(db,res.locals.control,password,code))
    res.sendStatus(204)
  })
  router.post('/logout',async(_req,res)=>{
    await db.run('DELETE FROM control_sessions WHERE digest=?',res.locals.control.digest)
    controlCookie(res,'')
    res.sendStatus(204)
  })
  router.get('/overview',async(req,res)=>{
    const {days}=body(z.object({days:z.coerce.number().int().min(7).max(90).default(30)}),req.query)
    const now=Date.now()
    res.json(await controlOverview(db,Math.floor(now/86_400_000-(days-1))*86_400_000,now,deps.connections().players))
  })
  router.get('/list/:view',async(req,res)=>res.json(await controlList(db,body(z.enum(controlLists),req.params.view),body(listInput,req.query))))
  router.get('/events/:category',async(req,res)=>res.json(await controlEvents(db,
    body(z.enum(['audit','security','email','system']),req.params.category),body(listInput,req.query))))
  router.get('/users/:id',async(req,res)=>res.json(await controlUserDetail(db,body(identifiers,req.params.id))))
  router.get('/enrollment/:id/roster',async(req,res)=>res.json(await enrollmentRoster(db,body(identifiers,req.params.id),body(listInput,req.query).q)))
  router.get('/organizations/:id',async(req,res)=>res.json(await organizationDetail(db,body(identifiers,req.params.id))))
  router.get('/organizations/:id/logo',async(req,res)=>{
    const row=required(await db.one<{logo:Uint8Array}>('SELECT logo FROM control_organization_settings WHERE organization_id=? AND logo IS NOT NULL',
      body(identifiers,req.params.id)))
    res.type('image/webp').send(Buffer.from(row.logo))
  })
  router.get('/settings',async(_req,res)=>res.json(await controlSettings(db)))
  router.get('/health',async(_req,res)=>res.json(await health(db,deps)))
  router.get('/rooms',async(req,res)=>res.json(await rooms(db,deps,body(listInput,req.query).page)))
  router.get('/email',async(_req,res)=>{
    const now=Date.now()
    res.json({configured:emailReady(),provider:emailReady()?process.env.EMAIL_PROVIDER??'brevo':null,
      status:await db.one("SELECT action,success,created FROM control_events WHERE category='email' ORDER BY created DESC,id LIMIT 1")??null,
      counters:await db.all("SELECT action,success,count(*) AS count FROM control_events WHERE category='email' AND created>? GROUP BY action,success",now-7*86_400_000),
      pending:await db.one(`SELECT (SELECT count(*) FROM student_registration_links WHERE expires>?) AS student,
        (SELECT count(*) FROM lecturer_applications WHERE status='unverified') AS lecturer`,now)})
  })
  const changes=limit(40,60_000,'Too many administrative requests.')
  router.get('/learning/wasi',async(_,res)=>res.json(await metrics(db)))
  router.put('/learning/wasi',changes,async(req,res)=>{
    const {cfg,reason}=body(z.strictObject({cfg:wasiOptions,reason:z.string().trim().min(5).max(240)}),req.body)
    await withControlChange(db,res.locals.control,'learning-settings',undefined,reason,async()=>{
      if(cfg.enabled&&!wasi.healthy)throw new Problem(503,'Worker unavailable.')
      if(cfg.enabled&&await db.one("SELECT 1 FROM judge_jobs WHERE status IN ('Queued','Running')"))throw new Problem(409,'Wait for queued jobs.')
      await db.run("INSERT INTO learning_settings(key,value) VALUES ('wasi-v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(cfg))
    })
    res.json({message:'Saved'})
  })
  router.post('/learning/wasi',changes,limit(6,60000,'Wait before testing again.'),async(req,res)=>{
    const {test}=body(z.object({test:z.enum(['Connection','Judge','C','C++','Python'])}),req.body)
    await withControlChange(db,res.locals.control,'learning-execution-test',test,'WASI preflight',async()=>{})
    if(!await wasi.probe())throw new Problem(503,'Worker unavailable.')
    if(test==='Connection')return res.json({message:wasi.pin})
    const lang=test==='Judge'?'Python':test
    const source=lang==='Python'?'print(sum(map(int,input().split())))':lang==='C'?'#include <stdio.h>\nint main(){int a,b; scanf("%d%d",&a,&b);printf("%d",a+b);}':'#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}'
    const sample={title:'Sum',slug:'sum',hy:'',description:'Add',armenian:'',topic:'Addition',constraints:'',input:'',difficulty:'easy' as const,ms:2000,mb:96,policy:{mode:'lines' as const},examples:[{input:'12 30',output:'42'}],hidden:[{input:'0 -4',output:'-4'}]}
    const result=await evaluate(wasi,lang,source,'12 30',sample,8192)
    if(result.status!=='Accepted')throw new Problem(503,'Compiler check failed.')
    if(test==='Judge'&&(await evaluate(wasi,lang,'print(42)','',sample,8192)).status!=='Wrong Answer')throw new Problem(503,'Comparison failed.')
    res.json({message:test+' · Accepted 2/2'+(test==='Judge'?' · Wrong Answer confirmed':'')})
  })
  router.get('/learning', async (_req,res)=>res.json(await learningControl(db)))
  router.put('/learning', changes, async (req,res)=>{
    const input=body(learningControlInput,req.body)
    await withControlChange(db,res.locals.control,'learning-settings',undefined,input.reason,()=>changeLearningSettings(db,input))
    res.sendStatus(204)
  })
  router.post('/learning/execution/test',changes,limit(6,60_000,'Too many connection tests.'),async(req,res)=>{
    const input=body(z.strictObject({test:z.enum(['refresh','C','C++','Python']),reason:z.string().trim().min(5).max(240),confirm:z.literal(true)}),req.body)
    await withControlChange(db,res.locals.control,'learning-execution-test',input.test,input.reason,async()=>{})
    res.json(await checkExecution(db,input.test))
  })
  router.post('/learning/providers/test',changes,limit(6,60_000,'Too many connection tests.'),async(req,res)=>{
    const input=body(z.strictObject({provider:z.enum(providers),test:z.enum(['connection','hy','en','coding','interview','stream','json','fallback']).default('connection'),reason:z.string().trim().min(5).max(240),confirm:z.literal(true)}),req.body)
    await withControlChange(db,res.locals.control,'learning-provider-test',input.provider,input.reason,async()=>{})
    if(aiProvider('quiz',true,undefined,true)!=='multi')throw new Problem(503,'Real AI has not been configured.')
    const probes={
      connection:'Return the single word ready.',
      json:'Return an object with exactly one string field named answer containing the word ready.',
      fallback:'Return the single word ready.',
      hy:'Բացատրեք հայերենով, թե ինչ է զույգ թիվը և բերեք երկու օրինակ։',
      en:'Explain in English what an even number is, with two examples.',
      coding:'What is the exact integer value of sum(range(2,7,2)) in Python? Give only the number.',
      interview:'Ask a short interview follow-up question about a queue after a learner mentioned FIFO. Use the word queue.',
      stream:'Explain a queue to a beginner in three short paragraphs. Use the word queue.',
    }
    const fallback=input.test==='fallback'
    const streaming=input.test==='stream'
    if(streaming&&input.provider!=='groq')throw new Problem(400,'Streaming test unavailable.')
    const probe=z.strictObject({answer:z.string().trim().min(1).max(2000)})
    const start=Date.now()
    let updates=0
    const result=await generateLearning(db,{principal:'super-admin-probe',
      purpose:streaming?'ask':input.test==='interview'?'interview':'quiz',providerOnly:fallback?undefined:input.provider,
      fallbackFrom:fallback?input.provider:undefined,
      publicMaterial:true,catalogMaterial:true,externalEducation:streaming||input.test==='interview',
      instructions:'Return JSON {answer:string}. Follow the educational task exactly.',input:{question:probes[input.test]},
      preview:streaming?async text=>{if(text)updates++}:undefined,includeModel:true,
      maxOutput:1200,schema:z.toJSONSchema(probe),cloudflareSchema:z.toJSONSchema(probe),mock:()=>{throw new Problem(503,'Real AI has not been configured.')}
    },value=>{
      const {answer}=probe.parse(value)
      if(input.test==='hy')requireArmenian(answer,'hy')
      if(['connection','json','fallback'].includes(input.test)&&!/^ready[.!]?$/i.test(answer)||
        input.test==='en'&&!/even/i.test(answer)||input.test==='coding'&&answer!=='12'||
        input.test==='interview'&&(!answer.includes('?')||!(/queue/i.test(answer)))||
        streaming&&(!updates||!(/queue/i.test(answer))))throw new Problem(422,'Quality check failed.')
      return true
    })
    if((result.provider===input.provider)===fallback)throw new Problem(503,'Real AI has not been configured.')
    res.json({provider:result.provider,model:result.model,completed:true,elapsed:Date.now()-start,updates})
  })
  router.get('/learning/problems/:id', async (req,res)=>{
    const row=required(await db.one<{id:string;slug:string;title:string;difficulty:string;status:string;public_spec:string;private_spec:string}>(
      'SELECT * FROM coding_problems WHERE id=?',body(identifiers,req.params.id)))
    res.json({id:row.id,slug:row.slug,title:row.title,difficulty:row.difficulty,status:row.status,
      public:JSON.parse(row.public_spec),private:JSON.parse(row.private_spec)})
  })
  router.post('/learning/problems', changes, async (req,res)=>{
    const input=body(z.strictObject({id:identifiers.optional(),problem:codingProblemInput,...confirmation}),req.body)
    const key=await withControlChange(db,res.locals.control,'coding-problem-saved',input.id,input.reason,()=>storeCodingProblem(db,input.problem,input.id))
    res.status(201).json({id:key})
  })
  router.patch('/learning/problems/:id',changes,async(req,res)=>{
    const key=body(identifiers,req.params.id)
    const input=body(z.strictObject({action:z.enum(['publish','archive']),...confirmation}),req.body)
    const session=res.locals.control
    if(!isRecentControl(session))throw new Problem(428,'Confirm your password and authenticator code first.')
    if(input.action==='publish')await publishCodingProblem(db,key,work=>withControlChange(db,session,'coding-problem-published',key,input.reason,work))
    else await withControlChange(db,session,'coding-problem-archived',key,input.reason,async()=>{
      await db.run("UPDATE coding_problems SET status='archived',updated=? WHERE id=?",Date.now(),key)
    })
    res.sendStatus(204)
  })
  router.post('/changes',changes,async(req,res)=>{
    const result=await changeControl(db,deps,res.locals.control,body(controlChange,req.body))
    if(result) res.json(result)
    else res.sendStatus(204)
  })
  router.put('/organizations/:id/logo',changes,express.raw({type:['image/png','image/jpeg','image/webp'],limit:'2mb'}),async(req,res)=>{
    const key=body(identifiers,req.params.id)
    let reason:string
    try { reason=decodeURIComponent(req.get('X-Admin-Reason')??'') }
    catch {throw new Problem(422,'Provide a valid administrative reason.')}
    reason=body(confirmation.reason,reason)
    if(!Buffer.isBuffer(req.body) || req.get('X-Admin-Confirm')!=='true') throw new Problem(422,'Confirm this logo upload.')
    await withControlChange(db,res.locals.control,'organization-logo-updated',key,reason,()=>organizationLogo(db,key,req.body))
    res.sendStatus(204)
  })
  return router
}
