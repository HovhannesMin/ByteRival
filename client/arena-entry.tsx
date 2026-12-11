import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Check, ChevronDown, GraduationCap, LoaderCircle, Shuffle, UserRound } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { characterGroups, characterNames } from '../shared/characters'
import type { StudentIdentity } from '../shared/practice'
import { AmbientMotionControl, useAmbientMotion } from './ambient-motion'
import { api } from './api'
import { Brand, BrandLogo } from './brand'
import { AccessLink, GuestEntryButton } from './guest-entry'
import { useTranslation } from './i18n'
import { NeuralDigitalArenaBackground } from './neural-background'
import { pinLength, SegmentedPinInput } from './segmented-pin-input'
import { useResource } from './state'
import { ThemeControl } from './theme'
import { Avatar, LanguageSelector, Modal } from './ui'
import './neural-arena.css'

function ArenaCharacterPicker({ value, onChange }: { value?: number; onChange: (id?: number) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const selectionId = useId()
  const close = () => {
    setOpen(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  return <div className="neural-form-field neural-character-picker">
    <button ref={trigger} type="button" className="neural-character-trigger" aria-haspopup="dialog" aria-expanded={open}
      aria-label={t('Choose your character')} aria-describedby={selectionId} onClick={() => setOpen(true)}>
      <span className="neural-character-preview" key={value ?? 'random'}>
        {value === undefined ? <Shuffle size={19} aria-hidden="true" /> : <Avatar value={value} size={34} reaction="join" />}
      </span>
      <span><strong>{t('Choose your character')}</strong><small id={selectionId}>{t(value === undefined ? 'Random character' : characterNames[value])}</small></span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    {open && <Modal title={t('Choose your character')} className="neural-character-modal" close={close}>
      <div className="neural-character-tabs" role="group" aria-label={t('Character categories')}>
        {characterGroups.map((group, index) => <button type="button" className="button secondary" key={group.label}
          aria-pressed={index === category} onClick={() => setCategory(index)}>{t(group.label)}</button>)}
      </div>
      <div className="neural-character-grid" role="group" aria-label={t('Characters')}>
        {characterGroups[category].ids.map((id) => <button type="button" key={id} aria-label={t(characterNames[id])}
          aria-pressed={id === value} onClick={() => onChange(id)}>
          <Avatar key={id === value ? 'selected' : 'idle'} value={id} size={45} reaction={id === value ? 'join' : undefined} />
          <span>{t(characterNames[id])}</span>
          {id === value && <Check className="neural-selected-check" size={14} aria-hidden="true" />}
        </button>)}
      </div>
      <div className="neural-picker-actions">
        <button type="button" className="button secondary" aria-pressed={value === undefined}
          onClick={() => onChange(undefined)}><Shuffle size={16} aria-hidden="true" />{t('Random character')}</button>
        <button type="button" className="button primary" onClick={close}>{t('Done')}</button>
      </div>
    </Modal>}
  </div>
}

function lastRoom() {
  try { return localStorage.getItem('qa.lastRoom') } catch { return null }
}
export function Join() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const supplied = params.get('pin') ?? ''
  const guestLink = params.get('guest') === '1'
  const [pin, setPin] = useState(/^\d{6}$/.test(supplied) ? supplied : '')
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState<'pin' | 'nickname'>()
  const [busy, setBusy] = useState(false)
  const [avatar, setAvatar] = useState<number>()
  const [nickname, setNickname] = useState('')
  const pending = useRef(false)
  const scene = useRef<HTMLElement>(null)
  const sceneId = useId()
  const errorId = useId()
  const nicknameId = useId()
  const motion = useAmbientMotion(scene)
  const account = useResource<{ user: StudentIdentity | null }>('/student/auth')
  const [joinAs, setJoinAs] = useState<'guest' | 'account'>()
  const [access, setAccess] = useState<{ pin: string; mode: 'guest' | 'account' | 'nickname'; answerPolicy: 1 | 2; kind?: 'practice' }>()
  const admission = access?.pin === pin ? access : undefined
  const requiresAccount = admission?.mode === 'account'
  const verified = (requiresAccount || joinAs === 'account' || (admission?.mode === 'nickname' && joinAs !== 'guest' && !guestLink))
    ? account.data?.user : undefined
  const resume = lastRoom()
  useEffect(() => {
    if (pin.length !== pinLength) return
    let current = true
    const check = window.setTimeout(() => {
      void api<Omit<NonNullable<typeof access>, 'pin'>>('/join/' + pin)
        .then((result) => { if (current) setAccess({ pin, ...result }) }, () => {})
    }, 120)
    return () => { current = false; window.clearTimeout(check) }
  }, [pin])
  const studentPath = pin.length === pinLength ? '/student?livePin=' + pin : '/student'

  function clearError() {
    setError('')
    setInvalid(undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const form = event.currentTarget
    const name = nickname.trim()
    clearError()
    if (pin.length !== pinLength) {
      setInvalid('pin')
      setError('Enter all six digits of the game PIN.')
      const field = form.elements.namedItem('pin')
      if (field instanceof HTMLElement) field.focus()
      return
    }
    if (!verified && !name) {
      setInvalid('nickname')
      setError('Choose a nickname to join.')
      const field = form.elements.namedItem('nickname')
      if (field instanceof HTMLElement) field.focus()
      return
    }

    pending.current = true
    setBusy(true)
    try {
      const guestMode = !verified && (guestLink || admission?.mode === 'guest')
      const result = await api<{ id: string; kind?: 'practice' }>('/join', 'POST', {
        pin, nickname: name || undefined, useAccount: Boolean(verified), avatar, guestMode,
      })
      if (result.kind === 'practice') {
        navigate('/student/room/' + result.id)
        return
      }
      try { localStorage.setItem('qa.lastRoom', result.id) } catch { /* Admission already succeeded. */ }
      navigate('/play/' + result.id, { state: { arenaAdmission: result.id } })
    } catch (failure) {
      const message = failure instanceof TypeError ? 'Could not connect to ByteRival. Try again.' : (failure as Error).message
      if (message === 'This PIN is unavailable or the game has ended.') setInvalid('pin')
      if (verified && ['Sign in to your student account.', 'Sign in with a student account verified for this group.'].includes(message)) {
        const fresh = await api<Omit<NonNullable<typeof access>, 'pin'>>('/join/' + pin).catch(() => undefined)
        if (fresh) setAccess({ ...fresh, pin })
        if (fresh?.mode === 'guest') {
          setJoinAs('guest')
          setError('You can continue as a guest. Enter a nickname to join.')
          return
        }
      }
      setError(message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <div className="neural-arena">
    <a className="skip-link" href="#arena-entry-form">{t('Skip to content')}</a>
    <header className="neural-header">
      <Brand />
      <nav aria-label={t('Arena navigation')} className="neural-nav">
        <Link to="/student/practice">{t('Student Portal')}</Link>
        <Link to="/guest">{t('Guest Workspace')}</Link>
        <Link to="/#lecturer-login">{t('Lecturer sign in')}</Link>
      </nav>
      <div className="neural-tools"><LanguageSelector /><ThemeControl /></div>
    </header>

    <main className="neural-stage" ref={scene} data-aurora-running={motion.running}>
      <NeuralDigitalArenaBackground id={sceneId} active={motion.running} />
      <AmbientMotionControl motion={motion} controls={sceneId} className="neural-motion-toggle" />
      <section className="neural-entry-card" aria-labelledby="arena-entry-title">
        <div className="neural-card-heading">
          <span className="neural-emblem"><BrandLogo symbol /></span>
          <div><p className="neural-kicker">{t('Initialize your challenge')}</p><h1 id="arena-entry-title">{t('Enter the arena.')}</h1></div>
        </div>
        <p className="neural-intro">{t('Connect. Compete. Become better.')}</p>

        <form id="arena-entry-form" tabIndex={-1} className="neural-entry-form" noValidate onSubmit={submit}>
          <SegmentedPinInput pin={pin} setPin={(next) => { setPin(next); setJoinAs(undefined); if (error) clearError() }}
            invalid={invalid === 'pin'} describedBy={error && invalid === 'pin' ? errorId : undefined} />
          {verified ? <div className="neural-verified">
            <Avatar value={verified.avatar} size={32} />
            <span>{t('Join as {0}', verified.name)}</span>
          </div> : requiresAccount ? <p role="status">{t('This room requires an authorized student account.')}</p> : <>
            <div className="neural-form-field">
              <label htmlFor={nicknameId}>{t('Nickname')}</label>
              <div className="neural-text-input">
                <UserRound size={19} aria-hidden="true" />
                <input id={nicknameId} name="nickname" required maxLength={40} autoComplete="nickname"
                  aria-invalid={invalid === 'nickname' || undefined} aria-describedby={invalid === 'nickname' ? errorId : undefined}
                  value={nickname} onChange={event => {setNickname(event.target.value); if (error) clearError() }} placeholder={t('Enter your nickname')} />
              </div>
            </div>
            <ArenaCharacterPicker value={avatar} onChange={setAvatar} />
          </>}
          {admission?.mode === 'guest' && !verified && <p role="status">{t('No account required. Join using your nickname.')}</p>}
          {account.data?.user && admission?.mode !== 'account' && <button type="button" className="neural-account-switch text-button"
            onClick={() => { setJoinAs(verified ? 'guest' : 'account'); clearError() }}>
            {t(verified ? admission?.mode === 'guest' ? 'Continue as Guest' : 'Join with a nickname' : 'Use my student account')}
          </button>}
          {error && <p className="form-error neural-join-error" role="alert" id={errorId}>{t(error)}</p>}
          {requiresAccount && !verified ? <Link className="button neural-submit" to={studentPath}>
            {t('Sign in with your student account')}<ArrowRight size={20} aria-hidden="true" />
          </Link> : <button className="button neural-submit" disabled={busy}>
            <span>{t(busy ? 'Connecting…' : admission?.mode === 'guest' && admission.answerPolicy === 2 && !verified ? 'Continue as Guest' : 'Enter Arena')}</span>
            {busy ? <LoaderCircle className="neural-spinner" size={20} aria-hidden="true" /> : <ArrowRight size={20} aria-hidden="true" />}
          </button>}
          <span className="neural-sr-only" role="status">{busy ? t('Connecting…') : ''}</span>
        </form>

        <div className="neural-alternatives">
          <AccessLink to={studentPath} title="Student Account" description="Courses, practice and results." icon={GraduationCap} />
          {pin.length !== pinLength && <GuestEntryButton description="No account needed. Explore and play." />}
        </div>
        {resume && <Link className="neural-resume" to={'/play/' + resume}>{t('Resume your last game')}</Link>}
      </section>
      <footer className="neural-footer">{t('8 Bits. Infinite Possibilities.')}</footer>
    </main>
  </div>
}
