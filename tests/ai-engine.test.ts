import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { anonymousPractice } from '../server/learning-coaching'
import { openDatabase } from '../server/db'
import { generateLearning, educationalText, requireArmenian } from '../server/learning-ai'
import { readAnswerStream } from '../server/ai-stream'
import { rankModel } from '../server/ai-quality'
import { multiAiStatus } from '../server/multi-ai'

afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
const setup=async(fallback=true)=>{
  vi.stubEnv('BYTERIVAL_AI_PROVIDER','multi')
  vi.stubEnv('BYTERIVAL_GROQ_FREE_APPROVED','1')
  vi.stubEnv('BYTERIVAL_GROQ_KEY','gsk_FictionalTestingOnly_123456789')
  vi.stubEnv('BYTERIVAL_GROQ_MODELS','openai/gpt-oss-20b')
  vi.stubEnv('BYTERIVAL_CLOUDFLARE_FREE_APPROVED','1')
  vi.stubEnv('BYTERIVAL_CLOUDFLARE_ACCOUNT_ID','a'.repeat(32))
  vi.stubEnv('BYTERIVAL_CLOUDFLARE_TOKEN','fixture-only-token-for-cloudflare-tests')
  const db=await openDatabase(':memory:')
  const order=['groq','cloudflare']
  await db.run('INSERT INTO learning_settings VALUES (?,?)','multi-ai',JSON.stringify({
    strategy:'manual',fallback,ask:order,quiz:order,interview:order,concurrency:2,
  }))
  return db
}
const task={purpose:'interview' as const,principal:'fictional',externalEducation:true,
  instructions:'Ask a new follow-up.',input:{priorTurns:[{question:'First?',answer:'Queues are FIFO.'}]},mock:()=>undefined}
const valid=(value:unknown)=>z.object({question:z.string().min(5)}).parse(value)
const catalog=()=>Response.json({data:[{id:'openai/gpt-oss-20b',context_window:128000}]})
const reply=(content:string)=>Response.json({choices:[{message:{content},finish_reason:'stop'}]})

