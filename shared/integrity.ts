export const monitoringModes = ['off', 'monitoring', 'strict'] as const
export type MonitoringMode = (typeof monitoringModes)[number]
export const clientIntegrityKinds = ['hidden', 'visible', 'blur', 'focused', 'fullscreen-exit', 'fullscreen-enter',
  'fullscreen-supported', 'fullscreen-unavailable', 'copy', 'cut', 'context-menu'] as const
export type IntegrityKind = (typeof clientIntegrityKinds)[number] | 'connected' | 'disconnected' | 'hidden-delayed' | 'visible-delayed'
export const reviewLabels = ['reviewed', 'technical', 'explained', 'follow-up'] as const
export type IntegrityReview = (typeof reviewLabels)[number]
export type IntegrityReport = {
  mode: MonitoringMode
  phase: string
  title: string
  rows: {
    id: string
    name: string
    avatar: number
    connected: boolean
    status: 'Focused' | 'Away' | 'Returned' | 'Disconnected' | 'Unknown' | 'Focus changed'
    exits: number
    awayMs: number
    incomplete: number
    copies: number
    fullscreenExits: number
    interruptions: number
    fullscreenSupported?: boolean
    visible?: boolean
    latest?: number
    question?: number
    review?: { label: IntegrityReview; note: string }
    events: { kind: IntegrityKind; observed: number; question_index: number }[]
  }[]
}
