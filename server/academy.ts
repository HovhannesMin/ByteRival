import { describeAnswer } from './question-analytics'
import type {
  Assignment,
  Course,
  Dashboard,
  Group,
  Leader,
  Question,
  Quiz,
  SessionReport,
  SessionSummary,
  Student,
  StudentProfile,
} from '../shared/model'
import { compareRank } from '../shared/model'
import type { LeaderboardMetric } from '../shared/ranking'
import { rankAccuracyBoard } from './ranking'
import { type DB, required } from './db'
import { publicationColumns, publicationGroups, publicationInfo, publicationJoins, type PublicationGroup, type PublicationRow } from './quiz-publication'

export const officialCourses = [
  [
    'AI Modern Software Developer',
    'Build software with modern tools and AI-assisted workflows.',
    '#6d48ec',
    'code',
    'modern-ai-software-developer',
  ],
  [
    'AI DevHack',
    'Debug, prototype, and ship with AI-powered development tools.',
    '#3c71e9',
    'hack',
    'devhack',
  ],
  ['AI UX/UI', 'Design thoughtful products, interfaces, and prototypes.', '#c24e92', 'design', 'uxui'],
  [
    'AI Application Development',
    'Connect interfaces, APIs, and AI in real applications.',
    '#128578',
    'app',
    'aiappdev',
  ],
  [
    'AI Graphic Design',
    'Explore composition, typography, color, and creative AI.',
    '#aa5720',
    'graphic',
    'graphic-design',
  ],
  ['AI', 'Learn artificial intelligence fundamentals and prompt engineering.', '#584bd2', 'ai', 'ai'],
] as const

export async function addOfficialCourses(db: DB, owner: string) {
  for (const [title, description, color, artwork, slug] of officialCourses) {
    await db.run(
      'INSERT INTO courses(id,owner,title,description,color,artwork,url) VALUES (?,?,?,?,?,?,?)',
      `${owner}-${artwork}`,
      owner,
      title,
      description,
      color,
      artwork,
      `https://picsartacademy.am/en/courses/${slug}`,
    )
  }
}

