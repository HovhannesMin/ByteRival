import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, MailCheck } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { api } from './api'
import { Brand } from './brand'
import { AnimatedGuestAuroraHero } from './guest-aurora'
import { useTranslation } from './i18n'
import { useResource } from './state'
import { ThemeControl } from './theme'
import { Alert, LanguageSelector } from './ui'
import './account-entry.css'

const signIn = (lecturer: boolean) => lecturer ? '/#lecturer-login' : '/student'
const passwordName = 'Password'
type Capabilities = { independent:boolean; lecturerApplications:boolean; email:boolean }
export const useAccountCapabilities = () => useResource<Capabilities>('/account/capabilities')
function Frame({ title, children }: { title:string; children:ReactNode }) {
  const { t } = useTranslation()
  return <div className="universe">
    <a className="skip-link" href="#account-main">{t('Skip to content')}</a>
    <header className="universe-bar"><Brand /><div className="universe-tools"><LanguageSelector /><ThemeControl /></div></header>
    <main id="account-main" className="universe-content universe-entry account-entry">
      <AnimatedGuestAuroraHero label="" title="Your ByteRival account" description="Sign in, verify your email, or restore access securely." />
      <section className="panel universe-auth" aria-labelledby="account-title">
        <MailCheck aria-hidden size={28} />
        <h2 id="account-title">{t(title)}</h2>
        {children}
      </section>
    </main>
  </div>
}

