import { useId, useRef, type ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { AmbientMotionControl, useAmbientMotion } from './ambient-motion'
import { AuroraWaveCanvas } from './aurora-wave-canvas'
import { NeuralConstellation } from './neural-decoration'
import { useTranslation } from './i18n'

export function AnimatedGuestAuroraHero({ title, description, children, label = 'Guest Mode' }: {
  title: string; description: string; label?: string; children?: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const hero = useRef<HTMLElement>(null)
  const motion = useAmbientMotion(hero)
  return <section className="guest-hero" ref={hero} aria-labelledby={id + '-title'} data-aurora-running={motion.running}>
    <div className="guest-aura" aria-hidden="true" />
    <AuroraWaveCanvas id={id + '-waves'} className="guest-waves" active={motion.running} />
    <NeuralConstellation className="guest-constellation" />
    <div className="guest-hero-shade" aria-hidden="true" />
    <div className="guest-hero-copy">
      {label && <span className="guest-kicker"><Sparkles size={15} aria-hidden="true" />{t(label)}</span>}
      <h1 id={id + '-title'}>{t(title)}</h1>
      <p>{t(description)}</p>
      {children}
    </div>
    <AmbientMotionControl motion={motion} controls={id + '-waves'} className="guest-motion-toggle" aurora />
  </section>
}
