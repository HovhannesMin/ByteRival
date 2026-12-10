import { Worker } from 'node:worker_threads'
import { z } from 'zod'
import { Problem } from './db'

export const materialFile = z.strictObject({
  name:z.string().max(120).regex(/^[^/\\]+\.(?:pdf|docx|txt|c|h|cc|cpp|py|js|ts|java|rs|go)$/i)
    .refine(name => [...name].every(character => character.charCodeAt(0) >= 32)),
  content:z.base64().max(1_400_000),
})
let active = false

export async function materialText(file?: z.infer<typeof materialFile>) {
  if (!file) return ''
  const payload = Buffer.from(file.content, 'base64')
  if (!payload.length || payload.length > 1_048_576) throw new Problem(400,'Upload a file of up to 1 MiB.')
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  if (extension !== 'pdf' && extension !== 'docx') {
    try {
      const text = new TextDecoder('utf-8',{fatal:true}).decode(payload)
      if (text.includes('\0')) throw Error()
      return text.slice(0,12_000)
    } catch { throw new Problem(400,'Upload a UTF-8 text or source file.') }
  }
  if (active) throw new Problem(429,'File extraction is busy.')
  active = true
  try {
    return await new Promise<string>((resolve,reject) => {
      const buffer = Uint8Array.from(payload).buffer
      const worker = new Worker(new URL('../scripts/learning-extract.mjs',import.meta.url), {
        env:{},execArgv:[],workerData:{kind:extension,buffer},transferList:[buffer],
        resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16},
      })
      const end = () => { clearTimeout(timeout); void worker.terminate() }
      const failure = () => { end(); reject(new Problem(400,'No usable text could be extracted from this file.')) }
      const timeout = setTimeout(failure,4500)
      worker.once('message',(result: {text?:string})=>{
        if (typeof result.text !== 'string' || !result.text.trim()) return failure()
        end(); resolve(result.text)
      })
      worker.once('error',failure)
      worker.once('exit',failure)
    })
  } finally { active = false }
}
