import { useEffect, useId, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { number } from './api'
import { BrandLogo } from './brand'
import { useTranslation } from './i18n'

const paths = [
  'M-64 372 C117 116 247 495 436 298 S691 55 864 190',
  'M-64 388 C116 121 248 508 435 310 S689 74 864 205',
  'M-64 404 C112 127 249 520 436 322 S682 89 864 220',
  'M-64 420 C108 131 250 539 437 335 S686 110 864 235',
  'M-64 436 C102 135 251 546 438 348 S689 123 864 250',
  'M-64 452 C97 142 251 554 441 361 S694 138 864 265',
]
const stars = [[84, 167], [153, 326], [211, 246], [320, 304], [387, 121], [464, 376], [551, 232], [625, 115], [703, 308], [754, 177]]

export function AuroraCount({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (motion.matches || document.documentElement.dataset.motion === 'reduced') {
      setShown(value)
      return
    }
    const began = performance.now()
    let frame: number
    const update = (now: number) => {
      const progress = Math.min(1, (now - began) / 580)
      setShown(progress >= 1 ? value : Math.round(value * (1 - (1 - progress) ** 3)))
      if (progress < 1) frame = requestAnimationFrame(update)
    }
    frame = requestAnimationFrame(update)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return <strong className="aurora-count"><span className="aurora-count-a11y">{number(value)}</span><span aria-hidden="true">{number(shown)}</span></strong>
}

export function AuroraArtwork({ mark = false }: { mark?: boolean }) {
  const { t } = useTranslation()
  const gradient = useId()
  const field = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    let onScreen = false
    const update = () => setVisible(onScreen && !document.hidden)
    if (!field.current) return
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting
      update()
    })
    observer.observe(field.current)
    document.addEventListener('visibilitychange', update)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return <>
    <div ref={field} className="aurora-artwork aurora-live" data-playing={visible && !paused} aria-hidden="true">
      <img src="/brand/aurora-field.svg" alt="" width="800" height="530" />
      <svg className="aurora-motion-field" viewBox="0 0 800 530" preserveAspectRatio="xMidYMid slice">
        <defs><linearGradient id={gradient}>
          <stop stopColor="#b478ff" stopOpacity=".1" /><stop offset=".34" stopColor="#b995ff" />
          <stop offset=".68" stopColor="#82f8dc" /><stop offset="1" stopColor="#ff98c6" stopOpacity=".2" />
        </linearGradient></defs>
        <g className="aurora-waves" stroke={'url(#' + gradient + ')'} fill="none">
          {paths.map((d) => <path key={d} d={d} />)}
        </g>
        <path className="aurora-signal" d={paths[2]} pathLength="100" fill="none" />
        <g className="aurora-stars">
          {stars.map(([x, y], i) => <circle key={x} cx={x} cy={y} r={i % 3 ? '2' : '3.4'} />)}
        </g>
      </svg>
      {mark && <div className="aurora-core"><BrandLogo symbol /></div>}
    </div>
    <button type="button" className="aurora-pause" aria-label={t(paused ? 'Resume Aurora animation' : 'Pause Aurora animation')}
      onClick={() => setPaused(!paused)}>
      {paused ? <Play size={15} /> : <Pause size={15} />}
    </button>
  </>
}
