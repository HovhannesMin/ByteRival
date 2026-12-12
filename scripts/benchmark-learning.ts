import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { z } from 'zod'
import { openDatabase } from '../server/db'
import { generateLearning, requireArmenian } from '../server/learning-ai'
import type { Provider } from '../server/multi-ai'

// Only synthetic public examples. The in-memory store isolates benchmark activity from academic records.
assert(process.env.NODE_ENV==='test' && process.env.BYTERIVAL_AI_PROVIDER==='multi')
const db=await openDatabase(':memory:')
const choices=z.strictObject({python:z.number().int(),c:z.number().int(),cpp:z.number().int(),math:z.number().int(),
  algorithm:z.string(),permissions:z.string(),structure:z.string(),defense:z.string(),explanation:z.string()})
function validArmenian(text:string){
  try{requireArmenian(text,'hy');return true}catch{return false}
}
const tasks={
  python:'Return sum(range(2,7,2)).',c:'Return the C integer result of 17 / 5.',cpp:'Return std::vector<int>{2,4,8}.at(1).',
  math:'Solve 3*x+5=26.',algorithm:'Worst-case time complexity of binary search. Use Big O notation.',
  permissions:'Give octal notation for rw-r-----.',structure:'Which FIFO data structure? Write its standard English name.',
  defense:'Give the standard English abbreviation for multi-factor authentication.',explanation:'Explain why binary search needs sorted input in two sentences.',
}
try{
  for(const [provider,large] of [['groq',false],['cloudflare',false],['cloudflare',true]] as const){
    for(const language of ['en','hy'] as const){
      const start=performance.now()
      try{
        const answer=await generateLearning(db,{principal:'synthetic-benchmark',purpose:'quiz',providerOnly:provider as Provider,
          catalogMaterial:true,maxOutput:1100,includeModel:true,cloudflareQuizMode:large?'large':undefined,
          instructions:'Answer each task in the supplied JSON schema. Use English for requested technical tokens. Write explanation in '+(language==='hy'?'Eastern Armenian, using Armenian letters. Բացատրությունը գրեք գրական հայերենով։':'English.'),
          schema:z.toJSONSchema(choices,{target:'draft-7'}),cloudflareSchema:z.toJSONSchema(choices),
          input:tasks,mock:()=>{throw Error('Expected a real provider')}},value=>choices.parse(value))
        const v=answer.result
        const checks={python:v.python===12,c:v.c===3,cpp:v.cpp===4,math:v.math===7,
          algorithm:/^O\(log(?:2|₂)?n\)$/i.test(v.algorithm.replace(/\s/g,'')),permissions:/^0?640$/.test(v.permissions),structure:/^queue$/i.test(v.structure),
          defense:/^MFA$/i.test(v.defense),language:language==='en'?/sort/i.test(v.explanation):validArmenian(v.explanation)}
        console.log(JSON.stringify({provider,model:answer.model,language,structured:true,ms:Math.round(performance.now()-start),checks}))
      }catch(error){console.log(JSON.stringify({provider,large,language,completed:false,ms:Math.round(performance.now()-start),error:error instanceof Error?error.message:'failed'}))}
    }
  }
}finally{await db.close()}
