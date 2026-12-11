import { afterEach, expect, it, vi } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { generateLearning, aiProvider } from '../server/learning-ai'
import { wireToNative, quizGeneration, quizGenerationInput } from '../server/learning-quiz-ai'
import { materialText } from '../server/learning-materials'
import { openDatabase } from '../server/db'
import { questionSchema, types } from '../shared/model'
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})

it('generates a locally labelled mock draft for all native question kinds',async()=>{
  vi.stubEnv('BYTERIVAL_AI_PROVIDER','mock')
  const db=await openDatabase(':memory:')
  try{
    const draft=await quizGeneration(db,'fictional',quizGenerationInput.parse({
      topic:'Ալգորիթմներ',kinds:types,count:8,language:'hy',difficulty:'medium',seconds:30,points:200,explanations:true,consent:true,
    }))
    expect(draft.provider).toBe('mock')
    expect(draft.result.map(q=>questionSchema.parse(q).type)).toEqual(types)
    expect(draft.result.every(q=>q.tags?.includes('ai-generated'))).toBe(true)
    expect(await db.one('SELECT count(*) AS n FROM quizzes')).toEqual({n:0})
  }finally{await db.close()}
})
it('limits AI using stored quotas, keeps provider failures bounded and never enables production mocks',async()=>{
  vi.stubEnv('BYTERIVAL_AI_PROVIDER','mock')
  const db=await openDatabase(':memory:')
  try{
    await db.run("INSERT INTO learning_settings VALUES ('ai',?)",JSON.stringify({model:'fictional',dailyUser:1,dailyTotal:2,inputUsdPerMillion:0,outputUsdPerMillion:0}))
    const task={principal:'fictional',purpose:'quiz' as const,instructions:'Return a JSON object.',input:{},mock:()=>({test:true})}
    expect((await generateLearning(db,task,x=>x)).result).toEqual({test:true})
    await expect(generateLearning(db,task,x=>x)).rejects.toMatchObject({status:429})
    vi.stubEnv('NODE_ENV','production')
    expect(aiProvider()).toBe('disabled')
  }finally{await db.close()}
})
it('extracts text from DOCX without following links or accepting document type definitions',async()=>{
  const base = (body:string) => Buffer.from(zipSync({'word/document.xml':strToU8(body)})).toString('base64')
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Fictional handout</w:t></w:r></w:p></w:document>'
  expect(await materialText({name:'handout.docx',content:base(xml)})).toBe('Fictional handout\n')
  await expect(materialText({name:'handout.docx',content:base('<!DOCTYPE instruction>'+xml)})).rejects.toMatchObject({status:400})
})

it('extracts educational text from a minimal PDF in the bounded worker',async()=>{
  const stream='BT /F1 12 Tf 20 40 Td (ByteRival lesson) Tj ET'
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 160 80] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf='%PDF-1.4\n'
  const offsets=objects.map((entry,index)=>{
    const offset=pdf.length
    pdf+=(index+1)+' 0 obj\n'+entry+'\nendobj\n'
    return offset
  })
  const start=pdf.length
  pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(value=>String(value).padStart(10,'0')+' 00000 n \n').join('')
    +'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF'
  expect(await materialText({name:'lesson.pdf',content:Buffer.from(pdf).toString('base64')})).toContain('ByteRival lesson')
})

it('converts all eight compact provider formats using the official answer and interaction schema',()=>{
  const input=quizGenerationInput.parse({topic:'C and algorithms',consent:true,language:'en',difficulty:'easy',
    kinds:['single','multiple','boolean','code','poll','puzzle','typed','match'],count:8,seconds:15,points:200,explanations:false})
  const questions=[
    {text:'Pick the value of 1 + 1.',choices:['2','3'],correct:[0]},
    {text:'Pick even numbers.',choices:['1','2','4'],correct:[1,2]},
    {text:'C permits integer declarations.',truth:true},
    {text:'What is assigned to x?',code:'int x = 1;',language:'C',choices:['1','2'],correct:[0]},
    {text:'Which topic is interesting?',choices:['Arrays','Strings']},
    {text:'Order the steps.',ordered:['Read','Compute','Write']},
    {text:'Write the number two.',accepted:['2']},
    {text:'Match numbers.',pairs:[{left:'1',right:'one'},{left:'2',right:'two'}]},
  ]
  const items=wireToNative({questions},input)
  expect(items.map(item=>item.type)).toEqual(input.kinds)
  expect(items.every(item=>item.points===200&&item.seconds===15)).toBe(true)
  expect(()=>wireToNative({questions}, {...input,language:'hy'})).toThrow('requested language')
  expect(()=>wireToNative({questions:[{...questions[0],correct:[2]},...questions.slice(1)]},input)).toThrow('invalid answer key')
})
