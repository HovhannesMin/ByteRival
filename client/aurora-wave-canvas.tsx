import { useEffect, useRef } from 'react'

const lavender = '163, 181, 255'
const mint = '117, 233, 199'
const violet = '160, 129, 249'
const hues = [lavender, mint, violet]

function glowSprites() {
  return hues.map((hue) => {
    const sprite = document.createElement('canvas')
    sprite.width = sprite.height = 32
    const draw = sprite.getContext('2d')!
    const gradient = draw.createRadialGradient(16, 16, 0, 16, 16, 16)
    gradient.addColorStop(0, 'rgba(239,255,255,.94)')
    gradient.addColorStop(.21, 'rgba(' + hue + ',.66)')
    gradient.addColorStop(1, 'rgba(' + hue + ',0)')
    draw.fillStyle = gradient
    draw.fillRect(0, 0, 32, 32)
    return sprite
  })
}

export function AuroraWaveCanvas({ active, id, className, wide = false }: {
  active: boolean; id?: string; className: string; wide?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const phase = useRef(0)
  useEffect(() => {
    const surface = canvas.current
    const draw = surface?.getContext('2d')
    if (!surface || !draw) return
    const sprites = glowSprites()
    let width = 0, height = 0, frame = 0
    let lastPaint: number | undefined
    let small = false, strands = 9, particles = 14
    let colors: CanvasGradient[] = []
    let softColors: CanvasGradient[] = []

    function lineAt(x: number, i: number) {
      const position = x / width
      const envelope = Math.sin(Math.PI * (position * .79 + .17))
      const spread = wide ? (small ? .036 : .025) : .041
      return height * ((wide ? .35 : .48) + i * spread) + envelope * height * (
        .14 * Math.sin(position * 7.8 - phase.current * .91 + i * .16)
        + .071 * Math.sin(position * 12 + phase.current * .62 + i * .24))
    }
    function paint() {
      if (!draw || !width || !height) return
      draw.clearRect(0, 0, width, height)
      const gap = Math.max(7, width / (small ? 58 : 105))
      for (let i = 0; i < strands; i++) {
        draw.beginPath()
        draw.moveTo(0, lineAt(0, i))
        for (let x = gap; x < width; x += gap) draw.lineTo(x, lineAt(x, i))
        draw.lineTo(width, lineAt(width, i))
        const color = i % hues.length
        draw.strokeStyle = softColors[color]
        draw.lineWidth = wide ? 3.6 : 4.7
        draw.stroke()
        draw.strokeStyle = colors[color]
        draw.lineWidth = 1.1
        draw.stroke()
      }
      for (let i = 0; i < particles; i++) {
        const wire = (i * 5) % strands
        const position = (i / particles + phase.current * (.031 + (i % 3) * .012)) % 1
        const x = position * width
        const y = lineAt(x, wire)
        const size = (small ? 12 : 17) + (i % 3) * 3
        draw.drawImage(sprites[wire % hues.length], x - size / 2, y - size / 2, size, size)
      }
    }
    function resize() {
      if (!surface || !draw || width === surface.clientWidth && height === surface.clientHeight) return
      width = surface.clientWidth
      height = surface.clientHeight
      if (!width || !height) return
      small = width < (wide ? 700 : 560)
      strands = small ? 6 : wide ? 12 : 9
      particles = small ? 6 : wide ? 15 : 14
      const ratio = Math.min(devicePixelRatio || 1, 1.3, Math.sqrt(1_350_000 / (width * height)))
      surface.width = Math.ceil(width * ratio)
      surface.height = Math.ceil(height * ratio)
      draw.setTransform(ratio, 0, 0, ratio, 0, 0)
      const fade = (hue: string, strength: number) => {
        const gradient = draw.createLinearGradient(0, 0, width, 0)
        gradient.addColorStop(0, 'rgba(' + (wide ? violet : hue) + ',' + strength * .43 + ')')
        gradient.addColorStop(.26, 'rgba(' + (wide ? lavender : hue) + ',' + strength + ')')
        gradient.addColorStop(.76, 'rgba(' + (wide ? mint : hue) + ',' + strength + ')')
        gradient.addColorStop(1, 'rgba(' + (wide ? mint : hue) + ',' + strength * .48 + ')')
        return gradient
      }
      colors = hues.map((hue) => fade(hue, .72))
      softColors = hues.map((hue) => fade(hue, .13))
      paint()
    }
    function tick(time: number) {
      const interval = small ? 49 : 33
      const elapsed = lastPaint === undefined ? interval : time - lastPaint
      if (elapsed >= interval) {
        phase.current += Math.min(elapsed, 72) / 1000
        lastPaint = time
        paint()
      }
      frame = requestAnimationFrame(tick)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(surface)
    if (active) frame = requestAnimationFrame(tick)
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [active, wide])
  return <canvas ref={canvas} id={id} className={className} aria-hidden="true" />
}
