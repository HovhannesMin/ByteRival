import { setLanguage, useTranslation, type Language } from './i18n'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Check, ChevronRight, FileImage, Globe2, Inbox, X } from 'lucide-react'
import { upload } from './api'
import type { CodeLanguage, Course } from '../shared/model'

export const avatarNames = [
  'Ember',
  'Bamboo',
  'Byte',
  'Orbit',
  'Pixel',
  'Sprout',
  'Pip',
  'Chomp',
  'Bubbles',
  'Luna',
  'Momo',
  'Merlin',
  'Boo',
  'Blaze',
  'Prism',
  'Coral',
  'Wisdom',
  'Maple',
  'Clover',
  'Nova',
]
export function Avatar({
  value,
  size = 46,
  animate = false,
  className = '',
  reaction,
}: {
  value: number
  size?: number
  animate?: boolean
  className?: string
  reaction?: 'join' | 'correct' | 'retry' | 'streak' | 'rank' | 'win'
}) {
  return (
    <img
      aria-hidden="true"
      className={`avatar ${reaction ? 'avatar-' + reaction : animate ? 'floating' : ''} ${className}`}
      style={{ width: size, height: size }}
      src={`/assets/emoji/${value >= 0 && value < 30 ? value : 0}.png`}
      decoding="async"
      alt=""
    />
  )
}
export function Brand({ to = '/' }: { to?: string }) {
  return (
    <Link className="brand" to={to}>
      <img src="/assets/mark.svg" alt="" width="35" height="35" />
      <span>
        QuizArena<span className="brand-dot">.</span>
      </span>
    </Link>
  )
}
export function LanguageSelector() {
  const { language, t } = useTranslation()
  return (
    <label className="language-selector">
      <Globe2 size={17} aria-hidden="true" />
      <select
        aria-label={t('Language')}
        value={language}
        onChange={(event) => setLanguage(event.target.value as Language)}
      >
        <option value="en" lang="en">
          English
        </option>
        <option value="hy" lang="hy">
          Հայերեն
        </option>
      </select>
    </label>
  )
}

export function Header({
  title,
  description,
  actions,
  breadcrumb,
}: {
  title: string
  description?: string
  actions?: ReactNode
  breadcrumb?: ReactNode
}) {
  return (
    <header className="page-header">
      <div>
        {breadcrumb && <div className="breadcrumbs">{breadcrumb}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="header-actions">{actions}</div>}
    </header>
  )
}
export function SeeAll({ children, to }: { children: ReactNode; to: string }) {
  return (
    <Link className="see-all" to={to}>
      {children}
      <ChevronRight size={15} />
    </Link>
  )
}
export function Empty({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="empty">
      <Inbox size={29} aria-hidden="true" />
      <h3>{title}</h3>
      {description && <p>{t(description)}</p>}
      {children}
    </div>
  )
}
export function Alert({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return children ? (
    <p role="alert" className="form-error">
      {typeof children === 'string' ? t(children) : children}
    </p>
  ) : null
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="icon-button" aria-label={t('Close dialog')} onClick={close}>
          <X size={19} />
        </button>
      </header>
      {children}
    </dialog>
  )
}
export function UploadInput({
  label,
  value,
  onChange,
}: {
  label: string
  value?: string | null
  onChange: (url: string | null) => void
}) {
  const { t } = useTranslation()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="upload-field">
      <label>
        {label}
        <span className="upload-control">
          <FileImage size={17} />
          <span>
            {busy ? t('Uploading…') : value ? t('Replace image') : t('Choose PNG, JPEG or WebP')}
          </span>
          <input
            disabled={busy}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              setBusy(true)
              setMessage('')
              try {
                onChange(await upload(file))
              } catch (error) {
                setMessage((error as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          />
        </span>
      </label>
      {value && (
        <div className="upload-preview">
          <img src={value} alt={t('Uploaded preview')} />
          <button
            type="button"
            className="icon-button"
            aria-label={t('Remove {0}', label.toLowerCase())}
            onClick={() => onChange(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      <Alert>{message}</Alert>
    </div>
  )
}
export function CourseArt({ course }: { course: Pick<Course, 'title' | 'cover' | 'artwork'> }) {
  return (
    <img className="course-art" src={course.cover || `/assets/courses/${course.artwork}.svg`} alt="" />
  )
}
export function ExternalCourse({ url }: { url: string }) {
  const { t } = useTranslation()
  return (
    <a className="button secondary" href={url} target="_blank" rel="noreferrer">
      {t('Course website')} <ArrowUpRight size={15} />
    </a>
  )
}
export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'live' | 'neutral' | 'purple' | 'amber'
}) {
  return (
    <span className={`badge ${tone}`}>
      {tone === 'live' && <span className="status-dot" />}
      {children}
    </span>
  )
}
export function Copy({ value, label }: { value: string; label: string }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="button secondary"
      onClick={async () => {
        if (navigator.clipboard && isSecureContext) await navigator.clipboard.writeText(value)
        else {
          const input = document.createElement('textarea')
          input.value = value
          document.body.append(input)
          input.select()
          const done = document.execCommand('copy')
          input.remove()
          if (!done) return
        }
        setCopied(true)
        setTimeout(() => setCopied(false), 1600)
      }}
    >
      {copied ? (
        <>
          <Check size={16} /> {t('Copied')}
        </>
      ) : (
        label
      )}
    </button>
  )
}

export function QuestionCode({ code, language, inline = false }: { code: string; language?: CodeLanguage; inline?: boolean }) {
  const Block = inline ? 'span' : 'pre'
  const pattern = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/[^\n]*|#[^\n]*|--[^\n]*|<!--.*?-->|<\/?[\w:-]+|\b(?:const|let|var|function|return|class|new|if|else|elif|await|async|import|from|export|true|false|null|None|def|print|for|in|while|public|private|static|int|void|using|namespace|echo|fi|then|SELECT|FROM|WHERE|JOIN|INSERT|UPDATE|VALUES|GROUP|ORDER|BY|display|color|position)\b|\b\d+(?:\.\d+)?\b)/gi
  return <Block className={`code-snippet numbered-code ${inline ? 'inline-code' : ''}`}>
    {language && <span className="code-language">{language}</span>}
    <code>
      {code.split('\n').map((line, index) => <span className="code-line" key={index}>
        <span className="code-number" aria-hidden="true">{index + 1}</span>
        <span>{(language === 'Plain text' ? [line] : line.split(pattern)).map((part, i) => <span key={i}
          className={i % 2 ? /^(?:\/\/|#|--|<!--)/.test(part) ? 'code-comment' : /^['"]/.test(part) ? 'code-string' : 'code-token' : undefined}>
          {part}
        </span>)}</span>
      </span>)}
    </code>
  </Block>
}
