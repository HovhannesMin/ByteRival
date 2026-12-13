import type { judgeLanguages, judgeResults } from './learning-code'

export type BattleLanguage = typeof judgeLanguages[number]
export type BattleProfile = {
  provider:string
  compilers:Partial<Record<BattleLanguage,string>>
  configuration:string
  maxPlayers:number
  hidden:boolean
}
export type BattleProblem = {
  id:string
  title:string
  difficulty:'easy'|'medium'|'hard'
  description:string
  examples:{input:string;output:string}[]
  hiddenCount:number
}
export type BattlePhase = 'lobby' | 'countdown' | 'running' | 'judging' | 'finished' | 'cancelled'
export type BattleHistory = {
  id:string
  title:string
  phase:BattlePhase
  created:number
  host:boolean
  pin:string
}
export type BattleLobby = {
  profile:BattleProfile|null
  groups:{id:string;name:string}[]
  problems:BattleProblem[]
  history:BattleHistory[]
}
export type BattleEntry = {
  name:string
  playerId:string
  me:boolean
  ready:boolean
  solved:boolean
  elapsed:number|null
  rank:number|null
  winner:boolean
}
export type BattleSubmission = {
  id:string
  name:string
  language:BattleLanguage
  mode:'run'|'submit'
  status:'Running'|'Rate limited'|typeof judgeResults[number]
  created:number
  source?:string
  stdout?:string
  stderr?:string
  exit?:number
}
export type BattleView = BattleHistory & {
  now:number
  starts:number|null
  ends:number|null
  minutes:number
  profile:BattleProfile
  available:boolean
  groupId:string|null
  languages:BattleLanguage[]
  problem:BattleProblem|null
  players:BattleEntry[]
  submissions:BattleSubmission[]
  rematchId:string|null
}
