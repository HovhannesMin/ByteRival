import { useRef, useState } from 'react'
import { matchPath, NavLink, useLocation } from 'react-router-dom'
import {
  BookOpen, BrainCircuit, ChartNoAxesCombined, ChevronDown, Code2, FileCheck2, Gamepad2, GraduationCap, House,
  LayoutGrid, Presentation, Radio, Settings, Signal, SquareTerminal, Trophy, Users, type LucideIcon,
} from 'lucide-react'
import type { LearningModule } from '../shared/learning-modules'
import { useLearningFlags } from './learning-context'
import { useTranslation } from './i18n'
import './student-navigation.css'

type Destination = { label: string; path: string; icon: LucideIcon; feature?: LearningModule }
const overview = { label: 'Overview', path: '/student', icon: House }
const settings = { label: 'Settings', path: '/student/settings', icon: Settings }
const groups: { label: string; tone: string; icon: LucideIcon; links: Destination[] }[] = [
  { label: 'Learn', tone: 'learn', icon: BookOpen, links: [
    { label: 'Quiz Library', path: '/student/library', icon: BookOpen },
    { label: 'Practice Arena', path: '/student/practice', icon: Gamepad2 },
    { label: 'AI Quiz Studio', path: '/student/quiz-studio', icon: BrainCircuit, feature: 'quizAi' },
    { label: 'My Quizzes', path: '/student/my-quizzes', icon: LayoutGrid, feature: 'quizAi' },
    { label: 'AI Interview', path: '/student/interview', icon: BrainCircuit, feature: 'interview' },
    {label:'Code Universe',path:'/student/universe',icon:SquareTerminal},
    { label: 'ByteRival Code', path: '/student/code', icon: Code2, feature: 'code' },
  ] },
  { label: 'Live quizzes', tone: 'live', icon: Radio, links: [
    { label: 'Join Game', path: '/join', icon: Signal },
    { label: 'Host a Live Quiz', path: '/student/live', icon: Presentation },
    {label:'Live competitions',path:'/student/sprints',icon:SquareTerminal},
    { label: 'Code Battle', path: '/student/code-battle', icon: SquareTerminal },
    { label: 'Join a Group', path: '/student/enrollment', icon: Users },
  ] },
  { label: 'Progress', tone: 'progress', icon: ChartNoAxesCombined, links: [
    { label: 'My Results', path: '/student/results', icon: FileCheck2 },
    { label: 'Monthly Leaderboard', path: '/student/leaderboard', icon: Trophy },
    { label: 'Learning Analytics', path: '/student/analytics', icon: ChartNoAxesCombined, feature: 'analytics' },
  ] },
]

export function StudentNavigation() {
  const { t } = useTranslation()
  const location = useLocation()
  const features = useLearningFlags()
  const toggle = useRef<HTMLButtonElement>(null)
  const [openedAt, setOpenedAt] = useState<string | null>(null)
  const open = openedAt === location.key
  const visible = groups.map(group => ({ ...group, links: group.links.filter(({ feature }) => !feature || features[feature]) }))
  const current = [overview, settings, ...visible.flatMap(group => group.links)]
    .find(({ path }) => matchPath({ path, end: path === overview.path }, location.pathname))

  function link({ label, path, icon: Icon }: Destination) {
    return <NavLink className="student-nav-link" to={path} key={path} end={path === overview.path} onClick={event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (open && toggle.current?.getClientRects().length) toggle.current.focus({ preventScroll: true })
      setOpenedAt(null)
    }}>
      <span className="student-nav-icon"><Icon size={17} strokeWidth={1.9} aria-hidden="true" /></span>
      <span>{t(label)}</span>
    </NavLink>
  }

  return <div className="student-nav" onKeyDown={event => {
    if (event.key !== 'Escape' || !open || !toggle.current?.getClientRects().length) return
    event.stopPropagation()
    setOpenedAt(null)
    toggle.current.focus()
  }}>
    <button className="student-nav-toggle" type="button" ref={toggle} aria-label={t('Student navigation')}
      aria-controls="student-navigation" aria-expanded={open} onClick={() => setOpenedAt(open ? null : location.key)}>
      <span className="student-nav-icon"><LayoutGrid size={19} aria-hidden="true" /></span>
      <span><strong>{t('Student navigation')}</strong>{current && <span>{t(current.label)}</span>}</span>
      <ChevronDown size={18} className="student-nav-chevron" aria-hidden="true" />
    </button>
    <nav id="student-navigation" aria-label={t('Student navigation')} className="student-nav-panel" data-open={open}>
      <div className="student-nav-top">
        <div className="student-nav-title"><GraduationCap size={19} aria-hidden="true" /> {t('Student Portal')}</div>
        <div className="student-nav-shortcuts">{link(overview)}{link(settings)}</div>
      </div>
      <div className="student-nav-groups">
        {visible.map(({ label, tone, icon: Icon, links }) => <section className="student-nav-group" data-tone={tone} key={tone}>
          <h2><Icon size={15} aria-hidden="true" /> {t(label)}</h2>
          <ul>{links.map(destination => <li key={destination.path}>{link(destination)}</li>)}</ul>
        </section>)}
      </div>
    </nav>
  </div>
}
