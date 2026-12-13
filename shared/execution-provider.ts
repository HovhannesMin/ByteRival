import type { judgeLanguages, judgeResults } from './learning-code'

export type ExecutionLanguage = typeof judgeLanguages[number]
export type Compiler = { language:ExecutionLanguage; id:string; version:string }
export type ExecutionRequest = {
  /** Local rate-limit key. Never sent to a compiler. */
  principal:string
  language:ExecutionLanguage
  source:string
  input:string
  pin?:Compiler
}
export type ExecutionResult = {
  compiler:Compiler
  /** Accepted here means successful execution. The judge must compare stdout independently. */
  status:typeof judgeResults[number]
  stdout:string
  stderr:string
  exitCode:number|null
  signal:string|null
}
export type ExecutionHealth = {
  connected:boolean|null
  compilers:Compiler[]
  verified:Partial<Record<ExecutionLanguage,number>>
  lastRefresh:number|null
  lastSuccess:number|null
  queued:number
  active:number
  completed:number
  failed:number
  programFailures:number
  lastProgramError:string|null
  rateLimited:number
  latencyMs:number|null
  blockedUntil:number|null
  lastError:string|null
}
export interface ExecutionProvider<Settings> {
  status():ExecutionHealth
  refresh(settings:Settings,force?:boolean):Promise<Compiler[]>
  pin(language:ExecutionLanguage,settings:Settings):Promise<Compiler>
  run(request:ExecutionRequest,settings:Settings):Promise<ExecutionResult>
  probe(language:ExecutionLanguage,settings:Settings):Promise<ExecutionResult>
}
