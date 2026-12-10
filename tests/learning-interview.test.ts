import { expect,it,vi } from 'vitest'
import { openDatabase } from '../server/db'
import { answerInterview, interviewDetail, startInterview } from '../server/learning-interview'
it('completes an exclusive mock interview with educational feedback and publishes no grades',async()=>{
  vi.stubEnv('BYTERIVAL_AI_PROVIDER','mock')
  const db=await openDatabase(':memory:')
  try{
    await db.run("INSERT INTO lecturers(id,email,name,password) VALUES ('l','staff@fixture.invalid','Staff','fictional')")
    await db.run("INSERT INTO students VALUES ('s','l','A','Student','A Student',0,'fake',0,0)")
    await db.run("INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES ('s','student@fixture.invalid','fake',0,1)")
    let session=await startInterview(db,'s',{career:'Software Engineering',level:'Junior',kind:'Combined',language:'en',length:3,consent:true})
    await expect(interviewDetail(db,'other',session.id)).rejects.toMatchObject({status:404})
    const attempts=await Promise.allSettled([
      answerInterview(db,'s',session.id,0,'I would test an invariant.'),answerInterview(db,'s',session.id,0,'This revision should be rejected.'),
    ])
    expect(attempts.filter(result=>result.status==='fulfilled')).toHaveLength(1)
    session=await answerInterview(db,'s',session.id,1,'I would verify the edge cases.')
    session=await answerInterview(db,'s',session.id,2,'I would collect representative examples.')
    expect(session.state).toBe('completed')
    expect(session.feedback?.rubric.accuracy.score).toBe(2)
    expect(new Set(session.turns.map(turn=>turn.question)).size).toBe(3)
    expect(await db.one('SELECT count(*) AS n FROM results')).toEqual({n:0})
  }finally{vi.unstubAllEnvs();await db.close()}
})
