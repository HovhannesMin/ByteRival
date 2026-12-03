import { ArrowUpRight, Sparkles, type LucideIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from './api'
import { useTranslation } from './i18n'
import { Alert } from './ui'

export function GuestEntryButton({ to = '/guest', onEnter, description }: {
  to?: string; onEnter?: () => void; description?: string
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const label = t(busy ? 'Please wait…' : 'Continue as Guest')
  const detail = useId()
  return <div className="guest-entry-action">
    <button type="button" className={description ? 'button secondary access-guest-button' : 'button primary'} disabled={busy}
      aria-label={label} aria-describedby={description ? detail : undefined} onClick={async () => {
      setBusy(true)
      setError('')
      try { await api('/guest/session', 'POST'); if (onEnter) onEnter(); else navigate(to) }
      catch (failure) {
        const message = (failure as Error).message
        setError(import.meta.env.DEV && message === 'Sign in to continue.'
          ? 'This preview is using an older server. Open the Guest Workspace preview.'
          : message)
      }
      finally { setBusy(false) }
    }}><Sparkles size={19} aria-hidden="true" />{description ? <span className="access-guest-label">
      <strong>{label}</strong><small id={detail}>{t(description)}</small></span> : label}
      <ArrowUpRight size={16} aria-hidden="true" /></button>
    <Alert>{t(error)}</Alert>
  </div>
}

export function AccessLink({ to, title, description, icon: Icon }: {
  to: string; title: string; description: string; icon: LucideIcon
}) {
  const { t } = useTranslation()
  return <Link className="access-link" to={to}><Icon size={20} aria-hidden="true" />
    <span><strong>{t(title)}</strong><small>{t(description)}</small></span>
    <ArrowUpRight size={15} aria-hidden="true" /></Link>
}
