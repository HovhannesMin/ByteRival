import { LearnerExecutionLimit } from './execution-limit'
import { randomInt } from 'node:crypto'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import type { BattleEntry, BattleHistory, BattleLanguage, BattleLobby, BattlePhase, BattleProblem,
  BattleProfile, BattleSubmission, BattleView } from '../shared/code-battle'
import { codeRetentionDays, judgeLanguages, judgeResults } from '../shared/learning-code'
import { isPracticeInput, isPracticeOutput } from '../shared/practice-template'
import { assertWandboxProgram } from './safe-program'
import { identifiers } from '../shared/model'
import { hash, id, Problem, required, type DB } from './db'
import { verifiedLearner } from './learning-auth'
import { learningEnabled } from './learning-modules'

export type { BattleProfile } from '../shared/code-battle'

type Case = {input:string;output:string}
export interface BattleJudge {
  profile(db:DB): Promise<BattleProfile|null>
  execute(db:DB,request:{
    learner:string;language:BattleLanguage;source:string;mode:'submit'|'run';pin:BattleProfile
    cases:{input:string;output?:string}[];hiddenCount:number
  }): Promise<{status:typeof judgeResults[number];stdout?:string;stderr?:string;exit?:number}>
}

const lobbyLife=30*60_000
const judgeDeadline=180_000
const disabled='Code Battle execution is currently unavailable.'
const missing='This battle is unavailable.'
const language=z.enum(judgeLanguages)
const example=z.strictObject({input:z.string().max(4096),output:z.string().max(4096)})
const author=z.strictObject({
  title:z.string().trim().min(2).max(120),description:z.string().trim().min(2).max(6000),
  difficulty:z.enum(['easy','medium','hard']),examples:z.array(example).min(1).max(6),hidden:z.array(example).max(20),
}).refine(({examples,hidden})=>new Set([...examples,...hidden].map(row=>row.input)).size===examples.length+hidden.length)
const create=z.strictObject({
  problemId:identifiers,groupId:identifiers.optional(),minutes:z.number().int().min(1).max(120),
  languages:z.array(language).min(1).max(3).refine(rows=>new Set(rows).size===rows.length),
})
const submission=z.strictObject({
  source:z.string().max(16_000).refine(value=>!!value.trim()),mode:z.enum(['submit','run']),language,
  input:z.string().max(4096).optional(),submission:z.uuid(),consent:z.literal(true),external:z.literal(true).optional(),
})

type Actor={role:'student'|'lecturer';id:string}
type Room={
  id:string;host_account:string|null;lecturer_id:string|null;group_id:string|null;pin:string;title:string
  problem:string;private_tests:string;profile:string;languages:string;minutes:number;created:number;starts:number|null
  ends:number|null;cancelled:number|null;rematch_id:string|null;pending:number|null
}
type Player={account_id:string;player_id:string;name:string;ready:number;solved_at:number|null}
type Attempt={id:string;mode:'submit'|'run';language:BattleLanguage;status:BattleSubmission['status'];created:number
  source:string|null;output:string|null;account_id:string}
const pendingSql=`(SELECT min(a.created) FROM code_battle_attempts a
  WHERE a.battle_id=b.id AND a.mode='submit' AND a.status='Running') AS pending`
