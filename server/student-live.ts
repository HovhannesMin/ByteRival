import { id, Problem, required, type DB } from './db'
import { allowNewRooms, controlSettings } from './control-policy'
import type { GameEngine } from './game'
import { learnerOwner, provisionPublicPractice, publicPracticeGroup } from './learner-registration'
import { freezeQuizVersion, publicationJoins, publishedCourse, publishedQuestions, publishedTitle } from './quiz-publication'

const available = `FROM student_live_permissions p JOIN quizzes q ON q.id=p.quiz_id ${publicationJoins}
 JOIN courses c ON c.id=${publishedCourse} JOIN quiz_versions v ON v.id=p.version_id AND v.quiz_id=q.id
 WHERE q.status='published' AND c.archived=0 AND c.owner=q.owner AND v.title=${publishedTitle} AND v.questions=${publishedQuestions}`
export function verifiedLiveStudent(db: DB, account: string) {
  return db.one(`SELECT 1 FROM student_accounts a JOIN students s ON s.id=a.student_id
    WHERE a.student_id=? AND a.verified_at IS NOT NULL AND s.archived=0
    AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='student' AND b.account_id=a.student_id)`, account)
}
export async function liveCatalog(db: DB, account: string) {
  const settings=await controlSettings(db)
  const quizzes = settings.studentLive && !settings.maintenance && await verifiedLiveStudent(db, account) ? await db.all(
    `SELECT q.id,v.title,p.guests ${available} ORDER BY v.title,q.id LIMIT 250`) : []
  const rooms = await db.all(`SELECT g.id,v.title,g.pin,g.phase,
    CASE WHEN sr.host_id=? THEN 1 ELSE 0 END AS host FROM games g JOIN student_live_rooms sr ON sr.game_id=g.id
    JOIN quiz_versions v ON v.id=g.version_id WHERE sr.host_id=? OR EXISTS(
      SELECT 1 FROM student_live_players lp WHERE lp.game_id=g.id AND lp.account_id=?)
    ORDER BY g.created DESC LIMIT 50`, account, account, account)
  return { quizzes, rooms }
}
export async function createStudentLive(db: DB, games: GameEngine, account: string, quiz: string, audience: 'registered' | 'guest') {
  return db.transaction(async () => {
    const settings=await allowNewRooms(db)
    if (!settings.studentLive) throw new Problem(403,'Student live hosting is disabled.')
    if (!await verifiedLiveStudent(db, account)) throw new Problem(403, 'Verify your email before hosting.')
    const permission = required(await db.one<{ guests: number }>(`SELECT p.guests ${available} AND q.id=?`, quiz),
      'This quiz is unavailable for student hosting.')
    if (audience==='guest' && !permission.guests) throw new Problem(403, 'The quiz owner has restricted guest access.')
    const active = await db.one<{ count: number }>(`SELECT count(*) AS count FROM student_live_rooms sr JOIN games g ON g.id=sr.game_id
      WHERE sr.host_id=? AND g.phase NOT IN ('COMPLETED','CANCELLED','FINAL_PODIUM') AND g.updated>?`, account, Date.now()-43_200_000)
    if ((active?.count??0)>=settings.studentRooms) throw new Problem(409, 'Close an existing practice room first.')
    await provisionPublicPractice(db)
    await db.run('INSERT INTO assignments VALUES (?,?,?,?,?) ON CONFLICT(group_id,quiz_id,name) DO NOTHING',
      id(),publicPracticeGroup,quiz,'Student live practice',Date.now())
    const assignment = required(await db.one<{id:string}>('SELECT id FROM assignments WHERE group_id=? AND quiz_id=? AND name=?',
      publicPracticeGroup,quiz,'Student live practice'))
    const room = await games.create(learnerOwner, assignment.id, false, audience==='guest', 'cyberpunk', 'off', false,
      { studentHost: { account, audience } })
    return room
  })
}
export async function setStudentLivePermission(db: DB, owner: string, quiz: string, enabled: boolean, guests: boolean) {
  return db.transaction(async () => {
    const record = required(await db.one<{ title: string; questions: string; status: string; archived: number }>(
      `SELECT ${publishedTitle} AS title,${publishedQuestions} AS questions,q.status,c.archived
       FROM quizzes q ${publicationJoins} JOIN courses c ON c.id=${publishedCourse} AND c.owner=q.owner WHERE q.id=? AND q.owner=?`, quiz, owner))
    if (!enabled) { await db.run('DELETE FROM student_live_permissions WHERE quiz_id=?',quiz);return }
    if (record.status !== 'published' || record.archived) throw new Problem(409, 'Choose an active published quiz.')
    const version = await freezeQuizVersion(db, { id:quiz,title:record.title,questions:record.questions })
    await db.run(`INSERT INTO student_live_permissions VALUES (?,?,?) ON CONFLICT(quiz_id) DO UPDATE
      SET version_id=excluded.version_id,guests=excluded.guests`,quiz,version,Number(guests))
  })
}
