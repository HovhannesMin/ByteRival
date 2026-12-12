import { z } from 'zod'
import { id, Problem, type DB } from './db'

export const providers = ['ollama','llamacpp','openrouter','cloudflare','groq'] as const
export type Provider = typeof providers[number]
export type AiPurpose = 'quiz' | 'interview' | 'code' | 'analytics' | 'ask'
export type CloudflareQuizMode = 'large' | 'large-armenian' | 'review'
type Outcome = 'complete' | 'unavailable' | 'rate-limited' | 'quota-exhausted' | 'invalid' | 'restricted' | 'cancelled'
type Target = {provider:Provider;model:string}
type Input = {purpose:AiPurpose;instructions:string;input:string;maxOutput:number;publicMaterial?:boolean;catalogMaterial?:boolean;signal?:AbortSignal;
  schema?:Record<string,unknown>;cloudflareSchema?:Record<string,unknown>;cloudflareQuizMode?:CloudflareQuizMode;groqQuizSchema?:Record<string,unknown>}
type Reply = {value:unknown;inputTokens:number|null;outputTokens:number|null}
const local = 'http://127.0.0.1:11434'
const llama = 'http://127.0.0.1:11435/v1'
const router = 'https://openrouter.ai/api/v1'
const groqApi = 'https://api.groq.com/openai/v1'
const groqReviewedModels = ['openai/gpt-oss-20b']
const cloudflareApi = 'https://api.cloudflare.com/client/v4/accounts/'
const cloudflareModel = '@cf/google/gemma-4-26b-a4b-it'
const cloudflareLargeQuizModel = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const cloudflareModels = [cloudflareModel, cloudflareLargeQuizModel]
const cloudflareQuizTimeouts: Record<CloudflareQuizMode,number> = {large:35_000,'large-armenian':58_000,review:25_000}
const cloudflareDailyAttempts = 30
const cloudflareMaxOutput = 3000
const selectors = z.array(z.enum(providers)).max(providers.length).refine(values=>new Set(values).size===values.length)
const privateOrder: Provider[]=['ollama','llamacpp']
export const aiRoutingInput = z.strictObject({
  quiz:selectors,interview:selectors,code:selectors.default(privateOrder),analytics:selectors.default(privateOrder),
  ask:selectors.default([...providers]),
  disabledModels:z.array(z.string().min(3).max(128)).max(20).default([]),
  concurrency:z.number().int().min(1).max(2),
})
export type AiRouting = z.infer<typeof aiRoutingInput>
export async function aiRouting(db:DB):Promise<AiRouting> {
  const row=await db.one<{value:string}>("SELECT value FROM learning_settings WHERE key='multi-ai'")
  return aiRoutingInput.parse(row?JSON.parse(row.value):{quiz:[...providers],interview:privateOrder,concurrency:2})
}

