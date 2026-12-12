import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { openDatabase } from '../server/db'
import { generateLearning } from '../server/learning-ai'
import { quizGeneration, quizGenerationInput } from '../server/learning-quiz-ai'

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
  let responseIsValid = false
  const fetch=vi.fn(async (url:string)=>url.includes('/models?')?catalog(model)
    :Response.json({choices:[{message:{content:JSON.stringify({ok:responseIsValid})},finish_reason:'stop'}]}))
  vi.stubGlobal('fetch',fetch)
  const db=await openDatabase(':memory:')
  try{
    await expect(generateLearning(db,task,validate)).rejects.toMatchObject({status:503})
    expect(await db.one('SELECT status FROM learning_ai_attempts')).toEqual({status:'invalid'})
    const abort=new AbortController()
    abort.abort()
    await expect(generateLearning(db,{...task,signal:abort.signal},validate)).rejects.toMatchObject({status:499})
    expect(fetch).toHaveBeenCalledTimes(2)
    responseIsValid = true
    await expect(generateLearning(db,{...task,principal:'another-learner'},validate)).resolves.toMatchObject({provider:'openrouter'})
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

it('never tries a cloud route for private coaching and tries a second local engine after a failure',async()=>{
  configured('private-coach')
  vi.stubEnv('BYTERIVAL_LLAMA_CPP_LOCAL_ONLY','1')
  vi.stubEnv('BYTERIVAL_LLAMA_CPP_MODELS','local-fixture')
  const fetch=vi.fn(async (url:string)=>{
    if(url.endsWith('/api/tags'))return new Response('',{status:503})
    expect(url).toContain('127.0.0.1:11435')
    if(url.endsWith('/models'))return Response.json({data:[{id:'local-fixture'}]})
    return Response.json({choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}]})
  })
  vi.stubGlobal('fetch',fetch)
  const db=await openDatabase(':memory:')
  try{
    expect(await generateLearning(db,{...task,purpose:'code'},validate)).toEqual({result:{ok:true},provider:'llamacpp'})
    expect(fetch).toHaveBeenCalledTimes(3)
  }finally{await db.close()}
})

function configuredCloudflare() {
  vi.stubEnv('BYTERIVAL_AI_PROVIDER','multi')
  vi.stubEnv('BYTERIVAL_CLOUDFLARE_FREE_APPROVED','1')
  vi.stubEnv('BYTERIVAL_CLOUDFLARE_ACCOUNT_ID','a'.repeat(32))
  vi.stubEnv('BYTERIVAL_CLOUDFLARE_TOKEN','fixture-only-token-for-cloudflare-tests')
  vi.stubEnv('BYTERIVAL_OLLAMA_LOCAL_ONLY','0')
  vi.stubEnv('BYTERIVAL_LLAMA_CPP_LOCAL_ONLY','0')
  vi.stubEnv('BYTERIVAL_OPENROUTER_POLICY_APPROVED','0')
}

