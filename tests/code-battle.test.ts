import { LearnerExecutionLimit } from '../server/execution-limit'
import express from 'express'
import { once } from 'node:events'
import type { Server } from 'node:http'
import pg from 'pg'
import { afterEach,beforeEach,expect,it,vi } from 'vitest'
import { hash,id,openDatabase,Problem,token,type DB } from '../server/db'
import { eligibleGroup,activeBattleFor,codeBattleRouter,hasActiveBattles,pruneBattles,type BattleJudge,type BattleProfile } from '../server/code-battle'
import type { BattleLobby,BattleView } from '../shared/code-battle'
import { practiceTemplate } from '../shared/practice-template'

const usePg=process.env.QA_TEST_POSTGRES==='1'
const url=process.env.DATABASE_URL_UNPOOLED
if(usePg&&(!url||new URL(url).hostname!=='127.0.0.1'||new URL(url).pathname!=='/quizarena_loadtest'))
  throw Error('Battle tests require isolated loopback PostgreSQL.')
let db:DB,server:Server,base:string,schema:string
let current:BattleProfile|null
const execute=vi.fn<BattleJudge['execute']>()
const cookies:Record<string,string>={owner:'owner',other:'other',anonymous:''}
const publicProblem='examples-weather-swing'
const settings={problemId:publicProblem,minutes:1,languages:['Python']}
const question={title:'Add values',description:'Add the two values',difficulty:'easy',examples:[{input:'1 2',output:'3'}],
  hidden:[{input:'8 9',output:'17'}]}
const task=(mode='submit')=>({language:'Python',mode,source:practiceTemplate('Python',false,'abs(a-b)'),
  submission:id(),consent:true,external:true,input:'1 2'})