function allowList(value:string|undefined,pattern:RegExp) {
  return [...new Set((value??'').split(',').map(item=>item.trim()).filter(item=>pattern.test(item)))].slice(0,5)
}
function localModels() {
  if(process.env.NODE_ENV==='production'||process.env.BYTERIVAL_OLLAMA_LOCAL_ONLY!=='1')return []
  return allowList(process.env.BYTERIVAL_OLLAMA_MODELS,/^(?!.*(?:cloud|https?))[a-z0-9][a-z0-9._/:-]{0,95}$/i)
}
function llamaModels(){
  if(process.env.NODE_ENV==='production'||process.env.BYTERIVAL_LLAMA_CPP_LOCAL_ONLY!=='1')return []
  return allowList(process.env.BYTERIVAL_LLAMA_CPP_MODELS,/^[a-z0-9][a-z0-9._-]{0,95}$/i)
}
function approvedHosts() {
  return allowList(process.env.BYTERIVAL_OPENROUTER_ENDPOINTS,/^[a-z0-9-]+(?:\/[a-z0-9-]+)?$/i)
}
function cloudModels() {
  if(!process.env.BYTERIVAL_OPENROUTER_KEY||process.env.BYTERIVAL_OPENROUTER_POLICY_APPROVED!=='1'||!approvedHosts().length)return []
  return allowList(process.env.BYTERIVAL_OPENROUTER_MODELS,/^[a-z0-9-]+\/[a-z0-9.-]+:free$/i)
}
function cloudflareAccount() {
  const account = process.env.BYTERIVAL_CLOUDFLARE_ACCOUNT_ID
  const token = process.env.BYTERIVAL_CLOUDFLARE_TOKEN
  if (process.env.BYTERIVAL_CLOUDFLARE_FREE_APPROVED !== '1' || !account || !/^[a-f0-9]{32}$/.test(account) || !token || !/^[a-zA-Z0-9_-]{30,200}$/.test(token)) return
  return {account,token}
}
function groqModels() {
  const key=process.env.BYTERIVAL_GROQ_KEY
  if(process.env.BYTERIVAL_GROQ_FREE_APPROVED!=='1'||!key||!/^gsk_[A-Za-z0-9_-]{25,160}$/.test(key))return []
  return allowList(process.env.BYTERIVAL_GROQ_MODELS,/^[a-z0-9-]+\/[a-z0-9.-]+$/i).filter(model=>groqReviewedModels.includes(model))
}
function providerModels(provider:Provider) {
  if(provider==='ollama')return localModels()
  if(provider==='llamacpp')return llamaModels()
  if(provider==='cloudflare')return cloudflareAccount() ? cloudflareModels : []
  if(provider==='groq')return groqModels()
  return cloudModels()
}
function targets(purpose:AiPurpose,order:Provider[],publicMaterial=false,catalogMaterial=false) {
  return order.filter(provider=>{
    if(provider==='openrouter')return (purpose==='quiz'||purpose==='ask')&&publicMaterial
    if(provider==='cloudflare'||provider==='groq')return (purpose==='quiz'||purpose==='ask')&&catalogMaterial
    return true
  }).flatMap(provider=>providerModels(provider).map(model=>({provider,model})))
}
export function multiAiConfigured(purpose:AiPurpose='quiz', publicMaterial=true, settings?:AiRouting, catalogMaterial=false) {
  return targets(purpose,settings?.[purpose] ?? [...providers],publicMaterial,catalogMaterial)
    .some(target=>!settings?.disabledModels.includes(attemptKey(target)))
}

export async function boundedJson(response:Response,max:number):Promise<unknown> {
  const reader=response.body?.getReader()
  if(!reader)throw new Error('Empty response')
  let size=0
  const fragments:Uint8Array[]=[]
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>max)throw new Error('Response exceeds configured limit')
      fragments.push(value)
    }
  }finally{
    await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
  return JSON.parse(Buffer.concat(fragments).toString('utf8')) as unknown
}
class ProviderFailure extends Error {
  constructor(readonly outcome:Outcome,readonly retryMs=0){super(outcome)}
}
function retryDelay(value:string|null){
  if(!value)return 30_000
  const parsed=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-Date.now()
  return Number.isFinite(parsed)?Math.max(1_000,Math.min(parsed,86_400_000)):30_000
}
async function requestJson(url:string, options:RequestInit, limit:number) {
  const response=await fetch(url,{...options,redirect:'error'})
  if(response.ok)return boundedJson(response,limit)
  await response.body?.cancel()
  if(response.status===429)throw new ProviderFailure('rate-limited',retryDelay(response.headers.get('retry-after')))
  if(response.status===402)throw new ProviderFailure('quota-exhausted',60*60_000)
  if([400,401,403,404].includes(response.status))throw new ProviderFailure('restricted',15*60_000)
  throw new ProviderFailure('unavailable',30_000)
}
const remoteModels = z.object({data:z.array(z.object({
  id:z.string(),context_length:z.number().int().positive(),supported_parameters:z.array(z.string()),
  pricing:z.record(z.string(),z.union([z.string(),z.number()])),
}))})
function zeroPrice(value:unknown) {
  return value===0||typeof value==='string'&&/^0+(?:\.0+)?$/.test(value)
}
const cloudReply=z.object({
  choices:z.array(z.object({message:z.object({content:z.string().max(56_000)}),finish_reason:z.literal('stop').optional()})).min(1),
  usage:z.object({prompt_tokens:z.number().int().nonnegative(),completion_tokens:z.number().int().nonnegative(),cost:z.number().optional()}).optional(),
})
const ollamaReply=z.object({message:z.object({content:z.string().max(56_000)}),
  done:z.literal(true),done_reason:z.literal('stop').optional(),prompt_eval_count:z.number().int().nonnegative().optional(),
  eval_count:z.number().int().nonnegative().optional()})
const groqCatalog=z.object({data:z.array(z.object({id:z.string(),active:z.boolean().optional(),context_window:z.number().int().positive()}))})
const ollamaTags=z.object({models:z.array(z.object({name:z.string(),digest:z.string(),
  remote_model:z.string().optional(),remote_host:z.string().optional(),size:z.number().nonnegative()}))})