function parse<T extends z.ZodType>(schema:T,input:unknown):z.output<T>{
  const value=schema.safeParse(input)
  if(!value.success)throw new Problem(400,'Check the Code Battle input.')
  return value.data
}
function host(room:Room,actor:Actor){
  return actor.id===(actor.role==='lecturer'?room.lecturer_id:room.host_account)
}
function phase(room:Room,now:number):BattlePhase{
  if(room.cancelled!==null||room.pending!==null&&now-room.pending>=judgeDeadline)return 'cancelled'
  if(room.starts===null||room.ends===null)return now-room.created>=lobbyLife?'cancelled':'lobby'
  if(now<room.starts)return 'countdown'
  if(now<room.ends)return 'running'
  return room.pending===null?'finished':'judging'
}
function compact(room:Room,actor:Actor,now:number):BattleHistory{
  return {id:room.id,title:room.title,pin:room.pin,created:room.created,host:host(room,actor),phase:phase(room,now)}
}
async function profile(db:DB,judge?:BattleJudge):Promise<BattleProfile|null>{
  if(!judge||!await learningEnabled(db,'code'))return null
  const current=await judge.profile(db).catch(()=>null)
  if(!current||!Number.isInteger(current.maxPlayers)||current.maxPlayers<2||!current.configuration||
    !current.provider||!judgeLanguages.some(key=>current.compilers[key]))return null
  return {...current,hidden:current.hidden&&current.provider.toLowerCase()!=='wandbox',maxPlayers:Math.min(16,current.maxPlayers)}
}
function compatible(room:Room,current:BattleProfile|null){
  if(!current)return false
  const pin:BattleProfile=JSON.parse(room.profile)
  const languages:BattleLanguage[]=JSON.parse(room.languages)
  return pin.provider===current.provider&&pin.configuration===current.configuration&&pin.hidden===current.hidden&&
    pin.maxPlayers<=current.maxPlayers&&languages.every(key=>pin.compilers[key]&&pin.compilers[key]===current.compilers[key])
}
export async function eligibleGroup(db:DB,lecturer:string,group:string,subject?:string|{battle:string}){
  // Recheck the entire roster at start in one query, with the same linked-account
  // predicate as individual joins. Both SQL expressions below are fixed constants.
  const roster=typeof subject==='object'
  const account=roster?'p.account_id':'?'
  const member=`EXISTS (SELECT 1 FROM memberships m JOIN students s ON s.id=m.student_id
    WHERE m.group_id=g.id AND m.archived=0 AND s.archived=0 AND s.owner=c.owner AND
    (s.id=${account} OR EXISTS (SELECT 1 FROM student_account_links l
      WHERE l.student_id=s.id AND l.owner=c.owner AND l.account_id=${account})))`
  const check=roster
    ? ` AND NOT EXISTS (SELECT 1 FROM code_battle_players p WHERE p.battle_id=? AND NOT ${member})`
    : subject !== undefined ? ' AND '+member : ''
  const args=roster?[subject.battle]:subject !== undefined?[subject,subject]:[]
  const found=await db.one(`SELECT 1 FROM groups g JOIN courses c ON c.id=g.course_id
    WHERE g.id=? AND c.owner=? AND c.archived=0 AND g.archived=0`+check,group,lecturer,...args)
  if(!found)throw new Problem(403,'This battle requires active group membership.')
}
async function access(db:DB,actor:Actor,key:string,hostOnly=false){
  const room=required(await db.one<Room>(`SELECT b.*,${pendingSql} FROM code_battles b WHERE b.id=? AND b.profile<>'output-v1'`,key),missing)
  if(!host(room,actor)&&(hostOnly||actor.role==='lecturer'||
    !await db.one('SELECT 1 FROM code_battle_players WHERE battle_id=? AND account_id=?',room.id,actor.id)))
    throw new Problem(404,missing)
  if(room.group_id&&room.lecturer_id)
    await eligibleGroup(db,room.lecturer_id,room.group_id,actor.role==='student'?actor.id:undefined)
  return room
}
async function catalog(db:DB,actor:Actor){
  const published=await db.all<{id:string;title:string;difficulty:BattleProblem['difficulty'];public_spec:string;private_spec:string}>(
    "SELECT id,title,difficulty,public_spec,private_spec FROM coding_problems WHERE status='published' ORDER BY title,id LIMIT 60")
  const items:{problem:BattleProblem;hidden:Case[]}[]=[]
  for(const row of published){
    const data=JSON.parse(row.public_spec)
    const hidden:Case[]=JSON.parse(row.private_spec).tests
    const problem:BattleProblem={id:row.id,title:row.title,difficulty:row.difficulty,description:
      [data.description,data.inputFormat,data.outputFormat,data.constraints].join('\n'),examples:data.examples,hiddenCount:hidden.length}
    items.push({problem,hidden})
    // Public-only practice is an explicit choice, never a silent downgrade of a hidden-test match.
    if(['weather-swing','battery-check'].includes(row.id)&&hidden.length){
      items.push({problem:{...problem,id:'examples-'+row.id,title:row.title+' · public examples',hiddenCount:0},hidden:[]})
    }
  }
  if(actor.role==='lecturer'){
    const own=await db.all<Omit<BattleProblem,'examples'|'hiddenCount'>&{examples:string;private_tests:string}>(
      'SELECT id,title,difficulty,description,examples,private_tests FROM code_battle_problems WHERE lecturer_id=? ORDER BY created DESC,id LIMIT 100',actor.id)
    for(const {examples,private_tests,...item} of own){
      const hidden:Case[]=JSON.parse(private_tests)
      items.push({problem:{...item,examples:JSON.parse(examples),hiddenCount:hidden.length},hidden})
    }
  }
  return items
}
function publicPractice(problem:BattleProblem){
  return !problem.hiddenCount&&problem.examples.length<=2&&problem.examples.every(c=>isPracticeInput(c.input)&&isPracticeOutput(c.output))
}
async function lobby(db:DB,actor:Actor,judge?:BattleJudge):Promise<BattleLobby>{
  const staff=actor.role==='lecturer'
  const groups=staff?await db.all<{id:string;name:string}>(`SELECT g.id,g.name FROM groups g JOIN courses c ON c.id=g.course_id
    WHERE c.owner=? AND c.archived=0 AND g.archived=0 ORDER BY g.name,g.id`,actor.id):[]
  const rooms=await db.all<Room>(`SELECT b.id,b.host_account,b.lecturer_id,b.title,b.pin,b.created,b.starts,b.ends,b.cancelled,${pendingSql}
    FROM code_battles b WHERE b.profile<>'output-v1' AND ${staff?'b.lecturer_id=?':
      'EXISTS(SELECT 1 FROM code_battle_players p WHERE p.battle_id=b.id AND p.account_id=?)'}
    ORDER BY b.created DESC,b.id LIMIT 40`,actor.id)
  const now=Date.now()
  const current=await profile(db,judge)
  const problems=(await catalog(db,actor)).map(row=>row.problem)
  return {groups,profile:current,problems:!staff&&current?.provider==='wandbox'?problems.filter(publicPractice):problems,
    history:rooms.map(room=>compact(room,actor,now))}
}
export async function pinNumber(db:DB,now:number){
  for(let n=0;n<20;n++){
    const pin=String(randomInt(100000,1000000))
    if(!await db.one(`SELECT 1 FROM code_battles WHERE pin=? AND created>=?
       UNION ALL SELECT 1 FROM games WHERE pin=? AND phase NOT IN ('COMPLETED','CANCELLED')
       UNION ALL SELECT 1 FROM practice_rooms WHERE pin=? AND phase IN ('lobby','question','reveal') LIMIT 1`,
    pin,now-24*60*60_000,pin,pin))return pin
  }
  throw new Problem(503,'No PIN is available. Try again later.')
}
async function addPlayer(db:DB,battle:string,account:string,now:number){
  await db.run('INSERT INTO code_battle_players (battle_id,account_id,player_id,joined) VALUES (?,?,?,?)',battle,account,id(),now)
}
async function createRoom(db:DB,actor:Actor,input:z.infer<typeof create>,judge?:BattleJudge){
  if(actor.role==='lecturer'){
    if(!input.groupId)throw new Problem(400,'Select a student group.')
    await eligibleGroup(db,actor.id,input.groupId)
  }else if(input.groupId)throw new Problem(403,'Only lecturers can host a group battle.')
  const current=await profile(db,judge)
  if(!current)throw new Problem(503,disabled)
  if(!input.languages.every(lang=>current.compilers[lang]))throw new Problem(409,'A selected compiler is unavailable.')
  const {problem,hidden}=required((await catalog(db,actor)).find(row=>row.problem.id===input.problemId))
  if(hidden.length&&!current.hidden)throw new Problem(409,'This provider cannot process hidden tests.')
  if(current.provider==='wandbox'&&!publicPractice(problem))throw new Problem(409,'This problem is incompatible with Wandbox practice.')
  const now=Date.now()
  const own=actor.role==='lecturer'?'lecturer_id':'host_account'
  const recent=await db.one<{n:number}>(`SELECT count(*) AS n FROM code_battles WHERE ${own}=? AND created>=?`,actor.id,now-3_600_000)
  if((recent?.n??0)>=12)throw new Problem(429,'Too many battles. Try again later.')
  const key=id()
  const pin=await pinNumber(db,now)
  const student=actor.role==='student'
  await db.run(`INSERT INTO code_battles (id,host_account,lecturer_id,group_id,pin,title,problem,private_tests,profile,languages,minutes,created)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,key,student?actor.id:null,student?null:actor.id,input.groupId??null,pin,problem.title,
    JSON.stringify(problem),JSON.stringify(hidden),JSON.stringify(current),JSON.stringify(input.languages),input.minutes,now)
  if(student)await addPlayer(db,key,actor.id,now)
  return {id:key}
}
async function join(db:DB,actor:Actor,pin:string,judge?:BattleJudge){
  const room=required(await db.one<Room>(`SELECT b.*,${pendingSql} FROM code_battles b WHERE b.profile<>'output-v1' AND b.pin=?
    AND b.created>=? ORDER BY b.created DESC LIMIT 1`,pin,Date.now()-lobbyLife),missing)
  if(phase(room,Date.now())!=='lobby')throw new Problem(409,'This battle is no longer accepting players.')
  if(room.group_id&&room.lecturer_id)await eligibleGroup(db,room.lecturer_id,room.group_id,actor.id)
  if(!compatible(room,await profile(db,judge)))throw new Problem(503,disabled)
  const existing=await db.one('SELECT 1 FROM code_battle_players WHERE battle_id=? AND account_id=?',room.id,actor.id)
  if(!existing){
    const count=await db.one<{n:number}>('SELECT count(*) AS n FROM code_battle_players WHERE battle_id=?',room.id)
    if((count?.n??0)>=JSON.parse(room.profile).maxPlayers)throw new Problem(409,'The battle is full.')
    await addPlayer(db,room.id,actor.id,Date.now())
  }
  return {id:room.id}
}

async function view(db:DB,actor:Actor,key:string,judge?:BattleJudge):Promise<BattleView>{
  const room=await access(db,actor,key)
  const now=Date.now()
  const summary=compact(room,actor,now)
  const staff=actor.role==='lecturer'
  const people=await db.all<Player>(`SELECT p.account_id,p.player_id,s.display_name AS name,p.ready,
    (SELECT min(a.created) FROM code_battle_attempts a WHERE a.battle_id=p.battle_id AND a.account_id=p.account_id
      AND a.mode='submit' AND a.status='Accepted') AS solved_at
    FROM code_battle_players p JOIN students s ON s.id=p.account_id WHERE p.battle_id=? ORDER BY p.joined,p.player_id`,key)
  people.sort((a,b)=>(a.solved_at??Infinity)-(b.solved_at??Infinity))
  const players:BattleEntry[]=people.map(row=>{
    const solved=summary.phase!=='cancelled'&&row.solved_at!==null
    const rank=solved?1+people.findIndex(p=>p.solved_at===row.solved_at):null
    return {name:row.name,me:!staff&&actor.id===row.account_id,playerId:row.player_id,
      ready:!!row.ready,solved,rank,elapsed:solved?row.solved_at!-room.starts!:null,
      winner:summary.phase==='finished'&&rank===1}
  })
  // Only explicitly submitted source may be reviewed by the host lecturer.
  // Participants never receive each other's source or execution diagnostics.
  const rows=await db.all<Attempt>(`SELECT id,account_id,language,mode,status,created,source,output FROM code_battle_attempts
    WHERE battle_id=? AND ${staff?"mode='submit'":'account_id=?'} ORDER BY created DESC,id LIMIT 50`,key,...(staff?[]:[actor.id]))
  const submissions=rows.map(({account_id,source,output,...item})=>({
    ...item,name:people.find(p=>p.account_id===account_id)?.name??'',
    ...(source?{source}:{}),...(!staff&&item.mode==='run'&&output?JSON.parse(output):{}),
  }))
  return {...summary,now,starts:room.starts,ends:room.ends,minutes:room.minutes,profile:JSON.parse(room.profile),groupId:staff?room.group_id:null,
    available:compatible(room,await profile(db,judge)),languages:JSON.parse(room.languages),
    problem:staff||room.starts!==null&&now>=room.starts?JSON.parse(room.problem):null,players,submissions,rematchId:room.rematch_id}
}

async function start(db:DB,actor:Actor,key:string,judge?:BattleJudge){
  const room=await access(db,actor,key,true)
  if(phase(room,Date.now())!=='lobby')throw new Problem(409,'This battle has already closed or started.')
  if(!compatible(room,await profile(db,judge)))throw new Problem(503,disabled)
  const players=await db.all<{account_id:string;ready:number}>('SELECT account_id,ready FROM code_battle_players WHERE battle_id=?',key)
  if(players.length<2||players.some(p=>!p.ready))throw new Problem(409,'At least two players must join and everyone must be ready.')
  if(room.group_id&&room.lecturer_id)for(const player of players)await eligibleGroup(db,room.lecturer_id,room.group_id,player.account_id)
  const starts=Date.now()+5000
  await db.run('UPDATE code_battles SET starts=?,ends=? WHERE id=?',starts,starts+room.minutes*60_000,key)
  return {id:key}
}

async function submit(db:DB,actor:Actor,key:string,data:z.infer<typeof submission>,received:number,judge?:BattleJudge){
  if(!judge)throw new Problem(503,disabled)
  const {language,source,mode}=data
  const digest=hash(JSON.stringify(data))
  const work=await db.transaction(async()=>{
    const room=await access(db,actor,key)
    const duplicate=await db.one<{id:string;digest:string}>(`SELECT id,digest FROM code_battle_attempts
      WHERE battle_id=? AND account_id=? AND submission=?`,key,actor.id,data.submission)
    if(duplicate){
      if(duplicate.digest!==digest)throw new Problem(409,'This submission ID was already used.')
      return {id:duplicate.id}
    }
    if(phase(room,received)!=='running')throw new Problem(409,'The battle is not accepting code.')
    if(!compatible(room,await profile(db,judge)))throw new Problem(503,disabled)
    if(!JSON.parse(room.languages).includes(language))throw new Problem(400,'Select an available language.')
    const pin:BattleProfile=JSON.parse(room.profile)
    const problem:BattleProblem=JSON.parse(room.problem)
    const hidden:Case[]=mode==='run'?[]:JSON.parse(room.private_tests)
    if(hidden.length&&(!pin.hidden||pin.provider.toLowerCase()==='wandbox'))throw new Problem(409,disabled)
    const cases=mode==='run'?[{input:data.input??''}]:[...problem.examples,...hidden]
    if(pin.provider==='wandbox'){
      if(!data.external)throw new Problem(400,'Consent is required for external code execution.')
      if(!publicPractice(problem))throw new Problem(409,disabled)
      for(const test of cases)assertWandboxProgram(language,source,test.input)
    }
    const counts=await db.one<{recent:number;pending:number;solved:number}>(`SELECT
      (SELECT count(*) FROM code_battle_attempts WHERE account_id=? AND created>=?) AS recent,
      (SELECT count(*) FROM code_battle_attempts WHERE account_id=? AND status='Running' AND created>=?) AS pending,
      (SELECT count(*) FROM code_battle_attempts WHERE account_id=? AND battle_id=? AND mode='submit' AND status='Accepted') AS solved`,
    actor.id,received-60_000,actor.id,received-judgeDeadline,actor.id,key)
    if(counts?.solved)throw new Problem(409,'You have already solved this problem.')
    if(counts?.pending||(counts?.recent??0)>=8)throw new Problem(429,'Wait before submitting again.')
    const attempt=id()
    await db.run(`INSERT INTO code_battle_attempts (id,battle_id,account_id,submission,digest,mode,language,created,source,status)
      VALUES (?,?,?,?,?,?,?,?,?,'Running')`,attempt,key,actor.id,data.submission,digest,mode,language,received,mode==='submit'?source:null)
    return {id:attempt,request:{learner:actor.id,language,source,mode,pin,cases,hiddenCount:hidden.length}}
  })
  if(!work.request)return {id:work.id}
  // Never hold the game transaction while waiting for an external provider. A transport
  // failure has no automatic replay. A failed judged submission voids the round for all.
  let status:typeof judgeResults[number]|'Rate limited'='Internal Judge Error'
  let output:string|null=null
  try{
    const result=await judge.execute(db,work.request)
    if(judgeResults.includes(result.status)&&Date.now()-received<judgeDeadline){
      status=result.status
      if(mode==='run'&&status!=='Internal Judge Error')output=JSON.stringify({
        stdout:result.stdout?.slice(0,8192),stderr:result.stderr?.slice(0,8192),exit:result.exit,
      })
    }
  }catch(error){
    if(error instanceof LearnerExecutionLimit)status='Rate limited'
    // Transport details and all private test diagnostics stay server-side.
  }
  await db.transaction(async()=>{
    await db.run(`UPDATE code_battle_attempts SET status=?,output=? WHERE id=? AND status='Running'`,status,output,work.id)
    if(mode!=='submit')return
    if(status==='Internal Judge Error'){
      await db.run('UPDATE code_battles SET cancelled=? WHERE id=? AND cancelled IS NULL',Date.now(),key)
    }else if(status==='Accepted'){
      await db.run(`UPDATE code_battles SET ends=? WHERE id=? AND cancelled IS NULL AND ends>? AND starts<? AND NOT EXISTS(
        SELECT 1 FROM code_battle_players p WHERE p.battle_id=? AND NOT EXISTS(
          SELECT 1 FROM code_battle_attempts a WHERE a.battle_id=p.battle_id AND a.account_id=p.account_id
          AND a.mode='submit' AND a.status='Accepted'))`,Date.now(),key,Date.now(),Date.now(),key)
    }
  })
  return {id:work.id}
}

async function active(db:DB,account?:string){
  const now=Date.now()
  return Boolean(await db.one(`SELECT 1 FROM code_battles b WHERE b.cancelled IS NULL AND
    ((b.starts IS NULL AND b.created>?) OR b.ends>? OR EXISTS(
      SELECT 1 FROM code_battle_attempts a WHERE a.battle_id=b.id AND a.status='Running' AND a.created>?))
    ${account?'AND EXISTS(SELECT 1 FROM code_battle_players p WHERE p.battle_id=b.id AND p.account_id=?)':''} LIMIT 1`,
  now-lobbyLife,now,now-judgeDeadline,...(account?[account]:[])))
}
export const hasActiveBattles=(db:DB)=>active(db)
export const activeBattleFor=(db:DB,accountId:string)=>active(db,accountId)
export async function pruneBattles(db:DB,now=Date.now()){
  await db.run(`UPDATE code_battle_attempts SET source=NULL,output=NULL WHERE id IN
    (SELECT id FROM code_battle_attempts WHERE created<=? AND (source IS NOT NULL OR output IS NOT NULL)
      ORDER BY created LIMIT 250)`,now-codeRetentionDays*86_400_000)
}

type Staff=(cookie?:string)=>Promise<{id:string}|null|undefined>
export function codeBattleRouter(db:DB,lecturer:Staff,judge?:BattleJudge){
  const api=Router()
  const throttle=(max:number)=>rateLimit({
    limit:max,windowMs:60_000,legacyHeaders:false,standardHeaders:'draft-8',
    keyGenerator:(_req,res)=>res.locals.actor.role+':'+res.locals.actor.id,
    message:{error:'Too many battle requests. Please try again shortly.'},
  })
  for(const role of ['student','lecturer'] as const){
    const router=Router()
    api.use('/'+role,router)
    router.use(async(req,res,next)=>{
      res.set('Cache-Control','no-store')
      res.locals.received=Date.now()
      const user=role==='student'?await verifiedLearner(db,req.headers.cookie):await lecturer(req.headers.cookie)
      if(!user)throw new Problem(401,'Sign in as a lecturer.')
      res.locals.actor={role,id:user.id}
      next()
    })
    router.use(throttle(100))
    router.get('/',async(_req,res)=>res.json(await lobby(db,res.locals.actor,judge)))
    router.get('/:id',async(req,res)=>res.json(await view(db,res.locals.actor,parse(identifiers,req.params.id),judge)))
    if(role==='lecturer'){
      router.post('/problems',throttle(6),async(req,res)=>{
        const data=parse(author,req.body)
        const lecturerId=String(res.locals.actor.id)
        const key=id()
        await db.transaction(async()=>{
          const count=await db.one<{n:number}>('SELECT count(*) AS n FROM code_battle_problems WHERE lecturer_id=?',lecturerId)
          if((count?.n??0)>=100)throw new Problem(409,'Your battle problem library is full.')
          await db.run(`INSERT INTO code_battle_problems (id,lecturer_id,title,difficulty,description,examples,private_tests,created)
            VALUES (?,?,?,?,?,?,?,?)`,key,lecturerId,data.title,data.difficulty,data.description,JSON.stringify(data.examples),
          JSON.stringify(data.hidden),Date.now())
        })
        res.status(201).json({id:key})
      })
    }else{
      router.post('/join',throttle(10),async(req,res)=>{
        const {pin}=parse(z.strictObject({pin:z.string().regex(/^\d{6}$/)}),req.body)
        res.json(await db.transaction(()=>join(db,res.locals.actor,pin,judge)))
      })
      router.post('/:id/ready',async(req,res)=>{
        const {ready}=parse(z.strictObject({ready:z.boolean()}),req.body)
        const key=parse(identifiers,req.params.id)
        await db.transaction(async()=>{
          const room=await access(db,res.locals.actor,key)
          if(phase(room,Date.now())!=='lobby')throw new Problem(409,'The lobby is closed.')
          await db.run('UPDATE code_battle_players SET ready=? WHERE battle_id=? AND account_id=?',Number(ready),key,res.locals.actor.id)
        })
        res.json({id:key})
      })
      router.post('/:id/submit',throttle(12),async(req,res)=>{
        res.json(await submit(db,res.locals.actor,parse(identifiers,req.params.id),parse(submission,req.body),res.locals.received,judge))
      })
    }
    router.post('/create',throttle(6),async(req,res)=>{
      const data=parse(create,req.body)
      res.status(201).json(await db.transaction(()=>createRoom(db,res.locals.actor,data,judge)))
    })
    router.post('/:id/start',async(req,res)=>{
      res.json(await db.transaction(()=>start(db,res.locals.actor,parse(identifiers,req.params.id),judge)))
    })
    router.post('/:id/cancel',async(req,res)=>{
      const key=parse(identifiers,req.params.id)
      await db.transaction(async()=>{
        const room=await access(db,res.locals.actor,key,true)
        if(['cancelled','finished'].includes(phase(room,Date.now())))throw new Problem(409,'Battle has ended.')
        await db.run('UPDATE code_battles SET cancelled=? WHERE id=?',Date.now(),key)
      })
      res.json({id:key})
    })
    router.post('/:id/rematch',throttle(6),async(req,res)=>{
      const actor:Actor=res.locals.actor
      res.json(await db.transaction(async()=>{
        const room=await access(db,actor,parse(identifiers,req.params.id),true)
        if(room.rematch_id)return {id:room.rematch_id}
        if(!['finished','cancelled'].includes(phase(room,Date.now())))throw new Problem(409,'Finish the current battle first.')
        const replay=await createRoom(db,actor,{problemId:JSON.parse(room.problem).id,groupId:room.group_id??undefined,
          languages:JSON.parse(room.languages),minutes:room.minutes},judge)
        await db.run('UPDATE code_battles SET rematch_id=? WHERE id=?',replay.id,room.id)
        return replay
      }))
    })
  }
  return api
}