function deferred<T>(){
  let resolve!:(value:T)=>void
  const promise=new Promise<T>(complete=>{resolve=complete})
  return {promise,resolve}
}
let now:number
beforeEach(async()=>{
  now=Date.now()
  vi.spyOn(Date,'now').mockImplementation(()=>now)
  schema='qa_battles_'+id().replaceAll('-','')
  vi.stubEnv('DATABASE_BACKEND',usePg?'postgres':'sqlite')
  vi.stubEnv('PG_SCHEMA',schema)
  db=await openDatabase(usePg?undefined:':memory:')
  current={provider:'wandbox',configuration:'standard',compilers:{Python:'pinned-version'},maxPlayers:2,hidden:false}
  execute.mockReset().mockResolvedValue({status:'Accepted'})
  for(const name of ['owner','other']){
    await db.run("INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,'fictional')",name,name+'@fixture.invalid',name)
    await db.run("INSERT INTO courses(id,owner,title,color,artwork) VALUES (?,?,?,'blue','art')",name,name,name)
    await db.run("INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,'blue')",name,name,name)
  }
  for(const name of ['alpha','beta','visitor','unverified']){
    await db.run("INSERT INTO students VALUES (?,'owner',?,'Test',?,0,?,0,0)",name,name,name,name)
    await db.run('INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,1,?)',
      name,name+'@fixture.invalid','fake',name==='unverified'?null:1)
    const raw=token()
    cookies[name]='qa_student='+raw
    await db.run('INSERT INTO student_sessions VALUES (?,?,?)',hash(raw),name,now+86400000)
    if(name!=='visitor')await db.run("INSERT INTO memberships VALUES ('owner',?,1,0)",name)
  }
  await db.run("INSERT INTO learning_module_flags VALUES ('code',1)")
  const app=express()
  app.use(express.json())
  app.use(codeBattleRouter(db,async c=>c==='owner'||c==='other'?{id:c}:null,{profile:async()=>current,execute}))
  const errors:express.ErrorRequestHandler=(err,_req,res,_next)=>res.status(err instanceof Problem?err.status:500).json({error:err.message})
  app.use(errors)
  server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  const addr=server.address()
  if(!addr||typeof addr==='string')throw Error('Loopback listener unavailable.')
  base='http://127.0.0.1:'+addr.port
})
afterEach(async()=>{
  server?.close()
  await db?.close()
  if(usePg){
    const client=new pg.Client({connectionString:url})
    try{await client.connect();await client.query('DROP SCHEMA IF EXISTS "'+schema+'" CASCADE')}
    finally{await client.end()}
  }
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
async function request<T={id:string}>(user:string,path='',payload?:unknown,status?:number):Promise<T>{
  const role=user==='owner'||user==='other'?'lecturer':'student'
  const result=await fetch(base+'/'+role+path,{method:payload?'POST':'GET',headers:{cookie:cookies[user],'content-type':'application/json'},
    body:JSON.stringify(payload)})
  const data=await result.json()
  if(status)expect(result.status,JSON.stringify(data)).toBe(status)
  else expect(result.ok,JSON.stringify(data)).toBe(true)
  return data as T
}
async function setupBattle(host='alpha',problemId=publicProblem){
  const {id:key}=await request(host,'/create',{...settings,problemId,...(host==='owner'?{groupId:'owner'}:{})})
  const path='/'+key
  const {pin}=await request<BattleView>(host,path)
  for(const name of ['alpha','beta']){
    if(name!==host)await request(name,'/join',{pin})
    await request(name,path+'/ready',{ready:true})
  }
  await request(host,path+'/start',{})
  const countdown=await request<BattleView>('alpha',path)
  expect(countdown.phase).toBe('countdown')
  expect(countdown.problem).toBeNull()
  await request('alpha',path+'/submit',task(),409)
  now+=5001
  expect((await request<BattleView>('alpha',path)).phase).toBe('running')
  return path
}

it('does not cancel a battle when one player has exhausted a personal limit',async()=>{
  const path=await setupBattle()
  execute.mockRejectedValueOnce(new LearnerExecutionLimit())
  await request('beta',path+'/submit',task())
  const view=await request<BattleView>('beta',path)
  expect(view.phase).toBe('running')
  expect(view.submissions[0].status).toBe('Rate limited')
  expect(view.players.some(row=>row.winner)).toBe(false)
})
it('keeps lecturer authoring available when execution is disabled, isolated and scoped to owned groups',async()=>{
  await db.run("UPDATE learning_module_flags SET enabled=0 WHERE module='code'")
  await request('anonymous','',undefined,401)
  await request('unverified','',undefined,403)
  const {id:key}=await request('owner','/problems',question)
  const lobby=await request<BattleLobby>('owner')
  expect(lobby.profile).toBeNull()
  expect(lobby.groups.map(g=>g.id)).toEqual(['owner'])
  expect(lobby.problems.find(p=>p.id===key)).toMatchObject({hiddenCount:1})
  expect(JSON.stringify(lobby)).not.toContain('8 9')
  expect((await request<BattleLobby>('other')).problems.some(p=>p.id===key)).toBe(false)
  await request('owner','/create',{...settings,groupId:'owner'},503)
  await request('owner','/create',{...settings,groupId:'other'},403)
  await db.run("UPDATE learning_module_flags SET enabled=1 WHERE module='code'")
  await request('owner','/create',{...settings,groupId:'owner',problemId:key},409)
  await request('other','/create',{...settings,groupId:'other',problemId:key},404)
  await request('alpha','/create',{...settings,problemId:'weather-swing'},409)
  expect(execute).not.toHaveBeenCalled()
})
it('uses mock judge results for concurrent answers, duplicate protection, receipt-time ranking and rematch',async()=>{
  const path=await setupBattle()
  expect(await hasActiveBattles(db)).toBe(true)
  expect(await activeBattleFor(db,'alpha')).toBe(true)
  await request('visitor',path,undefined,404)
  await request('beta',path+'/cancel',{},404)
  await request('alpha',path+'/submit',{...task(),external:undefined},400)
  await request('alpha',path+'/submit',{...task(),source:'arbitrary text'},400)
  expect(execute).not.toHaveBeenCalled()
  const submitted=task()
  const delayed=deferred<{status:'Accepted'}>()
  const started=deferred<void>()
  execute.mockImplementationOnce(async()=>{started.resolve();return delayed.promise})
  const first=request('alpha',path+'/submit',submitted)
  await started.promise
  now+=100
  const retry=await request('alpha',path+'/submit',submitted)
  await request('alpha',path+'/submit',{...submitted,source:'different'},409)
  await request('beta',path+'/submit',task())
  now+=60_000
  expect((await request<BattleView>('beta',path)).phase).toBe('judging')
  delayed.resolve({status:'Accepted'})
  expect(await first).toEqual(retry)
  expect(execute).toHaveBeenCalledTimes(2)
  expect(execute.mock.calls[0][1]).toMatchObject({hiddenCount:0,pin:{compilers:{Python:'pinned-version'}}})
  const final=await request<BattleView>('beta',path)
  expect(final.phase).toBe('finished')
  expect(final.players.map(row=>[row.name,row.rank,row.winner])).toEqual([['alpha',1,true],['beta',2,false]])
  expect(final.submissions).toHaveLength(1)
  expect(await hasActiveBattles(db)).toBe(false)
  const next=await request('alpha',path+'/rematch',{})
  expect('/'+next.id).not.toBe(path)
  expect(await request('alpha',path+'/rematch',{})).toEqual(next)
  expect(await db.one('SELECT count(*) AS n FROM games')).toEqual({n:0})
  await pruneBattles(db,now+91*86400_000)
  expect(await db.one('SELECT count(*) AS n FROM code_battle_attempts WHERE source IS NOT NULL')).toEqual({n:0})
})
it('monitors only group submissions and never discloses hidden diagnostics or custom runs',async()=>{
  current={...current!,provider:'mock-isolated',hidden:true}
  const {id:key}=await request('owner','/problems',question)
  const path=await setupBattle('owner',key)
  await request('other',path,undefined,404)
  execute.mockResolvedValueOnce({status:'Accepted',stdout:'private run',exit:0})
  await request('beta',path+'/submit',task('run'))
  expect((await request<BattleView>('owner',path)).submissions).toEqual([])
  expect((await request<BattleView>('beta',path)).submissions[0].stdout).toBe('private run')
  execute.mockResolvedValueOnce({status:'Wrong Answer',stderr:'hidden diagnostic',stdout:'8 9'})
  await request('alpha',path+'/submit',task())
  expect(execute.mock.calls[1][1].hiddenCount).toBe(1)
  const staffView=await request<BattleView>('owner',path)
  expect(staffView.submissions[0]).toMatchObject({status:'Wrong Answer',source:task().source})
  for(const event of [staffView,await request<BattleView>('alpha',path),await request<BattleView>('beta',path)]){
    expect(JSON.stringify(event)).not.toContain('hidden diagnostic')
    expect(JSON.stringify(event)).not.toContain('8 9')
  }
  const roster={battle:path.slice(1)}
  await eligibleGroup(db,'owner','owner',roster)
  await db.run("UPDATE memberships SET archived=1 WHERE student_id='beta'")
  await expect(eligibleGroup(db,'owner','owner',roster)).rejects.toMatchObject({status:403})
  await request('beta',path,undefined,403)
  await request('beta',path+'/submit',task(),403)
  await request('alpha',path+'/submit',task())
  now+=61_000
  expect((await request<BattleView>('owner',path)).players[0]).toMatchObject({name:'alpha',winner:true})
})
it('rejects non-members, checks readiness, pins compilers, and voids failed submissions without a winner',async()=>{
  const {id:key}=await request('owner','/create',{...settings,groupId:'owner'})
  const path='/'+key
  const {pin}=await request<BattleView>('owner',path)
  await request('visitor','/join',{pin},403)
  await request('owner',path+'/start',{},409)
  for(const name of ['alpha','beta']){
    await request(name,'/join',{pin})
    await request(name,path+'/ready',{ready:true})
  }
  await request('owner',path+'/start',{})
  now+=6000
  current!.compilers.Python='different'
  await request('alpha',path+'/submit',task(),503)
  expect(execute).not.toHaveBeenCalled()
  current!.compilers.Python='pinned-version'
  execute.mockRejectedValueOnce(Error('isolated upstream failure'))
  await request('beta',path+'/submit',task())
  const result=await request<BattleView>('alpha',path)
  expect(result.phase).toBe('cancelled')
  expect(result.players.some(row=>row.winner)).toBe(false)
  expect(await db.one('SELECT count(*) AS n FROM coding_submissions')).toEqual({n:0})
})
