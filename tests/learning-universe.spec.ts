import { randomBytes, randomUUID } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { devices, expect, test, type BrowserContext } from '@playwright/test'
import { learningPreview, seedLearningPreview } from '../scripts/learning-preview-fixture'

const web='http://localhost:'+(process.env.QA_E2E_WEB_PORT||'54173')
const port=process.env.QA_E2E_API_PORT||'54171'
const pg=process.env.QA_TEST_POSTGRES==='1'
let backend: ChildProcess | undefined
let dir:string
let adminCookie:string
const dbSchema='qa_browser_'+randomUUID().replaceAll('-','')
const ownedKeys=['NODE_ENV','DATABASE_BACKEND','DATABASE_PATH','PG_SCHEMA','BYTERIVAL_LEARNING_FIXTURE','BYTERIVAL_PREVIEW_MODULES',
  'BYTERIVAL_AI_PROVIDER','BYTERIVAL_CONTROL_KEY','QA_LEARNING_CONTROL'] as const
test.beforeAll(async()=>{
  dir=mkdtempSync(join(tmpdir(),'byterival-learning-preview.'))
  const vars={
    NODE_ENV:'test',DATABASE_BACKEND:pg?'postgres':'sqlite',DATABASE_PATH:join(dir,'test.sqlite'),PG_SCHEMA:pg?dbSchema:'',
    BYTERIVAL_LEARNING_FIXTURE:'1',BYTERIVAL_PREVIEW_MODULES:'1',BYTERIVAL_AI_PROVIDER:'mock',
    BYTERIVAL_CONTROL_KEY:randomBytes(32).toString('hex'),QA_LEARNING_CONTROL:'1',
  }
  const saved=Object.fromEntries(ownedKeys.map(key=>[key,process.env[key]]))
  Object.assign(process.env,vars)
  try{adminCookie=await seedLearningPreview()}
  finally{
    for(const key of ownedKeys) if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key]
  }
  backend=spawn(process.execPath,['--import','tsx','server/index.ts'],{stdio:'ignore',env:{
    ...process.env,...vars,PORT:port,WEB_PORT:process.env.QA_E2E_WEB_PORT||'54173',BIND_HOST:'127.0.0.1',
    PUBLIC_ORIGIN:web,QA_LOAD_KEY:'',BYTERIVAL_JUDGE_VERIFIED:'0',BYTERIVAL_ISOLATED_STAGING:'0',BYTERIVAL_OLLAMA_LOCAL_ONLY:'0',BYTERIVAL_LLAMA_CPP_LOCAL_ONLY:'0',BYTERIVAL_OPENROUTER_POLICY_APPROVED:'0',
  }})
  await expect.poll(async()=>{try{return (await fetch('http://127.0.0.1:'+port+'/api/health')).status}catch{return 0}}).toBe(200)
})
test.afterAll(async()=>{
  if(backend && backend.exitCode===null){
    const child=backend
    child.kill()
    await Promise.race([new Promise<void>(resolve=>child.once('exit',()=>resolve())),new Promise(resolve=>setTimeout(resolve,1500))])
  }
  if(dir)rmSync(dir,{recursive:true,force:true})
})
async function login(context: BrowserContext, role:'student'|'lecturer', email:string=learningPreview[role]){
  const login=await context.request.post(web+'/api/'+(role==='student'?'student/login':'login'),{
    headers:{Origin:web},data:{email,password:learningPreview.password},
  })
  expect(login.ok()).toBe(true)
}
const screenshots=process.env.QA_LEARNING_EVIDENCE
function screenshot(name:string){
  if(!screenshots)return undefined
  mkdirSync(screenshots,{recursive:true})
  return join(screenshots,name+'.png')
}