export async function courses(db: DB, owner: string) {
  return (await db.all<Course>(
    `SELECT c.id,c.title,c.description,c.color,c.artwork,c.cover,c.url,c.archived,
    (SELECT count(*) FROM groups g WHERE g.course_id=c.id AND g.archived=0) AS groups,
    (SELECT count(DISTINCT m.student_id) FROM memberships m JOIN groups g ON g.id=m.group_id
      JOIN students s ON s.id=m.student_id WHERE g.course_id=c.id AND g.archived=0 AND m.archived=0 AND s.archived=0) AS students,
    (SELECT count(*) FROM quizzes q WHERE q.course_id=c.id AND q.status!='archived') AS quizzes
    FROM courses c WHERE c.owner=? ORDER BY c.archived,c.rowid`,
    owner,
  ))
}
export async function groups(db: DB, owner: string) {
  return (await db.all<Group>(
    `SELECT g.*,c.title AS course,
    (SELECT count(*) FROM memberships m JOIN students s ON s.id=m.student_id WHERE m.group_id=g.id AND m.archived=0 AND s.archived=0) AS students,
    (SELECT count(*) FROM games x JOIN assignments a ON a.id=x.assignment_id WHERE a.group_id=g.id AND x.completed IS NOT NULL) AS completed,
    (SELECT COALESCE(1.0*sum(r.correct)/NULLIF(sum(r.questions),0),0) FROM results r JOIN games x ON x.id=r.game_id
      JOIN assignments a ON a.id=x.assignment_id WHERE a.group_id=g.id AND x.invalidated=0 AND x.completed IS NOT NULL) AS accuracy
    FROM groups g JOIN courses c ON c.id=g.course_id WHERE c.owner=? ORDER BY g.archived,c.rowid,g.name`,
    owner,
  ))
}
export async function roster(db: DB, owner: string, group?: string) {
  const fields = 's.id,s.first_name,s.last_name,s.display_name,s.avatar,s.archived,s.created'
  if (!group)
    return (await db.all<Student>(
      `SELECT ${fields} FROM students s WHERE s.owner=? ORDER BY s.archived,s.display_name COLLATE NOCASE`,
      owner,
    ))
  return (await db.all<Student>(
    `SELECT ${fields},m.enrolled,m.archived AS membership_archived
    FROM memberships m JOIN students s ON s.id=m.student_id WHERE m.group_id=? AND s.owner=?
    ORDER BY m.archived,s.archived,s.display_name COLLATE NOCASE`,
    group,
    owner,
  ))
}
export async function quizzes(db: DB, owner: string, quizId?: string): Promise<Quiz[]> {
  const filter = quizId ? ' AND q.id=?' : ''
  const params = quizId ? [owner, quizId] : [owner]
  const grants = await db.all<PublicationGroup>(publicationGroups + filter, ...params)
  const assignments = (await db.all<Assignment>(
    `SELECT a.*,q.title,q.status,g.name AS "group",c.title AS course
    FROM assignments a JOIN quizzes q ON q.id=a.quiz_id JOIN groups g ON g.id=a.group_id
    JOIN courses c ON c.id=g.course_id WHERE q.owner=?${filter} ORDER BY a.created`,
    ...params,
  ))
  return (await db
    .all<Omit<Quiz, 'questions' | 'assignments'> & PublicationRow & { questions: string }>(
      `SELECT q.id,q.course_id,q.title,q.description,q.cover,q.questions,q.status,q.updated,q.ranking_mode AS "rankingMode",
    (SELECT count(*) FROM games x JOIN assignments a ON a.id=x.assignment_id WHERE a.quiz_id=q.id AND x.completed IS NOT NULL) AS completed,
    ${publicationColumns} FROM quizzes q ${publicationJoins} WHERE q.owner=?${filter} ORDER BY q.updated DESC`,
      ...params,
    ))
    .map((q) => ({
      id: q.id, course_id: q.course_id, title: q.title, description: q.description, cover: q.cover,
      completed: q.completed, status: q.status, updated: q.updated, rankingMode: q.rankingMode,
      publication: publicationInfo(q, grants.filter((grant) => grant.quiz_id === q.id)),
      questions: JSON.parse(q.questions) as Question[],
      assignments: assignments.filter((a) => a.quiz_id === q.id),
    }))
}
export async function sessions(db: DB, owner: string, group?: string, game?: string) {
  return (await db.all<SessionSummary>(
    `SELECT x.id,v.title,a.group_id,g.name AS group_name,c.title AS course,a.quiz_id,x.created,x.phase,x.completed,x.ranked,x.invalidated,x.ranking_mode AS "rankingMode",
    (SELECT count(*) FROM participants p WHERE p.game_id=x.id AND p.removed=0) AS players,
    (SELECT COALESCE(1.0*sum(r.correct)/NULLIF(sum(r.questions),0),0) FROM results r WHERE r.game_id=x.id) AS accuracy,
    (SELECT COALESCE(avg(r.score),0) FROM results r WHERE r.game_id=x.id) AS average
    FROM games x JOIN quiz_versions v ON v.id=x.version_id JOIN assignments a ON a.id=x.assignment_id
    JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id
    WHERE c.owner=? AND (? IS NULL OR g.id=?) AND (? IS NULL OR x.id=?) ORDER BY COALESCE(x.completed,x.created) DESC,x.id`,
    owner,
    group ?? null,
    group ?? null,
    game ?? null,
    game ?? null,
  ))
}

