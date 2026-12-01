import { useEffect, useId, useState, type CSSProperties } from 'react'
import { BrainCircuit, Check, Sparkles, Zap } from 'lucide-react'
import type { PracticeState } from '../shared/practice'
import { percent } from './api'
import { useTranslation } from './i18n'

export function Countdown({ deadline, serverTime, duration, lightning, timeout }: {
  deadline: number; serverTime: number; duration: number; lightning: boolean; timeout: () => void
}) {
  const { t } = useTranslation()
  const [remaining, setRemaining] = useState(Math.max(0, deadline - serverTime))
  useEffect(() => {
    const end = performance.now() + deadline - serverTime
    const timer = setInterval(() => {
      const left = Math.max(0, end - performance.now())
      setRemaining(left)
      if (!left) { clearInterval(timer); timeout() }
    }, lightning ? 80 : 200)
    return () => clearInterval(timer)
  }, [deadline, serverTime, lightning, timeout])
  const seconds = Math.ceil(remaining / 1000)
  const ratio = Math.min(1, remaining / duration)
  return <span className={'universe-timer' + (lightning ? ' lightning-timer' : '')} role="timer"
    aria-label={t('{0} seconds remaining', seconds)} data-low={seconds <= 3}>
    {lightning ? <svg viewBox="0 0 56 56" aria-hidden="true">
      <circle className="timer-track" cx="28" cy="28" r="24" />
      <circle className="timer-arc" cx="28" cy="28" r="24" pathLength="1" strokeDasharray="1"
        strokeDashoffset={1 - ratio} transform="rotate(-90 28 28)" />
    </svg> : <Zap size={16} aria-hidden="true" />}
    <b aria-hidden="true">{seconds}s</b>
  </span>
}

export function LightningField() {
  return <svg className="lightning-field" viewBox="0 0 420 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="M0 95 85 42 147 80 221 30 301 66 420 8" />
    <path d="M12 121 91 69 149 97 230 46 315 92 428 29" />
    <path d="M-25 78 83 22 144 58 214 10 295 45 406 -13" />
    <path className="lightning-bolt" d="m348 32-39 49h24l-13 34 53-54h-29l14-29z" />
  </svg>
}

export function PracticeStages({ stages }: { stages: NonNullable<PracticeState['progress']> }) {
  const { t } = useTranslation()
  return <section className="panel universe-card practice-stages" aria-label={t('Difficulty stages')}>
    <ol>
      {stages.map(({ difficulty, completed, total, current }) => <li key={difficulty}
        data-stage={difficulty} data-complete={completed === total} aria-current={current ? 'step' : undefined}>
        <div className="practice-stage-name">
          {completed === total ? <Check aria-hidden="true" size={17} /> : <span aria-hidden="true" />}
          <strong>{t(difficulty)}</strong><small>{completed}/{total}</small>
        </div>
        <span className="practice-stage-track" aria-hidden="true">
          <span style={{ width: percent(completed / total) }} />
        </span>
        {current && completed === total && <span className="stage-celebration" role="status">
          <Sparkles size={15} /> {t('Stage complete')}
        </span>}
      </li>)}
    </ol>
  </section>
}

export function NeuralNetwork({ total, active }: { total: number; active: number[] }) {
  const { t } = useTranslation()
  const glow = useId()
  const on = new Set(active)
  const columns = Math.min(8, total)
  const rows = Math.ceil(total / columns)
  const width = 528
  const height = Math.max(112, rows * 58 + 24)
  const nodes = Array.from({ length: total }, (_, i) => {
    const row = Math.floor(i / columns)
    const inRow = Math.min(columns, total - row * columns)
    const column = i % columns
    const gap = Math.min(88, 450 / Math.max(1, inRow - 1))
    return {
      x: width / 2 + (column - (inRow - 1) / 2) * gap,
      y: rows === 1 ? height / 2 + (column % 2 ? -16 : 12) : 38 + row * 58 + (column % 2 ? -7 : 6),
    }
  })
  const edges = nodes.flatMap((_, i) => [
    ...(i % columns > 0 ? [[i - 1, i]] : []),
    ...(i >= columns ? [[i - columns, i]] : []),
    ...(i >= columns && i % columns > 0 && (i % 2 === 0) ? [[i - columns - 1, i]] : []),
  ])
  return <section className="panel universe-card practice-network" data-complete={on.size === total}>
    <div className="universe-tools"><BrainCircuit size={22} /><strong>{t('Neural network')}</strong>
      <span>{on.size}/{total} {t('nodes activated')} · {percent(on.size / total)}</span></div>
    <svg viewBox={'0 0 ' + width + ' ' + height} aria-hidden="true">
      <defs><radialGradient id={glow}>
        <stop stopColor="#8dffe6" stopOpacity=".85" /><stop offset="1" stopColor="#68e2e5" stopOpacity="0" />
      </radialGradient></defs>
      {edges.map(([a, b]) => {
        const from = nodes[a], to = nodes[b]
        const center = (from.x + to.x) / 2
        const path = 'M' + from.x + ' ' + from.y + ' C' + center + ' ' + from.y + ' ' + center + ' ' + to.y + ' ' + to.x + ' ' + to.y
        return <g key={a + '-' + b}>
          <path className="neural-wire" d={path} />
          {on.has(a) && on.has(b) && <>
            <path className="neural-link" d={path} />
            {total <= 32 && <path className="neural-travel" d={path} pathLength="1" style={{ animationDelay: -((a + b) % 8) / 4 + 's' }} />}
          </>}
        </g>
      })}
      {nodes.map(({ x, y }, i) => <g key={i} transform={'translate(' + x + ' ' + y + ')'}>
        {on.has(i) && <circle className="neural-halo" r="22" fill={'url(#' + glow + ')'} />}
        <circle className={'neural-node' + (on.has(i) ? ' active' : '')} r="7" />
      </g>)}
    </svg>
    {on.size === total && <p className="network-complete" role="status">
      <Sparkles size={18} /> {t('Network complete')}
    </p>}
  </section>
}

export function PracticeConfetti() {
  return <span className="practice-confetti" aria-hidden="true">
    {Array.from({ length: 18 }, (_, i) => <i key={i} style={{
      '--piece-x': (i * 37 % 94 + 3) + '%', '--piece-delay': (i % 6) * 65 + 'ms',
      '--piece-drift': ((i % 5) - 2) * 28 + 'px',
    } as CSSProperties} />)}
  </span>
}
