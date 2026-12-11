import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { openDatabase } from '../server/db'
import { generateLearning } from '../server/learning-ai'

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
const task={principal:'fictional-teacher',purpose:'quiz' as const,publicMaterial:true,
  instructions:'Return JSON only.',input:{topic:'Arrays'},mock:()=>({ok:true})}
const validate=(value:unknown)=>z.object({ok:z.literal(true)}).parse(value)
function configured(suffix:string){
  const model='fixture/model-'+suffix+':free'
  vi.stubEnv('BYTERIVAL_AI_PROVIDER','multi')
  vi.stubEnv('BYTERIVAL_OLLAMA_LOCAL_ONLY','1')
  vi.stubEnv('BYTERIVAL_OLLAMA_MODELS','fixture-local-'+suffix)
  vi.stubEnv('BYTERIVAL_OPENROUTER_KEY','synthetic-key-not-for-external-use')
  vi.stubEnv('BYTERIVAL_OPENROUTER_POLICY_APPROVED','1')
  vi.stubEnv('BYTERIVAL_OPENROUTER_MODELS',model)
  vi.stubEnv('BYTERIVAL_OPENROUTER_ENDPOINTS','fixture-host')
  return model
}
function catalog(model:string,request:string|undefined='0'){
  return Response.json({data:[{id:model,context_length:128000,supported_parameters:['response_format'],
    pricing:{prompt:'0',completion:'0',...(request===undefined?{}:{request})}}]})
}
it('falls back after cooldown to an exact, approved zero-price route and never drops privacy controls',async()=>{
  const model=configured('fallback')
  const db=await openDatabase(':memory:')
  try{
    const fetch=vi.fn(async (input:string,request:RequestInit)=>{
      if(input.endsWith('/api/tags'))return new Response('',{status:429,headers:{'retry-after':'60'}})
      if(input.includes('/models?'))return catalog(model)
      const body=JSON.parse(String(request.body))
      expect(body).toMatchObject({model,stream:false,provider:{allow_fallbacks:false,zdr:true,require_parameters:true,
        data_collection:'deny',only:['fixture-host'],max_price:{prompt:0,completion:0,request:0}}})
      expect(body).not.toHaveProperty('models')
      return Response.json({choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}],usage:{prompt_tokens:16,completion_tokens:7,cost:0}})
    })
    vi.stubGlobal('fetch',fetch)
    expect(await generateLearning(db,task,validate)).toEqual({result:{ok:true},provider:'openrouter'})
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(await db.all('SELECT provider,status FROM learning_ai_attempts ORDER BY created,provider')).toEqual([
      {provider:'ollama',status:'rate-limited'},{provider:'openrouter',status:'complete'},
    ])
    expect(await db.one("SELECT cost_microusd FROM learning_ai_usage")).toEqual({cost_microusd:0})
  }finally{await db.close()}
})
it('rejects nonzero or missing request costs and keeps private content outside the cloud route',async()=>{
  for(const scenario of ['paid','missing','private','interview'] as const){
    const model=configured(scenario)
    vi.stubEnv('BYTERIVAL_OLLAMA_LOCAL_ONLY','0')
    const fetch=vi.fn(async (url:string)=>{
      expect(url).toContain('/models?')
      return scenario==='missing'
        ?Response.json({data:[{id:model,context_length:128000,supported_parameters:['response_format'],pricing:{prompt:'0',completion:'0'}}]})
        :catalog(model,'0.0001')
    })
    vi.stubGlobal('fetch',fetch)
    const db=await openDatabase(':memory:')
    try{
      await expect(generateLearning(db,{...task,publicMaterial:scenario!=='private',
        purpose:scenario==='interview'?'interview':'quiz'},validate)).rejects.toMatchObject({status:503})
      expect(fetch).toHaveBeenCalledTimes(scenario==='private'||scenario==='interview'?0:1)
    }finally{await db.close()}
  }
})
it('keeps invalid replies out of application state and checks cancellation before dispatch',async()=>{
  const model=configured('invalid')
  vi.stubEnv('BYTERIVAL_OLLAMA_LOCAL_ONLY','0')
  const fetch=vi.fn(async (url:string)=>url.includes('/models?')?catalog(model)
    :Response.json({choices:[{message:{content:'{"ok":false}'},finish_reason:'stop'}]}))
  vi.stubGlobal('fetch',fetch)
  const db=await openDatabase(':memory:')
  try{
    await expect(generateLearning(db,task,validate)).rejects.toMatchObject({status:503})
    expect(await db.one('SELECT status FROM learning_ai_attempts')).toEqual({status:'invalid'})
    const abort=new AbortController()
    abort.abort()
    await expect(generateLearning(db,{...task,signal:abort.signal},validate)).rejects.toMatchObject({status:499})
    expect(fetch).toHaveBeenCalledTimes(2)
  }finally{await db.close()}
})

it('reserves provider attempts within the anonymous free-plan budget before fetching',async()=>{
  const model=configured('limit')
  vi.stubEnv('BYTERIVAL_OLLAMA_LOCAL_ONLY','0')
  const fetch=vi.fn()
  vi.stubGlobal('fetch',fetch)
  const db=await openDatabase(':memory:')
  try{
    const now=Date.now()
    await db.transaction(async()=>{
      await db.run("INSERT INTO learning_ai_usage (id,principal,purpose,model,created,status) VALUES ('limit-fixture','fixture','quiz',?,?,'complete')",model,now)
      for(let index=0;index<20;index++)await db.run(
        "INSERT INTO learning_ai_attempts (id,usage_id,provider,model,created,elapsed_ms,status) VALUES (?,'limit-fixture','openrouter',?,?,0,'complete')",
        'attempt-limit-'+index,model,now)
    })
    await expect(generateLearning(db,task,validate)).rejects.toMatchObject({status:503})
    expect(fetch).not.toHaveBeenCalled()
  }finally{await db.close()}
})
