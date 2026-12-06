import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Socket } from 'socket.io-client'
import { integrityHeartbeatMs, monitoredPhase, type IntegrityAck, type IntegrityObservation, type MonitoringMode } from '../shared/integrity'
import { uid } from './api'

type Observation = IntegrityObservation & { queued: number }
type Queue = { stream: string; next: number; events: Observation[]; away?: number }
export type IntegrityWarning = 'return' | 'focus' | 'copy' | 'fullscreen'
const queueLimit = 48
const editable = 'input,textarea,select,[contenteditable]'
const latestAge = 90_000

function loadQueue(key: string): Queue {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Queue | null
    if (saved && /^[a-f0-9-]{24,36}$/.test(saved.stream) && Number.isSafeInteger(saved.next) && Array.isArray(saved.events)) return saved
  } catch { /* Storage is optional in private browsing. */ }
  return { stream: uid(), next: 0, events: [] }
}

export function useIntegrityObserver(socket: RefObject<Socket | null>, room: string, mode: MonitoringMode,
  phase: string, question: number, fullscreen: boolean, enabled: boolean) {
  const [warning, setWarning] = useState<IntegrityWarning>()
  const current = useRef({ phase, question })
  current.current = { phase, question }
  const synchronize = useRef<() => void>(() => {})

  useEffect(() => {
    if (!enabled || mode === 'off') return
    const availableSocket = socket.current
    if (!availableSocket) return
    const client: Socket = availableSocket
    const key = 'br.integrity.' + room
    const queue = loadQueue(key)
    let active = true
    let sending = false
    let blurred = false
    let blurTimer: number | undefined
    let full = Boolean(document.fullscreenElement)
    let pageHiding = false
    let lastClipboard: { kind: string; at: number } | undefined
    let attemptTimer: number | undefined
    let pulseTimer: number | undefined
    let failures = 0
    let lastPulse = 0
    const canFullscreen = document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function'
    const persist = () => {
      try { sessionStorage.setItem(key, JSON.stringify(queue)) } catch { /* Session continues without storage. */ }
    }
    const pulse = (force = false) => {
      if (!client.connected) return
      clearTimeout(pulseTimer)
      const wait = 1050 - (Date.now() - lastPulse)
      if (!force && wait > 0) { pulseTimer = window.setTimeout(() => pulse(), wait); return }
      lastPulse = Date.now()
      client.emit('room:integrity:health', { pending: queue.events.length > 0, available: typeof document.visibilityState === 'string' })
    }
    const gap = () => {
      queue.events = [{ kind: 'coverage-gap', id: uid(), question: current.current.question,
        sequence: ++queue.next, delayed: true, queued: Date.now() }]
      persist()
    }
    function flush() {
      if (!active || !client.connected || !navigator.onLine || sending || !queue.events.length) return
      if (Date.now() - queue.events[0].queued > latestAge && queue.events[0].kind !== 'coverage-gap') gap()
      sending = true
      const batch = queue.events.slice(0, 8)
      pulse()
      void client.timeout(2500).emitWithAck('room:integrity:batch', {
        stream: queue.stream,
        events: batch.map(({ queued, ...event }) => ({ ...event, delayed: event.delayed || Date.now() - queued >= 1800 })),
      }).then((acks: IntegrityAck[]) => {
        if (!active) return
        sending = false
        if (!Array.isArray(acks) || acks.length !== batch.length) { retry(); return }
        if (queue.events[0]?.id !== batch[0].id) { flush(); return }
        const failedIndex = acks.findIndex((ack) => ack !== 'recorded')
        if (failedIndex < 0) {
          queue.events.splice(0, batch.length)
          failures = 0
          persist()
          pulse()
          flush()
        } else {
          queue.events.splice(0, failedIndex)
          if (acks[failedIndex] === 'rejected') {
            if (queue.events[0]?.kind === 'coverage-gap') queue.events.shift()
            else gap()
            persist()
          }
          retry()
        }
      }, () => { sending = false; retry() })
    }
    function retry() {
      if (!active || !client.connected) return
      clearTimeout(attemptTimer)
      attemptTimer = window.setTimeout(flush, Math.min(4000, 350 * ++failures))
    }
    function add(kind: Observation['kind'], at = current.current.question, blocked?: boolean) {
      if (queue.events.length >= queueLimit) gap()
      queue.events.push({ kind, question: at, id: uid(), sequence: ++queue.next, blocked, queued: Date.now(), delayed: !client.connected || !navigator.onLine })
      persist()
      flush()
    }
    let round = -2
    function visibility() {
      const stage = current.current
      if (pageHiding || document.visibilityState === 'hidden') {
        clearTimeout(blurTimer)
        if (monitoredPhase(stage.phase) && queue.away === undefined) {
          blurred = false
          queue.away = stage.question
          add('hidden')
        }
      } else if (queue.away !== undefined) {
        const original = queue.away
        queue.away = undefined
        add('visible', original)
        round = stage.question
        setWarning('return')
      } else if (monitoredPhase(stage.phase) && stage.question !== round) {
        round = stage.question
        add('visible')
      }
    }
    function hide() { pageHiding = true; visibility() }
    function show() { pageHiding = false; visibility(); flush() }
    function blur() {
      if (!monitoredPhase(current.current.phase) || document.visibilityState === 'hidden' ||
          document.activeElement?.closest(editable + ',dialog,[role="dialog"]')) return
      clearTimeout(blurTimer)
      blurTimer = window.setTimeout(() => {
        if (document.visibilityState !== 'hidden' && queue.away === undefined) {
          blurred = true
          add('blur')
        }
      }, 900)
    }
    function focus() {
      clearTimeout(blurTimer)
      visibility()
      if (!blurred) return
      blurred = false
      if (monitoredPhase(current.current.phase) && queue.away === undefined) {
        add('focused')
        setWarning((prior) => prior === 'return' ? prior : 'focus')
      }
    }
    function fullscreenChanged() {
      const next = Boolean(document.fullscreenElement)
      if (full === next) return
      full = next
      add(next ? 'fullscreen-enter' : 'fullscreen-exit')
      if (!next && monitoredPhase(current.current.phase)) setWarning('fullscreen')
    }
    const protectedTarget = (event: Event) => {
      const target = event.target
      if (target instanceof Element && target.closest(editable)) return false
      const selection = window.getSelection()
      const scene = document.querySelector('[data-integrity-content="true"]')
      if (!scene || !monitoredPhase(current.current.phase)) return false
      return (target instanceof Node && scene.contains(target)) || (selection && !selection.isCollapsed &&
        Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i).intersectsNode(scene)).some(Boolean))
    }
    function clipboard(event: Event, kind: 'copy' | 'cut') {
      if (!protectedTarget(event)) return
      const blocked = mode === 'strict' && event.cancelable
      if (blocked) event.preventDefault()
      const now = Date.now()
      if (lastClipboard?.kind === kind && now - lastClipboard.at < 300) return
      lastClipboard = { kind, at: now }
      add(kind, current.current.question, blocked)
      if (blocked) setWarning('copy')
    }
    const copy = (event: Event) => clipboard(event, 'copy')
    const cut = (event: Event) => clipboard(event, 'cut')
    function shortcut(event: KeyboardEvent) {
      if (mode !== 'strict' || event.repeat || event.altKey) return
      const key = event.key.toLowerCase()
      const modifier = event.ctrlKey || event.metaKey
      if ((!event.shiftKey && modifier && key === 'c') || (event.ctrlKey && key === 'insert')) clipboard(event, 'copy')
      if ((!event.shiftKey && modifier && key === 'x') || (event.shiftKey && !modifier && key === 'delete')) clipboard(event, 'cut')
    }
    function context(event: Event) {
      if (mode !== 'strict' || !protectedTarget(event) || !event.cancelable) return
      event.preventDefault()
      add('context-menu', current.current.question, true)
    }
    function drag(event: DragEvent) {
      if (mode !== 'strict' || !protectedTarget(event)) return
      if (event.target instanceof Element && event.target.closest('[data-puzzle-item][draggable="true"]')) return
      event.preventDefault()
    }
    const connect = () => { failures = 0; pulse(true); visibility(); flush() }
    const pulseWhenOffline = () => pulse(true)
    synchronize.current = () => { visibility(); flush() }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    window.addEventListener('blur', blur)
    window.addEventListener('focus', focus)
    window.addEventListener('online', connect)
    window.addEventListener('offline', pulseWhenOffline)
    if (fullscreen) document.addEventListener('fullscreenchange', fullscreenChanged)
    document.addEventListener('copy', copy, true)
    document.addEventListener('cut', cut, true)
    document.addEventListener('keydown', shortcut, true)
    document.addEventListener('contextmenu', context, true)
    document.addEventListener('dragstart', drag, true)
    client.on('connect', connect)
    const timer = window.setInterval(() => { pulse(true); flush() }, integrityHeartbeatMs)
    if (fullscreen) add(canFullscreen ? 'fullscreen-supported' : 'fullscreen-unavailable')
    connect()
    return () => {
      active = false
      synchronize.current = () => {}
      client.off('connect', connect)
      clearInterval(timer)
      clearTimeout(blurTimer)
      clearTimeout(attemptTimer)
      clearTimeout(pulseTimer)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
      window.removeEventListener('online', connect)
      window.removeEventListener('offline', pulseWhenOffline)
      document.removeEventListener('fullscreenchange', fullscreenChanged)
      document.removeEventListener('copy', copy, true)
      document.removeEventListener('cut', cut, true)
      document.removeEventListener('keydown', shortcut, true)
      document.removeEventListener('contextmenu', context, true)
      document.removeEventListener('dragstart', drag, true)
    }
  }, [socket, room, mode, fullscreen, enabled])
  useEffect(() => { synchronize.current() }, [phase, question])
  return { warning: enabled ? warning : undefined, dismiss: () => setWarning(undefined) }
}
