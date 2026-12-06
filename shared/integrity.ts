export const monitoringModes = ['off', 'monitoring', 'strict'] as const
export type MonitoringMode = (typeof monitoringModes)[number]
export const clientIntegrityKinds = ['hidden', 'visible', 'blur', 'focused', 'fullscreen-exit', 'fullscreen-enter',
  'fullscreen-supported', 'fullscreen-unavailable', 'copy', 'cut', 'context-menu'] as const
export const integrityV2Kinds = [...clientIntegrityKinds, 'coverage-gap'] as const
export type IntegrityKind = (typeof integrityV2Kinds)[number] | 'connected' | 'disconnected' | 'hidden-delayed' | 'visible-delayed'
export const integrityPhases = ['QUESTION_INTRO', 'QUESTION_ACTIVE', 'QUESTION_CLOSED', 'ANSWER_REVEAL', 'ROUND_LEADERBOARD'] as const
export const monitoredPhase = (phase: string) => (integrityPhases as readonly string[]).includes(phase)
export const integrityHeartbeatMs = 15_000
export const integrityFreshMs = 45_000
export type IntegrityHealth = 'Monitoring active' | 'Events pending' | 'Monitoring unavailable' | 'Coverage incomplete' | 'Disconnected'
export type IntegrityObservation = {
  id: string; kind: typeof integrityV2Kinds[number]; question: number; sequence: number; delayed?: boolean; blocked?: boolean
}
export type IntegrityAck = 'recorded' | 'rejected' | 'retry' | 'standby'
export type IntegrityEpisode = { left: number; returned?: number; duration?: number; question: number }
export const reviewLabels = ['reviewed', 'technical', 'explained', 'follow-up'] as const
export type IntegrityReview = (typeof reviewLabels)[number]
export type IntegrityReport = {
  mode: MonitoringMode
  phase: string
  title: string
  policy?: 1 | 2
  expired?: boolean
  rows: {
    id: string
    name: string
    avatar: number
    connected: boolean
    status: 'Focused' | 'Away' | 'Returned' | 'Disconnected' | 'Unknown' | 'Focus changed'
    exits: number
    returns: number
    awayMs: number
    maxAwayMs: number
    episodes: IntegrityEpisode[]
    health?: IntegrityHealth
    blockedAttempts: number
    incomplete: number
    copies: number
    fullscreenExits: number
    interruptions: number
    fullscreenSupported?: boolean
    visible?: boolean
    latest?: number
    question?: number
    review?: { label: IntegrityReview; note: string }
    events: { kind: IntegrityKind; observed: number; question_index: number; blocked?: boolean }[]
  }[]
}
