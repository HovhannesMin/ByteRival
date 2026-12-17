export type Mode = 'duel' | 'teams' | 'solo'
// Keep the five shared tries for small sides. Larger teams get at least one per seat.
export const sprintAttempts = (mode: Mode, capacity: number) =>
  mode === 'teams' ? Math.max(5, capacity / 2) : 5
export type Card = {
  title: string
  hy: string
  points: number
  version?:string;examples?:{input:string;output:string}[];topic?:string;difficulty?:string
  text: string
  am: string
  input: string
}
export type Round = { title: string; hy: string; points: number }
export type Lobby = {
  groups: { id: string; name: string }[]
  rounds: Round[]
  history: { id: string; title: string; phase: string; created: number }[]
}
export type Solve = {
  card: number
  side: string
  at: number
  by: string
  first: boolean
  points: number
}
export type Sprint = {
  id: string
  title: string
  mode: Mode
  host: boolean
  pin?: string
  now: number
  phase: string
  start: number | null
  end: number | null
  minutes: number
  capacity: number
  languages?:import('./judge').Language[]; pending?:number; reports?:{name:string;language:string;card:number;status:string;received:number}[]
  frozen: boolean
  mine?: string
  side?: string
  members: { name: string; key: string; team: number; ready: boolean }[]
  cards: (Round & {
    open?: Card
    solved: boolean
    attempts: number
    count: number
    locked: boolean
  })[]
  events: Solve[]
  scores: {
    key: string
    name: string
    points: number
    count: number
    last: number
    rank: number
  }[]
  announcement: string
  chain: boolean
}