export async function leaderboard(
  db: DB,
  group: string,
  from: number | null = null,
  to: number | null = null,
  metric: LeaderboardMetric = 'points',
): Promise<Leader[]> {
  // Resolve attempt eligibility before applying the view's date range.
  const rows = (await db.all<{
    id: string
    name: string
    avatar: number
    completed: number
    game_id: string
    score: number
    correct: number
    correct_time: number
    questions: number
    rank: number
  }>(
    `WITH candidates AS (
    SELECT coalesce(p.student_id,p.linked_student_id) AS student_id,x.completed,x.id AS game_id,r.score,r.correct,r.correct_time,r.questions,coalesce(r.shared_rank,r.rank) AS rank,
      row_number() OVER (PARTITION BY x.assignment_id,coalesce(p.student_id,p.linked_student_id) ORDER BY x.completed,x.id) AS attempt
    FROM results r JOIN games x ON x.id=r.game_id JOIN assignments a ON a.id=x.assignment_id
    JOIN participants p ON p.id=r.participant_id
    WHERE a.group_id=? AND x.ranked=1 AND x.completed IS NOT NULL AND x.invalidated=0 AND coalesce(p.student_id,p.linked_student_id) IS NOT NULL
      ${metric === 'accuracy' ? "AND r.questions>0 AND x.phase<>'CANCELLED'" : ''}
  ) SELECT s.id,s.display_name AS name,s.avatar,c.* FROM candidates c JOIN students s ON s.id=c.student_id
    WHERE c.attempt=1 AND (? IS NULL OR c.completed>=?) AND (? IS NULL OR c.completed<?)
    ORDER BY c.completed DESC,c.game_id DESC`,
    group,
    from,
    from,
    to,
    to,
  ))
  const newest = rows[0]?.game_id
  const aggregate = (includeLatest: boolean) => {
    const totals = new Map<string, Leader>()
    for (const row of rows) {
      if (!includeLatest && row.game_id === newest) continue
      const total = totals.get(row.id) ?? {
        id: row.id,
        name: row.name,
        avatar: row.avatar,
        score: 0,
        correct: 0,
        correctTime: 0,
        played: 0,
        questions: 0,
        wins: 0,
        rank: 0,
        movement: 0,
      }
      total.score += row.score
      total.correct += row.correct
      total.correctTime += row.correct_time
      total.played++
      total.questions += row.questions
      total.wins += Number(row.rank === 1)
      totals.set(row.id, total)
    }
    const standings = [...totals.values()]
    return metric === 'accuracy' ? rankAccuracyBoard(standings)
      : standings.sort(compareRank).map((row, i) => ({ ...row, rank: i + 1 }))
  }
  const previous = new Map(aggregate(false).map((row) => [row.id, row.rank]))
  return aggregate(true).map((row) => ({
    ...row,
    movement: (previous.get(row.id) ?? row.rank) - row.rank,
  }))
}

export async function dashboard(db: DB, owner: string): Promise<Dashboard> {
  const courseList = (await courses(db, owner))
  const groupList = (await groups(db, owner))
  const quizList = (await quizzes(db, owner))
  const sessionList = (await sessions(db, owner))
  const mostActive = groupList
    .filter((g) => !g.archived && courseList.some((c) => c.id === g.course_id && !c.archived))
    .sort((a, b) => b.completed - a.completed || b.students - a.students)[0]
  const accuracy =
    (await db.one<{ value: number }>(
      `SELECT COALESCE(1.0*sum(r.correct)/NULLIF(sum(r.questions),0),0) AS value
    FROM results r JOIN games x ON x.id=r.game_id JOIN assignments a ON a.id=x.assignment_id
    JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id WHERE c.owner=? AND x.invalidated=0 AND x.completed IS NOT NULL`,
      owner,
    ))?.value ?? 0
  return {
    courses: courseList,
    groups: groupList,
    quizzes: quizList,
    sessions: sessionList.slice(0, 30),
    metrics: {
      courses: courseList.filter((c) => !c.archived).length,
      groups: groupList.filter(
        (g) => !g.archived && courseList.some((c) => c.id === g.course_id && !c.archived),
      ).length,
      students:
        (await db.one<{ count: number }>(
          'SELECT count(*) AS count FROM students WHERE owner=? AND archived=0',
          owner,
        ))?.count ?? 0,
      quizzes: quizList.filter((q) => q.status !== 'archived').length,
      completed: sessionList.filter((x) => x.completed).length,
      accuracy,
      mostActive: mostActive?.name,
    },
    leaders: mostActive ? (await leaderboard(db, mostActive.id)).slice(0, 5) : [],
    leaderGroup: mostActive
      ? { id: mostActive.id, name: mostActive.name, course: mostActive.course }
      : undefined,
  }
}

