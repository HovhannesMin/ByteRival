import { afterEach,expect,it,vi } from 'vitest'
import express from 'express'
import { once } from 'node:events'
import { openDatabase, hash, Problem, token } from '../server/db'
import { checkExecution, checkSwitch, equalOutput, executionStatus } from '../server/execution'
import { studentCodeRouter } from '../server/learning-code'
import { assertWandboxProgram } from '../server/safe-program'
import { wandbox, wandboxDefaults } from '../server/wandbox'
import { practiceTemplate } from '../shared/practice-template'
import { judgeLanguages } from '../shared/learning-code'

afterEach(()=>{vi.restoreAllMocks()})
it('admits only the public template, bounded expressions and public integer input',()=>{
  for(const lang of judgeLanguages){
    for(const expr of ['abs(a-b)','a*b','a >= b',lang==='Python'?'a if a > b else b':'a > b ? a : b'])
      expect(()=>assertWandboxProgram(lang,practiceTemplate(lang,false,expr),'100000 -2')).not.toThrow()
    for(const expr of ['f(a)','a ** b','a*b*b','a++','str(a)','a;','a\nb','a = b','0x10','a / b','a << b'])
      expect(()=>assertWandboxProgram(lang,practiceTemplate(lang,false,expr),'5 4')).toThrow()
    for(const raw of ['1','1 2 3','-100001 0','abc 2','1\n2','1 00'])
      expect(()=>assertWandboxProgram(lang,practiceTemplate(lang),raw)).toThrow()
    expect(()=>assertWandboxProgram(lang,' '+practiceTemplate(lang),'3 4')).toThrow()
  }
  expect(equalOutput('8  \r\n','8')).toBe(true)
  expect(equalOutput(' 8','8')).toBe(false)
})

it('requires verified opt-in, dispatches only public inputs once and keeps practice outside academic progress',async()=>{
  const db=await openDatabase(':memory:')
  const app=express()
  app.use(express.json())
  app.use(studentCodeRouter(db))
  const errors:express.ErrorRequestHandler=(err,_req,res,_next)=>res.status(err instanceof Problem?err.status:500).json({})
  app.use(errors)
  const server=app.listen(0,'127.0.0.1')
  try{
    await once(server,'listening')
    const addr=server.address()
    if(!addr||typeof addr==='string')throw Error('Loopback listener unavailable.')
    const base='http://127.0.0.1:'+addr.port
    const raw=token()
    const headers={'content-type':'application/json',cookie:'qa_student='+raw}
    const request=(payload:unknown)=>fetch(base+'/practice',{method:'POST',headers,body:JSON.stringify(payload)})
    const settings={...wandboxDefaults,enabled:true,battles:true}
    await db.run("INSERT INTO lecturers(id,email,name,password) VALUES ('l','staff@fixture.invalid','Staff','fictional')")
    await db.run("INSERT INTO students VALUES ('s','l','A','Student','A Student',0,'fake',0,0)")
    await db.run("INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES ('s','student@fixture.invalid','fake',0,1)")
    await db.run('INSERT INTO student_sessions VALUES (?,?,?)',hash(raw),'s',Date.now()+60000)
    await db.run("INSERT INTO learning_module_flags VALUES ('code',1)")
    await expect(checkSwitch(db,settings,true)).rejects.toThrow(/Test a compiler/)
    const compiler={language:'Python' as const,id:'cpython-3.11.9',version:'3.11.9'}
    const response={compiler,status:'Accepted' as const,signal:null,stderr:'',exitCode:0}
    vi.spyOn(wandbox,'probe').mockResolvedValue({...response,stdout:'42'})
    await checkExecution(db,'Python')
    await checkSwitch(db,settings,true)
    await db.run("INSERT INTO learning_settings VALUES ('execution',?)",JSON.stringify(settings))
    expect((await executionStatus(db)).available).toBe(true)
    const run=vi.spyOn(wandbox,'run').mockImplementation(async({input})=>({...response,stdout:input==='5 -3\n'?'8\n':'0\n'}))
    const job={external:true,mode:'submit',language:'Python',source:practiceTemplate('Python',false,'abs(a-b)'),problem:'weather-swing',submission:'first'}
    expect((await request({...job,external:false})).status).toBe(400)
    expect((await request({...job,assignment:'grade'})).status).toBe(400)
    expect((await request({...job,source:'print(123)'})).status).toBe(400)
    expect(run).not.toHaveBeenCalled()
    expect((await request(job)).status).toBe(200)
    expect((await request(job)).status).toBe(200)
    expect((await request({...job,source:practiceTemplate('Python')})).status).toBe(409)
    expect(run.mock.calls.map(([x])=>x.input)).toEqual(['5 -3\n','0 0\n'])
    expect((await request({...job,submission:'second',mode:'run',input:'4 4'})).status).toBe(200)
    const history=await (await fetch(base+'/submissions',{headers})).json()
    expect(history.progress).toEqual({attempted:0,solved:0})
    expect(history.records).toHaveLength(2)
    expect(history.records).toContainEqual(expect.objectContaining({mode:'submit',practice:1,status:'Accepted',diagnostic:null}))
    expect(history.records).toContainEqual(expect.objectContaining({mode:'run',diagnostic:'stdout\n0\n\nexit 0'}))
  }finally{server.close();await db.close()}
})
