import { z } from 'zod'
import { Problem, type DB } from './db'
import { learningEnabled } from './learning-modules'
import type { Question } from '../shared/model'

const day = 86_400_000
const dayLimit = 366
const targetLimit = 200
const sources = ['classroom', 'practice'] as const
type Source = typeof sources[number]
export const learningDates = z.object({
  from: z.coerce.number().int().nonnegative().optional(),
  to: z.coerce.number().int().nonnegative().optional(),
})
type Range = z.infer<typeof learningDates>
type Totals = { attempts: number; correct: number; milliseconds: number }
type Topic = Totals & { topic: string; subtopic: string; difficulty: string }
type Rollup = Topic & { student: string }
type Mark = { student?: string | null; question?: Question; index?: number; correct: number; elapsed: number }

export function topicRollups(marks: Mark[]) {
  const totals = new Map<string, Rollup>()
  for (const { student, question, correct, elapsed } of marks) {
    if (!student || !question || question.type === 'poll') continue
    const topic = question.topic?.trim() ?? ''
    const subtopic = question.subtopic?.trim() ?? ''
    const difficulty = question.difficulty ?? ''
    const key = JSON.stringify([student, topic, subtopic, difficulty])
    const row = totals.get(key) ?? { student, topic, subtopic, difficulty, attempts: 0, correct: 0, milliseconds: 0 }
    row.attempts++
    row.correct += Number(Boolean(correct))
    row.milliseconds += Math.max(0, Math.round(elapsed))
    totals.set(key, row)
  }
  return [...totals.values()]
}

export async function recordMastery(db: DB, source: Source, room: string, marks: Mark[]) {
  if (!marks.length) return
  // The analytics savepoint must not roll back authoritative grades.
  try {
    if (!await learningEnabled(db, 'analytics')) return
    await db.transaction(async () => {
      const rows = topicRollups(marks)
      for (let start = 0; start < rows.length; start += 100) {
        const batch = rows.slice(start, start + 100)
        await db.run(`INSERT INTO learning_mastery
          (source,room_id,student_id,topic,subtopic,difficulty,attempts,correct,response_ms)
          VALUES ${batch.map(() => '(?,?,?,?,?,?,?,?,?)').join(',')} ON CONFLICT DO NOTHING`,
        ...batch.flatMap(row => [source, room, row.student, row.topic, row.subtopic, row.difficulty,
          row.attempts, row.correct, row.milliseconds]))
      }
      if (source === 'classroom') {
        const totals = new Map<number,{ attempts:number;correct:number }>()
        for(const mark of marks) {
          if(!mark.student||!mark.question||mark.question.type==='poll'||mark.index===undefined)continue
          const value=totals.get(mark.index)??{attempts:0,correct:0}
          value.attempts++
          value.correct+=Number(Boolean(mark.correct))
          totals.set(mark.index,value)
        }
        const items=[...totals]
        for(let start=0;start<items.length;start+=100){
          const batch=items.slice(start,start+100)
          await db.run('INSERT INTO learning_question_totals VALUES '+batch.map(()=>'(?,?,?,?)').join(',')+' ON CONFLICT DO NOTHING',
            ...batch.flatMap(([index,value])=>[room,index,value.attempts,value.correct]))
        }
      } else {
        const mistakes=marks.flatMap(mark=>mark.student&&mark.question&&mark.question.type!=='poll'&&!mark.correct
          ? [[room,mark.student,mark.question.id]] : [])
        for(let start=0;start<mistakes.length;start+=100){
          const batch=mistakes.slice(start,start+100)
          await db.run('INSERT INTO learning_practice_mistakes VALUES '+batch.map(()=>'(?,?,?)').join(',')+' ON CONFLICT DO NOTHING',...batch.flat())
        }
      }
    })
  } catch {
    console.warn(JSON.stringify({event:'learning_analytics_write_skipped'}))
  }
}

function window(input: Range, now: number) {
  const to = input.to ?? now + 1
  const from = input.from ?? Math.max(0, to - day * 90)
  if (from >= to || to - from > day * dayLimit) throw new Problem(400, 'Choose a date range of up to 366 days.')
  return [from, to] as const
}

const classroom = `FROM results r JOIN games x ON x.id=r.game_id
  JOIN participants p ON p.game_id=r.game_id AND p.id=r.participant_id
  JOIN quiz_versions v ON v.id=x.version_id JOIN assignments a ON a.id=x.assignment_id`
const official = `x.ranked=1 AND x.invalidated=0 AND p.removed=0
  AND NOT EXISTS(SELECT 1 FROM student_live_rooms l WHERE l.game_id=x.id)`
