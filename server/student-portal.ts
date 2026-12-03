import { leaderboard } from './academy'
import { hash, type DB, Problem, required } from './db'
import { studentGroups, type StudentAccount } from './student-auth'
import type { AchievementSnapshot } from '../shared/model'
import type { LeaderboardMetric } from '../shared/ranking'
import type { PracticeHistory, StudentHome } from '../shared/practice'

const format = (zone: string) => new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
function parts(date: number, zone: string) {
  return Object.fromEntries(format(zone).formatToParts(date).map(({ type, value }) => [type, Number(value)]))
}
export function currentMonth(zone: string, now = Date.now()) {
  const { year, month } = parts(now, zone)
  return [year, String(month).padStart(2, '0')].join('-')
}
export function monthPeriod(month: string, zone: string) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) throw new Problem(422, 'Choose a valid calendar month.')
  const [year, index] = month.split('-').map(Number)
  function start(target: number) {
    const wanted = Date.UTC(year, target, 1)
    let guess = wanted
    for (let i = 0; i < 4; i++) {
      const p = parts(guess, zone)
      const offset = wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
      if (!offset) break
      guess += offset
    }
    return guess
  }
  return [start(index - 1), start(index)] as const
}

export async function privateBoard(db: DB, user: StudentAccount, groupId: string, selection?: string, metric: LeaderboardMetric = 'points') {
  const group = required((await studentGroups(db, user.id)).find((g) => g.id === groupId), 'This group leaderboard is private.')
  const month = selection ?? currentMonth(group.timezone)
  const [from, to] = month === 'all' ? [null, null] : monthPeriod(month, group.timezone)
  const rows = await leaderboard(db, group.id, from, to, metric)
  return { month, zone: group.timezone, rows: rows.map((row) => ({ ...row, you: row.id === group.rosterId, id: hash(group.id + row.id).slice(0, 24) })) }
}
const official = `FROM participants p JOIN results r ON r.participant_id=p.id AND r.game_id=p.game_id
 JOIN games x ON x.id=r.game_id JOIN quiz_versions v ON v.id=x.version_id
 JOIN assignments a ON a.id=x.assignment_id JOIN groups g ON g.id=a.group_id
 JOIN courses c ON c.id=g.course_id
 WHERE (coalesce(p.student_id,p.linked_student_id)=? OR EXISTS (
  SELECT 1 FROM student_account_links l WHERE l.student_id=coalesce(p.student_id,p.linked_student_id)
  AND l.account_id=? AND l.owner=c.owner)) AND x.completed IS NOT NULL
 AND x.invalidated=0 AND x.ranked=1 AND x.phase!='CANCELLED' AND r.questions>0`

export async function studentHome(db: DB, user: StudentAccount): Promise<StudentHome> {
  const groups = await studentGroups(db, user.id)
  const groupTotals = []
  for (const group of groups) {
    const entry = (await leaderboard(db, group.id)).find((row) => row.id === group.rosterId)
    const monthly = (await leaderboard(db, group.id, ...monthPeriod(currentMonth(group.timezone), group.timezone))).find((row) => row.id === group.rosterId)
    const { rosterId: _rosterId, ...safeGroup } = group
    groupTotals.push({ ...safeGroup, total: entry?.score ?? 0, monthly: monthly?.score ?? 0, rank: monthly?.rank ?? null })
  }
  const records = await db.all<StudentHome['history'][number] & { snapshot: string | null }>(
    `SELECT x.id,v.title,a.group_id,g.name AS "group",x.completed,r.score,coalesce(r.shared_rank,r.rank) AS rank,r.correct,r.questions,x.ranking_mode AS "rankingMode",0 AS streak,
    (SELECT sa.snapshot FROM session_achievements sa WHERE sa.game_id=r.game_id AND sa.participant_id=r.participant_id) AS snapshot
    ${official} ORDER BY x.completed DESC,x.id DESC LIMIT 100`, user.id, user.id)
  const totals = required(await db.one<{ total: number; correct: number; questions: number }>(
    'SELECT count(*) AS total,coalesce(sum(r.correct),0) AS correct,coalesce(sum(r.questions),0) AS questions ' + official, user.id, user.id))
  const achievements = records.flatMap(({ id, title, snapshot }) => {
    if (!snapshot) return []
    const result = JSON.parse(snapshot) as AchievementSnapshot
    return result.achievements.length ? [{ id, title, awarded: result.achievements.map((award) => award.title.en) }] : []
  })
  const history = records.map(({ snapshot, ...row }) => ({
    ...row, streak: snapshot ? (JSON.parse(snapshot) as AchievementSnapshot).longestStreak : 0,
  }))
  const practice = await db.all<PracticeHistory>(`SELECT r.id,v.title,g.name AS "group",r.mode,r.kind,
    r.completed,s.score,s.correct,s.questions,s.rank FROM practice_results s
    JOIN practice_rooms r ON r.id=s.room_id JOIN quiz_versions v ON v.id=r.version_id JOIN groups g ON g.id=r.group_id
    WHERE s.student_id=? ORDER BY r.completed DESC,r.id DESC LIMIT 100`, user.id)
  const practiceTotal = await db.one<{ total: number }>('SELECT count(*) AS total FROM practice_results WHERE student_id=?', user.id)
  return { groups: groupTotals, history, achievements, practice, practiceCount: practiceTotal?.total ?? 0,
    officialCount: totals.total, correct: totals.correct, questions: totals.questions,
    streak: history.reduce((best, row) => Math.max(best, row.streak), 0) }
}
