import { LearnerExecutionLimit } from './execution-limit'
import { Router } from 'express'
import { isIP } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { activeBattleFor } from './code-battle'
import { assertWandboxProgram } from './safe-program'
import { practiceCompatible, practiceInfo, practicePin, executionSettings, judgePublic } from './execution'
import { hash, id, Problem, required, type DB } from './db'
import { identifiers } from '../shared/model'
import { codeRetentionDays, judgeLanguages, judgeResults } from '../shared/learning-code'
import { boundedJson, educationalText } from './learning-ai'
import { coachingAvailable, coachingLocale, learningCoaching } from './learning-coaching'
import { verifiedLearner } from './learning-auth'
import { learningEnabled, requireLearning } from './learning-modules'

const language = z.enum(judgeLanguages)
const status = z.enum(judgeResults)
const difficulty = z.enum(['easy','medium','hard'])
const block = z.string().trim().min(1).max(6000)
const caseInput = z.strictObject({input:z.string().max(4096),output:z.string().max(4096)})
const buffers = z.partialRecord(language,z.string().min(1).max(16_000))
const publicSpec = z.strictObject({
  description:block,inputFormat:block,outputFormat:block,constraints:block,
  topics:z.array(z.string().trim().min(1).max(50)).min(1).max(8),
  examples:z.array(caseInput).min(1).max(6),starter:buffers,
  timeMs:z.number().int().min(100).max(2500), memoryKb:z.number().int().min(16_384).max(131_072),
}).refine(data=>Object.keys(data.starter).length>0)
const privateSpec = z.strictObject({tests:z.array(caseInput).min(1).max(20),reference:buffers})
export const codingProblemInput = z.strictObject({
  slug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(65),
  title:z.string().trim().min(2).max(120),difficulty,public:publicSpec,private:privateSpec,
})
type ProblemInput = z.infer<typeof codingProblemInput>
type Row = {id:string;title:string;slug:string;difficulty:string;status:string;public_spec:string;private_spec:string}
type CodeJob = {id:string;problem_id:string;learner_id:string;language:z.infer<typeof language>;mode:'run'|'submit';source:string;custom_input:string;
  status:string;broker_id:string|null;created:number;lease_until:number|null}
const submitInput = z.strictObject({
  problem:identifiers,language,mode:z.enum(['run','submit']),source:z.string().min(1).max(16_000).refine(value => Boolean(value.trim())),
  input:z.string().max(4096).default(''),assignment:identifiers.optional(),
})
const gatewayReply = z.discriminatedUnion('state',[
  z.object({state:z.literal('queued'),id:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)}),
  z.object({state:z.literal('finished'),status,timeMs:z.number().int().min(0).max(100_000).optional(),
    memoryKb:z.number().int().min(0).max(2_000_000).optional(),diagnostic:z.string().max(8000).optional()}),
])
type JudgeReply = z.infer<typeof gatewayReply>
const problemMissing = 'Coding problem unavailable.'
const age = codeRetentionDays * 86_400_000

export function judgeConfigured() {
  return Boolean(judgeConfig())
}
function judgeConfig() {
  const key = process.env.BYTERIVAL_JUDGE_KEY
  if(process.env.BYTERIVAL_JUDGE_VERIFIED!=='1'||!key||key.length<32) return
  try {
    const url = new URL(process.env.BYTERIVAL_JUDGE_ORIGIN ?? '')
    if(url.protocol==='https:'&&url.href===url.origin+'/'&&!url.port&&!isIP(url.hostname)&&url.hostname.includes('.')
      && !url.hostname.endsWith('.local') && !url.hostname.endsWith('.localhost'))
      return {origin:url.origin,key}
  }catch { /* Disabled until a valid operator configuration exists. */ }
}
export async function judgeSettings(db:DB) {
  const row=await db.one<{value:string}>("SELECT value FROM learning_settings WHERE key='judge'")
  return row ? judgeLimits.parse(JSON.parse(row.value)) : { queue:20, perMinute:3 }
}
export const judgeLimits=z.strictObject({queue:z.number().int().min(1).max(40),perMinute:z.number().int().min(1).max(8)})