it('sends only a canonical public quiz topic with validated structured options to Workers AI',async()=>{
  configuredCloudflare()
  const db=await openDatabase(':memory:')
  try{
    const fetch=vi.fn(async (url:string, init:RequestInit)=>{
      expect(url).toBe('https://api.cloudflare.com/client/v4/accounts/'+'a'.repeat(32)+'/ai/v1/chat/completions')
      expect(init.redirect).toBe('error')
      expect(init.headers).toMatchObject({authorization:'Bearer fixture-only-token-for-cloudflare-tests'})
      const body=JSON.parse(String(init.body))
      expect(body).toMatchObject({model:'@cf/google/gemma-4-26b-a4b-it',store:false,stream:false,max_completion_tokens:3000,
        chat_template_kwargs:{enable_thinking:false},
        response_format:{type:'json_schema',json_schema:{name:'byterival_quiz',schema:{
          $schema:'https://json-schema.org/draft/2020-12/schema',
          properties:{questions:{type:'array',items:false,prefixItems:[
            {required:['text','choices','correct']},{required:['text','truth']},{required:['text','accepted']},
          ]}},
        }}}})
      const input=JSON.parse(body.messages[1].content)
      expect(input).toMatchObject({topic:'Python programming',source:'',objectives:'',types:['single','boolean','typed']})
      expect(body.messages[1].content).not.toContain('fictional-student-identity')
      return Response.json({choices:[{message:{content:JSON.stringify({questions:[
        {text:'Which type stores a whole number?',choices:['int','str','list','dict'],correct:[0]},
        {text:'A Python tuple is immutable.',truth:true},
        {text:'What function returns the size of a Python list?',accepted:['len']},
      ]})},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:52}})
    })
    vi.stubGlobal('fetch',fetch)
    const draft=quizGenerationInput.parse({topic:'PYTHON PROGRAMMING',language:'en',difficulty:'easy',kinds:['single','boolean','typed'],
      count:3,consent:true,seconds:30,points:100,explanations:false})
    for(const invalid of [{...draft,topic:'Private course notes'}, {...draft,prompt:'private prompt'},
      {...draft,objectives:'private objective'}, {...draft,file:{name:'private.txt',content:'YQ=='}}]){
      await expect(quizGeneration(db,'fictional-student-identity',invalid,undefined,'student')).rejects.toMatchObject({status:503})
    }
    await expect(generateLearning(db,{...task,purpose:'interview',catalogMaterial:true},validate)).rejects.toMatchObject({status:503})
    expect(fetch).not.toHaveBeenCalled()
    vi.stubEnv('BYTERIVAL_CLOUDFLARE_FREE_APPROVED','0')
    await expect(quizGeneration(db,'fictional-student-identity',draft,undefined,'student')).rejects.toMatchObject({status:503})
    expect(fetch).not.toHaveBeenCalled()
    vi.stubEnv('BYTERIVAL_CLOUDFLARE_FREE_APPROVED','1')
    expect(await quizGeneration(db,'fictional-student-identity',draft,undefined,'student'))
      .toMatchObject({provider:'cloudflare',result:[
        {type:'single',answers:expect.arrayContaining([expect.objectContaining({text:'int',correct:true})])},
        {type:'boolean'},{type:'typed'},
      ]})
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await db.one('SELECT provider,status FROM learning_ai_attempts')).toEqual({provider:'cloudflare',status:'complete'})
  }finally{await db.close()}
})

it.each([['en',35_000],['hy',58_000]] as const)('generates all eight quiz formats in one bounded %s Workers AI call',async(language,deadline)=>{
  configuredCloudflare()
  const db=await openDatabase(':memory:')
  const timeout=vi.spyOn(AbortSignal,'timeout')
  const kinds=['single','boolean','multiple','code','poll','puzzle','typed','match']
  const model='@cf/meta/llama-3.3-70b-instruct-fp8-fast'
  try{
    const fetch=vi.fn(async (_url:string, init:RequestInit)=>{
      const body=JSON.parse(String(init.body))
      expect(body).toMatchObject({model,store:false,stream:false,max_completion_tokens:3000,
        response_format:{type:'json_schema',json_schema:{schema:{properties:{questions:{minItems:8,maxItems:8}}}}}})
      expect(body).not.toHaveProperty('chat_template_kwargs')
      expect(JSON.parse(body.messages[1].content)).toMatchObject({types:kinds,language,topic:'Data structures'})
      const questions=[
        {text:'Which type stores a whole number?',choices:['int','str','list','dict'],correct:[0]},
        {text:'A Python tuple is immutable.',truth:true},
        {text:'Which options are Python sequences?',choices:['tuple','list','set','int'],correct:[0,1]},
        {text:'What does this code output?',choices:['2','3','8','9'],correct:[2],language:'Python',code:'print(2 ** 3)'},
        {text:'What Python topic will you practice?',choices:['Loops','Lists']},
        {text:'Put the assignment before the print call.',ordered:['x = 1','print(x)']},
        {text:'Which function counts items in a list?',accepted:['len']},
        {text:'Match each literal to its Python type.',pairs:[{left:'1',right:'int'},{left:'False',right:'bool'}]},
      ]
      const armenian=['Ո՞ր տիպն է պահում ամբողջ թիվ։','Python-ի կորտեժն անփոփոխ է։','Ընտրեք Python-ի հաջորդականությունները։',
        'Ի՞նչ կարտածի այս կոդը։','Ո՞ր թեման կցանկանաք սովորել։','Կարգավորեք վերագրման և արտածման քայլերը։',
        'Ո՞ր ֆունկցիան է հաշվում ցուցակի տարրերը։','Համապատասխանեցրեք արժեքները տիպերին։']
      if(language==='hy')questions.forEach((question,index)=>{question.text=armenian[index]})
      return Response.json({choices:[{message:{content:JSON.stringify({questions})},finish_reason:'stop'}]})
    })
    vi.stubGlobal('fetch',fetch)
    const draft=quizGenerationInput.parse({topic:'Data structures',language,difficulty:'medium',kinds,
      count:8,consent:true,seconds:30,points:1000,explanations:false})
    const generated=await quizGeneration(db,'fictional-teacher',draft)
    expect(generated.provider).toBe('cloudflare')
    expect(generated.result.map(question=>question.type)).toEqual(kinds)
    expect(timeout).toHaveBeenCalledWith(deadline)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await db.one('SELECT model,status FROM learning_ai_attempts')).toEqual({model,status:'complete'})
  }finally{timeout.mockRestore();await db.close()}
})

