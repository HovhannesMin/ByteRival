import { z } from 'zod'
import { Problem,type DB } from './db'
import { judgeLanguages } from '../shared/learning-code'
import { isPracticeInput, isPracticeOutput } from '../shared/practice-template'
import type { Compiler, ExecutionLanguage } from '../shared/execution-provider'
import { type BattleJudge, hasActiveBattles } from './code-battle'
import { learningEnabled } from './learning-modules'
import { assertWandboxProgram } from './safe-program'
import { wandbox, wandboxDefaults, wandboxSettings } from './wandbox'

export const providerInput=wandboxSettings.extend({battles:z.boolean()})
type Preferences=z.infer<typeof providerInput>
const verifiedInput=z.object({language:z.enum(judgeLanguages),id:z.string().max(64),version:z.string().max(32),checked:z.number().int()})
type Verified=z.infer<typeof verifiedInput>
export async function executionSettings(db:DB):Promise<Preferences>{
  const row=await db.one<{value:string}>("SELECT value FROM learning_settings WHERE key='execution'")
  return row?providerInput.parse(JSON.parse(row.value)):{...wandboxDefaults,battles:false}
}
function limits(settings:Preferences){
  const {battles:_,...rest}=settings
  return rest
}
async function pins(db:DB):Promise<Verified[]>{
  const row=await db.one<{value:string}>("SELECT value FROM learning_settings WHERE key='execution-verified'")
  return row?z.array(verifiedInput).max(3).parse(JSON.parse(row.value)):[]
}
export async function checkExecution(db:DB,test:'refresh'|ExecutionLanguage){
  const settings=limits(await executionSettings(db))
  if(test==='refresh')return {count:(await wandbox.refresh(settings)).length}
  const result=await wandbox.probe(test,settings)
  await db.transaction(async()=>{
    const rows=await pins(db)
    if(await hasActiveBattles(db)&&rows.find(row=>row.language===test)?.id!==result.compiler.id)
      throw new Problem(409,'Wait for active battles to finish before changing compilers.')
    const saved=[...rows.filter(row=>row.language!==test),{...result.compiler,checked:Date.now()}]
    await db.run("INSERT INTO learning_settings (key,value) VALUES ('execution-verified',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(saved))
  })
  return {compiler:result.compiler,stdout:result.stdout,exit:result.exitCode}
}
export async function checkSwitch(db:DB,next:Preferences|undefined,code:boolean){
  const old=await executionSettings(db)
  const changes=next&&JSON.stringify(old)!==JSON.stringify(next)
  if((changes||code!==await learningEnabled(db,'code'))&&await hasActiveBattles(db))
    throw new Problem(409,'Wait for active battles to finish before changing compilers.')
  if(!next||!changes)return
  if(await db.one("SELECT 1 AS pending FROM coding_submissions WHERE status IN ('Queued','Running') OR (status='Evaluating' AND updated>?) LIMIT 1",Date.now()-180000))
    throw new Problem(409,'Wait for queued executions to finish.')
  if(next.enabled&&!(await pins(db)).length)throw new Problem(409,'Test a compiler before enabling Wandbox.')
  if(next.battles&&(!next.enabled||!code||next.globalPerMinute<5||next.perMinute<2||next.queue<2))
    throw new Problem(400,'Battles require Code, Wandbox, two queue slots, two requests per player and five globally.')
}
export function practiceCompatible(examples:{input:string;output:string}[]){
  return examples.length>0&&examples.length<=2&&examples.every(row=>isPracticeInput(row.input)&&isPracticeOutput(row.output))
}
export async function practiceInfo(db:DB){
  const settings=await executionSettings(db)
  const verified=await pins(db)
  return {enabled:settings.enabled,languages:settings.enabled?verified.map(row=>row.language):[]}
}
export function equalOutput(actual:string,expected:string){
  const normalize=(value:string)=>value.replace(/\r\n?/g,'\n').split('\n').map(line=>line.trimEnd()).join('\n').trimEnd()
  return normalize(actual)===normalize(expected)
}

type Job={learner:string;language:ExecutionLanguage;source:string;mode:'run'|'submit';cases:{input:string;output?:string}[]}
export async function judgePublic(db:DB,job:Job,compiler:Compiler) {
  const settings=await executionSettings(db)
  if(!settings.enabled||!await learningEnabled(db,'code')||!(await pins(db)).some(row=>
    row.language===job.language&&row.id===compiler.id&&row.version===compiler.version))throw new Problem(503,'Wandbox is disabled.')
  if(!job.cases.length||job.cases.length>2||job.mode==='run'&&job.cases.length!==1)
    throw new Problem(400,'Unsupported practice cases.')
  for(const sample of job.cases){
    assertWandboxProgram(job.language,job.source,sample.input)
    if(job.mode==='submit'&&(sample.output===undefined||!isPracticeOutput(sample.output)))throw new Problem(400,'Unsupported practice cases.')
  }
  // Never include a problem ID, expected answer, hidden test or learner identifier in the POST.
  const pin={language:compiler.language,id:compiler.id,version:compiler.version}
  for(const example of job.cases){
    const reply=await wandbox.run({principal:job.learner,language:job.language,source:job.source,input:example.input,pin},limits(settings))
    if(job.mode==='run')return {status:reply.status,stdout:reply.stdout.slice(0,8192),
      stderr:reply.stderr.slice(0,8192),exit:reply.exitCode??undefined,signal:reply.signal}
    if(reply.status!=='Accepted')return {status:reply.status}
    if(!equalOutput(reply.stdout,example.output!))return {status:'Wrong Answer' as const}
  }
  return {status:'Accepted' as const}
}
export async function practicePin(db:DB,language:ExecutionLanguage){
  const settings=await executionSettings(db)
  const pin=(await pins(db)).find(row=>row.language===language)
  if(!settings.enabled||!pin)throw new Problem(503,'This compiler has not been verified.')
  return {language,id:pin.id,version:pin.version}
}
export const publicBattleJudge:BattleJudge={
  async profile(db){
    const settings=await executionSettings(db)
    if(!settings.enabled||!settings.battles)return null
    const verified=await pins(db)
    if(!verified.length)return null
    return {provider:'wandbox',configuration:'public-pair-v1:'+JSON.stringify(limits(settings)),
      compilers:Object.fromEntries(verified.map(c=>[c.language,c.id])),maxPlayers:2,hidden:false}
  },
  async execute(db,job){
    const pin=await practicePin(db,job.language)
    const current=await publicBattleJudge.profile(db)
    if(job.hiddenCount||job.pin.provider!=='wandbox'||job.pin.hidden||pin.id!==job.pin.compilers[job.language]||
       current?.configuration!==job.pin.configuration)throw new Problem(503,'Battle execution environment changed.')
    return judgePublic(db,job,pin)
  }
}
export async function executionStatus(db:DB) {
  const health=wandbox.status()
  return {settings:await executionSettings(db),health,verified:await pins(db),
    activeBattles:await hasActiveBattles(db),available:!!(await learningEnabled(db,'code')&&await publicBattleJudge.profile(db))}
}