it('tests a separate eligible provider without reporting a fabricated outage',async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(reply('{"question":"Where would you use FIFO?"}'))
  vi.stubGlobal('fetch',fetch)
  for(const enabled of [false,true]){
    const db=await setup(enabled)
    try{
      const call=generateLearning(db,{...task,fallbackFrom:'groq'},valid)
      if(!enabled)await expect(call).rejects.toMatchObject({status:409})
      else await expect(call).resolves.toMatchObject({provider:'cloudflare'})
      expect(await db.all('SELECT provider,status FROM learning_ai_attempts')).toEqual(enabled?[{provider:'cloudflare',status:'complete'}]:[])
    }finally{await db.close()}
  }
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('stops immediately on an upstream safety refusal, including ambiguous 400s',async()=>{
  const db=await setup()
  try{
    for(const result of [
      Response.json({error:{code:'content_policy_violation'}},{status:400}),
      Response.json({errors:[{message:'restricted'}]},{status:400}),
      Response.json({choices:[{message:{refusal:'restricted'},finish_reason:'stop'}]}),
    ]){
      const fetch=vi.fn().mockResolvedValueOnce(catalog()).mockResolvedValueOnce(result)
      vi.stubGlobal('fetch',fetch)
      await expect(generateLearning(db,task,valid)).rejects.toMatchObject({status:422})
      expect(fetch).toHaveBeenCalledTimes(2)
    }
  }finally{await db.close()}
})
it('keeps context through an invalid interview response and excludes unconsented content',async()=>{
  const db=await setup()
  const seen:string[]=[]
  vi.stubGlobal('fetch',vi.fn(async(url:string,options:RequestInit)=>{
    if(url.endsWith('/models'))return catalog()
    seen.push(JSON.parse(String(options.body)).messages[1].content)
    return url.includes('groq.com')?reply('{}'):reply('{"question":"Where would you use FIFO?"}')
  }))
  try{
    await expect(generateLearning(db,{...task,externalEducation:false},valid)).rejects.toMatchObject({status:503})
    expect(seen).toHaveLength(0)
    await expect(generateLearning(db,task,valid)).resolves.toMatchObject({provider:'cloudflare'})
    expect(seen).toEqual([JSON.stringify(task.input),JSON.stringify(task.input)])
    const status=await multiAiStatus(db)
    expect(status.find(node=>node.provider==='groq')?.budget?.used).toBe(1)
    expect(JSON.stringify(status)).not.toContain('FictionalTestingOnly')
  }finally{await db.close()}
})
it('respects disabled fallback and excludes an interrupted stream from completed results',async()=>{
  const db=await setup(false)
  const fetch=vi.fn().mockResolvedValueOnce(catalog()).mockResolvedValueOnce(reply('{}'))
  vi.stubGlobal('fetch',fetch)
  try{
    await expect(generateLearning(db,task,valid)).rejects.toMatchObject({status:503})
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(await db.one('SELECT status FROM learning_ai_usage')).toMatchObject({status:'failed'})
  }finally{await db.close()}
})
it('rejects incomplete streams and sends only visible text including split Unicode',async()=>{
  const event=(delta:unknown,finish_reason:string|null=null)=>'data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\n'
  const answer='Ամենափոքր զույգ դրական թիվը 2 է։'
  const chunk=event({reasoning:'internal'})+event({content:answer})
  const frame=vi.fn()
  await expect(readAnswerStream(new Response(chunk),frame)).rejects.toThrow()
  const bytes=new TextEncoder().encode(chunk+event({},'stop')+'data: [DONE]\n\n')
  const result=await readAnswerStream(new Response(new ReadableStream({
    start(controller){for(const byte of bytes)controller.enqueue(Uint8Array.of(byte));controller.close()},
  })),frame)
  expect(frame).toHaveBeenCalledWith(answer)
  expect(JSON.stringify(frame.mock.calls)).not.toContain('internal')
  expect(JSON.parse(result.choices[0].message.content)).toEqual({answer})
})
it('ranks only measured capabilities and excludes credentials and language mismatches',()=>{
  const fast={model:'openai/gpt-oss-20b',armenian:true,latency:800,success:.9,remaining:.9}
  const fluent={...fast,model:'@cf/google/gemma-4-26b-a4b-it',latency:3200}
  expect(rankModel('quality',fluent)).toBeGreaterThan(rankModel('quality',fast))
  expect(rankModel('fastest',fast)).toBeGreaterThan(rankModel('fastest',fluent))
  expect(rankModel('coding',fast)).toBeGreaterThan(rankModel('coding',fluent))
  expect(educationalText('Bearer '+ 'A'.repeat(48)+' person@example.invalid')).toBe('[credential removed] [email removed]')
  expect(()=>requireArmenian('123456','hy')).toThrow()
})
it('recovers after a timeout without leaking the provider error or retrying a disabled model',async()=>{
  const db=await setup()
  try{
    const fetch=vi.fn().mockResolvedValueOnce(catalog()).mockRejectedValueOnce(new DOMException('Timed out','TimeoutError'))
      .mockResolvedValueOnce(reply('{"question":"Can you give an example?"}'))
    vi.stubGlobal('fetch',fetch)
    await expect(generateLearning(db,task,valid)).resolves.toMatchObject({provider:'cloudflare'})
    expect(await db.all('SELECT status FROM learning_ai_attempts ORDER BY status')).toEqual([{status:'complete'},{status:'unavailable'}])
  }finally{await db.close()}
})

it('reduces coaching input to public topics and coarse practice bands',()=>{
  expect(anonymousPractice([{topic:'Personal workshop title',correct:1,attempts:8},
    {topic:'Python programming',correct:9,attempts:10}])).toEqual([
    {topic:'Topic 1',practice:'revisit basics'},{topic:'Python programming',practice:'review'},
  ])
})
