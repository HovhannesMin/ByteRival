import { useSyncExternalStore } from 'react'
import { Contrast } from 'lucide-react'
import { useTranslation } from './i18n'

const key = 'byterival.theme'
const legacyKey = 'auriqade.theme'
const scheme = matchMedia('(prefers-color-scheme: dark)')
type ThemeChoice = 'system' | 'light' | 'dark'
const listeners = new Set<() => void>()
let finishTransition: number | undefined

function choice(value: string | null | undefined): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system'
}
function current() {
  return choice(document.documentElement.dataset.themeChoice)
}
function apply(value: ThemeChoice) {
  const theme = value === 'system' ? (scheme.matches ? 'dark' : 'light') : value
  const root = document.documentElement
  if (root.dataset.theme && root.dataset.theme !== theme &&
    root.dataset.motion !== 'reduced' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.dataset.themeChanging = 'true'
    clearTimeout(finishTransition)
    finishTransition = window.setTimeout(() => { delete root.dataset.themeChanging }, 280)
    // Commit transition rules before applying the new color tokens.
    getComputedStyle(document.body).getPropertyValue('background-color')
  }
  document.documentElement.dataset.themeChoice = value
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#131326' : '#F5F3FF')
  for (const listener of listeners) listener()
}
function selectTheme(value: ThemeChoice) {
  try { localStorage.setItem(key, value); localStorage.removeItem(legacyKey) } catch { /* The active tab can still change appearance. */ }
  apply(value)
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
scheme.addEventListener('change', () => { if (current() === 'system') apply('system') })
window.addEventListener('storage', (event) => {
  if (event.key === key || event.key === null) apply(choice(event.newValue))
})

export function ThemeControl({ standalone = false }: { standalone?: boolean }) {
  const { t } = useTranslation()
  const value = useSyncExternalStore(subscribe, current)
  const select = <select aria-label={t('Appearance')} value={value}
    onChange={(event) => selectTheme(choice(event.target.value))}>
    <option value="system">{t('System theme')}</option>
    <option value="light">{t('Light mode')}</option>
    <option value="dark">{t('Dark mode')}</option>
  </select>
  return standalone ? select : <label className="theme-control"><Contrast size={16} aria-hidden="true" />{select}</label>
}