it('uses the cloud plan to build eight Armenian Python questions from the same facts as their answers',async()=>{
  configuredCloudflare()
  const db=await openDatabase(':memory:')
  try{
    const kinds=['single','boolean','multiple','code','poll','puzzle','typed','match']
    const fetch=vi.fn(async (_url:string, init:RequestInit)=>{
      const body=JSON.parse(String(init.body))
      expect(body).toMatchObject({store:false,max_completion_tokens:150,
        response_format:{type:'json_schema',json_schema:{schema:{properties:{variants:{minItems:8,maxItems:8}}}}}})
      expect(JSON.parse(body.messages[1].content)).toEqual({topic:'Python programming',difficulty:'medium',types:kinds})
      return Response.json({choices:[{message:{content:'{"variants":[0,1,2,3,4,5,0,1]}'},finish_reason:'stop'}]})
    })
    vi.stubGlobal('fetch',fetch)
    const draft=quizGenerationInput.parse({topic:'Python programming',language:'hy',difficulty:'medium',kinds,
      count:8,consent:true,seconds:30,points:1000,explanations:true})
    const quiz=await quizGeneration(db,'fictional-teacher',draft)
    expect(quiz.provider).toBe('cloudflare')
    expect(quiz.result.map(question=>question.type)).toEqual(kinds)
    expect(quiz.result.every(question=>/[Ա-և]/u.test(question.text)&&/[Ա-և]/u.test(question.explanation))).toBe(true)
    const code=quiz.result[3]
    expect(code.code).toBe('print([value ** 2 for value in [14, 15, 16]])')
    expect(code.answers.find(answer=>answer.correct)?.text).toBe('[196, 225, 256]')
    expect(code.explanation).toContain('[196, 225, 256]')
    expect(code.explanation).toContain('Արտածվող արժեքը ցուցակ է։')
    expect(quiz.result[4].answers.every(answer=>!answer.correct)).toBe(true)
    expect(quiz.result[6].text).toContain('ֆունկցիան վերադարձնում է')
    expect(quiz.result[6].interaction).toMatchObject({kind:'typed',accepted:['len']})
    expect(fetch).toHaveBeenCalledTimes(1)
  }finally{await db.close()}
})

it('withholds conflicting public quiz explanations and preserves verified explanations and keys',async()=>{
  configuredCloudflare()
  const db=await openDatabase(':memory:')
  try{
    const questions=[
      {text:'What is printed by this code?',code:'print([i*i for i in [1, 2, 3]])',language:'Python',
        choices:['[1, 4, 9]','14','[1, 2, 3]','9'],correct:[0],explanation:'It prints the sum of the squares.'},
      {text:'A Python list has a defined order.',truth:true,explanation:'A list preserves the order of its elements.'},
    ]
    const fetch=vi.fn(async (_url:string, init:RequestInit)=>{
      const body=JSON.parse(String(init.body))
      if(body.response_format.json_schema.schema.properties.supported){
        const review=JSON.parse(body.messages[1].content)
        expect(review).toEqual({topic:'Python programming',language:'en',types:['code','boolean'],questions})
        expect(body.messages[1].content).not.toContain('fictional-teacher')
        return Response.json({choices:[{message:{content:'{"supported":[false,true]}'},finish_reason:'stop'}]})
      }
      return Response.json({choices:[{message:{content:JSON.stringify({questions})},finish_reason:'stop'}]})
    })
    vi.stubGlobal('fetch',fetch)
    const draft=quizGenerationInput.parse({topic:'Python programming',language:'en',difficulty:'easy',kinds:['code','boolean'],
      count:2,consent:true,seconds:30,points:100,explanations:true})
    const generated=await quizGeneration(db,'fictional-teacher',draft)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(generated.explanationsWithheld).toBe(1)
    expect(generated.result.map(question=>question.explanation)).toEqual(['',questions[1].explanation])
    expect(generated.result[0].answers.find(answer=>answer.correct)?.text).toBe('[1, 4, 9]')
    expect(generated.result[1].answers.find(answer=>answer.correct)?.text).toBe('True')
  }finally{await db.close()}
})

