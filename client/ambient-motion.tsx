import { useEffect, useState, type RefObject } from 'react'
import { Pause, Play } from 'lucide-react'
import { useTranslation } from './i18n'

const storageKey = 'byterival.aurora.motion'
const reduceQuery = '(prefers-reduced-motion: reduce)'

export function useAmbientMotion(region: RefObject<HTMLElement | null>) {
  const [paused, setPaused] = useState(() => {
    try { return (localStorage.getItem(storageKey) ?? sessionStorage.getItem('byterival.guest.motion')) === 'paused' }
    catch { return false }
  })
  const [reduced, setReduced] = useState(() => matchMedia(reduceQuery).matches)
  const [visible, setVisible] = useState(false)
  const [foreground, setForeground] = useState(() => !document.hidden)
  useEffect(() => {
    const node = region.current
    if (!node) return
    const query = matchMedia(reduceQuery)
    const motion = () => setReduced(query.matches || document.documentElement.dataset.motion === 'reduced' || document.documentElement.dataset.auroraMotion === 'reduced')
    motion()
    query.addEventListener('change', motion)
    const root = new MutationObserver(motion)
    root.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion','data-aurora-motion'] })

    const visibility = () => setForeground(!document.hidden)
    document.addEventListener('visibilitychange', visibility)
    const intersection = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    intersection.observe(node)
    return () => {
      query.removeEventListener('change', motion)
      root.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      intersection.disconnect()
    }
  }, [region])
  function toggle() {
    const next = !paused
    try { localStorage.setItem(storageKey, next ? 'paused' : 'playing') } catch { /* This tab can still pause. */ }
    setPaused(next)
  }
  return { paused, reduced, running: !paused && !reduced && visible && foreground, toggle }
}

export function AmbientMotionControl({ motion, controls, className = '', aurora = false }: {
  motion: ReturnType<typeof useAmbientMotion>; controls: string; className?: string; aurora?: boolean
}) {
  const { t } = useTranslation()
  if (motion.reduced) return null
  const label = motion.paused ? t(aurora ? 'Play Aurora' : 'Resume animation') : t(aurora ? 'Pause Aurora' : 'Pause animation')
  return <button type="button" className={'button secondary ' + className} aria-controls={controls} onClick={motion.toggle} title={label}>
    {motion.paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
    <span>{label}</span>
  </button>
}
