import { z } from 'zod'
import { Problem } from './db'

const chunk=z.object({
  choices:z.array(z.object({
    delta:z.object({content:z.string().nullish(),refusal:z.string().nullish()}).optional(),
    finish_reason:z.string().nullish(),
  })),
  error:z.object({code:z.string().optional()}).optional(),
  x_groq:z.object({usage:z.unknown().optional()}).optional(),
  usage:z.unknown().optional(),
})

// Only forward the answer field. Reasoning, raw events, and malformed fragments stay server-side.
export async function readAnswerStream(response:Response,preview:(text:string)=>Promise<void>){
  if(!response.body)throw new SyntaxError('Empty AI response')
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending='',content='',sent=0,last=0,total=0
  let stopped=false,done=false
  let usage:unknown
  try{
    while(!done){
      const part=await reader.read()
      if(part.done)break
      total+=part.value.length
      if(total>1_250_000)throw new SyntaxError('Stream too large')
      pending+=part.value
      const lines=pending.split('\n')
      pending=lines.pop()!
      for(const line of lines){
        if(!line.startsWith('data:'))continue
        const data=line.slice(5).trim()
        if(data==='[DONE]'){done=true;break}
        const event=chunk.parse(JSON.parse(data))
        if(event.error){
          if(event.error.code==='json_validate_failed')throw new SyntaxError('Invalid result')
          throw new Problem(422,'The provider declined this request.')
        }
        usage=event.x_groq?.usage??event.usage??usage
        const choice=event.choices[0]
        if(!choice)continue
        if(choice.finish_reason==='content_filter'||choice.delta?.refusal)
          throw new Problem(422,'The provider declined this request.')
        if(choice.finish_reason&&choice.finish_reason!=='stop')throw new SyntaxError('Incomplete answer')
        if(choice.finish_reason==='stop')stopped=true
        if(!choice.delta?.content)continue
        content+=choice.delta?.content??''
        if(content.length>8500)throw new SyntaxError('Answer too large')
        if(content.length-sent<16||Date.now()-last<140)continue
        await preview(content)
        sent=content.length
        last=Date.now()
      }
    }
    if(!stopped||!done)throw new SyntaxError('Incomplete answer')
    return {choices:[{message:{content:JSON.stringify({answer:content})},finish_reason:'stop'}],usage}
  }finally{
    await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
}
