import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Pause, Play, Sparkles } from 'lucide-react'
import { useTranslation } from './i18n'

const hues = ['164, 128, 255', '105, 228, 204', '200, 168, 255']
const strands = 9
const motionPreference = '(prefers-reduced-motion: reduce)'

export function AnimatedGuestAuroraHero({ title, description, children, label = 'Guest Mode' }: {
  title: string; description: string; label?: string; children?: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const hero = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const phase = useRef(0)
  const [paused, setPaused] = useState(() => sessionStorage.getItem('byterival.guest.motion') === 'paused')
  const [reduced, setReduced] = useState(() => matchMedia(motionPreference).matches)
  useEffect(() => {
    const query = matchMedia(motionPreference)
    const update = () => setReduced(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    const element = hero.current
    const surface = canvas.current
    const draw = surface?.getContext('2d')
    if (!element || !surface || !draw) return
    let width = 0, height = 0, visible = false, frame = 0, lastPaint: number | undefined
    const lineAt = (x: number, i: number) => {
      const position = x / width
      const envelope = Math.sin(Math.PI * (position * .79 + .17))
      return height * (.48 + i * .042) + envelope * height * (
        .16 * Math.sin(position * 7.8 - phase.current * .94 + i * .15)
        + .082 * Math.sin(position * 13 + phase.current * .64 + i * .33))
    }
    function paint() {
      if (!draw || !width || !height) return
      draw.clearRect(0, 0, width, height)
      const gap = Math.max(8, width / 88)
      for (let i = 0; i < strands; i++) {
        draw.beginPath()
        draw.moveTo(0, lineAt(0, i))
        for (let x = gap; x < width; x += gap) draw.lineTo(x, lineAt(x, i))
        draw.lineTo(width, lineAt(width, i))
        const color = hues[i % hues.length]
        draw.strokeStyle = 'rgba(' + color + ', .15)'
        draw.lineWidth = 5
        draw.stroke()
        draw.strokeStyle = 'rgba(' + color + ', .64)'
        draw.lineWidth = 1.05
        draw.stroke()
      }
      for (let particle = 0; particle < 14; particle++) {
        const i = (particle * 5) % strands
        const position = (particle * .071 + phase.current * (.034 + (particle % 3) * .014)) % 1
        const x = position * width
        const y = lineAt(x, i)
        const glow = 8 + (particle % 3) * 2
        const gradient = draw.createRadialGradient(x, y, 0, x, y, glow)
        gradient.addColorStop(0, 'rgba(240,255,255,.96)')
        gradient.addColorStop(.24, 'rgba(' + hues[i % hues.length] + ',.75)')
        gradient.addColorStop(1, 'rgba(' + hues[i % hues.length] + ',0)')
        draw.fillStyle = gradient
        draw.fillRect(x - glow, y - glow, 2 * glow, 2 * glow)
      }
    }
    function size() {
      if (!surface || !draw || width === surface.clientWidth && height === surface.clientHeight) return
      width = surface.clientWidth
      height = surface.clientHeight
      const ratio = Math.min(devicePixelRatio || 1, 1.35)
      surface.width = Math.ceil(width * ratio)
      surface.height = Math.ceil(height * ratio)
      draw.setTransform(ratio, 0, 0, ratio, 0, 0)
      paint()
    }
    function tick(time: number) {
      const delta = lastPaint === undefined ? 34 : time - lastPaint
      if (delta >= 33) {
        phase.current += Math.min(delta, 60) / 1000
        lastPaint = time
        paint()
      }
      frame = requestAnimationFrame(tick)
    }
    function update() {
      if (!element) return
      const active = visible && !paused && !reduced && !document.hidden
      element.dataset.auroraRunning = String(active)
      if (active && !frame) frame = requestAnimationFrame(tick)
      else if (!active && frame) { cancelAnimationFrame(frame); frame = 0; lastPaint = undefined }
    }
    size()
    const resize = new ResizeObserver(size)
    resize.observe(surface)
    const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update() })
    intersection.observe(element)
    document.addEventListener('visibilitychange', update)
    return () => {
      cancelAnimationFrame(frame)
      intersection.disconnect()
      resize.disconnect()
      document.removeEventListener('visibilitychange', update)
      delete element.dataset.auroraRunning
    }
  }, [paused, reduced])
  return <section className="guest-hero" ref={hero} aria-labelledby={id + '-title'}>
    <div className="guest-aura" aria-hidden="true" />
    <canvas ref={canvas} id={id + '-waves'} className="guest-waves" aria-hidden="true" />
    <div className="guest-hero-shade" aria-hidden="true" />
    <div className="guest-hero-copy">
      <span className="guest-kicker"><Sparkles size={15} aria-hidden="true" />{t(label)}</span>
      <h1 id={id + '-title'}>{t(title)}</h1>
      <p>{t(description)}</p>
      {children}
    </div>
    {!reduced && <button type="button" className="button secondary guest-motion-toggle"
      aria-controls={id + '-waves'} onClick={() => {
        sessionStorage.setItem('byterival.guest.motion', paused ? 'playing' : 'paused')
        setPaused(!paused)
      }}>{paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
      {t(paused ? 'Play Aurora' : 'Pause Aurora')}</button>}
  </section>
}
