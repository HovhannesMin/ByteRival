import { z } from 'zod'
import { hash, id, Problem, type DB } from './db'
import { aiRouting, dispatchLearning, multiAiConfigured, type AiPurpose, type CloudflareQuizMode, type Provider } from './multi-ai'
export { boundedJson } from './multi-ai'

export const aiSettingsInput = z.strictObject({
  model: z.string().regex(/^[a-zA-Z0-9_.-]{1,80}$/),
  dailyUser: z.number().int().min(1).max(60),
  dailyTotal: z.number().int().min(1).max(500),
  inputUsdPerMillion: z.number().min(0).max(1000),
  outputUsdPerMillion: z.number().min(0).max(1000),
})
export type AiSettings = z.infer<typeof aiSettingsInput>
export async function aiSettings(db: DB) {
  const row = await db.one<{value:string}>("SELECT value FROM learning_settings WHERE key='ai'")
  return row ? aiSettingsInput.parse(JSON.parse(row.value)) : {
    model: process.env.BYTERIVAL_AI_MODEL || 'gpt-6.1-terra', dailyUser: 20, dailyTotal: 100,
    inputUsdPerMillion: Number(process.env.BYTERIVAL_AI_INPUT_USD_PER_MILLION) || 0,
    outputUsdPerMillion: Number(process.env.BYTERIVAL_AI_OUTPUT_USD_PER_MILLION) || 0,
  }
}
export function aiProvider(purpose:AiPurpose='quiz', publicMaterial=true, routing?:Awaited<ReturnType<typeof aiRouting>>, catalogMaterial=false,externalEducation=false) {
  if (process.env.NODE_ENV !== 'production' && process.env.BYTERIVAL_AI_PROVIDER === 'mock') return 'mock'
  if (process.env.BYTERIVAL_AI_PROVIDER === 'multi' && multiAiConfigured(purpose,publicMaterial,routing,catalogMaterial,externalEducation)) return 'multi'
  return 'disabled'
}

export function educationalText(value: string) {
  return [...value].filter(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127
    || ['\t','\n','\r'].includes(character)).join('')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email removed]')
    .replace(/(?:gsk_|sk-or-v1-|gh[pousr]_|AIza)[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._~+/-]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi,'[credential removed]')
    .replace(/(?:sk-[a-zA-Z0-9_-]{16,}|postgres(?:ql)?:\/\/[^\s]+)/g, '[credential removed]').trim()
}

export function requireArmenian(text:string,locale:'hy'|'en'){
  if(locale!=='hy')return
  const letters=text.match(/\p{L}/gu)?.length??0
  const armenian=text.match(/\p{Script=Armenian}/gu)?.length??0
  if(!armenian||armenian<Math.min(6,letters)||armenian<letters*.4)throw new Problem(422,'AI did not return the requested language.')
}

const providerUnavailable = 'The AI provider could not complete this request.'
let requests = 0
let askRequests = 0
const activeUsers=new Set<string>()
type Pending={ask:boolean; limit:number; take:()=>void}
const queue:Pending[]=[]

// Keep a slot available for studios and interviews even during bursts of chat.
function drainQueue(){
  for(const item of [...queue]){
    if(requests>=item.limit||(item.ask&&askRequests>=1))continue
    requests++
    if(item.ask)askRequests++
    item.take()
  }
}
async function acquire(ask:boolean,limit:number,signal?:AbortSignal){
  if(queue.length>=10||ask&&queue.filter(item=>item.ask).length>=6)
    throw new Problem(429,'AI is busy. Try again shortly.')
  return new Promise<void>((resolve,reject)=>{
    function remove(){
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
      queue.splice(queue.indexOf(item),1)
    }
    function cancel(){
      remove()
      reject(signal?.aborted?new Problem(499,'AI request cancelled.'):new Problem(429,'AI is busy. Try again shortly.'))
    }
    const item={ask,limit,take(){remove();resolve()}}
    const timer=setTimeout(cancel,4500)
    signal?.addEventListener('abort',cancel,{once:true})
    queue.push(item)
    drainQueue()
  })
}

type Request = { principal: string; purpose: AiPurpose; instructions: string; input: unknown;
  mock: () => unknown; maxOutput?: number; publicMaterial?: boolean; catalogMaterial?: boolean; externalEducation?:boolean; preview?:(text:string)=>Promise<void>; signal?:AbortSignal; providerOnly?:Provider; fallbackFrom?:Provider; schema?:Record<string,unknown>;
  cloudflareSchema?:Record<string,unknown>; cloudflareQuizMode?:CloudflareQuizMode; groqQuizSchema?:Record<string,unknown>;
  dailyUser?:number; dailyTotal?:number; includeModel?:boolean }
