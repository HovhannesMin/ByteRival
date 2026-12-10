import { z } from 'zod'
import { hash, id, Problem, type DB } from './db'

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
export function aiProvider() {
  if (process.env.NODE_ENV !== 'production' && process.env.BYTERIVAL_AI_PROVIDER === 'mock') return 'mock'
  if (process.env.BYTERIVAL_AI_PROVIDER === 'openai' && process.env.BYTERIVAL_OPENAI_KEY
    && process.env.BYTERIVAL_AI_EXTERNAL_APPROVED === '1') return 'openai'
  return 'disabled'
}

export async function boundedJson(response: Response, max: number): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Empty response')
  let size = 0
  const fragments: Uint8Array[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) throw new Error('Response exceeds configured limit')
      fragments.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  return JSON.parse(Buffer.concat(fragments).toString('utf8')) as unknown
}
export function educationalText(value: string) {
  return [...value].filter(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127
    || ['\t','\n','\r'].includes(character)).join('')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email removed]')
    .replace(/(?:sk-[a-zA-Z0-9_-]{16,}|postgres(?:ql)?:\/\/[^\s]+)/g, '[credential removed]').trim()
}

const reply = z.object({
  choices: z.array(z.object({message:z.object({content:z.string().max(48_000)})})).min(1),
  usage: z.object({prompt_tokens:z.number().int().nonnegative(),completion_tokens:z.number().int().nonnegative()}).optional(),
})
const providerUnavailable = 'The AI provider could not complete this request.'
let requests = 0

type Request = { principal: string; purpose: 'quiz' | 'interview'; instructions: string; input: unknown;
  mock: () => unknown; maxOutput?: number }
export async function generateLearning<T>(db:DB, request:Request, validate: (value:unknown)=>T) {
  const provider = aiProvider()
  if (provider === 'disabled') throw new Problem(503,'AI has not been configured.')
  const input = JSON.stringify(request.input)
  if (Buffer.byteLength(input,'utf8') > 48_000 || request.instructions.length > 8000)
    throw new Problem(400,'This request exceeds the AI input limit.')
  if (requests >= 2) throw new Problem(429,'AI is busy. Try again shortly.')
  requests++
  const usage = id()
  let reserved = false
  let measured: { inputTokens: number; outputTokens: number; cost: number | null } | undefined
  try {
    const configuration = await aiSettings(db)
    const now = Date.now()
    const bucket = now - now % 86_400_000
    const principal = hash('learning-ai:' + request.principal)
    await db.transaction(async () => {
      const totals = await db.one<{total:number;personal:number}>(`SELECT count(*) AS total,
        coalesce(sum(CASE WHEN principal=? THEN 1 ELSE 0 END),0) AS personal
        FROM learning_ai_usage WHERE created>=?`,principal,bucket)
      if ((totals?.total ?? 0) >= configuration.dailyTotal || (totals?.personal ?? 0) >= configuration.dailyUser)
        throw new Problem(429,'The daily AI request limit has been reached.')
      await db.run("INSERT INTO learning_ai_usage (id,principal,purpose,model,created,status) VALUES (?,?,?,?,?,'reserved')",
        usage,principal,request.purpose,provider === 'mock' ? 'mock' : configuration.model,now)
    })
    reserved = true
    let output: unknown
    if (provider === 'mock') output = request.mock()
    else {
      const body = JSON.stringify({
        model: configuration.model, store: false, response_format: {type:'json_object'},
        max_completion_tokens: Math.min(request.maxOutput ?? 6000,6000),
        messages: [{role:'system',content:request.instructions},{role:'user',content:input}],
      })
      const signal = AbortSignal.timeout(20_000)
      const send = () => fetch('https://api.openai.com/v1/chat/completions', {
        method:'POST',redirect:'error',signal,headers:{
          'content-type':'application/json',authorization:'Bearer '+process.env.BYTERIVAL_OPENAI_KEY,
        },body,
      })
      let response = await send()
      if (response.status === 429 && Number(response.headers.get('retry-after') ?? 99) <= 1) {
        await response.body?.cancel()
        response = await send()
      }
      if (!response.ok) { await response.body?.cancel(); throw new Problem(503,providerUnavailable) }
      const data = reply.parse(await boundedJson(response, 128_000))
      if (data.usage) {
        const {prompt_tokens:inputTokens,completion_tokens:outputTokens} = data.usage
        measured = {inputTokens,outputTokens,
          cost: configuration.inputUsdPerMillion > 0 && configuration.outputUsdPerMillion > 0
            ? Math.ceil(inputTokens*configuration.inputUsdPerMillion+outputTokens*configuration.outputUsdPerMillion) : null}
      }
      output = JSON.parse(data.choices[0].message.content)
    }
    const result = validate(output)
    await db.run("UPDATE learning_ai_usage SET status='complete',input_tokens=?,output_tokens=?,cost_microusd=? WHERE id=?",
      measured?.inputTokens ?? null,measured?.outputTokens ?? null,measured?.cost ?? null,usage)
    return { result, provider }
  } catch (error) {
    if (reserved) await db.run("UPDATE learning_ai_usage SET status='failed',input_tokens=?,output_tokens=?,cost_microusd=? WHERE id=?",
      measured?.inputTokens ?? null,measured?.outputTokens ?? null,measured?.cost ?? null,usage).catch(() => {})
    if (error instanceof Problem) throw error
    throw new Problem(502, providerUnavailable)
  } finally { requests-- }
}
