import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { provisionControl } from '../server/control-auth'
import { createCipheriv, randomBytes } from 'node:crypto'
import { digestPassword } from '../server/credentials'
import { learnerOwner, provisionPublicPractice } from '../server/learner-registration'
import { hash, openDatabase, token } from '../server/db'
import type { Question } from '../shared/model'

export const learningPreview = {
  lecturer: 'lecturer@learning-preview.invalid',
  student: 'student@learning-preview.invalid',
  independent: 'independent@learning-preview.invalid',
  password: 'Fictional-ByteRival-Review-42',
  course: 'practice-foundations',
  group: 'learning-class',
} as const

export async function seedLearningPreview() {
  assert(process.env.NODE_ENV !== 'production' && process.env.BYTERIVAL_LEARNING_FIXTURE === '1')
  if (process.env.DATABASE_BACKEND === 'postgres') {
    const pg = new URL(process.env.DATABASE_URL_UNPOOLED ?? '')
    assert(pg.hostname === '127.0.0.1' && pg.pathname === '/quizarena_loadtest' && /^qa_(?:browser|test)_[a-z0-9]+$/.test(process.env.PG_SCHEMA ?? ''))
  } else assert(process.env.DATABASE_BACKEND === 'sqlite' && /byterival-learning-preview\./.test(process.env.DATABASE_PATH ?? ''))
  const db = await openDatabase()
  const digest=await digestPassword(learningPreview.password)
  const now=Date.now()
  const admin=token()
  try{
    await db.transaction(async()=>{
      await db.run('INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)',
        'fixture-lecturer',learningPreview.lecturer,'Preview Lecturer',digest)
      await db.run("INSERT INTO courses (id,owner,title,color,artwork) VALUES (?,'fixture-lecturer','Programming Foundations','#6972ee','code')",learningPreview.course)
      await db.run("INSERT INTO groups (id,course_id,name,color) VALUES (?,?,'Preview Classroom','#6972ee')",learningPreview.group,learningPreview.course)
      for(const [student,email,name] of [['fixture-student',learningPreview.student,'Preview Learner'],['fixture-unverified','unverified@learning-preview.invalid','Unverified Learner']]){
        await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,0,?)',student,'fixture-lecturer','Preview','Learner',name,0,hash(student),now)
        await db.run('INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,?,?)',
          student,email,digest,now,student==='fixture-student'?now:null)
      }
      await db.run("INSERT INTO memberships VALUES (?,'fixture-student',?,0)",learningPreview.group,now)
      await provisionPublicPractice(db)
      await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,0,?)',
        'fixture-independent',learnerOwner,'Independent','Preview','Independent Preview',0,hash('fixture-independent'),now)
      await db.run('INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,?,?)',
        'fixture-independent',learningPreview.independent,digest,now,now)
      if(process.env.BR_UNIVERSE==='1')for(let n=1;n<=60;n++){
        const key='fixture-coder-'+n
        await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,0,?)',key,'fixture-lecturer','Coder',String(n),'Coder '+n,0,hash(key),now)
        await db.run('INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,?,?)',key,'coder'+n+'@learning-preview.invalid',digest,now,now)
        await db.run('INSERT INTO memberships VALUES (?,?,?,0)',learningPreview.group,key,now)
      }
      const questions: Question[] = [
        { id:'fixture-q-a',text:'Which operation reads an integer in C?',type:'single',seconds:20,points:500,mode:'accuracy',shuffle:true,
          code:'',explanation:'scanf reads formatted input.',answers:[{id:'a',text:'scanf',correct:true},{id:'b',text:'printf',correct:false}],
          topic:'C Programming',subtopic:'Input and Output',difficulty:'easy' },
        { id:'fixture-q-b',text:'Which operator obtains the address of a variable?',type:'single',seconds:20,points:500,mode:'accuracy',shuffle:true,
          code:'',explanation:'The address-of operator is &.',answers:[{id:'a',text:'&',correct:true},{id:'b',text:'+',correct:false}],
          topic:'C Programming',subtopic:'Pointers',difficulty:'medium' },
      ]
      const content=JSON.stringify(questions)
      await db.run("INSERT INTO quizzes(id,owner,course_id,title,description,questions,status,updated) VALUES ('fixture-quiz','fixture-lecturer',?,'C Programming Basics','Fictional preview quiz',?,'published',?)",
        learningPreview.course,content,now)
      await db.run("INSERT INTO quiz_versions VALUES ('fixture-version','fixture-quiz','C Programming Basics',?,?)",content,now)
      await db.run("INSERT INTO assignments VALUES ('fixture-activity',?,'fixture-quiz','Programming quiz',?)",learningPreview.group,now)
      const earlier=now-2*86_400_000
      await db.run(`INSERT INTO games(id,assignment_id,version_id,pin,phase,ranked,created,updated,completed,retain_answers)
        VALUES ('fixture-class','fixture-activity','fixture-version','426108','COMPLETED',1,?,?,?,0)`,earlier,earlier,earlier)
      await db.run(`INSERT INTO participants(id,game_id,student_id,display_name,avatar,token_hash,joined)
        VALUES ('fixture-seat','fixture-class','fixture-student','Preview Learner',0,'synthetic-class-seat',?)`,earlier)
      await db.run("INSERT INTO results(game_id,participant_id,score,correct,correct_time,answered,questions,rank) VALUES ('fixture-class','fixture-seat',500,1,1800,2,2,1)")
      await db.run(`INSERT INTO practice_rooms(id,group_id,version_id,host_id,kind,mode,question_ids,phase,round_index,created,expires,completed,retain_answers)
        VALUES ('fixture-practice',?,'fixture-version','fixture-student','solo','classic',?,'completed',1,?,?,?,0)`,
        learningPreview.group,JSON.stringify(questions.map(q=>q.id)),now-86_400_000,now-86_400_000,now-86_400_000)
      await db.run("INSERT INTO practice_players VALUES ('fixture-practice','fixture-student','Preview Learner',0,?)",now-86_400_000)
      await db.run("INSERT INTO practice_results VALUES ('fixture-practice','fixture-student',1,500,1,2,1)")
      await db.run(`INSERT INTO learning_mastery VALUES
        ('classroom','fixture-class','fixture-student','C Programming','Input and Output','easy',1,1,1800),
        ('classroom','fixture-class','fixture-student','C Programming','Pointers','medium',1,0,2500),
        ('practice','fixture-practice','fixture-student','C Programming','Input and Output','easy',1,1,1900),
        ('practice','fixture-practice','fixture-student','C Programming','Pointers','medium',1,0,4000)`)
      await db.run("INSERT INTO learning_question_totals VALUES ('fixture-class',0,1,1),('fixture-class',1,1,0)")
      await db.run("INSERT INTO learning_practice_mistakes VALUES ('fixture-practice','fixture-student','fixture-q-b')")
      await db.run("INSERT INTO coding_assignments VALUES ('fixture-code-assignment',?,'weather-swing',?,?)",learningPreview.group,now+86_400_000,now-1000)
      if (process.env.QA_LEARNING_CONTROL==='1') {
        await db.run("INSERT INTO lecturers(id,email,name,password) VALUES ('fixture-other-lecturer','other@learning-preview.invalid','Other Preview Lecturer',?)",digest)
        await db.run(`INSERT INTO coding_submissions(id,problem_id,learner_id,language,mode,source,custom_input,status,created,updated,assignment_id) VALUES
          ('fictional-shared-code','weather-swing','fixture-student','Python','submit','print(8)','','Accepted',?,?,'fixture-code-assignment'),
          ('fictional-private-code','weather-swing','fixture-student','Python','submit','print(99)','','Wrong Answer',?,?,NULL)`,now,now,now,now)
        const key=Buffer.from(process.env.BYTERIVAL_CONTROL_KEY ?? '','hex')
        assert.equal(key.length,32)
        const iv=randomBytes(12)
        const cipher=createCipheriv('aes-256-gcm',key,iv)
        const seed=Buffer.concat([cipher.update(randomBytes(20)),cipher.final()])
        await db.run('INSERT INTO control_owner VALUES (1,?,?,?,?,-1)','admin@learning-preview.invalid',digest,
          Buffer.concat([iv,cipher.getAuthTag(),seed]).toString('base64url'),now)
        await db.run('INSERT INTO control_sessions VALUES (?,1,?,?,?)',hash(admin),now+3600_000,now,now)
      }
    })
    const handoff = process.env.BYTERIVAL_LEARNING_ADMIN_HANDOFF
    if (handoff) {
      assert(process.env.DATABASE_BACKEND==='sqlite' && isAbsolute(handoff)
        && resolve(handoff)===resolve(dirname(process.env.DATABASE_PATH!),'admin-setup.private.txt'))
      const operatorCode=randomBytes(16).toString('hex')
      const setup=await provisionControl(db,'admin@learning-preview.invalid',operatorCode)
      const port=process.env.WEB_PORT ?? ''
      assert(/^\d{4,5}$/.test(port))
      const url='http://localhost:'+port+'/admin/setup#token='+setup.raw
      writeFileSync(handoff,url+'\n'+operatorCode+'\n',{mode:0o600,flag:'wx'})
    }
    return admin
  } finally{await db.close()}
}

if (process.argv[1]?.endsWith('learning-preview-fixture.ts')) await seedLearningPreview()
