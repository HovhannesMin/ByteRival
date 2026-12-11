import { useRef, useSyncExternalStore, type ReactNode } from 'react'
import { Activity, Braces, Network, SlidersHorizontal, Sparkles, Waves } from 'lucide-react'
import { useAmbientMotion } from './ambient-motion'
import { useTranslation } from './i18n'
import './aurora-experience.css'

import { motionChoice, motionKey, setMotion, snapshot, subscribe } from './aurora-motion-preference'

const modes = { full:'Full Experience',balanced:'Balanced',reduced:'Reduced Motion' } as const
export function AuroraMotionControl() {
  const {t}=useTranslation()
  const mode=useSyncExternalStore(subscribe,snapshot)
  return <label className="aurora2-motion"><SlidersHorizontal size={14} aria-hidden="true"/>
    <select aria-label={t('Animation quality')} value={mode} onChange={event=>{
      const next=motionChoice(event.target.value)
      setMotion(next)
      try { localStorage.setItem(motionKey,next) } catch { /* Changes still apply in this tab. */ }
    }}>{Object.entries(modes).map(([value,label])=><option key={value} value={value}>{t(label)}</option>)}</select>
  </label>
}

const visuals={interview:Waves,studio:Sparkles,code:Braces,analytics:Activity,gateway:Network} as const
export function AuroraHero({scene,title,description,state,children}:{scene:keyof typeof visuals;title:string;description:string;state?:string;children?:ReactNode}) {
  const region=useRef<HTMLElement>(null)
  const motion=useAmbientMotion(region)
  const Icon=visuals[scene]
  return <section ref={region} className={'aurora2-hero aurora2-'+scene} data-motion-running={motion.running}>
    <div className="aurora2-copy"><h1>{title}</h1><p>{description}</p>{children}</div>
    <div className="aurora2-art" aria-hidden="true">
      <div className="aurora2-graticule"/>
      <div className="aurora2-object"><div/><div/><div/><span><Icon size={38} strokeWidth={1.5}/></span></div>
    </div>
    <div className="aurora2-controls">{state&&<span className="aurora2-state" role="status">{state}</span>}<AuroraMotionControl/></div>
  </section>
}
