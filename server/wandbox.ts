import { setTimeout as sleep } from 'node:timers/promises'
import { LearnerExecutionLimit } from './execution-limit'
import { z } from 'zod'
import { judgeLanguages } from '../shared/learning-code'
import type { Compiler, ExecutionHealth, ExecutionLanguage, ExecutionProvider, ExecutionRequest, ExecutionResult } from '../shared/execution-provider'
import { Problem } from './db'
import { boundedJson } from './multi-ai'

export const wandboxSettings=z.strictObject({
  enabled:z.boolean(),
  concurrency:z.number().int().min(1).max(2),
  perMinute:z.number().int().min(1).max(8),
  globalPerMinute:z.number().int().min(1).max(8),
  queue:z.number().int().min(1).max(40),
})
export type WandboxSettings=z.infer<typeof wandboxSettings>
export const wandboxDefaults:WandboxSettings={enabled:false,concurrency:1,perMinute:3,globalPerMinute:8,queue:6}
const language=z.enum(judgeLanguages)
const compiler=z.strictObject({language,id:z.string().min(1).max(64),version:z.string().min(1).max(32)})
const executionRequest=z.strictObject({
  principal:z.string().min(1).max(256),language,pin:compiler.optional(),
  source:z.string().min(1).max(16_000).refine(s=>!!s.trim()&&!s.includes('\0')),
  input:z.string().max(4096).refine(s=>!s.includes('\0')),
})
const listUrl='https://wandbox.org/api/list.json'
const compileUrl='https://wandbox.org/api/compile.json'
const catalogueLifetime=10*60_000
const catalogueEntry=z.object({language,name:z.string().max(64),version:z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/)})
const unavailable='Wandbox is temporarily unavailable.'
const missingCompiler='The selected compiler version is unavailable.'
const restricted='The code execution limit has been reached. Please try again later.'
const probes:Record<ExecutionLanguage,string>={
  C:'#include <stdio.h>\nint main(void){int x; if(scanf("%d",&x)!=1)return 1; printf("%d\\n", x+1);return 0;}',
  'C++':'#include <iostream>\nint main(){int x; if(!(std::cin>>x))return 1; std::cout<<x+1<<"\\n";}',
  Python:'print(int(input()) + 1)',
}

// Only stable, versioned toolchains whose published version matches their identifier.
// Prefer GNU for C/C++ and fall back to a numbered Clang. Never select a moving HEAD.
export function discoverCompilers(raw:unknown):Compiler[] {
  const unique=new Map<string,Compiler>()
  for(const entry of z.array(z.unknown()).max(4096).parse(raw)){
    const result=catalogueEntry.safeParse(entry)
    if(!result.success)continue
    const {language,name,version}=result.data
    const valid=language==='Python'
      ? version.startsWith('3.')&&name==='cpython-'+version
      : ['gcc','clang'].some(prefix=>name===prefix+'-'+version+(language==='C'?'-c':''))
    if(valid)unique.set(name,{language,id:name,version})
  }
  if(!unique.size)throw new Error('No supported compilers')
  return [...unique.values()].sort((a,b)=>judgeLanguages.indexOf(a.language)-judgeLanguages.indexOf(b.language)
    ||Number(b.id.startsWith('gcc-'))-Number(a.id.startsWith('gcc-'))
    ||b.version.localeCompare(a.version,'en',{numeric:true}))
}

const compileReply=z.object({
  status:z.union([z.string().regex(/^(?:\d{1,3})?$/),z.number().int().min(0).max(255)]).optional(),
  signal:z.string().max(96).optional(),
  compiler_error:z.string().optional(),compiler_output:z.string().optional(),
  program_error:z.string().optional(),program_output:z.string().optional(),
  url:z.literal('').optional(),permlink:z.literal('').optional(),
  error:z.never().optional(),
})
function decodeReply(raw:unknown,pin:Compiler):ExecutionResult {
  const data=compileReply.parse(raw)
  const exitCode=data.status===undefined||data.status===''?null:Number(data.status)
  const signal=data.signal||null
  if((exitCode===null&&!signal)||(exitCode!==null&&exitCode>255))throw new Error('No reliable execution result')
  const stdout=data.program_output??''
  const diagnostic=[data.compiler_error,data.compiler_output,data.program_error].filter(Boolean).join('\n')
  // Killed may mean a signal, a resource limit or an outage. It is not proof of a timeout.
  if((exitCode===126||exitCode===127)&&!!data.compiler_error||/resource temporarily unavailable|failed to spawn|cannot allocate memory/i.test(data.compiler_error??''))throw new Error('Compiler infrastructure unavailable')
  const compilation=exitCode!==0&&!!data.compiler_error&&!stdout&&!data.program_error&&!signal
  const status=compilation?'Compilation Error':signal||exitCode!==0?'Runtime Error':'Accepted'
  return {compiler:pin,status,stdout,stderr:diagnostic,exitCode,signal}
}

