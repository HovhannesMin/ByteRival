import { Brand } from './brand'
import { ThemeControl } from './theme'
import { useEffect, useRef, useState } from 'react'
import { QrCode } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { api, date, number } from './api'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { Alert, Avatar, Copy, LanguageSelector, Modal } from './ui'

type Share = { url: string | null; showAll: boolean; month: string | null }
type Row = { rank: number; name: string; avatar: number; score: number; played: number }
type SharedBoard = { group: string; course: string; month: string | null; checkedAt: number; showAll: boolean; rows: Row[] }

export function ShareLeaderboard({ group, name, course, month }: { group: string; name?: string; course?: string; month?: string }) {
  const { t } = useTranslation()
  const [opened, setOpened] = useState(false)
  return <>
    <button type="button" className="button secondary" onClick={() => setOpened(true)}>
      <QrCode size={17} /> {t('Share leaderboard')}
    </button>
    {opened && <ShareDialog group={group} name={name} course={course} month={month} close={() => setOpened(false)} />}
  </>
}

function ShareDialog({ group, name, course, month, close }: { group: string; name?: string; course?: string; month?: string; close: () => void }) {
  const { t } = useTranslation()
  const path = '/groups/' + group + '/leaderboard-share'
  const initial = useResource<Share>(path)
  const [changed, setChanged] = useState<Share>()
  const [error, setError] = useState('')
  const [qr, setQr] = useState<{ url: string; image: string }>()
  const [busy, setBusy] = useState(false)
  const [present, setPresent] = useState(false)
  const share = changed ?? initial.data
  const code = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let current = true
    const url = share?.url
    if (!url) return
    void import('qrcode').then(({ default: qrcode }) => qrcode.toDataURL(url, { width: 450, margin: 3, errorCorrectionLevel: 'M' }))
      .then((image) => { if (current) setQr({ url, image }) })
      .catch(() => { if (current) setError('QR code could not be generated.') })
    return () => { current = false }
  }, [share?.url])
  async function update(enabled: boolean, showAll = false, rotate = false, scope?: string | null) {
    setBusy(true)
    setError('')
    try { setChanged(await api<Share>(path, 'PUT', { enabled, showAll, rotate, month: scope })) }
    catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  const image = qr && qr.url === share?.url ? qr.image : undefined
  return <Modal title={t('Share leaderboard')} close={close}>
    <div className="form-stack">
      <strong>{[course, name].filter(Boolean).join(' · ')}</strong>
      <p>{t('Anyone with the active link can view this group’s shared rankings.')}</p>
      <Alert>{error || initial.error}</Alert>
      {share && !share.url && <button className="button primary" disabled={busy} onClick={() => void update(true, false, false, month ?? null)}>{t('Enable sharing')}</button>}
      {share?.url && <>
        <p>{share.month || t('All-time')}</p>
        {(month ?? null) !== share.month && <button className="button secondary" disabled={busy}
          onClick={() => void update(true, share.showAll, true, month ?? null)}>{t(month ? 'Share selected month' : 'Share all-time rankings')}</button>}
        <div ref={code} className={present ? 'share-qr share-qr-full' : 'share-qr'}>
          {image && <img src={image} alt={t('Scan to open the group leaderboard')} />}
          {present && <button className="button secondary" onClick={() => {
            setPresent(false)
            if (document.fullscreenElement) void document.exitFullscreen()
          }}>{t('Close')}</button>}
        </div>
        <input readOnly aria-label={t('Leaderboard link')} value={share.url} onFocus={(event) => event.target.select()} />
        <div className="header-actions">
          <Copy value={share.url} label={t('Copy link')} />
          {image && <a className="button secondary" href={image} download="byterival-leaderboard.png">{t('Download QR code')}</a>}
          <a className="button secondary" href={share.url} target="_blank" rel="noopener noreferrer">{t('Open leaderboard')}</a>
          <button className="button secondary" disabled={!image} onClick={() => {
            setPresent(true)
            void code.current?.requestFullscreen?.().catch(() => {})
          }}>{t('Present QR code')}</button>
        </div>
        <label className="checkbox-label">
          <input type="checkbox" checked={share.showAll} disabled={busy}
            onChange={(event) => void update(true, event.target.checked)} />
          {t('Share full rankings')}
        </label>
        <div className="header-actions">
          <button className="button secondary" disabled={busy} onClick={() => void update(true, share.showAll, true)}>{t('Regenerate link')}</button>
          <button className="button secondary" disabled={busy} onClick={() => void update(false)}>{t('Revoke link')}</button>
        </div>
      </>}
    </div>
  </Modal>
}

export function SharedLeaderboard() {
  const { t } = useTranslation()
  const { token = '' } = useParams()
  const source = useResource<SharedBoard>('/shared-leaderboard/' + encodeURIComponent(token))
  useEffect(() => {
    const robots = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex, nofollow' })
    const referrer = Object.assign(document.createElement('meta'), { name: 'referrer', content: 'no-referrer' })
    document.head.append(robots, referrer)
    return () => { robots.remove(); referrer.remove() }
  }, [])
  return <main className="arena shared-board">
    <header className="arena-top"><Brand to="/join" /><div className="arena-top-right"><LanguageSelector /><ThemeControl /></div></header>
    <div className="shared-board-content">
      <p className="eyebrow">{source.data?.course}</p>
      <h1>{source.data?.group ?? t('Group leaderboard')}</h1>
      <Alert>{source.error}</Alert>
      {source.data && <>
        <p>{t(source.data.showAll ? 'Full rankings' : 'Top 5 students')} · {t('Last checked {0}', date(source.data.checkedAt))}{source.data.month && ' · ' + source.data.month}</p>
        <ol className="shared-board-rows">
          {source.data.rows.map((row) => <li key={row.rank} className={`shared-rank shared-rank-${row.rank}`}>
            <b>#{row.rank}</b><Avatar value={row.avatar} />
            <div><strong>{row.name}</strong><small>{t('{0} ranked quizzes', row.played)}</small></div>
            <b>{number(row.score)} {t('pts')}</b>
          </li>)}
        </ol>
        {!source.data.rows.length && <p>{t('No ranked results yet')}</p>}
      </>}
    </div>
  </main>
}