async function call(target:Target,input:Input,signal:AbortSignal):Promise<Reply> {
  const messages=[{role:'system',content:input.instructions},{role:'user',content:input.input}]
  const {model}=target
  const headers={'content-type':'application/json'}
  const conservativeInputBytes=Buffer.byteLength(input.input)+Buffer.byteLength(input.instructions)
  if(target.provider==='ollama'){
    if(conservativeInputBytes+input.maxOutput>32_768)throw new ProviderFailure('restricted')
    const tags=ollamaTags.parse(await requestJson(local+'/api/tags',{signal},128_000))
    const modelName=model.includes(':')?model:model+':latest'
    if(!tags.models.some(entry=>entry.name===modelName&&/^(?:sha256:)?[a-f0-9]{64}$/i.test(entry.digest)&&entry.size>0&&!entry.remote_model&&!entry.remote_host))
      throw new ProviderFailure('restricted',60_000)
    const context=Math.max(4096,2**Math.ceil(Math.log2(conservativeInputBytes+input.maxOutput)))
    const result=ollamaReply.parse(await requestJson(local+'/api/chat',{method:'POST',signal,headers,
      body:JSON.stringify({model,messages,stream:false,format:input.schema??'json',
        ...(model.startsWith('qwen3:')?{think:false}:{}),options:{num_predict:input.maxOutput,num_ctx:context,temperature:.2}})},160_000))
    return {value:JSON.parse(result.message.content),inputTokens:result.prompt_eval_count??null,outputTokens:result.eval_count??null}
  }
  if(target.provider==='llamacpp'){
    if(conservativeInputBytes+input.maxOutput>8192)throw new ProviderFailure('restricted')
    const catalog=z.object({data:z.array(z.object({id:z.string()}))})
      .parse(await requestJson(llama+'/models',{signal},128_000))
    if(!catalog.data.some(entry=>entry.id===model))throw new ProviderFailure('restricted',60_000)
    const result=cloudReply.parse(await requestJson(llama+'/chat/completions',{method:'POST',signal,headers,
      body:JSON.stringify({model,messages,max_tokens:input.maxOutput,stream:false,temperature:.2,
        response_format:input.schema?{type:'json_schema',schema:input.schema}:{type:'json_object'}})},160_000))
    return {value:JSON.parse(result.choices[0].message.content),inputTokens:result.usage?.prompt_tokens??null,outputTokens:result.usage?.completion_tokens??null}
  }
  if(target.provider==='cloudflare'){
    const configuration=cloudflareAccount()
    if (!configuration || (input.purpose!=='quiz' && input.purpose!=='ask') || !input.catalogMaterial || !cloudflareModels.includes(model))
      throw new ProviderFailure('restricted')
    const body=JSON.stringify({model,messages,store:false,max_completion_tokens:Math.min(input.maxOutput,cloudflareMaxOutput),
      stream:false,temperature:.2,...(model===cloudflareModel?{chat_template_kwargs:{enable_thinking:false}}:{}),
      response_format:input.cloudflareSchema
        ? {type:'json_schema',json_schema:{name:'byterival_quiz',schema:input.cloudflareSchema}}
        : {type:'json_object'}})
    if(Buffer.byteLength(body)>20_000)throw new ProviderFailure('restricted')
    const result=cloudReply.parse(await requestJson(cloudflareApi+configuration.account+'/ai/v1/chat/completions',
      {method:'POST',signal,headers:{...headers,authorization:'Bearer '+configuration.token},body},160_000))
    return {value:JSON.parse(result.choices[0].message.content),inputTokens:result.usage?.prompt_tokens??null,outputTokens:result.usage?.completion_tokens??null}
  }
  if(target.provider==='groq'){
    if(!input.catalogMaterial||!groqModels().includes(model))throw new ProviderFailure('restricted')
    const auth={...headers,authorization:'Bearer '+process.env.BYTERIVAL_GROQ_KEY}
    const catalog=groqCatalog.parse(await requestJson(groqApi+'/models',{headers:auth,signal,cache:'no-store'},128_000))
    if(!catalog.data.some(entry=>entry.id===model&&entry.active!==false&&entry.context_window>=conservativeInputBytes+input.maxOutput))
      throw new ProviderFailure('restricted',60_000)
    const schema=input.groqQuizSchema??input.schema
    const response_format=schema?{type:'json_schema',json_schema:{name:'byterival_output',strict:true,schema}}
      :{type:'json_object'}
    const slots=input.groqQuizSchema?.properties as Record<string,unknown>|undefined
    if(slots)messages[0].content=input.instructions.replace('JSON {questions:[...]}',
      'JSON with keys '+Object.keys(slots).join(', ')+' in question order')
    const result=cloudReply.parse(await requestJson(groqApi+'/chat/completions',{
      method:'POST',signal,headers:auth,body:JSON.stringify({model,messages,temperature:.2,stream:false,
        max_completion_tokens:Math.min(3000,input.maxOutput),reasoning_effort:'low',response_format}),
    },160_000))
    const decoded=JSON.parse(result.choices[0].message.content) as Record<string,unknown>
    return {value:slots?{questions:Object.keys(slots).map(key=>decoded[key])}:decoded,
      inputTokens:result.usage?.prompt_tokens??null,outputTokens:result.usage?.completion_tokens??null}
  }
  const catalog=remoteModels.parse(await requestJson(router+'/models?max_price=0&supported_parameters=response_format&zdr=true',
    {signal,cache:'no-store'},768_000))
  const item=catalog.data.find(row=>row.id===model)
  if(!item||item.context_length<conservativeInputBytes+input.maxOutput||!item.supported_parameters.includes('response_format')||
    !zeroPrice(item.pricing.prompt)||!zeroPrice(item.pricing.completion)||!zeroPrice(item.pricing.request)||
    !Object.values(item.pricing).every(zeroPrice)) throw new ProviderFailure('restricted',60_000)
  const result=cloudReply.parse(await requestJson(router+'/chat/completions',{method:'POST',signal,
    headers:{...headers,authorization:'Bearer '+process.env.BYTERIVAL_OPENROUTER_KEY},
    body:JSON.stringify({model,messages,max_tokens:input.maxOutput,stream:false,response_format:{type:'json_object'},
      provider:{only:approvedHosts(),allow_fallbacks:false,data_collection:'deny',zdr:true,require_parameters:true,
        max_price:{prompt:0,completion:0,request:0,image:0,audio:0}}})},160_000))
  if(result.usage?.cost && !zeroPrice(result.usage.cost))throw new ProviderFailure('restricted',86_400_000)
  return {value:JSON.parse(result.choices[0].message.content),inputTokens:result.usage?.prompt_tokens??null,outputTokens:result.usage?.completion_tokens??null}
}