function retryAfter(value:string|null) {
  if(!value)return 60_000
  const delay=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-Date.now()
  return Number.isFinite(delay)?Math.max(1000,delay):60_000
}

type Waiting={limit:number;start:()=>void}
export class Wandbox implements ExecutionProvider<WandboxSettings> {
  // One process serves ByteRival. These counters refer only to the current server lifetime.
  private compilers:Compiler[]=[]
  private catalogue?:Promise<Compiler[]>
  private waiting:Waiting[]=[]
  private active=0
  private attempts:{principal:string|null;time:number}[]=[]
  private failures=0
  private stats:Omit<ExecutionHealth,'active'|'queued'|'compilers'>={
    connected:null,verified:{},lastRefresh:null,lastSuccess:null,
    completed:0,failed:0,programFailures:0,lastProgramError:null,rateLimited:0,latencyMs:null,blockedUntil:null,lastError:null,
  }
  status():ExecutionHealth{
    return {...this.stats,verified:{...this.stats.verified},compilers:this.compilers.map(item=>({...item})),
      active:this.active,queued:this.waiting.length,
      blockedUntil:(this.stats.blockedUntil??0)>Date.now()?this.stats.blockedUntil:null}
  }
  private guard(){
    if((this.stats.blockedUntil??0)>Date.now())throw new Problem(503,unavailable)
  }
  private async schedule<T>(settings:WandboxSettings,work:()=>Promise<T>):Promise<T>{
    this.guard()
    if(this.active>=settings.concurrency||this.waiting.length){
      if(this.waiting.length>=settings.queue)throw new Problem(429,'The code execution queue is full.')
      await new Promise<void>((resolve,reject)=>{
        const queued={limit:settings.concurrency,start(){clearTimeout(timer);resolve()}}
        const timer=setTimeout(()=>{
          this.waiting=this.waiting.filter(item=>item!==queued)
          reject(new Problem(503,'The code execution queue timed out.'))
        },20_000)
        this.waiting.push(queued)
      })
    }else this.active++
    try{this.guard();return await work()}
    finally{
      this.active--
      while(this.waiting.length&&this.active<this.waiting[0].limit){
        this.active++
        this.waiting.shift()!.start()
      }
    }
  }
  private reserve(settings:WandboxSettings,principal:string|null){
    this.guard()
    const time=Date.now()
    this.attempts=this.attempts.filter(item=>time-item.time<=60_000)
    if(principal&&this.attempts.filter(item=>item.principal===principal).length>=settings.perMinute){
      this.stats.rateLimited++
      throw new LearnerExecutionLimit()
    }
    if(this.attempts.length>=settings.globalPerMinute){
      this.stats.rateLimited++
      throw new Problem(429,restricted)
    }
    this.attempts.push({principal,time})
  }
  private recordFailure(reason:string,delay=0) {
    this.stats.connected=false
    this.stats.lastError=reason
    this.failures++
    if(delay||this.failures>=3)
      this.stats.blockedUntil=Math.max(this.stats.blockedUntil??0,Date.now()+(delay||60_000))
  }
  private async request<T>(settings:WandboxSettings,decode:(data:unknown)=>T,job?:ExecutionRequest&{pin:Compiler}):Promise<T>{
    // At most one retry for a safe catalogue GET. A failed POST may already have run.
    for(let attempt=0;;attempt++){
      this.reserve(settings,job?.principal??null)
      const started=performance.now()
      let retryable=false
      const signal=AbortSignal.timeout(job?18_000:5_000)
      try{
        const response=await fetch(job?compileUrl:listUrl,{
          method:job?'POST':'GET',redirect:'error',credentials:'omit',cache:'no-store',signal,
          headers:job?{'content-type':'application/json',accept:'application/json'}:{accept:'application/json'},
          body:job?JSON.stringify({compiler:job.pin.id,code:job.source,stdin:job.input,save:false}):undefined,
        })
        if(!response.ok){
          await response.body?.cancel().catch(()=>{})
          const retry=response.headers.get('retry-after')
          if(response.status===429||retry){
            if(response.status===429)this.stats.rateLimited++
            this.recordFailure(response.status===429?'Provider rate limited':'Provider cooldown',retryAfter(retry))
            throw new Problem(response.status===429?429:503,response.status===429?restricted:unavailable)
          }
          retryable=response.status>=500
          throw new Error('Provider unavailable')
        }
        const decoded=decode(await boundedJson(response,job?192_000:512_000))
        if(job){
          this.stats.latencyMs=Math.round(performance.now()-started)
          this.stats.completed++
        }
        this.stats.connected=true
        this.stats.lastError=null
        this.failures=0
        return decoded
      }catch(error){
        if(job)this.stats.failed++
        if(error instanceof Problem)throw error
        if(!job&&!attempt&&retryable){await sleep(350);continue}
        this.recordFailure(signal.aborted?'Provider request timeout':'Invalid or unavailable provider response')
        throw new Problem(503,unavailable)
      }
    }
  }
  private list(settings:WandboxSettings,force:boolean):Promise<Compiler[]>{
    if(this.catalogue)return this.catalogue
    if(!force&&this.stats.lastRefresh&&Date.now()-this.stats.lastRefresh<catalogueLifetime)return Promise.resolve(this.compilers)
    this.catalogue=this.request(settings,discoverCompilers).then(entries=>{
      for(const lang of judgeLanguages){
        if(entries.find(x=>x.language===lang)?.id!==this.compilers.find(x=>x.language===lang)?.id)
          delete this.stats.verified[lang]
      }
      this.compilers=entries
      this.stats.lastRefresh=Date.now()
      return entries
    }).finally(()=>{this.catalogue=undefined})
    return this.catalogue
  }
  async refresh(settings:WandboxSettings,force=true):Promise<Compiler[]>{
    const limits=wandboxSettings.parse(settings)
    const entries=await this.schedule(limits,()=>this.list(limits,force))
    return entries.map(item=>({...item}))
  }
  async pin(lang:ExecutionLanguage,settings:WandboxSettings):Promise<Compiler>{
    const selected=(await this.refresh(settings,false)).find(x=>x.language===lang)
    if(!selected)throw new Problem(503,missingCompiler)
    return selected
  }
  private async execute(request:ExecutionRequest,settings:WandboxSettings,probe:boolean):Promise<ExecutionResult>{
    const limits=wandboxSettings.parse(settings)
    if(!limits.enabled&&!probe)throw new Problem(503,'Wandbox is disabled.')
    const parsed=executionRequest.safeParse(request)
    if(!parsed.success)throw new Problem(400,'Invalid code execution request.')
    const job=parsed.data
    // Defense in depth. The application also enforces ownership, public work and explicit consent.
    const sensitive=/(?:postgres(?:ql)?:\/\/|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[a-z0-9._~+/-]{12,}|(?:gsk_|sk-|gh[pousr]_|github_pat_|AIza)[a-z0-9_-]{16,}|[\w.+-]{1,64}@[\w.-]{1,250}\.[a-z]{2,})/i
    if(sensitive.test(job.source)||sensitive.test(job.input))
      throw new Problem(400,'Remove credentials and personal details before running code.')
    return this.schedule(limits,async()=>{
      const entries=await this.list(limits,false)
      const pin=entries.find(item=>item.language===job.language&&(!job.pin||
        (job.pin.id===item.id&&job.pin.language===item.language&&job.pin.version===item.version)))
      if(!pin)throw new Problem(503,missingCompiler)
      const result=await this.request(limits,data=>decodeReply(data,{...pin}),{...job,pin})
      if(result.status==='Accepted')this.stats.lastSuccess=Date.now()
      else {
        this.stats.programFailures++
        this.stats.lastProgramError=result.status
      }
      return result
    })
  }
  run(request:ExecutionRequest,settings:WandboxSettings){
    return this.execute(request,settings,false)
  }
  async probe(lang:ExecutionLanguage,settings:WandboxSettings):Promise<ExecutionResult>{
    const result=await this.execute({principal:'admin-probe',language:lang,source:probes[lang],input:'41\n'},settings,true)
    if(result.status!=='Accepted'||result.stdout.trimEnd()!=='42'){
      delete this.stats.verified[lang]
      throw new Problem(502,'Compiler verification failed.')
    }
    if(this.compilers.find(item=>item.language===lang)?.id===result.compiler.id)this.stats.verified[lang]=Date.now()
    return result
  }
}
export const wandbox=new Wandbox()
