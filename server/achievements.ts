import { streakStats, type Achievement, type AchievementSnapshot, type Question, type Ranking } from '../shared/model'

type Attempt = { participant_id: string; question_index: number; correct: number; elapsed: number }
type Round = { question_index: number; skipped: number }
const version = 1
const badge = (
  id: string, emoji: string, en: string, hy: string, description: string, armenian: string,
  metrics: Achievement['metrics'],
): Achievement => ({ id, emoji, title: { en, hy }, description: { en: description, hy: armenian }, metrics })

export function buildAchievements(
  ranking: Ranking[], rounds: Round[], answers: Attempt[], questions: Question[],
  halfway: Map<string, number>, previous: Map<string, number>,
): AchievementSnapshot[] {
  const order = rounds.filter((r) => !r.skipped).map((r) => r.question_index).sort((a, b) => a - b)
  const skipped = new Set(rounds.filter((r) => r.skipped).map((r) => r.question_index))
  const eligible = new Set(order)
  const actual = answers.filter((a) => eligible.has(a.question_index))
  const correctAnswers = actual.filter((a) => a.correct)
  const fastest = correctAnswers.reduce((min, a) => Math.min(min, a.elapsed), Infinity)
  const byPlayer = new Map<string, Attempt[]>()
  for (const a of actual) {
    const list = byPlayer.get(a.participant_id)
    if (list) list.push(a)
    else byPlayer.set(a.participant_id, [a])
  }
  const performance = ranking.map((r) => {
    const attempts = byPlayer.get(r.id) ?? []
    const streak = streakStats(attempts, order.at(-1) ?? -1, skipped)
    return { attempts, streak }
  })
  const longest = performance.reduce((max, row) => Math.max(max, row.streak.longest), 0)
  return ranking.map((r, i) => {
    const { attempts, streak } = performance[i]
    const count = order.length
    const accuracy = count ? r.correct / count : 0
    const rows: Achievement[] = []
    if (count && r.answered) {
      if (r.rank === 1) rows.push(badge('champion', '🏆', 'Quiz Champion', 'Խաղի չեմպիոն', `Finished in first place with ${r.score} points.`, `Առաջին տեղն է զբաղեցրել՝ հավաքելով ${r.score} միավոր։`, { score: r.score }))
      if (r.rank === 2) rows.push(badge('silver', '🥈', 'Silver Medalist', 'Արծաթե մեդալակիր', `Secured second place with ${r.correct} correct answers.`, `Երկրորդ տեղն է զբաղեցրել՝ տալով ${r.correct} ճիշտ պատասխան։`, { correct: r.correct }))
      if (r.rank === 3) rows.push(badge('bronze', '🥉', 'Bronze Medalist', 'Բրոնզե մեդալակիր', `Earned third place with ${r.score} points.`, `Երրորդ տեղն է զբաղեցրել՝ հավաքելով ${r.score} միավոր։`, { score: r.score }))
      if (r.correct === count) rows.push(badge('perfect', '🎯', 'Perfect Game', 'Կատարյալ խաղ', `Answered all ${count} questions correctly.`, `Ճիշտ է պատասխանել բոլոր ${count} հարցերին։`, { questions: count }))
      if (longest >= 3 && streak.longest === longest) rows.push(badge('streak-master', '🔥', 'Streak Master', 'Շարքի վարպետ', `Matched the longest streak of ${longest} correct answers.`, `Գրանցել է ${longest} հաջորդական ճիշտ պատասխան՝ հավասարվելով լավագույն արդյունքին։`, { streak: longest }))
      for (const [minimum, id, emoji, name, translated] of [
        [3, 'on-fire', '🔥', 'On Fire', 'Կրակի մեջ'],
        [5, 'unstoppable', '💥', 'Unstoppable', 'Անկասելի'],
        [10, 'legendary', '👑', 'Legendary Streak', 'Լեգենդար շարք'],
      ] as const) if (streak.longest >= minimum) rows.push(badge(id, emoji, name, translated, `Answered ${streak.longest} questions correctly in a row.`, `Հաջորդաբար ճիշտ է պատասխանել ${streak.longest} հարցի։`, { streak: streak.longest, minimum }))

      const correct = attempts.filter((a) => a.correct)
      const meanMs = correct.length ? Math.round(r.correctTime / correct.length) : 0
      const ratio = correct.reduce((sum, a) => sum + a.elapsed / (questions[a.question_index].seconds * 1000), 0) / correct.length
      if (correct.length >= 3 && meanMs <= 5000 && ratio <= 0.35) rows.push(badge('quick', '⚡', 'Quick Thinker', 'Արագ միտք', `Answered ${correct.length} questions correctly in an average of ${(meanMs / 1000).toFixed(1)} seconds.`, `${correct.length} հարցի ճիշտ է պատասխանել միջինում ${(meanMs / 1000).toFixed(1)} վայրկյանում։`, { meanMs, correct: correct.length }))
      if (correct.some((a) => a.elapsed === fastest)) rows.push(badge('fastest', '⏱️', 'Fastest Correct Answer', 'Ամենաարագ ճիշտ պատասխանը', `Matched the fastest correct time of ${(fastest / 1000).toFixed(2)} seconds.`, `Տվել է ամենաարագ ճիշտ պատասխանը՝ ${(fastest / 1000).toFixed(2)} վայրկյանում։`, { elapsedMs: fastest }))
      const split = Math.floor(count / 2)
      const cutoff = order[split] ?? 0
      const first = correct.filter((a) => a.question_index < cutoff).length
      const second = r.correct - first
      const startAccuracy = split ? first / split : 0
      const endAccuracy = second / (count - split)
      const midRank = halfway.get(r.id)
      if (count >= 4 && midRank && midRank - r.rank >= 2 && second >= 2) rows.push(badge('comeback', '🚀', 'Comeback Hero', 'Վերադարձի հերոս', `Climbed from rank ${midRank} to rank ${r.rank} by the finish.`, `Խաղի երկրորդ կեսում ${midRank}-րդ տեղից բարձրացել է ${r.rank}-րդ տեղ։`, { from: midRank, to: r.rank, secondCorrect: second }))
      if (count >= 6 && endAccuracy - startAccuracy >= 0.25) {
        const from = Math.round(startAccuracy * 100), to = Math.round(endAccuracy * 100)
        rows.push(badge('rising', '📈', 'Rising Star', 'Ծագող աստղ', `Improved accuracy from ${from}% to ${to}% in the second half.`, `Երկրորդ կեսում ճշտությունը ${from}%-ից բարձրացրել է ${to}%-ի։`, { from, to }))
      }
      if (count >= 5 && accuracy >= 0.9) {
        const percentage = Math.round(accuracy * 100)
        rows.push(badge('accuracy', '🧠', 'Accuracy Master', 'Ճշտության վարպետ', `Achieved ${percentage}% accuracy across ${count} questions.`, `${count} հարցում գրանցել է ${percentage}% ճշտություն։`, { percentage, questions: count }))
      }
      if (count >= 6 && Math.min(startAccuracy, endAccuracy) >= 0.75) rows.push(badge('consistent', '🛡️', 'Consistent Performer', 'Կայուն խաղացող', `Got ${first} of ${split} right in the first half and ${second} of ${count - split} in the second.`, `Առաջին կեսում ճիշտ է պատասխանել ${first}, իսկ երկրորդում՝ ${second} հարցի։`, { first, second, firstQuestions: split, secondQuestions: count - split }))
      const earlyMisses = attempts.filter((a) => !a.correct && a.question_index < cutoff).length
      if (count >= 5 && r.answered === count && earlyMisses >= 2) rows.push(badge('persistent', '💪', 'Never Give Up', 'Չհանձնվող խաղացող', `Answered all ${count} questions despite ${earlyMisses} early mistakes.`, `Պատասխանել է բոլոր ${count} հարցերին՝ չնայած սկզբի ${earlyMisses} սխալներին։`, { answered: count, earlyMisses }))
      if (r.answered / count >= 0.8) rows.push(badge('finisher', '✅', 'Quiz Finisher', 'Խաղն ավարտած մասնակից', `Participated in ${r.answered} of ${count} questions.`, `Պատասխանել է ${count} հարցից ${r.answered}-ին։`, { answered: r.answered, questions: count }))
      const before = previous.get(r.id)
      if (before && before - r.rank >= 2 && streak.current) rows.push(badge('last-hero', '🎯', 'Last Question Hero', 'Վերջին հարցի հերոս', `Gained ${before - r.rank} places with a correct final answer.`, `Վերջին ճիշտ պատասխանով բարձրացել է ${before - r.rank} տեղով։`, { places: before - r.rank }))
      const higher = ranking[i - 1]
      const difference = higher ? higher.score - r.score : Infinity
      if (higher && difference >= 0 && difference <= Math.max(150, higher.score * .03) && r.correct >= 3)
        rows.push(badge('close', '⚔️', 'Close Challenger', 'Մոտ մրցակից', `Finished ${difference} points behind rank ${higher.rank}.`, `${higher.rank}-րդ տեղից հետ է մնացել ընդամենը ${difference} միավորով։`, { difference, higherRank: higher.rank }))
      if (streak.current >= 3) rows.push(badge('strong-finish', '🌟', 'Strong Finish', 'Ուժեղ ավարտ', `Answered the final ${streak.current} questions correctly.`, `Ճիշտ է պատասխանել վերջին ${streak.current} հարցերին։`, { streak: streak.current }))
    }
    return { version, eligible: count, longestStreak: streak.longest, accuracy, achievements: rows }
  })
}