async function broker(path: string, body?: unknown): Promise<JudgeReply> {
  const config=judgeConfig()
  if(!config) throw new Problem(503,'Isolated code execution is disabled.')
  const result=await fetch(config.origin+path,{
    method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(6500),
    headers:{authorization:'Bearer '+config.key,...(body===undefined?{}:{'content-type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body),
  })
  if(!result.ok) { await result.body?.cancel(); throw new Problem(503,'The isolated judge could not accept the request.') }
  return gatewayReply.parse(await boundedJson(result,32_000))
}
function parsed(row:Row) {
  return {id:row.id,slug:row.slug,title:row.title,difficulty:row.difficulty,status:row.status,...publicSpec.parse(JSON.parse(row.public_spec))}
}
async function published(db:DB,key:string) {
  return required(await db.one<Row>("SELECT * FROM coding_problems WHERE (id=? OR slug=?) AND status='published'",key,key),problemMissing)
}
export function codeBody<S extends z.ZodType>(schema:S,value:unknown): z.output<S> {
  const result=schema.safeParse(value)
  if(!result.success) throw new Problem(400,'Check the coding form fields.')
  return result.data
}

const codingEnrollment = "m.group_id=a.group_id AND m.archived=0 AND (m.student_id=? OR EXISTS(SELECT 1 FROM student_account_links l WHERE l.student_id=m.student_id AND l.account_id=?))"

async function enqueue(db:DB,learner:string,input:z.infer<typeof submitInput>) {
  if(!judgeConfigured()) throw new Problem(503,'Isolated code execution is disabled.')
  const row=await published(db,input.problem)
  const problem=parsed(row)
  if(!problem.starter[input.language]) throw new Problem(400,'This language is unavailable for the problem.')
  const limits=await judgeSettings(db)
  const now=Date.now()
  const key=id()
  await db.transaction(async()=>{
    if(input.assignment){
      if(input.mode!=='submit')throw new Problem(400,'Only submitted solutions can be shared with a lecturer.')
      required(await db.one("SELECT a.id FROM coding_assignments a JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id "+
        "WHERE a.id=? AND a.problem_id=? AND a.created<=? AND a.deadline>=? AND g.archived=0 AND c.archived=0 "+
        "AND EXISTS(SELECT 1 FROM memberships m WHERE "+codingEnrollment+")",
        input.assignment,row.id,now,now,learner,learner),'This coding assignment is unavailable.')
    }
    const counts=await db.one<{pending:number;personal:number}>(`SELECT
      (SELECT count(*) FROM coding_submissions WHERE status IN ('Queued','Running')) AS pending,
      (SELECT count(*) FROM coding_submissions WHERE learner_id=? AND created>?) AS personal`,learner,now-60_000)
    if((counts?.pending??0)>=limits.queue||(counts?.personal??0)>=limits.perMinute)
      throw new Problem(429,'The code execution queue or your submission limit is full.')
    await db.run(`INSERT INTO coding_submissions
      (id,problem_id,learner_id,language,mode,source,custom_input,status,created,updated,assignment_id)
      VALUES (?,?,?,?,?,?,?,'Queued',?,?,?)`,key,row.id,learner,input.language,input.mode,input.source,input.mode==='run'?input.input:'',now,now,input.assignment??null)
  })
  return {id:key,status:'Queued'}
}
function envelope(key:string,solution:string,languageName:string,problem:ReturnType<typeof parsed>,cases:{input:string;output?:string}[]) {
  return {jobKey:key,language:languageName,source:solution,cases,timeMs:problem.timeMs,memoryKb:problem.memoryKb,
    outputBytes:8192,processLimit:16,network:false,comparison:'trim-trailing-whitespace'}
}
async function complete(db:DB,job:CodeJob,claim:string,outcome:JudgeReply) {
  if(outcome.state==='queued') {
    await db.run("UPDATE coding_submissions SET broker_id=?,claim=NULL,lease_until=NULL,updated=? WHERE id=? AND claim=?",
      outcome.id,Date.now(),job.id,claim)
    return
  }
  await db.run(`UPDATE coding_submissions SET status=?,time_ms=?,memory_kb=?,diagnostic=?,updated=?,claim=NULL,lease_until=NULL
    WHERE id=? AND claim=?`,outcome.status,outcome.timeMs??null,outcome.memoryKb??null,
    job.mode==='run'?outcome.diagnostic??null:null,Date.now(),job.id,claim)
}
export async function processJudgeJob(db:DB) {
  if(!judgeConfigured() || !await learningEnabled(db,'code')) return false
  const now=Date.now()
  const job=await db.one<CodeJob>(`SELECT id,problem_id,learner_id,language,mode,source,custom_input,status,broker_id,created,lease_until
    FROM coding_submissions WHERE status IN ('Queued','Running') AND (lease_until IS NULL OR lease_until<=?)
    ORDER BY updated,id LIMIT 1`,now)
  if(!job)return false
  const claim=id()
  if(!(await db.run(`UPDATE coding_submissions SET status='Running',claim=?,lease_until=?
    WHERE id=? AND status IN ('Queued','Running') AND (lease_until IS NULL OR lease_until<=?)`,
    claim,now+30_000,job.id,now)).changes)return false
  try{
    if(now-job.created>150_000) throw Error('Job expired')
    const row=await published(db,job.problem_id)
    const publicData=parsed(row)
    const cases=job.mode==='run' ? [{input:job.custom_input}] : [...publicData.examples,...privateSpec.parse(JSON.parse(row.private_spec)).tests]
    const reply=job.broker_id ? await broker('/jobs/'+encodeURIComponent(job.broker_id))
      : await broker('/jobs',envelope(job.id,job.source,job.language,publicData,cases))
    await complete(db,job,claim,reply)
  } catch{
    // The provider may have accepted the request before transport failed. Do not resubmit blindly.
    await complete(db,job,claim,{state:'finished',status:'Internal Judge Error'})
  }
  return true
}
export function startJudgeWorker(db:DB) {
  if(!judgeConfigured()) return ()=>Promise.resolve()
  let pending:Promise<unknown>|undefined
  const timer=setInterval(()=>{
    pending??=processJudgeJob(db).catch(()=>console.warn(JSON.stringify({event:'judge_worker_unavailable'}))).finally(()=>{pending=undefined})
  },1600)
  timer.unref()
  return async()=>{ clearInterval(timer);await pending }
}
export async function pruneCoding(db:DB,now=Date.now()) {
  await db.run(`DELETE FROM coding_submissions WHERE id IN (SELECT id FROM coding_submissions
    WHERE created<=? ORDER BY created LIMIT 250)`,now-age)
}

export async function storeCodingProblem(db:DB,input:ProblemInput,key?:string) {
  const existing=key?required(await db.one<Row>('SELECT * FROM coding_problems WHERE id=?',key),problemMissing):undefined
  if(existing?.status==='published') throw new Problem(409,'Archive a published problem before editing it.')
  const duplicate=await db.one('SELECT 1 FROM coding_problems WHERE slug=? AND id<>?',input.slug,key??'')
  if(duplicate)throw new Problem(409,'This problem slug already exists.')
  const problem=key??id()
  if(key)await db.run(`UPDATE coding_problems SET slug=?,title=?,difficulty=?,public_spec=?,private_spec=?,updated=?,status='draft' WHERE id=?`,
    input.slug,input.title,input.difficulty,JSON.stringify(input.public),JSON.stringify(input.private),Date.now(),key)
  else await db.run("INSERT INTO coding_problems VALUES (?,?,?,?,'draft',?,?,?)",problem,input.slug,input.title,input.difficulty,
    JSON.stringify(input.public),JSON.stringify(input.private),Date.now())
  return problem
}

export async function publishCodingProblem(db:DB,key:string,
  commit:(work:()=>Promise<void>)=>Promise<void> = work=>work()) {
  const row=required(await db.one<Row>("SELECT * FROM coding_problems WHERE id=? AND status='draft'",key),problemMissing)
  const publicData=parsed(row)
  const privateData=privateSpec.parse(JSON.parse(row.private_spec))
  if(!judgeConfigured())throw new Problem(503,'Configure an isolated judge before publishing new problems.')
  for(const languageName of judgeLanguages){
    if(!publicData.starter[languageName])continue
    const reference=privateData.reference[languageName]
    if(!reference)throw new Problem(400,'Provide a reference solution for each supported language.')
    const cases=[...publicData.examples,...privateData.tests]
    let result=await broker('/jobs',envelope(id(),reference,languageName,publicData,cases))
    for(let poll=0;poll<4&&result.state==='queued';poll++){
      await sleep(600)
      result=await broker('/jobs/'+encodeURIComponent(result.id))
    }
    if(result.state!=='finished'||result.status!=='Accepted')throw new Problem(422,'The reference solution was not verified by the isolated judge.')
  }
  await commit(async()=>{
    const updated=await db.run(`UPDATE coding_problems SET status='published',updated=? WHERE id=? AND status='draft'
      AND public_spec=? AND private_spec=?`,Date.now(),key,row.public_spec,row.private_spec)
    if(!updated.changes)throw new Problem(409,'The coding problem changed during verification.')
  })
}

export async function codingAssignments(db:DB,learner:string) {
  return db.all(`SELECT a.id,p.title,p.slug,a.deadline,g.name,
    CASE WHEN EXISTS(SELECT 1 FROM coding_submissions s WHERE s.learner_id=? AND s.assignment_id=a.id
      AND s.mode='submit' AND s.status='Accepted') THEN 1 ELSE 0 END AS completed
    FROM coding_assignments a JOIN coding_problems p ON p.id=a.problem_id JOIN groups g ON g.id=a.group_id
    JOIN courses c ON c.id=g.course_id WHERE p.status='published' AND g.archived=0 AND c.archived=0
    AND EXISTS(SELECT 1 FROM memberships m WHERE m.group_id=g.id AND m.archived=0
      AND (m.student_id=? OR EXISTS(SELECT 1 FROM student_account_links l WHERE l.student_id=m.student_id AND l.account_id=?)))
    ORDER BY a.deadline,a.id LIMIT 30`,learner,learner,learner)
}

const practiceInput=submitInput.omit({assignment:true}).extend({external:z.literal(true),submission:identifiers})
async function practice(db:DB,learner:string,input:z.infer<typeof practiceInput>){
  const key=hash('public-practice:'+learner+':'+input.submission)
  const custom=input.mode==='run'?input.input:''
  const work=await db.transaction(async()=>{
    const prior=await db.one<CodeJob>('SELECT * FROM coding_submissions WHERE id=? AND learner_id=?',key,learner)
    if(prior){
      if(prior.source!==input.source||prior.mode!==input.mode||prior.language!==input.language||
        prior.problem_id!==input.problem||prior.custom_input!==custom)throw new Problem(409,'Submission already used.')
      return null
    }
    const compiler=await practicePin(db,input.language)
    const problem=parsed(await published(db,input.problem))
    if(!practiceCompatible(problem.examples)||!problem.starter[input.language]||problem.id!==input.problem)
      throw new Problem(400,'Unsupported practice cases.')
    const cases=input.mode==='run'?[{input:custom}]:problem.examples
    for(const sample of cases)assertWandboxProgram(input.language,input.source,sample.input)
    const now=Date.now()
    const settings=await executionSettings(db)
    const counts=await db.one<{personal:number;pending:number;busy:number}>(`SELECT
      (SELECT count(*) FROM coding_submissions WHERE learner_id=? AND created>?) AS personal,
      (SELECT count(*) FROM coding_submissions WHERE status='Evaluating' AND updated>?) AS pending,
      (SELECT count(*) FROM coding_submissions WHERE learner_id=? AND status='Evaluating' AND updated>?) AS busy`,
      learner,now-60000,now-180000,learner,now-180000)
    if(counts&&(counts.busy||counts.personal>=settings.perMinute||counts.pending>=settings.queue+settings.concurrency))
      throw new Problem(429,'The code execution queue or your submission limit is full.')
    await db.run(`INSERT INTO coding_submissions
      (id,problem_id,learner_id,language,mode,source,custom_input,status,created,updated,broker_id)
      VALUES (?,?,?,?,?,?,?,'Evaluating',?,?,?)`,key,problem.id,learner,input.language,input.mode,input.source,custom,now,now,'wandbox:'+compiler.id)
    return {compiler,cases}
  })
  if(!work)return {id:key}
  let outcome='Internal Judge Error',diagnostic:string|null=null
  try{
    const result=await judgePublic(db,{learner,source:input.source,language:input.language,mode:input.mode,cases:work.cases},work.compiler)
    outcome=result.status
    if(input.mode==='run')diagnostic=[result.stdout&&'stdout\n'+result.stdout,result.stderr&&'stderr\n'+result.stderr,
      result.exit!=null?'exit '+result.exit:null,result.signal].filter(Boolean).join('\n')
  }catch(error){
    if(error instanceof LearnerExecutionLimit)outcome='Rate limited'
    throw error
  }finally{
    await db.run("UPDATE coding_submissions SET status=?,diagnostic=?,updated=? WHERE id=? AND status='Evaluating'",outcome,diagnostic,Date.now(),key)
  }
  return {id:key}
}


export function studentCodeRouter(db:DB) {
  const router=Router()
  router.use(async(req,res,next)=>{
    await requireLearning(db,'code')
    res.locals.learner=(await verifiedLearner(db,req.headers.cookie)).id
    next()
  })
  router.get('/catalog',async(req,res)=>{
    const input=codeBody(z.object({q:z.string().trim().max(80).default(''),difficulty:difficulty.optional(),
      topic:z.string().trim().max(60).optional(),page:z.coerce.number().int().min(1).max(100).default(1)}),req.query)
    const args:(string|number)[]=[]
    const escaped=(value:string)=>'%'+value.toLowerCase().replace(/[!%_]/g,'!$&')+'%'
    let where="status='published'"
    if(input.q){where+=" AND lower(title) LIKE ? ESCAPE '!'";args.push(escaped(input.q))}
    if(input.difficulty){where+=' AND difficulty=?';args.push(input.difficulty)}
    if(input.topic){where+=" AND lower(public_spec) LIKE ? ESCAPE '!'";args.push(escaped(JSON.stringify(input.topic)))}
    const rows=await db.all<Row>(`SELECT id,slug,title,difficulty,status,public_spec FROM coding_problems WHERE ${where}
      ORDER BY title,id LIMIT 25 OFFSET ?`,...args,(input.page-1)*24)
    res.json({ practice:await practiceInfo(db),judge:judgeConfigured(),coach:await coachingAvailable(db,'code'),more:rows.length>24,rows:rows.slice(0,24).map(row=>{
      const data=parsed(row);return {id:data.id,slug:data.slug,title:data.title,difficulty:data.difficulty,topics:data.topics,practice:practiceCompatible(data.examples)}
    })})
  })
  router.get('/assignments',async(_req,res)=>res.json(await codingAssignments(db,res.locals.learner)))
  router.get('/problems/:id',async(req,res)=>res.json(parsed(await published(db,codeBody(identifiers,req.params.id)))))
  router.post('/problems/:id/hint',async(req,res)=>{
    const learner=String(res.locals.learner)
    if(await activeBattleFor(db,learner))throw new Problem(409,'Hints are unavailable during a battle.')
    const input=codeBody(z.strictObject({language:coachingLocale,codeLanguage:language,source:z.string().max(4000),
      topic:z.enum(['syntax','algorithm','debugging']),consent:z.literal(true)}),req.body)
    const problem=parsed(await published(db,codeBody(identifiers,req.params.id)))
    if(!problem.starter[input.codeLanguage])throw new Problem(400,'This language is unavailable for the problem.')
    res.json(await learningCoaching(db,learner,'code',input.language,{title:problem.title,description:problem.description,
      target:input.topic,language:input.codeLanguage,source:educationalText(input.source)}))
  })
  router.get('/submissions',async(req,res)=>{
    const learner=String(res.locals.learner)
    const problem=codeBody(z.object({problem:identifiers.optional()}),req.query).problem
    await db.run("UPDATE coding_submissions SET status='Internal Judge Error' WHERE learner_id=? AND status='Evaluating' AND updated<=?",learner,Date.now()-180000)
    const records=await db.all(`SELECT s.id,s.language,s.status,s.created,s.time_ms,s.memory_kb,s.diagnostic,s.mode,p.title,
      CASE WHEN s.broker_id LIKE 'wandbox:%' THEN 1 ELSE 0 END AS practice,
      s.problem_id FROM coding_submissions s JOIN coding_problems p ON p.id=s.problem_id WHERE s.learner_id=? AND s.created>?
      ${problem?'AND s.problem_id=?':''} ORDER BY s.created DESC,s.id LIMIT 40`,learner,Date.now()-age,...(problem?[problem]:[]))
    const stats=await db.all(`SELECT s.language,p.difficulty,count(*) AS attempts,sum(CASE WHEN s.status='Accepted' THEN 1 ELSE 0 END) AS accepted
      FROM coding_submissions s JOIN coding_problems p ON p.id=s.problem_id WHERE s.learner_id=? AND s.created>? AND s.mode='submit'
      AND (s.broker_id IS NULL OR s.broker_id NOT LIKE 'wandbox:%') AND s.status NOT IN ('Queued','Running','Internal Judge Error') GROUP BY s.language,p.difficulty`,learner,Date.now()-age)
    const progress=await db.one(`SELECT count(DISTINCT problem_id) AS attempted,
      count(DISTINCT CASE WHEN status='Accepted' THEN problem_id ELSE NULL END) AS solved FROM coding_submissions
      WHERE learner_id=? AND created>? AND mode='submit' AND (broker_id IS NULL OR broker_id NOT LIKE 'wandbox:%') AND status NOT IN ('Queued','Running','Internal Judge Error')`,learner,Date.now()-age)
    res.json({ records,stats,progress })
  })
  router.post('/practice',async(req,res)=>res.json(await practice(db,res.locals.learner,codeBody(practiceInput,req.body))))
  router.post('/submissions',async(req,res)=>res.status(202).json(await enqueue(db,res.locals.learner,codeBody(submitInput,req.body))))
  router.delete('/submissions/:id',async(req,res)=>{
    await db.run("DELETE FROM coding_submissions WHERE id=? AND learner_id=? AND status NOT IN ('Queued','Running','Evaluating')",
      codeBody(identifiers,req.params.id),res.locals.learner)
    res.sendStatus(204)
  })
  return router
}