test('lecturer AI draft and authorized group analytics stay within existing workflows',async({browser})=>{
  const context=await browser.newContext()
  try{
    await login(context,'lecturer')
    expect((await context.request.get(web+'/api/learning/groups/other-group')).status()).toBe(404)
    const page=await context.newPage()
    await page.goto(web+'/learning-analytics')
    await expect(page.getByText('Which operator obtains the address of a variable?')).toBeVisible()
    if(screenshots)await page.screenshot({path:screenshot('lecturer-analytics'),fullPage:true,animations:'disabled'})
    await page.goto(web+'/quizzes/ai')
    await expect(page.getByText('Mock provider. These are fictional preview examples.')).toBeVisible()
    await page.getByLabel('Topics, separated by commas').fill('Variables, types')
    await page.getByLabel('I allow educational text',{exact:false}).check()
    await page.getByRole('button',{name:'Generate draft'}).click()
    await expect(page.getByRole('heading',{name:'Review draft'})).toBeVisible()
    await expect(page.locator('.learning-question')).toHaveCount(8)
    await expect(page.locator('[data-question-kind="typed"]')).toContainText('Accepted answers')
    await expect(page.locator('[data-question-kind="match"]')).toContainText('Correct pairs')
    await page.getByRole('combobox',{name:'Animation quality'}).selectOption('reduced')
    await expect(page.locator('html')).toHaveAttribute('data-aurora-motion','reduced')
    if(screenshots){
      await page.getByRole('heading',{name:'Review draft'}).scrollIntoViewIfNeeded()
      await page.screenshot({path:screenshot('quiz-studio-review'),animations:'disabled'})
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
      await page.screenshot({path:screenshot('quiz-generator'),animations:'disabled'})
    }
    await page.getByRole('button',{name:'Save Draft',exact:true}).click()
    await expect(page).toHaveURL(/\/quizzes\/[a-z0-9-]+\/edit/)
    const key=page.url().split('/').at(-2)
    const saved=await (await context.request.get(web+'/api/quizzes/'+key)).json()
    expect(saved.status).toBe('draft')

    await page.goto(web+'/coding-assignments')
    await page.getByRole('button',{name:'Review submissions'}).click()
    await expect(page.getByRole('heading',{name:'Assignment submissions'})).toBeVisible()
    await page.getByRole('button',{name:'View submitted code'}).click()
    await expect(page.locator('.code-snippet')).toContainText('print(8)')
    const review=web+'/api/coding-assignments/fixture-code-assignment/submissions'
    expect((await context.request.get(review+'/fictional-private-code')).status()).toBe(404)
    const another=await browser.newContext()
    try{
      await login(another,'lecturer','other@learning-preview.invalid')
      expect((await another.request.get(review)).status()).toBe(404)
      expect((await another.request.get(review+'/fictional-shared-code')).status()).toBe(404)
    }finally{await another.close()}
  }finally{await context.close()}
})
test('verified mobile student practices independently and the judge stays disabled',async({browser,browserName})=>{
  const context=await browser.newContext(browserName==='webkit'?devices['iPhone 15']:{viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  try{
    const anonymous=await context.request.get(web+'/api/learning/interviews')
    expect(anonymous.status()).toBe(401)
    await login(context,'student')
    expect((await context.request.get(web+'/api/learning/groups/learning-class')).status()).toBe(401)
    const page=await context.newPage()
    await page.goto(web+'/student/analytics')
    await expect(page.getByRole('heading',{name:'Recent practice mistakes'})).toBeVisible()
    await expect(page.getByRole('heading',{name:'Knowledge Map'})).toHaveCount(2)
    await page.emulateMedia({reducedMotion:'reduce'})
    await expect(page.locator('.aurora2-hero')).toHaveAttribute('data-motion-running','false')
    if(screenshots)await page.screenshot({path:screenshot('student-learning-mobile'),fullPage:true,animations:'disabled'})
    await page.goto(web+'/student/interview')
    await page.getByLabel('I allow my practice answers',{exact:false}).check()
    await page.getByRole('button',{name:'Start interview',exact:true}).click()
    await expect(page.getByLabel('Your answer')).toBeVisible()
    await page.getByRole('button',{name:'Pause interview'}).click()
    await page.getByRole('button',{name:'Resume interview'}).click()
    for(const n of ['I start by identifying an invariant.','I test the boundary cases first.','I document and compare the outcomes.']){
      await page.getByLabel('Your answer').fill(n)
      await page.getByRole('button',{name:'Submit answer'}).click()
      await expect(page.getByLabel('Your answer')).toHaveValue('',{timeout:4500}).catch(async()=>{
        await expect(page.getByRole('heading',{name:'Educational feedback'})).toBeVisible()
      })
    }
    await expect(page.getByRole('heading',{name:'Educational feedback'})).toBeVisible()
    if(screenshots)await page.screenshot({path:screenshot('interview-mobile'),fullPage:true,animations:'disabled'})
    await page.goto(web+'/student/code')
    await page.locator('a[href*="?assignment=fixture-code-assignment"]').click()
    await expect(page.getByRole('heading',{name:'Weather Swing'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Submit to assignment'})).toBeDisabled()
    await page.getByLabel('Programming language').selectOption('Python')
    const editor=page.getByLabel('Code editor', {exact:true})
    await editor.fill('print(8)')
    await expect(editor).toContainText('print(8)')
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
    await expect(page.getByRole('button',{name:'Run Code'})).toBeDisabled()
    expect((await context.request.post(web+'/api/learning/code/submissions',{headers:{Origin:web},
      data:{language:'Python',problem:'weather-swing',mode:'submit',source:'print(8)'}})).status()).toBe(503)
    if(screenshots)await page.screenshot({path:screenshot('coding-mobile'),fullPage:true,animations:'disabled'})
    await page.goto(web+'/student/code/weather-swing')
    await page.getByText('AI practice hint',{exact:true}).click()
    await page.getByRole('button',{name:'Send to local AI'}).click()
    await expect(page.getByText('Fictional coaching example.',{exact:false})).toBeVisible()
    await page.getByRole('combobox',{name:'Appearance'}).selectOption('dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
    await expect(page.locator('.cm-editor')).toHaveCount(1)
    if(screenshots)await page.screenshot({path:screenshot('coding-mobile-dark'),fullPage:true,animations:'disabled'})
  }finally{await context.close()}
})
test('only a fresh Super Admin session can change per-module flags',async({browser})=>{
  const context=await browser.newContext()
  try{
    await login(context,'student')
    expect((await context.request.get(web+'/api/admin/learning')).status()).toBe(401)
    await context.addCookies([{name:'br_control',value:adminCookie,url:web,sameSite:'Strict'}])
    const page=await context.newPage()
    await page.goto(web+'/admin/learning')
    await expect(page.getByRole('heading',{name:'Feature Management'})).toBeVisible()
    await expect(page.getByRole('heading',{name:'Multi-AI Engine'})).toBeVisible()
    await expect(page.getByRole('region',{name:'Provider network'}).getByText('Not configured')).toHaveCount(3)
    await expect(page.getByRole('checkbox',{name:'AI Interview'})).toBeChecked()
    if(screenshots)await page.screenshot({path:screenshot('learning-control-center'),fullPage:true,animations:'disabled'})
    const settings=await (await context.request.get(web+'/api/admin/learning')).json()
    const payload={flags:{...settings.flags,interview:false},ai:settings.ai,careers:settings.careers,judge:settings.judge,
      reason:'Isolated test of feature rollback',confirm:true}
    expect((await context.request.put(web+'/api/admin/learning',{headers:{Origin:web},data:payload})).status()).toBe(204)
    expect((await context.request.get(web+'/api/learning/interviews')).status()).toBe(404)
    payload.flags.interview=true
    expect((await context.request.put(web+'/api/admin/learning',{headers:{Origin:web},data:payload})).status()).toBe(204)
    expect((await context.request.get(web+'/api/learning/interviews')).status()).toBe(200)
  }finally{await context.close()}
})
