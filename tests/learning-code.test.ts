import {afterEach,expect,it,vi} from 'vitest'
import {openDatabase} from '../server/db'
import {judgeConfigured,processJudgeJob} from '../server/learning-code'

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})

it('does not dispatch code without a verified isolated judge',async()=>{
  vi.stubEnv('BYTERIVAL_JUDGE_VERIFIED','0')
  const db=await openDatabase(':memory:')
  const fetch=vi.fn()
  vi.stubGlobal('fetch',fetch)
  try {
    expect(judgeConfigured()).toBe(false)
    expect(await processJudgeJob(db)).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  } finally {await db.close()}
})
it('accepts only a configured HTTPS judge and keeps hidden test diagnostics out of submissions',async()=>{
  vi.stubEnv('BYTERIVAL_JUDGE_VERIFIED','1')
  vi.stubEnv('BYTERIVAL_JUDGE_KEY','fixture-key-for-this-isolated-unit-test')
  vi.stubEnv('BYTERIVAL_JUDGE_ORIGIN','http://isolated-judge.fixture.invalid')
  expect(judgeConfigured()).toBe(false)
  vi.stubEnv('BYTERIVAL_JUDGE_ORIGIN','https://isolated-judge.fixture.invalid')
  vi.stubEnv('BYTERIVAL_PREVIEW_MODULES','1')
  const db=await openDatabase(':memory:')
  const fetch=vi.fn(async (_url:string,options:RequestInit)=>{
    expect(JSON.parse(String(options.body))).toMatchObject({network:false,processLimit:16,outputBytes:8192})
    return Response.json({state:'finished',status:'Wrong Answer',timeMs:14,diagnostic:'synthetic hidden diagnostic'})
  })
  vi.stubGlobal('fetch',fetch)
  try {
    await db.run("INSERT INTO lecturers(id,email,name,password) VALUES ('l','staff@fixture.invalid','Staff','fictional')")
    await db.run("INSERT INTO students VALUES ('s','l','A','Student','A Student',0,'fake',0,0)")
    await db.run("INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES ('s','student@fixture.invalid','fake',0,1)")
    const now=Date.now()
    await db.run(`INSERT INTO coding_submissions
      (id,problem_id,learner_id,language,mode,source,custom_input,status,created,updated)
      VALUES ('job','weather-swing','s','Python','submit','print(0)','','Queued',?,?)`,now,now)
    expect(await processJudgeJob(db)).toBe(true)
    expect(fetch).toHaveBeenCalledOnce()
    expect(await db.one("SELECT status,time_ms,diagnostic FROM coding_submissions WHERE id='job'")).toEqual({
      status:'Wrong Answer',time_ms:14,diagnostic:null,
    })
  } finally {await db.close()}
})