const active=new Map<Provider,number>()
const health=new Map<string,{until:number;failures:number}>()
const attemptKey=(target:Target)=>target.provider+':'+target.model
function cooldown(target:Target,purpose?:AiPurpose){
  const key=attemptKey(target)
  const taskKeys:AiPurpose[]=purpose?[purpose]:['quiz','interview','code','analytics','ask']
  return Math.max(health.get(key)?.until??0,...taskKeys.map(task=>health.get(key+':'+task)?.until??0))
}

async function reserveAttempt(db:DB,attempt:string,usage:string,target:Target,now:number,purpose:AiPurpose){
  return db.transaction(async()=>{
    if(target.provider==='openrouter'||target.provider==='cloudflare'||target.provider==='groq'){
      const perDay=target.provider==='cloudflare'||target.provider==='groq'?cloudflareDailyAttempts:50
      const day=now-now%86_400_000
      const counts=await db.one<{daily:number;recent:number;ask:number}>(`SELECT
        coalesce(sum(CASE WHEN a.created>=? THEN 1 ELSE 0 END),0) AS daily,
        coalesce(sum(CASE WHEN a.created>? THEN 1 ELSE 0 END),0) AS recent,
        coalesce(sum(CASE WHEN a.created>=? AND u.purpose='ask' THEN 1 ELSE 0 END),0) AS ask
        FROM learning_ai_attempts a JOIN learning_ai_usage u ON u.id=a.usage_id
        WHERE a.provider=? AND a.created>=?`,day,now-60_000,day,target.provider,Math.min(day,now-60_000))
      if((counts?.daily??0)>=perDay||(counts?.recent??0)>=20||(purpose==='ask'&&(counts?.ask??0)>=8))return false
    }
    await db.run("INSERT INTO learning_ai_attempts (id,usage_id,provider,model,created,elapsed_ms,status) VALUES (?,?,?,?,?,0,'reserved')",
      attempt,usage,target.provider,target.model,now)
    return true
  })
}