export async function report(db: DB, owner: string, game: string): Promise<SessionReport> {
  const session = required((await sessions(db, owner, undefined, game))[0])
  if (!session.completed) throw new Error('Reports are available after the game.')
  const version = required(
    (await db.one<{ questions: string; retain_answers: number }>(
      'SELECT v.questions,x.retain_answers FROM games x JOIN quiz_versions v ON v.id=x.version_id WHERE x.id=?',
      game,
    )),
  )
  const questions = JSON.parse(version.questions) as Question[]
  const resultRows = (await db.all<SessionReport['rankings'][number] & { award_snapshot?: string }>(
    `SELECT p.id,p.display_name AS name,p.avatar,coalesce(p.student_id,p.linked_student_id) AS student,
    linked.display_name AS linkedStudentName,p.guest_workspace AS "guestWorkspace",coalesce(r.shared_rank,r.rank) AS rank,r.score,r.correct,r.questions,r.correct_time AS correctTime,
    r.answered,0 AS latest,0 AS movement,0 AS streak,award.snapshot AS award_snapshot
    FROM results r JOIN participants p ON p.id=r.participant_id
    LEFT JOIN students linked ON linked.id=p.linked_student_id
    LEFT JOIN session_achievements award ON award.game_id=r.game_id AND award.participant_id=r.participant_id
    WHERE r.game_id=? ORDER BY r.rank`,
    game,
  ))
  const rankings = resultRows.map(({ award_snapshot, ...row }) => ({
    ...row, performance: award_snapshot ? JSON.parse(award_snapshot) as NonNullable<SessionReport['rankings'][number]['performance']> : undefined,
  }))
  const answers = version.retain_answers ? await db.all<{
    name: string
    question_index: number
    selected: string
    correct: number
    points: number
    elapsed: number
  }>(
    'SELECT p.display_name AS name,a.* FROM answers a JOIN participants p ON p.id=a.participant_id WHERE a.game_id=? ORDER BY a.question_index,p.display_name',
    game,
  ) : []
  const rounds = (await db.all<{ question_index: number; skipped: number }>(
    'SELECT question_index,skipped FROM rounds WHERE game_id=? ORDER BY question_index',
    game,
  ))
  const skipped = new Set(rounds.filter((round) => round.skipped).map((round) => round.question_index))
  return {
    retainedAnswers: Boolean(version.retain_answers),
    session,
    rankings,
    questions: rounds.map((round) => {
      const q = questions[round.question_index]
      const submitted = answers.filter((a) => a.question_index === round.question_index)
      return {
        index: round.question_index,
        text: q.text,
        code: q.code,
        image: q.image,
        imageAlt: q.imageAlt,
        caption: q.caption,
        poll: q.type === 'poll',
        language: q.language,
        interaction: round.skipped ? undefined : q.interaction,
        skipped: Boolean(round.skipped),
        accuracy:
          round.skipped || !rankings.length
            ? 0
            : submitted.filter((a) => a.correct).length / rankings.length,
        options: q.answers.map((a) => ({
          id: a.id,
          text: a.text,
          code: a.code,
          image: a.image,
          imageAlt: a.imageAlt,
          caption: a.caption,
          correct: q.type !== 'poll' && a.correct,
          count: submitted.filter((x) => (JSON.parse(x.selected) as string[]).includes(a.id)).length,
        })),
      }
    }),
    answers: answers.filter((a) => questions[a.question_index]?.type !== 'poll').map((a) => {
      const q = questions[a.question_index]
      return {
        name: a.name,
        question: q.text,
        selected: describeAnswer(q, JSON.parse(a.selected) as string[]),
        correct: Boolean(a.correct) && !skipped.has(a.question_index),
        skipped: skipped.has(a.question_index),
        points: skipped.has(a.question_index) ? 0 : a.points,
        elapsed: a.elapsed,
      }
    }),
  }
}