export function PasswordFields({ current = false }: { current?:boolean }) {
  const { t } = useTranslation()
  return <>
    {current && <label>{t('Current password')}<input type="password" name="current" autoComplete="current-password" maxLength={128} required /></label>}
    <label>{t(passwordName)}<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
    <label>{t('Repeat password')}<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
  </>
}
export function AccountEntry() {
  const { t } = useTranslation()
  const page = useLocation()
  const registration = page.pathname === '/account/verify/student-registration'
  const apply = page.pathname.endsWith('/apply')
  const resend = page.pathname === '/account/lecturer/resend'
  const forgot = page.pathname.includes('/forgot/')
  const reset = page.pathname.includes('/reset/')
  const lecturer = apply || resend || page.pathname.endsWith('/lecturer')
  const role = lecturer ? 'lecturer' : 'student'
  const change = page.pathname.includes('/change/')
  const verify = !apply && !resend && !forgot && !reset && !change
  const [token,setToken] = useState('')
  const [error,setError] = useState('')
  const [done,setDone] = useState(false)
  const [busy,setBusy] = useState(false)
  const [recipient,setRecipient] = useState('')
  const capabilities = useAccountCapabilities()
  useEffect(() => {
    const raw = new URLSearchParams(page.hash.slice(1)).get('token')
    const saved = window.history.state?.byteRivalVerification
    setToken(raw ?? (saved?.path === page.pathname ? saved.token : ''))
    if (raw) window.history.replaceState({ ...window.history.state, byteRivalVerification: { path: page.pathname, token: raw } },
      '', page.pathname + page.search)
    setDone(false)
    setError('')
    setRecipient('')
  },[page.pathname,page.search,page.hash])
  const title = apply ? 'Apply as a lecturer' : resend ? 'Resend verification email' : forgot ? 'Forgot password' : reset ? 'Reset your password'
    : change ? 'Change password' : 'Verify your email'
  const missing = (verify || reset) && !/^[A-Za-z0-9_-]{43}$/.test(token)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    const { manualToken,...data } = fields
    const proof = String(manualToken ?? token).trim()
    if ('confirmPassword' in data && data.password !== data.confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (apply) await api('/account/apply','POST',data)
      else if (resend) await api('/account/verify/lecturer/resend','POST',data)
      else if (forgot) await api('/account/forgot/'+role,'POST',data)
      else if (reset) await api('/account/reset/'+role,'POST',{...data,token})
      else if (change) await api('/password','PUT',data)
      else if (registration) await api('/student/register/email/verify','POST',{ ...data, token:proof })
      else await api('/account/verify/'+role,'POST',{ ...data,token })
      if (verify || reset) window.history.replaceState({ ...window.history.state, byteRivalVerification: undefined }, '', page.pathname + page.search)
      setRecipient(String(data.email ?? ''))
      setDone(true)
      form.reset()
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  const result = apply || resend ? 'Check your email for a verification link if your application is eligible.'
    : forgot ? 'If an eligible account uses that address, you will receive a password reset link.'
    : verify && lecturer ? 'Email verified. Your lecturer application is awaiting administrator approval.'
    : verify ? 'Email verified. Your student account is ready.'
    : 'Password updated. Sign in with your new password.'
  return <Frame title={title}>
    {done ? <>
      <p role="status">{t(result)}</p>
      {verify && !lecturer ? <Link className="button primary" to={registration ? '/student/enrollment' : '/student'}>{t('Open Student Portal')}</Link>
        : <Link className="button primary" to={signIn(lecturer)}>{t('Sign in')}</Link>}
      {apply && <Link className="button secondary" to="/account/lecturer/resend">{t('Resend verification email')}</Link>}
      {(resend || forgot) && <button className="button secondary" onClick={() => setDone(false)}>{t('Start again or request a new link')}</button>}
    </> : <>
      {missing && !registration ? <Alert>{t('This link is invalid, expired, or already used.')}</Alert> : null}
      {verify && <p>{t('Confirm only if you requested this email from ByteRival.')}</p>}
      {apply && <p>{t('Verify your email to submit your application for review.')}</p>}
      {(!missing || registration) && <form className="form-stack" onSubmit={submit}>
        {registration && missing && <label>{t('Code from your verification email')}
          <input name="manualToken" autoCapitalize="none" autoCorrect="off" spellCheck={false} minLength={43} maxLength={43} required />
        </label>}
        {apply && <>
          <label>{t('First name')}<input name="first_name" autoComplete="given-name" maxLength={60} required /></label>
          <label>{t('Last name')}<input name="last_name" autoComplete="family-name" maxLength={60} required /></label>
          <label>{t('Organization (optional)')}<input name="organization" autoComplete="organization" maxLength={120} /></label>
        </>}
        {(apply || resend || forgot) && <label>{t('Email address')}<input name="email" type="email" autoComplete="email" maxLength={200} defaultValue={recipient} required /></label>}
        {(apply || reset || change || (verify && !lecturer && !registration)) && <PasswordFields current={change} />}
        {registration && <label>{t('Registration password')}<input name="password" type="password"
          autoComplete="current-password" minLength={12} maxLength={128} required /></label>}
        {verify && lecturer && <label>{t('Application password')}<input name="password" type="password"
          autoComplete="current-password" maxLength={128} required /></label>}
        {(apply || resend) && capabilities.data && !capabilities.data.lecturerApplications && <Alert>{t(capabilities.data.email ? 'Lecturer registration is currently closed.' : 'Account email is temporarily unavailable.')}</Alert>}
        <button className="button primary" disabled={busy || ((apply || resend) && !capabilities.data?.lecturerApplications)}>
          {t(busy ? 'Please wait…' : apply ? 'Submit application' : resend ? 'Resend verification email' : forgot ? 'Send reset link' : reset || change ? 'Save password' : 'Verify email')}
        </button>
      </form>}
      <Alert>{t(error)}</Alert>
      {(verify || reset) && (missing || error) && <Link className="button secondary" to={reset ? '/account/forgot/'+role : lecturer ? '/account/lecturer/resend' : registration ? '/student/register' : '/student/activate'}>
        {t('Start again or request a new link')}
      </Link>}
      {apply && <Link to="/account/lecturer/resend">{t('Resend verification email')}</Link>}
      <Link className="account-return" to={signIn(lecturer)}><ArrowLeft size={16} />{t('Back to sign in')}</Link>
    </>}
  </Frame>
}
