import type { DB } from './db'
import { id } from './db'
import type { QuizStatus } from '../shared/model'
import type { RankingMode } from '../shared/ranking'
import type { PublicationInfo } from '../shared/publication'

// Legacy published rows have no publication pointer until saved or republished.
export const publicationJoins = `LEFT JOIN quiz_publications pub ON pub.quiz_id=q.id
  LEFT JOIN quiz_versions pv ON pv.id=pub.version_id AND pv.quiz_id=q.id`
export const publishedCourse = 'COALESCE(pub.course_id,q.course_id)'
export const publishedTitle = 'COALESCE(pv.title,q.title)'
export const publishedQuestions = 'COALESCE(pv.questions,q.questions)'
export const publishedDescription = 'COALESCE(pub.description,q.description)'
export const publishedRanking = 'COALESCE(pub.ranking_mode,q.ranking_mode)'

export type QuizSnapshot = {
  id: string; title: string; questions: string; course_id: string; description: string;
  cover: string | null; ranking_mode: RankingMode
}

export async function freezeQuizVersion(db: DB, quiz: Pick<QuizSnapshot, 'id' | 'title' | 'questions'>, now = Date.now()) {
  const prior = await db.one<{ id: string }>('SELECT id FROM quiz_versions WHERE quiz_id=? AND title=? AND questions=?',
    quiz.id, quiz.title, quiz.questions)
  if (prior) return prior.id
  const version = id()
  await db.run('INSERT INTO quiz_versions VALUES (?,?,?,?,?)', version, quiz.id, quiz.title, quiz.questions, now)
  return version
}

export async function writePublication(db: DB, snapshot: QuizSnapshot, official: boolean, now: number) {
  const version = await freezeQuizVersion(db, snapshot, now)
  await db.run(`INSERT INTO quiz_publications(quiz_id,version_id,course_id,description,cover,ranking_mode,official,published)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(quiz_id) DO UPDATE SET version_id=excluded.version_id,course_id=excluded.course_id,
    description=excluded.description,cover=excluded.cover,ranking_mode=excluded.ranking_mode,
    official=excluded.official,published=excluded.published`,
  snapshot.id, version, snapshot.course_id, snapshot.description, snapshot.cover, snapshot.ranking_mode, Number(official), now)
  return version
}

export type PublicationRow = {
  id: string; status: QuizStatus; course_id: string; publication_course: string; version: string | null;
  publication_title: string; publication_ranking: RankingMode; published_at: number | null; official: number; pending: number; guest: number; registered_solo: number;
  live_guests: number | null;
}
export const publicationColumns = `pub.version_id AS version,pub.published AS published_at,
  ${publishedCourse} AS publication_course,${publishedTitle} AS publication_title,${publishedRanking} AS publication_ranking,COALESCE(pub.official,1) AS official,
  CASE WHEN pv.id IS NOT NULL AND (q.title<>pv.title OR q.questions<>pv.questions OR q.description<>pub.description
    OR COALESCE(q.cover,'')<>COALESCE(pub.cover,'') OR q.course_id<>pub.course_id OR q.ranking_mode<>pub.ranking_mode) THEN 1 ELSE 0 END AS pending,
  CASE WHEN EXISTS (SELECT 1 FROM guest_quiz_permissions gp JOIN quiz_versions gv ON gv.id=gp.version_id
    WHERE gp.quiz_id=q.id AND gv.quiz_id=q.id AND gv.title=${publishedTitle} AND gv.questions=${publishedQuestions}
    AND gp.description=${publishedDescription}) THEN 1 ELSE 0 END AS guest,
  CASE WHEN EXISTS (SELECT 1 FROM public_practice_permissions pp JOIN quiz_versions rv ON rv.id=pp.version_id
    WHERE pp.quiz_id=q.id AND rv.quiz_id=q.id AND rv.title=${publishedTitle} AND rv.questions=${publishedQuestions}) THEN 1 ELSE 0 END AS registered_solo,
  (SELECT sp.guests FROM student_live_permissions sp JOIN quiz_versions sv ON sv.id=sp.version_id AND sv.quiz_id=q.id
    WHERE sp.quiz_id=q.id AND sv.title=${publishedTitle} AND sv.questions=${publishedQuestions}) AS live_guests`
export const publicationGroups = `SELECT p.quiz_id,p.group_id,p.solo,p.multiplayer FROM practice_permissions p
  JOIN quizzes q ON q.id=p.quiz_id ${publicationJoins}
  JOIN quiz_versions v ON v.id=p.version_id AND v.quiz_id=q.id
  JOIN groups g ON g.id=p.group_id AND g.course_id=${publishedCourse}
  JOIN courses c ON c.id=g.course_id AND c.owner=q.owner
  WHERE q.owner=? AND g.archived=0 AND c.archived=0 AND v.title=${publishedTitle} AND v.questions=${publishedQuestions}`
export type PublicationGroup = { quiz_id: string; group_id: string; solo: number; multiplayer: number }

export function publicationInfo(row: PublicationRow, groups: readonly PublicationGroup[]): PublicationInfo {
  return {
    rankingMode: row.publication_ranking, title: row.publication_title, version: row.version, publishedAt: row.published_at, course: row.publication_course,
    official: Boolean(row.official), pending: Boolean(row.pending), guest: Boolean(row.guest),
    registeredSolo: Boolean(row.registered_solo),
    ...(row.live_guests==null ? {} : { studentLive: { enabled:true,guests:Boolean(row.live_guests) } }),
    groups: groups.map((group) => ({ group: group.group_id, solo: Boolean(group.solo), private: Boolean(group.multiplayer) })),
  }
}