export async function generateLearning<T>(db:DB, request:Request, validate: (value:unknown)=>T) {
  const routing = await aiRouting(db)
  const source=request.fallbackFrom
  if(source&&(!routing.fallback||request.providerOnly||!routing[request.purpose].includes(source)||
    !multiAiConfigured(request.purpose,Boolean(request.publicMaterial),{...routing,[request.purpose]:[source]},request.catalogMaterial,request.externalEducation)))
    throw new Problem(409,'Choose an enabled provider and enable automatic fallback first.')
  const provider = aiProvider(request.purpose,Boolean(request.publicMaterial),routing,request.catalogMaterial,request.externalEducation)
  if (provider === 'disabled') throw new Problem(503,'AI has not been configured.')
  const input = JSON.stringify(request.input)
  if (Buffer.byteLength(input,'utf8') > 48_000 || request.instructions.length > 8000)
    throw new Problem(400,'This request exceeds the AI input limit.')
  if (request.signal?.aborted) throw new Problem(499,'AI request cancelled.')
  const isAsk=request.purpose==='ask'
  if(activeUsers.has(request.principal))throw new Problem(429,'Wait for your current AI request to finish.')
  activeUsers.add(request.principal)
  try{await acquire(isAsk,routing.concurrency,request.signal)}
  catch(error){activeUsers.delete(request.principal);throw error}
  const usage = id()
  let reserved = false
  let measured: { inputTokens: number|null; outputTokens: number|null; cost: number|null } | undefined
  try {
    const configuration = await aiSettings(db)
    const now = Date.now()
    const bucket = now - now % 86_400_000
    const principal = hash('learning-ai:' + request.principal)
    await db.transaction(async () => {
      const totals = await db.one<{total:number;personal:number}>(`SELECT count(*) AS total,
        coalesce(sum(CASE WHEN principal=? THEN 1 ELSE 0 END),0) AS personal
        FROM learning_ai_usage WHERE created>=? AND (CASE WHEN purpose='ask' THEN 1 ELSE 0 END)=?`,principal,bucket,Number(request.purpose==='ask'))
      const dailyTotal=request.purpose==='ask'?(request.dailyTotal??20):configuration.dailyTotal
      const dailyUser=request.purpose==='ask'?(request.dailyUser??5):configuration.dailyUser
      if ((totals?.total ?? 0) >= dailyTotal || (totals?.personal ?? 0) >= dailyUser)
        throw new Problem(429,'The daily AI request limit has been reached.')
      await db.run("INSERT INTO learning_ai_usage (id,principal,purpose,model,created,status) VALUES (?,?,?,?,?,'reserved')",
        usage,principal,request.purpose,provider,now)
    })
    reserved = true
    // Probe the real alternate path without inventing an outage in the health ledger.
    const resolvedRouting=source?{...routing,fallback:false,
      [request.purpose]:routing[request.purpose].filter(target=>target!==source)}:request.providerOnly?{...routing,
      [request.purpose]:routing[request.purpose].filter(target=>target===request.providerOnly)}:routing
    const output = provider === 'mock'
      ? { result:validate(request.mock()),provider,model:'mock',inputTokens:null,outputTokens:null }
      : await dispatchLearning(db,usage,{purpose:request.purpose,instructions:request.instructions,input,
        maxOutput:Math.min(request.maxOutput??6000,6000),publicMaterial:request.publicMaterial,catalogMaterial:request.catalogMaterial,externalEducation:request.externalEducation,signal:request.signal,preview:request.preview,
        schema:request.schema,cloudflareSchema:request.cloudflareSchema,cloudflareQuizMode:request.cloudflareQuizMode,groqQuizSchema:request.groqQuizSchema},resolvedRouting,validate)
    if(request.signal?.aborted)throw new Problem(499,'AI request cancelled.')
    if(!output)throw new Problem(503,providerUnavailable)
    measured={inputTokens:output.inputTokens,outputTokens:output.outputTokens,cost:provider==='mock'?null:0}
    await db.run("UPDATE learning_ai_usage SET status='complete',model=?,input_tokens=?,output_tokens=?,cost_microusd=? WHERE id=?",
      output.model,measured.inputTokens,measured.outputTokens,measured.cost,usage)
    return {result:output.result,provider:output.provider,...(request.includeModel?{model:output.model}:{})}
  } catch (error) {
    if (reserved) await db.run("UPDATE learning_ai_usage SET status='failed',input_tokens=?,output_tokens=?,cost_microusd=? WHERE id=?",
      measured?.inputTokens ?? null,measured?.outputTokens ?? null,measured?.cost ?? null,usage).catch(() => {})
    if (error instanceof Problem) throw error
    throw new Problem(502, providerUnavailable)
  } finally {
    activeUsers.delete(request.principal)
    requests--
    if(isAsk)askRequests--
    drainQueue()
  }
}
