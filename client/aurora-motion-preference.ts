export const motionKey = 'byterival.motion-quality'
const listeners = new Set<() => void>()
type Motion = 'full' | 'balanced' | 'reduced'
export function setMotion(value: Motion) {
  document.documentElement.dataset.auroraMotion = value
  for (const listener of listeners) listener()
}
export function motionChoice(raw?: string | null): Motion {
  return raw === 'full' || raw === 'reduced' ? raw : 'balanced'
}
export function initializeAuroraMotion() {
  try { setMotion(motionChoice(localStorage.getItem(motionKey))) } catch { setMotion('balanced') }
  window.addEventListener('storage', storageChanged)
}
export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function snapshot() { return motionChoice(document.documentElement.dataset.auroraMotion) }

function storageChanged(event: StorageEvent) {
  if (event.key === motionKey || event.key === null) setMotion(motionChoice(event.newValue))
}