export async function dispatchLearning<T>(db:DB,usage:string,input:Input,settings:AiRouting,validate:(value:unknown)=>T){
  const quizModel=input.cloudflareQuizMode?cloudflareLargeQuizModel:cloudflareModel
  const groqSlots=input.groqQuizSchema?.properties
  const groqCompatible=!groqSlots||Object.keys(groqSlots).length<=3
  const eligible=targets(input.purpose,settings[input.purpose],input.publicMaterial,input.catalogMaterial).filter(target=>
    (target.provider!=='cloudflare'||target.model===quizModel) &&
    (target.provider!=='groq'||groqCompatible) &&
    cooldown(target,input.purpose)<=Date.now()&&!settings.disabledModels.includes(attemptKey(target)))
  const primary=eligible[0]
  const backup=eligible.find(candidate=>candidate.provider!==primary?.provider)??eligible[1]
  const candidates=primary?(backup?[primary,backup]:[primary]):[]
  const cloudflareTimeout=input.cloudflareQuizMode ? cloudflareQuizTimeouts[input.cloudflareQuizMode] : undefined
  const usesCloudflare=candidates.some(target=>target.provider==='cloudflare')
  const total=AbortSignal.any([AbortSignal.timeout(usesCloudflare&&cloudflareTimeout?cloudflareTimeout+10_000:24_000),
    ...(input.signal?[input.signal]:[])])
  for(const [index,target] of candidates.entries()){
    if(total.aborted)break
    const key=attemptKey(target)
    const started=Date.now()
    const attempt=id()
    if(!await reserveAttempt(db,attempt,usage,target,started,input.purpose))continue
    let outcome:Outcome='invalid'
    active.set(target.provider,(active.get(target.provider)??0)+1)
    let receivedContent = false
    try{
      const normalTimeout=index===0&&candidates.length>1?10_000:19_000
      const timeout=target.provider==='cloudflare'?(cloudflareTimeout??normalTimeout):normalTimeout
      const reply=await call(target,input,AbortSignal.any([total,AbortSignal.timeout(timeout)]))
      receivedContent = true
      const result=validate(reply.value)
      if(total.aborted)throw new ProviderFailure('cancelled')
      outcome='complete'
      health.delete(key)
      health.delete(key+':'+input.purpose)
      return {result,provider:target.provider,model:target.model,inputTokens:reply.inputTokens,outputTokens:reply.outputTokens}
    }catch(error){
      outcome=input.signal?.aborted?'cancelled':error instanceof ProviderFailure?error.outcome
        :error instanceof SyntaxError||error instanceof z.ZodError||error instanceof Problem?'invalid':'unavailable'
      // A model can misunderstand an individual prompt even while its endpoint is healthy.
      // Only transport/protocol failures should prevent other learners from trying that model.
      if(outcome!=='cancelled' && !receivedContent){
        const healthKey=outcome==='invalid'?key+':'+input.purpose:key
        const failures=(health.get(healthKey)?.failures??0)+1
        const delay=error instanceof ProviderFailure&&error.retryMs?error.retryMs:Math.min(120_000,2000*2**Math.min(6,failures))
        health.set(healthKey,{failures,until:Date.now()+delay})
      }
    }finally{
      active.set(target.provider,(active.get(target.provider)??1)-1)
      await db.run('UPDATE learning_ai_attempts SET elapsed_ms=?,status=?,cooldown_until=? WHERE id=?',
        Date.now()-started,outcome,cooldown(target,input.purpose)||null,attempt).catch(()=>{})
    }
  }
}

export async function multiAiStatus(db:DB) {
  const since=Date.now()-30*86_400_000
  const attempts=await db.all<{provider:Provider;model:string;requests:number;successes:number;latency:number|null;last_success:number|null}>(`
    SELECT provider,model,count(*) AS requests,sum(CASE WHEN status='complete' THEN 1 ELSE 0 END) AS successes,
    avg(elapsed_ms) AS latency,max(CASE WHEN status='complete' THEN created ELSE NULL END) AS last_success
    FROM learning_ai_attempts WHERE created>? GROUP BY provider,model ORDER BY provider,model LIMIT 40`,since)
  return providers.map(provider=>({provider,active:active.get(provider)??0,
    models:providerModels(provider).map(model=>({model,
      cooldown:cooldown({provider,model})||null,
      usage:attempts.find(row=>row.provider===provider&&row.model===model)??null})),
    history:attempts.filter(row=>row.provider===provider),
  }))
}
