import { afterEach, expect, it, vi } from 'vitest'
import { Wandbox, discoverCompilers, wandboxDefaults, wandboxSettings } from '../server/wandbox'

const catalog=[
  {language:'C',name:'gcc-13.2.0-c',version:'13.2.0'},
  {language:'C++',name:'gcc-13.2.0',version:'13.2.0'},
  {language:'Python',name:'cpython-3.11.9',version:'3.11.9'},
]
const c={language:'C' as const,id:'gcc-13.2.0-c',version:'13.2.0'}
const enabled={...wandboxDefaults,enabled:true}
const job={principal:'student-key',language:'C' as const,source:'int main(void){return 0;}',input:'abc\n'}
const ok=()=>Response.json({status:'0',program_output:'42\n'})
const install=()=>{
  const fetch=vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json(catalog))
  vi.stubGlobal('fetch',fetch)
  return {provider:new Wandbox(),fetch}
}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})

it('selects stable catalogued versions, drops unsupported entries and resists forged compiler ids',async()=>{
  const extra=[
    {language:'Python',name:'cpython-3.12.11',version:'3.12.11'},
    {language:'Python',name:'cpython-3.12.9',version:'3.12.9'},
    {language:'C',name:'gcc-head-c',version:'14.0.0'},
    {language:'Python',name:'cpython-2.7.18',version:'2.7.18'},
    {language:'C',name:'gcc-30.0.0-c',version:'15.0.0'},
    {language:'C',name:'gcc-5.0.0-c',version:'5.0.0'},
    {language:'C++',name:'clang-17.0.1',version:'17.0.1'},
    {language:'C++',name:'clang-22.0.0-c',version:'22.0.0'},
  ]
  const choices=discoverCompilers([...extra,...catalog,...catalog])
  expect(choices).toHaveLength(7)
  expect(choices[0]).toEqual(c)
  expect(choices.find(x=>x.language==='C++')?.id).toBe('gcc-13.2.0')
  expect(choices.find(x=>x.language==='Python')?.version).toBe('3.12.11')
  const {provider,fetch}=install()
  const initial=await provider.pin('C',enabled)
  expect(initial).toEqual(c)
  initial.id='changed'
  expect(provider.status().compilers[0]).toEqual(c)
  await expect(provider.run({...job,pin:initial},enabled)).rejects.toMatchObject({status:503})
  await expect(provider.run({...job,pin:{...c,language:'C++'}},enabled)).rejects.toMatchObject({status:503})
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('only sends source, standard input, a server-selected compiler and save=false',async()=>{
  const {provider,fetch}=install()
  expect(provider.status()).toMatchObject({connected:null,latencyMs:null,lastSuccess:null,verified:{}})
  fetch.mockResolvedValueOnce(ok())
  await expect(provider.run(job,enabled)).resolves.toEqual({
    compiler:c,status:'Accepted',stdout:'42\n',stderr:'',exitCode:0,signal:null,
  })
  expect(fetch.mock.calls[0][0]).toBe('https://wandbox.org/api/list.json')
  const [url,opts]=fetch.mock.calls[1]
  expect(url).toBe('https://wandbox.org/api/compile.json')
  expect(opts).toMatchObject({method:'POST',redirect:'error',credentials:'omit'})
  expect(JSON.parse(String(opts?.body))).toEqual({compiler:c.id,code:job.source,stdin:job.input,save:false})
  expect(JSON.stringify(provider.status())).not.toContain(job.principal)
  expect(provider.status()).toMatchObject({connected:true,completed:1,failed:0,verified:{}})
})

it('never sends disabled or out-of-policy requests and checks the static admin example',async()=>{
  const {provider,fetch}=install()
  await expect(provider.run(job,wandboxDefaults)).rejects.toMatchObject({status:503})
  for(const extra of [{options:'-O3'},{endpoint:'http://invalid.local'},{source:'   '},{input:'0'.repeat(4097)},{input:'person@example.invalid'},{source:'// Bearer '+ 'M'.repeat(18)},{expectedOutput:'hidden'}]){
    await expect(provider.run({...job,...extra},enabled)).rejects.toMatchObject({status:400})
  }
  expect(fetch).not.toHaveBeenCalled()
  fetch.mockResolvedValueOnce(ok()).mockResolvedValueOnce(Response.json({status:'0',program_output:'0'}))
  await provider.probe('Python',wandboxDefaults)
  expect(provider.status().verified.Python).toBeGreaterThan(0)
  await expect(provider.probe('Python',wandboxDefaults)).rejects.toMatchObject({status:502})
  expect(provider.status().verified.Python).toBeUndefined()
  expect(wandboxSettings.safeParse({...enabled,concurrency:3}).success).toBe(false)
  expect(wandboxSettings.safeParse({...enabled,globalPerMinute:9}).success).toBe(false)
})

it('keeps the original compiler while listed, clears a stale probe and refuses to switch when removed',async()=>{
  const {provider,fetch}=install()
  fetch.mockResolvedValueOnce(ok())
  const {compiler:pin}=await provider.probe('C',enabled)
  const next={language:'C',name:'gcc-14.1.0-c',version:'14.1.0'}
  fetch.mockResolvedValueOnce(Response.json([...catalog,next])).mockResolvedValueOnce(ok())
  await provider.refresh(enabled)
  expect(provider.status().verified.C).toBeUndefined()
  expect((await provider.run({...job,pin},enabled)).compiler).toEqual(pin)
  fetch.mockResolvedValueOnce(Response.json([next]))
  await provider.refresh(enabled)
  await expect(provider.run({...job,pin},enabled)).rejects.toMatchObject({status:503})
  expect(fetch).toHaveBeenCalledTimes(5)
})

it.each([
  [{status:'1',compiler_error:'error: bad syntax'},'Compilation Error',1,'error: bad syntax'],
  [{status:'1',program_error:'Traceback'},'Runtime Error',1,'Traceback'],
  [{status:5},'Runtime Error',5,''],
  [{status:'',signal:'Killed'},'Runtime Error',null,''],
  [{status:'0',program_error:'stderr',program_output:'text'},'Accepted',0,'stderr'],
])('normalizes actual compiler API shapes and does not fabricate metrics %#',async(data,status,exitCode,stderr)=>{
  const {provider,fetch}=install()
  fetch.mockResolvedValueOnce(Response.json(data))
  const result=await provider.run(job,enabled)
  expect(result).toMatchObject({status,exitCode,stderr})
  expect(provider.status()).toMatchObject({failed:0,completed:1,
    programFailures:status==='Accepted'?0:1,lastProgramError:status==='Accepted'?null:status})
  expect(result).not.toHaveProperty('timeMs')
  expect(result).not.toHaveProperty('memoryKb')
})

it('caps active work, bounds the queue and does not collide simultaneous principals',async()=>{
  const {provider,fetch}=install()
  await provider.refresh(enabled)
  const pending:((response:Response)=>void)[]=[]
  fetch.mockImplementation(()=>new Promise(resolve=>pending.push(resolve)))
  const users=['a','b','c','d'].map(principal=>provider.run({...job,principal},{...enabled,concurrency:2,queue:2}))
  await expect(provider.run(job,{...enabled,concurrency:2,queue:2})).rejects.toMatchObject({status:429})
  expect(provider.status()).toMatchObject({active:2,queued:2})
  pending.splice(0).forEach((resolve,index)=>resolve(Response.json({status:'0',program_output:String(index)})))
  await Promise.all(users.slice(0,2))
  expect(provider.status()).toMatchObject({active:2,queued:0})
  pending.splice(0).forEach((resolve,index)=>resolve(Response.json({status:'0',program_output:String(index+2)})))
  const results=await Promise.all(users)
  expect(results.map(r=>r.stdout)).toEqual(['0','1','2','3'])
  expect(provider.status()).toMatchObject({active:0,queued:0,completed:4})
})

it('limits each principal and the shared request window even across configuration changes',async()=>{
  const {provider,fetch}=install()
  vi.useFakeTimers({toFake:['Date']})
  const limits={...enabled,perMinute:1,globalPerMinute:3}
  fetch.mockImplementation(async()=>ok())
  await provider.run(job,limits)
  await expect(provider.run(job,limits)).rejects.toMatchObject({status:429})
  await provider.run({...job,principal:'another'},limits)
  await expect(provider.run({...job,principal:'third'},limits)).rejects.toMatchObject({status:429})
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(provider.status().rateLimited).toBe(2)
  vi.setSystemTime(Date.now()+60_001)
  await provider.run(job,limits)
})

it('respects Retry-After globally, suppresses provider errors, and never replays POSTs',async()=>{
  const {provider,fetch}=install()
  vi.useFakeTimers({toFake:['Date']})
  fetch.mockResolvedValueOnce(new Response('private details',{status:429,headers:{'retry-after':'120'}}))
  const now=Date.now()
  await expect(provider.run(job,enabled)).rejects.toMatchObject({status:429})
  expect(provider.status()).toMatchObject({rateLimited:1,blockedUntil:now+120_000,failed:1})
  expect(JSON.stringify(provider.status())).not.toContain('private details')
  vi.setSystemTime(now+110_000)
  await expect(provider.refresh(enabled)).rejects.toMatchObject({status:503})
  expect(fetch).toHaveBeenCalledTimes(2)
  vi.setSystemTime(now+120_001)
  fetch.mockResolvedValueOnce(ok())
  await provider.run(job,enabled)
  expect(provider.status()).toMatchObject({connected:true,blockedUntil:null,lastError:null})
})

it('opens a circuit after invalid, oversized and non-private results without disclosing response details',async()=>{
  const {provider,fetch}=install()
  for(const data of [{program_output:'untrusted'},{status:'0',program_output:'a'.repeat(192_001)},{status:'0',permlink:'private'}]){
    fetch.mockResolvedValueOnce(Response.json(data))
    await expect(provider.run(job,enabled)).rejects.toMatchObject({status:503})
  }
  expect(provider.status().blockedUntil).toBeGreaterThan(Date.now())
  await expect(provider.run(job,enabled)).rejects.toMatchObject({status:503})
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('bounds safe catalogue retries and never acknowledges a failed POST as a user error',async()=>{
  const provider=new Wandbox()
  const fetch=vi.fn().mockResolvedValueOnce(new Response(null,{status:503})).mockResolvedValueOnce(Response.json(catalog))
    .mockRejectedValueOnce(new Error('network failed with a private payload'))
  vi.stubGlobal('fetch',fetch)
  await expect(provider.run(job,enabled)).rejects.toMatchObject({status:503})
  expect(fetch.mock.calls.map(([,options])=>options.method)).toEqual(['GET','GET','POST'])
  expect(JSON.stringify(provider.status())).not.toContain('private payload')
})

it('expires waiting work without dispatching it after the queue timeout',async()=>{
  const {provider,fetch}=install()
  await provider.refresh(enabled)
  vi.useFakeTimers()
  let finish!:(response:Response)=>void
  fetch.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
  const running=provider.run(job,enabled)
  const postponed=provider.run({...job,principal:'waiting'},enabled)
  const rejected=expect(postponed).rejects.toMatchObject({status:503})
  await vi.advanceTimersByTimeAsync(19_999)
  expect(provider.status()).toMatchObject({active:1,queued:1})
  await vi.advanceTimersByTimeAsync(1)
  await rejected
  expect(provider.status()).toMatchObject({active:1,queued:0})
  finish(ok())
  await running
  expect(fetch).toHaveBeenCalledTimes(2)
})
