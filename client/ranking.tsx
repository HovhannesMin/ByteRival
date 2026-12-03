import { Check, Target, Zap } from 'lucide-react'
import { accuracyPointsPerCorrect, accuracyRatio, rankingModes, type LeaderboardMetric, type RankingMode } from '../shared/ranking'
import { number, percent } from './api'
import { useTranslation } from './i18n'

export const rankingModeName: Record<RankingMode, string> = {
  accuracy: 'Accuracy First',
  speed: 'Speed Based',
}
const descriptions = {
  accuracy: 'Each correct answer earns 1,000 points. More correct answers earn a higher score.',
  speed: 'Uses the points and timing rules set for each question.'
}
const icons = { accuracy: Target, speed: Zap }
const examples = [
  { id: 'a', label: 'Student A', points: 2000, correct: 1 },
  { id: 'b', label: 'Student B', points: 1000, correct: 2 },
]

export function RankingModeBadge({ mode }: { mode: RankingMode }) {
  const { t } = useTranslation()
  const Icon = icons[mode]
  return <span className="ranking-mode-badge" data-mode={mode}><Icon size={15} aria-hidden="true" /> {t(rankingModeName[mode])}</span>
}

export function RankingModeSelector({ value, onChange }: { value: RankingMode; onChange: (mode: RankingMode) => void }) {
  const { t } = useTranslation()
  const preview = value === 'accuracy' ? [examples[1], examples[0]] : examples
  return <fieldset className="ranking-selector">
    <legend>{t('Ranking mode')}</legend>
    <div className="ranking-options">
      {rankingModes.map((mode) => {
        const Icon = icons[mode]
        return <label className="ranking-option" key={mode} data-mode={mode} data-selected={value === mode}>
          <input type="radio" name="rankingMode" value={mode} checked={value === mode} onChange={() => onChange(mode)} />
          <span className="ranking-option-icon"><Icon size={20} aria-hidden="true" /></span>
          <span className="ranking-option-detail">
            <strong>{t(rankingModeName[mode])}</strong>
            <small>{t(mode === 'accuracy' ? 'Recommended for education' : 'Classic competition')}</small>
            <span>{t(descriptions[mode])}</span>
          </span>
          {value === mode && <Check className="ranking-option-check" size={16} aria-hidden="true" />}
        </label>
      })}
    </div>
    <div className="ranking-comparison" aria-live="polite">
      <strong>{t('Ranking preview')}</strong>
      <p>{t(value === 'accuracy' ? 'A quiz with 3 scored questions.' : 'The same answers using different question values.')}</p>
      <ol key={value} aria-label={t('Example standings')}>
        {preview.map((player, index) => <li key={player.id}>
          <span className="ranking-example-place">#{index + 1}</span>
          <span className="ranking-example-player">
            <strong>{t(player.label)}</strong>
            <progress aria-label={t('Accuracy')} value={player.correct} max={3} />
          </span>
          <span className="ranking-example-correct">{player.correct}/3 <small>{t('correct')}</small></span>
          <span className="ranking-example-points">{number(value === 'accuracy' ? player.correct * accuracyPointsPerCorrect : player.points)} <small>{t('pts')}</small></span>
        </li>)}
      </ol>
    </div>
  </fieldset>
}

export function BoardMetricControl({ value, change }: { value: LeaderboardMetric; change: (metric: LeaderboardMetric) => void }) {
  const { t } = useTranslation()
  return <div className="board-metric" role="group" aria-label={t('Leaderboard view')}>
    <button type="button" aria-pressed={value === 'points'} onClick={() => change('points')}>{t('Official Points Leaderboard')}</button>
    <button type="button" aria-pressed={value === 'accuracy'} onClick={() => change('accuracy')}>{t('Accuracy Leaderboard')}</button>
  </div>
}

export function BoardValue({ row, metric }: { row: { score: number; correct: number; questions: number; played: number }; metric: LeaderboardMetric }) {
  const { t } = useTranslation()
  if (metric === 'points') return <>{number(row.score)} {t('pts')}</>
  return <span className="board-accuracy-value">
    <strong>{percent(accuracyRatio(row.correct, row.questions))}</strong>
    <small>{t('{0}/{1} correct · {2} sessions', row.correct, row.questions, row.played)}</small>
  </span>
}