const hasStudent = 'coalesce(p.student_id,p.linked_student_id) IS NOT NULL'
const identity = (column: string) => '(' + column + '=? OR EXISTS(SELECT 1 FROM student_account_links l WHERE l.student_id=' + column + ' AND l.account_id=?))'
type Result = { id: string; title: string; date: number; score: number; correct: number; questions: number; answered: number | null }
const counts = 'count(*) AS participations, coalesce(sum(r.correct),0) AS correct, coalesce(sum(r.questions),0) AS questions'
const topicColumns = 'm.topic,m.subtopic,m.difficulty,sum(m.attempts) AS attempts,sum(m.correct) AS correct,sum(m.response_ms) AS milliseconds'
const topicGroup = ' GROUP BY m.topic,m.subtopic,m.difficulty ORDER BY sum(m.attempts) DESC,m.topic,m.subtopic,m.difficulty LIMIT 40'
const endedBetween = 'x.completed>=? AND x.completed<?'
const scope = 'a.group_id=? AND ' + official + ' AND ' + hasStudent + ' AND ' + endedBetween
const summary = (totals: { correct: number; questions: number; participations: number } | undefined) =>
  totals ?? { correct: 0, questions: 0, participations: 0 }
function suggest(rows: Topic[]) {
  const topics = new Map<string, Totals>()
  for (const row of rows) if (row.topic) {
    const total = topics.get(row.topic) ?? { attempts: 0, correct: 0, milliseconds: 0 }
    total.attempts += Number(row.attempts)
    total.correct += Number(row.correct)
    topics.set(row.topic, total)
  }
  return [...topics].filter(([, total]) => total.attempts >= 3 && total.correct / total.attempts < .7)
    .sort(([nameA,a],[nameB,b]) => a.correct / a.attempts - b.correct / b.attempts || nameA.localeCompare(nameB))
    .slice(0, 4).map(([topic, total]) => ({ topic, attempts: total.attempts, accuracy: total.correct / total.attempts }))
}
function combineTimes(rows: Topic[]) {
  const ms = rows.reduce((sum,row) => sum + Number(row.milliseconds), 0)
  const attempts = rows.reduce((sum,row) => sum + Number(row.attempts), 0)
  return { measuredAttempts: attempts, averageMs: attempts > 0 ? Math.round(ms / attempts) : null }
}

export async function learnerAnalytics(db: DB, student: string, input: Range, now = Date.now()) {
  const [from, to] = window(input, now)
  const persona = identity('coalesce(p.student_id,p.linked_student_id)')
  const classroomScope = official + ' AND ' + persona + ' AND ' + endedBetween
  const practice = `FROM practice_results r JOIN practice_rooms x ON x.id=r.room_id
    JOIN quiz_versions v ON v.id=x.version_id WHERE r.student_id=? AND x.phase='completed' AND ${endedBetween}`
  const officialArgs = [student,student,from,to] as const
  const practiceArgs = [student,from,to] as const
  const [officialTotals, practiceTotals, classResults, practiceResults, officialTopics, practiceTopics] = await Promise.all([
    db.one<{correct:number;questions:number;participations:number}>(`SELECT ${counts} ${classroom} WHERE ${classroomScope}`, ...officialArgs),
    db.one<{correct:number;questions:number;participations:number}>(`SELECT ${counts} ${practice}`, ...practiceArgs),
    db.all<Result>(`SELECT x.id,v.title,x.completed AS date,r.score,r.correct,r.questions,r.answered
      ${classroom} WHERE ${classroomScope} ORDER BY x.completed DESC,x.id LIMIT 30`, ...officialArgs),
    db.all<Result>(`SELECT x.id,v.title,x.completed AS date,r.score,r.correct,r.questions,NULL AS answered
      ${practice} ORDER BY x.completed DESC,x.id LIMIT 30`, ...practiceArgs),
    db.all<Topic>(`SELECT ${topicColumns} FROM learning_mastery m JOIN games x ON x.id=m.room_id
      WHERE m.source='classroom' AND x.ranked=1 AND x.invalidated=0 AND
      ${identity('m.student_id')} AND ${endedBetween}${topicGroup}`, ...officialArgs),
    db.all<Topic>(`SELECT ${topicColumns} FROM learning_mastery m JOIN practice_rooms x ON x.id=m.room_id
      WHERE m.source='practice' AND m.student_id=? AND x.phase='completed' AND ${endedBetween}${topicGroup}`, ...practiceArgs),
  ])
  const mistakes = await db.all<{version_id:string;date:number;title:string;questions:string;question_id:string}>(`
    SELECT x.version_id,x.completed AS date,v.title,v.questions,m.question_id
    FROM learning_practice_mistakes m JOIN practice_rooms x ON x.id=m.room_id
    JOIN quiz_versions v ON v.id=x.version_id WHERE m.student_id=? AND x.phase='completed' AND ${endedBetween}
    AND x.completed>=? ORDER BY x.completed DESC,x.id,m.question_id LIMIT 100`,...practiceArgs,now-90*day)
  const missed=new Map<string,{id:string;prompt:string;title:string;date:number;attempts:number}>()
  const versions=new Map<string,Question[]>()
  for(const row of mistakes) {
    const available=versions.get(row.version_id)??JSON.parse(row.questions) as Question[]
    versions.set(row.version_id,available)
    const question=available.find(q=>q.id===row.question_id)
    if(!question)continue
    const key=row.version_id+':'+row.question_id
    const data=missed.get(key)??{id:key,prompt:question.text,title:row.title,date:row.date,attempts:0}
    data.attempts++
    missed.set(key,data)
  }
  return {
    recentMistakes:[...missed.values()].slice(0,10),
    frequentMistakes:[...missed.values()].sort((a,b)=>b.attempts-a.attempts||b.date-a.date).slice(0,10),
    classroom: { ...summary(officialTotals), ...combineTimes(officialTopics), history: classResults, topics: officialTopics },
    practice: { ...summary(practiceTotals), ...combineTimes(practiceTopics), history: practiceResults, topics: practiceTopics },
    recommendations: suggest([...officialTopics,...practiceTopics]),
    scope: { from, to, historyLimit: 30, topicLimit: 40 },
  }
}