it('keeps Workers AI within the daily safety cap even for failed or in-flight calls',async()=>{
  configuredCloudflare()
  const db=await openDatabase(':memory:')
  try{
    const fetch=vi.fn()
    vi.stubGlobal('fetch',fetch)
    const now=Date.now()
    await db.transaction(async()=>{
      await db.run("INSERT INTO learning_ai_usage (id,principal,purpose,model,created,status) VALUES ('cf-fixture','fixture','quiz','multi',?,'complete')",now)
      for(let index=0;index<30;index++)await db.run(
        "INSERT INTO learning_ai_attempts (id,usage_id,provider,model,created,elapsed_ms,status) VALUES (?,'cf-fixture','cloudflare','fixture-model',?,0,'reserved')",
        'cf-attempt-'+index,now)
    })
    await expect(generateLearning(db,{...task,catalogMaterial:true},validate)).rejects.toMatchObject({status:503})
    expect(fetch).not.toHaveBeenCalled()
  }finally{await db.close()}
})

it('normalizes invalid credentials without exposing the provider response',async()=>{
  const model=configured('invalid-key')
  vi.stubEnv('BYTERIVAL_OLLAMA_LOCAL_ONLY','0')
  vi.stubEnv('BYTERIVAL_LLAMA_CPP_LOCAL_ONLY','0')
  vi.stubGlobal('fetch',vi.fn(async (url:string)=>url.includes('/models?')?catalog(model)
    :Response.json({error:'fictional secret-bearing error'},{status:401})))
  const db=await openDatabase(':memory:')
  try{
    await expect(generateLearning(db,task,validate)).rejects.toMatchObject({status:503,
      message:'The AI provider could not complete this request.'})
    expect(await db.one('SELECT status FROM learning_ai_attempts')).toEqual({status:'restricted'})
  }finally{await db.close()}
})

it('falls back from rate-limited Cloudflare to an eligible Groq model while keeping private conversations local',async()=>{
  configuredCloudflare()
  vi.stubEnv('BYTERIVAL_GROQ_FREE_APPROVED','1')
  vi.stubEnv('BYTERIVAL_GROQ_KEY','gsk_fixture_NotForExternalUse_001')
  vi.stubEnv('BYTERIVAL_GROQ_MODELS','openai/gpt-oss-20b')
  const db=await openDatabase(':memory:')
  try{
    await db.run("INSERT INTO learning_settings VALUES ('multi-ai',?)",JSON.stringify({
      strategy:'manual',quiz:['cloudflare','groq'],ask:['cloudflare','groq'],interview:[],concurrency:2}))
    const fetch=vi.fn(async (url:string)=>{
      if(url.includes('api.cloudflare.com'))return new Response('',{status:429,headers:{'Retry-After':'1'}})
      if(url.endsWith('/models'))return Response.json({data:[{id:'openai/gpt-oss-20b',active:true,context_window:131072}]})
      expect(url).toBe('https://api.groq.com/openai/v1/chat/completions')
      return Response.json({choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}]})
    })
    vi.stubGlobal('fetch',fetch)
    await expect(generateLearning(db,{...task,purpose:'ask',publicMaterial:false,catalogMaterial:false},validate))
      .rejects.toMatchObject({status:503})
    expect(fetch).not.toHaveBeenCalled()
    await expect(generateLearning(db,{...task,purpose:'ask',catalogMaterial:true},validate)).resolves.toEqual({result:{ok:true},provider:'groq'})
    expect(await db.all('SELECT provider,status FROM learning_ai_attempts ORDER BY provider')).toEqual([
      {provider:'cloudflare',status:'rate-limited'},{provider:'groq',status:'complete'},
    ])
  }finally{await db.close()}
})