export async function studentProfile(db: DB, owner: string, studentId: string): Promise<StudentProfile> {
  const student = required(
    (await db.one<Student>(
      'SELECT id,first_name,last_name,display_name,avatar,archived,created FROM students WHERE id=? AND owner=?',
      studentId,
      owner,
    )),
  )
  const memberships = (await db.all<{ id: string; name: string; course: string; archived: number }>(
    `SELECT g.id,g.name,c.title AS course,
    max(m.archived,g.archived,c.archived) AS archived FROM memberships m JOIN groups g ON g.id=m.group_id
    JOIN courses c ON c.id=g.course_id WHERE m.student_id=? AND c.owner=? ORDER BY c.title,g.name`,
    studentId,
    owner,
  ))
  const history = (await db.all<StudentProfile['history'][number] & { participant: string; snapshot: string | null }>(
    `SELECT x.id,v.title,a.group_id,g.name AS "group",x.completed,
    r.score,coalesce(r.shared_rank,r.rank) AS rank,r.correct,r.questions,x.ranking_mode AS "rankingMode",p.id AS participant,0 AS streak,
    (SELECT sa.snapshot FROM session_achievements sa WHERE sa.game_id=r.game_id AND sa.participant_id=r.participant_id) AS snapshot
    FROM participants p JOIN results r ON r.participant_id=p.id AND r.game_id=p.game_id
    JOIN games x ON x.id=r.game_id JOIN quiz_versions v ON v.id=x.version_id JOIN assignments a ON a.id=x.assignment_id
    JOIN groups g ON g.id=a.group_id WHERE coalesce(p.student_id,p.linked_student_id)=? AND x.completed IS NOT NULL ORDER BY x.completed DESC`,
    studentId,
  ))
  return {
    student,
    groups: await Promise.all(memberships.map(async (g) => {
      const entry = (await leaderboard(db, g.id)).find((row) => row.id === studentId)
      return { ...g, rank: entry?.rank, total: entry?.score ?? 0 }
    })),
    history: await Promise.all(history.map(async ({ participant, snapshot, ...entry }) => {
      if (snapshot) return { ...entry, streak: (JSON.parse(snapshot) as { longestStreak: number }).longestStreak }
      const rounds = (await db.all<{ correct: number | null }>(
        `SELECT a.correct FROM rounds r LEFT JOIN answers a ON a.game_id=r.game_id
      AND a.question_index=r.question_index AND a.participant_id=? WHERE r.game_id=? AND r.skipped=0 AND r.is_poll=0 ORDER BY r.question_index`,
        participant,
        entry.id,
      ))
      let current = 0
      let best = 0
      for (const round of rounds) {
        current = round.correct ? current + 1 : 0
        best = Math.max(best, current)
      }
      return { ...entry, streak: best }
    })),
  }
}

export async function difficultQuestions(db: DB, groupId: string) {
  const rows = (await db.all<{ questions: string; indexInQuiz: number; correct: number; players: number }>(
    `SELECT v.questions,
    rd.question_index AS indexInQuiz,COALESCE(sum(a.correct),0) AS correct,
    (SELECT count(*) FROM results r WHERE r.game_id=x.id) AS players
    FROM games x JOIN quiz_versions v ON v.id=x.version_id JOIN assignments qa ON qa.id=x.assignment_id
    JOIN rounds rd ON rd.game_id=x.id LEFT JOIN answers a ON a.game_id=x.id AND a.question_index=rd.question_index
    WHERE qa.group_id=? AND x.completed IS NOT NULL AND x.retain_answers=1 AND x.invalidated=0 AND rd.skipped=0 AND rd.is_poll=0
    GROUP BY x.id,v.questions,rd.question_index`,
    groupId,
  ))
  const totals = new Map<string, { correct: number; players: number }>()
  for (const row of rows) {
    const prompt = (JSON.parse(row.questions) as Question[])[row.indexInQuiz]?.text
    if (!prompt || !row.players) continue
    const total = totals.get(prompt) ?? { correct: 0, players: 0 }
    total.correct += row.correct
    total.players += row.players
    totals.set(prompt, total)
  }
  return [...totals.entries()]
    .map(([name, value]) => ({ name, accuracy: value.correct / value.players, attempts: value.players }))
    .sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts)
    .slice(0, 7)
}