export async function groupLearning(db: DB, owner: string, group: string, input: Range, now = Date.now()) {
  const owned = await db.one<{ id: string; name: string }>(`SELECT g.id,g.name FROM groups g
    JOIN courses c ON c.id=g.course_id WHERE g.id=? AND c.owner=?`, group, owner)
  if (!owned) throw new Problem(404, 'Group unavailable.')
  const [from,to] = window(input, now)
  const args = [group,from,to] as const
  const [totals,students,trend,topics] = await Promise.all([
    db.one<{correct:number;questions:number;participations:number}>(`SELECT ${counts} ${classroom} WHERE ${scope}`, ...args),
    db.all<{student:string;name:string;participations:number;correct:number;questions:number;points:number}>(`SELECT s.id AS student,s.display_name AS name,
      ${counts},sum(r.score) AS points ${classroom} JOIN students s ON s.id=coalesce(p.student_id,p.linked_student_id)
      WHERE ${scope} GROUP BY s.id,s.display_name ORDER BY s.display_name,s.id LIMIT ?`, ...args, targetLimit+1),
    db.all<{id:string;title:string;date:number;participations:number;correct:number;questions:number}>(`SELECT x.id,v.title,x.completed AS date,${counts}
      ${classroom} WHERE ${scope} GROUP BY x.id,v.title,x.completed ORDER BY x.completed DESC,x.id LIMIT 60`, ...args),
    db.all<Topic>(`SELECT ${topicColumns} FROM learning_mastery m JOIN games x ON x.id=m.room_id
      JOIN assignments a ON a.id=x.assignment_id WHERE m.source='classroom' AND a.group_id=? AND x.invalidated=0 AND x.ranked=1
      AND ${endedBetween}${topicGroup}`, ...args),
  ])
  const questions = await db.all<{version_id:string;questions:string;question_index:number;attempts:number;correct:number}>(`
    SELECT v.id AS version_id,v.questions,q.question_index,sum(q.attempts) AS attempts,sum(q.correct) AS correct
    FROM learning_question_totals q JOIN games x ON x.id=q.game_id JOIN quiz_versions v ON v.id=x.version_id
    JOIN assignments a ON a.id=x.assignment_id WHERE a.group_id=? AND x.invalidated=0 AND x.ranked=1 AND ${endedBetween}
    GROUP BY v.id,v.questions,q.question_index ORDER BY sum(q.attempts-q.correct) DESC,v.id,q.question_index LIMIT 20`,...args)
  const missedQuestions=questions.flatMap(row=>{
    const question=(JSON.parse(row.questions) as Question[])[row.question_index]
    if(!question)return []
    return [{id:row.version_id+':'+row.question_index,prompt:question.text,topic:question.topic??'',difficulty:question.difficulty??'',
      attempts:Number(row.attempts),missed:Number(row.attempts)-Number(row.correct)}]
  }).filter(q=>q.missed>0)
  const results = students.slice(0,targetLimit)
  const distribution = [0,0,0,0,0]
  for (const row of results) if (row.questions) distribution[Math.min(4,Math.floor(5*row.correct/row.questions))]++
  return { group: owned, ...summary(totals), ...combineTimes(topics), students: results, trend, topics, distribution, missedQuestions,
    truncated: students.length > targetLimit, scope: {from,to,topicLimit:40, sources} }
}
