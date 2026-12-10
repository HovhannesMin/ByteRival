import { expect, it, vi } from 'vitest'
import { openDatabase } from '../server/db'
import { groupLearning, learnerAnalytics, recordMastery, topicRollups } from '../server/learning-analytics'
import { questionSchema } from '../shared/model'

const q = questionSchema.parse({id:'q1',text:'Example',type:'single',seconds:20,points:300,mode:'accuracy',
  shuffle:true,answers:[{id:'a',text:'A',correct:true},{id:'b',text:'B',correct:false}],topic:'C',subtopic:'Pointers'})
it('uses eligible attempts and weighted elapsed time and leaves unlabelled topics unclassified', () => {
  expect(topicRollups([
    {student:'s',question:q,correct:1,elapsed:1000},
    {student:'s',question:q,correct:0,elapsed:3000},
    {student:'s',question:{...q,type:'poll'},correct:0,elapsed:500},
    {student:null,question:q,correct:0,elapsed:100},
    {student:'s',question:{...q,topic:undefined,subtopic:undefined},correct:1,elapsed:1500},
  ])).toEqual([
    {student:'s',topic:'C',subtopic:'Pointers',difficulty:'',attempts:2,correct:1,milliseconds:4000},
    {student:'s',topic:'',subtopic:'',difficulty:'',attempts:1,correct:1,milliseconds:1500},
  ])
})

it('enforces group ownership, omits other learners and saves no raw choices', async () => {
  vi.stubEnv('BYTERIVAL_PREVIEW_MODULES','1')
  const db = await openDatabase(':memory:')
  try {
    await db.run("INSERT INTO lecturers (id,email,name,password) VALUES ('l','a@fixture.invalid','Lecturer','fictional')")
    await db.run("INSERT INTO courses (id,owner,title,color,artwork) VALUES ('c','l','C','#444444','code')")
    await db.run("INSERT INTO groups (id,course_id,name,color) VALUES ('g','c','Group','#444444')")
    await db.run("INSERT INTO students VALUES ('s','l','A','Student','A Student',0,'fake',0,0)")
    const now = Date.now()
    await recordMastery(db, 'classroom', 'room', [{student:'s',question:q,correct:1,elapsed:1000}])
    expect(await db.one("SELECT count(*) AS n FROM learning_mastery WHERE student_id='s'")).toEqual({n:1})
    await expect(groupLearning(db,'wrong','g',{},now)).rejects.toMatchObject({status:404})
    expect(await groupLearning(db,'l','g',{},now)).toMatchObject({participations:0,topics:[]})
    expect(await learnerAnalytics(db,'other',{},now)).toMatchObject({recommendations:[],classroom:{participations:0,topics:[]}})
  } finally { vi.unstubAllEnvs(); await db.close() }
})
