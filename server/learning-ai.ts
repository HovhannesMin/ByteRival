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
export function aiProvider(purpose:AiPurpose='quiz', publicMaterial=true, routing?:Awaited<ReturnType<typeof aiRouting>>, catalogMaterial=false) {
  if (process.env.NODE_ENV !== 'production' && process.env.BYTERIVAL_AI_PROVIDER === 'mock') return 'mock'
  if (process.env.BYTERIVAL_AI_PROVIDER === 'multi' && multiAiConfigured(purpose,publicMaterial,routing,catalogMaterial)) return 'multi'
  return 'disabled'
}

export function educationalText(value: string) {
  return [...value].filter(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127
    || ['\t','\n','\r'].includes(character)).join('')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email removed]')
    .replace(/(?:sk-[a-zA-Z0-9_-]{16,}|postgres(?:ql)?:\/\/[^\s]+)/g, '[credential removed]').trim()
}

export function requireArmenian(text:string,locale:'hy'|'en'){
  if(locale!=='hy')return
  const letters=text.match(/\p{L}/gu)?.length??0
  const armenian=text.match(/\p{Script=Armenian}/gu)?.length??0
  if(armenian<Math.min(6,letters)||armenian<letters*.4)throw new Problem(422,'AI did not return the requested language.')
}

const providerUnavailable = 'The AI provider could not complete this request.'
let requests = 0
let askRequests = 0

type Request = { principal: string; purpose: AiPurpose; instructions: string; input: unknown;
  mock: () => unknown; maxOutput?: number; publicMaterial?: boolean; catalogMaterial?: boolean; signal?:AbortSignal; providerOnly?:Provider; schema?:Record<string,unknown>;
  cloudflareSchema?:Record<string,unknown>; cloudflareQuizMode?:CloudflareQuizMode; groqQuizSchema?:Record<string,unknown>;
  dailyUser?:number; dailyTotal?:number; includeModel?:boolean }
export async function generateLearning<T>(db:DB, request:Request, validate: (value:unknown)=>T) {
  const routing = await aiRouting(db)
  const provider = aiProvider(request.purpose,Boolean(request.publicMaterial),routing,request.catalogMaterial)
  if (provider === 'disabled') throw new Problem(503,'AI has not been configured.')
  const input = JSON.stringify(request.input)
  if (Buffer.byteLength(input,'utf8') > 48_000 || request.instructions.length > 8000)
    throw new Problem(400,'This request exceeds the AI input limit.')
  if (request.signal?.aborted) throw new Problem(499,'AI request cancelled.')
  const isAsk=request.purpose==='ask'
  if (requests >= routing.concurrency || (isAsk&&askRequests>=1)) throw new Problem(429,'AI is busy. Try again shortly.')
  requests++
  if(isAsk)askRequests++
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
    const resolvedRouting=request.providerOnly?{...routing,
      [request.purpose]:routing[request.purpose].filter(target=>target===request.providerOnly)}:routing
    const output = provider === 'mock'
      ? { result:validate(request.mock()),provider,model:'mock',inputTokens:null,outputTokens:null }
      : await dispatchLearning(db,usage,{purpose:request.purpose,instructions:request.instructions,input,
        maxOutput:Math.min(request.maxOutput??6000,6000),publicMaterial:request.publicMaterial,catalogMaterial:request.catalogMaterial,signal:request.signal,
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
    requests--
    if(isAsk)askRequests--
  }
}
