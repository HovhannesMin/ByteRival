import { RankingModeBadge } from './ranking'
import { accuracyRatio } from '../shared/ranking'
import { useRef, useState } from 'react'
import { Maximize, ChevronLeft, ChevronRight, Trophy } from 'lucide-react'
import type { Achievement, PersonalResult, SessionReport } from '../shared/model'
import { number, percent } from './api'
import { PracticeConfetti } from './practice-effects'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { Alert, Avatar, Modal } from './ui'

function Award({ item, reveal }: { item: Achievement; reveal?: number }) {
  const { language } = useTranslation()
  return <li className={reveal !== undefined ? 'award award-reveal' : 'award'}
    style={reveal === undefined ? undefined : { animationDelay: Math.min(reveal, 8) * 85 + 'ms' }}>
    <span className="award-icon" aria-hidden="true">{item.emoji}</span>
    <div><strong>{item.title[language]}</strong><p>{item.description[language]}</p></div>
  </li>
}

function Awards({ items, reveal = false }: { items: Achievement[]; reveal?: boolean }) {
  return <ul className="award-list">
    {items.map((item, index) => <Award key={item.id} item={item} reveal={reveal ? index : undefined} />)}
  </ul>
}

export function PersonalAwards({ room }: { room: string }) {
  const { t } = useTranslation()
  const report = useResource<PersonalResult>('/player/' + room + '/results')
  const row = report.data
  if (!row) return <Alert>{report.error}</Alert>
  const items = row.performance?.achievements ?? []
  return <section className="personal-awards aurora-award-scene">
    {items.length > 0 && <PracticeConfetti />}
    <div className="personal-awards-title">
      <Avatar value={row.avatar} size={86} reaction="win" />
      <div><span className="eyebrow">{t('Your final result')}</span><h2>{row.name}</h2></div>
    </div>
    <div className="personal-awards-stats">
      <b>#{row.rank} · {number(row.score)} {t('pts')}</b>
      <RankingModeBadge mode={row.rankingMode} />
      <span>{row.correct}/{row.questions} · {percent(row.questions ? row.correct / row.questions : 0)} {t('accuracy')}</span>
      {row.performance && <span>{t('Longest streak')}: {row.performance.longestStreak}</span>}
    </div>
    {items.length > 0 && <>
      <h3>{t('You earned {0} achievements!', items.length)}</h3>
      <Awards items={items} reveal />
    </>}
  </section>
}

export function LecturerAwards({ report }: { report: SessionReport }) {
  const { t } = useTranslation()
  const [sort, setSort] = useState('rank')
  const [present, setPresent] = useState<number>()
  const full = useRef<HTMLElement>(null)
  const value = (row: SessionReport['rankings'][number]) => {
    if (sort === 'score') return -row.score
    if (sort === 'accuracy') return -accuracyRatio(row.correct, row.questions)
    if (sort === 'streak') return -(row.performance?.longestStreak ?? 0)
    if (sort === 'awards') return -(row.performance?.achievements.length ?? 0)
    return row.rank
  }
  const rows = [...report.rankings].sort((a, b) => value(a) - value(b) || a.rank - b.rank)
  const picked = present === undefined ? undefined : rows[present]
  const items = (row: SessionReport['rankings'][number]) => row.performance?.achievements ?? []
  return <section className="panel session-awards">
    <div className="section-head">
      <h2><Trophy size={20} /> {t('Session achievements')}</h2>
      <div className="header-actions">
        <label>{t('Sort results')}
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            {([['rank', 'Final rank'], ['score', 'Score'], ['accuracy', 'Accuracy'], ['streak', 'Longest streak'], ['awards', 'Achievement count']]).map(([id, label]) =>
              <option key={id} value={id}>{t(label)}</option>)}
          </select>
        </label>
        <button className="button secondary" disabled={!rows.length} onClick={() => setPresent(0)}><Maximize size={16} /> {t('Classroom presentation')}</button>
      </div>
    </div>
    <ol className="award-ranking">
      {rows.map((row) => <li key={row.id}>
        <div className="award-player">
          <b>#{row.rank}</b><Avatar value={row.avatar} />
          <strong>{row.name}</strong><b>{number(row.score)} {t('pts')}</b>
          <small>{row.correct}/{row.questions} · {percent(accuracyRatio(row.correct, row.questions))} · {t('Longest streak')}: {row.performance?.longestStreak ?? '—'}</small>
        </div>
        {items(row).length > 0 && <Awards items={items(row).slice(0, 1)} />}
        {items(row).length > 1 && <details>
          <summary>{t('More achievements ({0})', items(row).length - 1)}</summary>
          <Awards items={items(row).slice(1)} />
        </details>}
      </li>)}
    </ol>
    {picked && present !== undefined && <Modal title={t('Classroom presentation')} close={() => {
      if (document.fullscreenElement === full.current) void document.exitFullscreen()
      setPresent(undefined)
    }}>
      <section className="arena award-presentation" ref={full} key="presenter">
        <div key={picked.id} className="award-reveal aurora-award-scene">
          {items(picked).length > 0 && <PracticeConfetti />}
          <Avatar value={picked.avatar} size={122} reaction="win" />
          <h2>#{picked.rank} · {picked.name}</h2>
          <p>{number(picked.score)} {t('pts')} · {picked.correct}/{picked.questions} · {t('Longest streak')}: {picked.performance?.longestStreak ?? '—'}</p>
          <Awards items={items(picked)} reveal />
        </div>
        <div className="header-actions">
          <button className="button secondary" aria-label={t('Previous student')} disabled={present === 0} onClick={() => setPresent(present - 1)}><ChevronLeft size={18} /></button>
          <span>{present + 1} / {rows.length}</span>
          <button className="button secondary" aria-label={t('Next student')} disabled={present >= rows.length - 1} onClick={() => setPresent(present + 1)}><ChevronRight size={18} /></button>
          <button className="button secondary" onClick={() => void full.current?.requestFullscreen?.().catch(() => {})}><Maximize size={16} /> {t('Toggle fullscreen')}</button>
          <button className="button secondary" onClick={() => setPresent(undefined)}>{t('Close')}</button>
        </div>
      </section>
    </Modal>}
  </section>
}
