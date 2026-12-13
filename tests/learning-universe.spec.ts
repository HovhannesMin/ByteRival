import { randomBytes, randomUUID } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { devices, expect, test, type BrowserContext } from '@playwright/test'
import type { Question } from '../shared/model'
import type { PracticeState, StudentHome } from '../shared/practice'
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
    PUBLIC_ORIGIN:web,QA_LOAD_KEY:'',BYTERIVAL_JUDGE_VERIFIED:'0',BYTERIVAL_ISOLATED_STAGING:'0',BYTERIVAL_OLLAMA_LOCAL_ONLY:'0',BYTERIVAL_LLAMA_CPP_LOCAL_ONLY:'0',BYTERIVAL_OPENROUTER_POLICY_APPROVED:'0',BYTERIVAL_CLOUDFLARE_FREE_APPROVED:'0',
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
test('personal studio preserves quiz ownership, immutable practice and official standings',async({browser})=>{
  const host = await browser.newContext()
  const friend = await browser.newContext()
  const anonymous = await browser.newContext()
  const unverified = await browser.newContext()
  const origin = { Origin:web }
  const endpoint = web+'/api/student/my-quizzes'
  const json = async <T,>(context:BrowserContext,path:string):Promise<T>=>{
    const response = await context.request.get(web+'/api'+path)
    expect(response.ok()).toBe(true)
    return response.json()
  }
  try {
    await login(host,'student',learningPreview.independent)
    await login(friend,'student')
    await login(unverified,'student','unverified@learning-preview.invalid')
    const academicBefore = await json<StudentHome>(friend,'/student/home')
    expect((await json<StudentHome>(host,'/student/home')).groups).toHaveLength(0)
    expect((await unverified.request.get(web+'/api/learning/student/quiz-ai')).status()).toBe(403)
    const page = await host.newPage()
    await page.goto(web+'/student/quiz-studio')
    await page.getByLabel('Quiz title').fill('Independent practice')
    await page.getByLabel('Topics, separated by commas').fill('C fundamentals')
    const composer = page.locator('.aurora2-studio-form')
    await composer.getByRole('combobox',{name:'Language',exact:true}).selectOption('hy')
    await composer.getByRole('combobox',{name:'Difficulty',exact:true}).selectOption('mixed')
    await page.getByLabel('I allow educational text',{exact:false}).check()
    await page.getByRole('button',{name:'Generate draft'}).click()
    await expect(page.locator('.learning-question')).toHaveCount(8)
    if (screenshots) await page.screenshot({path:screenshot('student-quiz-studio'),animations:'disabled'})
    await page.getByRole('button',{name:'Save to My Quizzes'}).click()
    await expect(page).toHaveURL(/\/student\/my-quizzes/)
    await expect(page.getByRole('heading',{name:'Independent practice'})).toBeVisible()
    const list = await json<{id:string}[]>(host,'/student/my-quizzes')
    const quiz = list[0].id
    const original = await json<{title:string;topic:string;questions:Question[]}>(host,'/student/my-quizzes/'+quiz)
    expect(new Set(original.questions.map(q=>q.difficulty))).toEqual(new Set(['easy','medium','hard']))
    expect((await friend.request.get(endpoint+'/'+quiz)).status()).toBe(404)
    expect((await friend.request.post(endpoint+'/'+quiz+'/play',{headers:origin,data:{kind:'private'}})).status()).toBe(404)

    const solo = await host.request.post(endpoint+'/'+quiz+'/play',{headers:origin,data:{kind:'solo'}})
    expect(solo.status()).toBe(201)
    const soloId = (await solo.json()).id as string
    const originalRoom = await json<PracticeState>(host,'/student/practice/'+soloId)
    expect(originalRoom.total).toBe(8)
    const rename = await host.request.put(endpoint+'/'+quiz,{headers:origin,data:{title:'Revised practice',topic:original.topic,questions:original.questions}})
    expect(rename.ok()).toBe(true)
    expect((await json<PracticeState>(host,'/student/practice/'+soloId)).title).toBe('Independent practice')
    expect((await host.request.delete(endpoint+'/'+quiz,{headers:origin})).status()).toBe(409)

    await page.reload()
    await page.getByRole('button',{name:'Play with Friends'}).click()
    await expect(page.getByRole('heading',{name:'Practice lobby'})).toBeVisible()
    await expect(page.getByRole('img',{name:'Scan to join the private room'})).toBeVisible()
    const id = page.url().split('/').at(-1)!
    const path = '/student/practice/'+id
    const lobby = await json<PracticeState>(host,path)
    expect(await json(anonymous,'/join/'+lobby.pin)).toMatchObject({kind:'practice',mode:'account'})
    const admission = web+'/api/join'
    expect((await anonymous.request.post(admission,{headers:origin,data:{pin:lobby.pin,nickname:'Guest',guestMode:true}})).status()).toBe(401)
    expect((await unverified.request.post(admission,{headers:origin,data:{pin:lobby.pin,useAccount:true}})).status()).toBe(404)
    const join = await friend.newPage()
    await join.goto(web+'/student/join?pin='+lobby.pin)
    await expect(join.getByText(/^Join as /)).toBeVisible()
    if(screenshots) await join.screenshot({path:screenshot('unified-join'),animations:'disabled'})
    await join.getByRole('button',{name:'Enter Arena'}).click()
    await expect(join).toHaveURL(new RegExp('/student/room/'+id+'$'))
    await join.reload()
    await expect(join.getByRole('heading',{name:'Practice lobby'})).toBeVisible()
    expect((await friend.request.post(admission,{headers:origin,data:{pin:lobby.pin,useAccount:true}})).ok()).toBe(true)
    expect((await json<PracticeState>(host,path)).players).toHaveLength(2)
    await page.getByRole('button',{name:'Start practice'}).click()
    const first = await json<PracticeState>(friend,path)
    expect(first.question?.type).toBe(original.questions[0].type)
    expect(first.reveal).toBeUndefined()
    expect(first.question?.answers.every(answer=>!('correct' in answer))).toBe(true)
    expect((await host.request.post(web+'/api'+path+'/action',{headers:origin,data:{action:'close',index:0}})).ok()).toBe(true)
    const academicAfter = await json<StudentHome>(friend,'/student/home')
    expect(academicAfter.groups).toEqual(academicBefore.groups)
    expect(academicAfter.history).toEqual(academicBefore.history)
    expect(academicAfter.achievements).toEqual(academicBefore.achievements)
  } finally {await Promise.all([host.close(),friend.close(),anonymous.close(),unverified.close()])}
})

test('Cloudflare-only studio sends the chosen public topic and saves a private draft',async({browser})=>{
  const context=await browser.newContext()
  try {
    await login(context,'student',learningPreview.independent)
    const page=await context.newPage()
    const endpoint='**/api/learning/student/quiz-ai'
    await page.route(endpoint,route=>route.request().method()==='GET'
      ? route.fulfill({json:{provider:'multi',catalogOnly:true,privateMaterial:false}})
      : route.continue())
    await page.goto(web+'/student/quiz-studio')
    await page.getByRole('textbox',{name:'Quiz title'}).fill('Public Python practice')
    await page.getByRole('combobox',{name:'Public study topic'}).selectOption('Python programming')
    await expect(page.getByText('Prompt or learning material')).toHaveCount(0)
    await expect(page.locator('input[type="file"]')).toHaveCount(0)
    const preview=page.waitForRequest(req=>req.method()==='POST'&&req.url().endsWith('/api/learning/student/quiz-ai'))
    await page.getByRole('checkbox',{name:/I allow Groq or Cloudflare Workers AI to use the public topic/}).check()
    await page.getByRole('button',{name:'Generate draft'}).click()
    const sent=(await preview).postDataJSON() as Record<string,unknown>
    expect(sent.topic).toBe('Python programming')
    for(const field of ['prompt','objectives','file','title'])expect(sent).not.toHaveProperty(field)
    await expect(page.locator('.learning-question')).toHaveCount(8)
    await page.getByRole('button',{name:'Save to My Quizzes'}).click()
    await expect(page.getByRole('heading',{name:'Public Python practice'})).toBeVisible()
  } finally {await context.close()}
})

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
    const providers = page.getByRole('region',{name:'Provider network'})
    await expect(providers.getByText('Cloudflare Workers AI',{exact:true})).toBeVisible()
    await expect(providers.getByText('GroqCloud',{exact:true})).toBeVisible()
    await expect(providers.getByText('Not configured')).toHaveCount(5)
    await expect(page.getByRole('checkbox',{name:'AI Interview'})).toBeChecked()
    const panel=page.getByRole('region',{name:'Wandbox'})
    await expect(panel.getByRole('button',{name:'Test Python'})).toBeDisabled()
    await expect(panel.getByLabel('Enable Wandbox')).toBeDisabled()
    if(screenshots)await panel.screenshot({path:screenshot('wandbox-control'),animations:'disabled'})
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

test('Ask AI protects owners, persists public turns, and recovers from duplicate submissions',async({browser})=>{
  const endpoint=web+'/api/learning/ask/student'
  const owner=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  const other=await browser.newContext()
  const teacher=await browser.newContext()
  const origin={Origin:web}
  try {
    expect((await other.request.get(endpoint)).status()).toBe(401)
    await login(owner,'student',learningPreview.independent)
    await login(other,'student')
    const page=await owner.newPage()
    await page.goto(web+'/student')
    await page.getByRole('button',{name:'Ask AI',exact:true}).click()
    const panel=page.getByRole('dialog',{name:'Ask AI'})
    await expect(panel).toBeVisible()
    await panel.getByRole('combobox',{name:'Choose a public topic'}).selectOption('python')
    await panel.getByRole('checkbox',{name:/Send this public topic/}).check()
    await panel.getByRole('button',{name:'Send question'}).click()
    await expect(panel.getByText('This is an educational practice explanation.')).toBeVisible()
    if(screenshots)await page.screenshot({path:screenshot('ask-ai-mobile'),animations:'disabled'})
    await panel.getByRole('button',{name:'Close',exact:true}).click()
    await page.getByRole('button',{name:'Ask AI',exact:true}).click()
    await expect(panel.getByText('This is an educational practice explanation.')).toBeVisible()
    const state=await owner.request.get(endpoint)
    expect(state.ok()).toBe(true)
    const {chats}=await state.json() as {chats:{id:string}[]}
    const chat=endpoint+'/chats/'+chats[0].id
    expect((await other.request.get(chat)).status()).toBe(404)
    const submission=randomUUID()
    const data={mode:'public',topic:'python',angle:'example',language:'hy',submission,consent:true}
    const first=await owner.request.post(chat+'/turns',{headers:origin,data})
    expect(first.status()).toBe(201)
    const repeated=await owner.request.post(chat+'/turns',{headers:origin,data})
    expect(repeated.status()).toBe(200)
    expect(await repeated.json()).toEqual(await first.json())
    expect((await owner.request.post(chat+'/turns',{headers:origin,data:{...data,topic:'confidential lecture'}})).status()).toBe(400)
    expect((await owner.request.post(chat+'/turns',{headers:origin,data:{...data,angle:'practice'}})).status()).toBe(409)
    const transcript=await (await owner.request.get(chat)).json()
    expect(transcript.turns).toHaveLength(2)
    expect(transcript.turns[1].response).toMatch(/[Ա-և]/u)
    await page.reload()
    await page.getByRole('button',{name:'Ask AI',exact:true}).click()
    await panel.getByRole('button',{name:'History',exact:true}).click()
    await panel.getByRole('button',{name:'Understand Python lists',exact:true}).click()
    await expect(panel.getByText(transcript.turns[1].response)).toBeVisible()
    const freeform={mode:'public',text:'Explain binary search using a tiny sorted list.',language:'en',
      processing:'external-education-v1',submission:randomUUID(),consent:true}
    expect((await owner.request.post(chat+'/turns',{headers:origin,data:{...freeform,consent:false}})).status()).toBe(400)
    expect((await owner.request.post(chat+'/turns',{headers:origin,data:{...freeform,processing:undefined}})).status()).toBe(400)
    expect((await other.request.post(chat+'/turns',{headers:origin,data:freeform})).status()).toBe(404)
    await panel.getByRole('textbox',{name:'Write a question or follow up'}).fill(freeform.text)
    await expect(panel.getByRole('button',{name:'Send question'})).toBeDisabled()
    await panel.getByRole('checkbox',{name:/I allow Groq or Cloudflare/}).check()
    await panel.getByRole('button',{name:'Send question'}).click()
    await expect(panel.getByText(freeform.text,{exact:true})).toBeVisible()
    const saved=await (await owner.request.get(chat)).json()
    expect(saved.turns).toHaveLength(3)
    expect(saved.turns.at(-1)).toMatchObject({prompt:freeform.text,response:'This is an educational practice explanation.'})
    expect((await other.request.delete(chat,{headers:origin})).status()).toBe(404)
    expect((await owner.request.delete(chat,{headers:origin})).status()).toBe(204)
    const studentChat=await other.request.post(endpoint+'/chats',{headers:origin,data:{title:'Guard check',mode:'public'}})
    expect(studentChat.status()).toBe(201)
    await login(teacher,'lecturer')
    const created=await teacher.request.post(web+'/api/games',{headers:origin,data:{assignment_id:'fixture-activity',ranked:true,accountOnly:true}})
    expect(created.status()).toBe(201)
    const {pin}=await created.json() as {pin:string}
    const joined=await other.request.post(web+'/api/join',{headers:origin,data:{pin,useAccount:true}})
    expect(joined.status()).toBe(200)
    expect((await (await other.request.get(endpoint)).json()).access.restricted).toBe(true)
    const during=endpoint+'/chats/'+(await studentChat.json()).id+'/turns'
    expect((await other.request.post(during,{headers:origin,data:freeform})).status()).toBe(403)
    expect((await other.request.post(during,{headers:origin,data:{...data,submission:randomUUID()}})).status()).toBe(403)
  }finally{await owner.close();await other.close();await teacher.close()}
})

test('Code Battle keeps authoring and private tests isolated when judging is unavailable',async({browser})=>{
  const staff=await browser.newContext()
  const learner=await browser.newContext({viewport:{width:375,height:812}})
  try{
    await login(staff,'lecturer')
    await login(learner,'student',learningPreview.independent)
    const teacher=await staff.newPage()
    await teacher.goto(web+'/code-battle')
    const workshop=teacher.locator('.battle')
    await expect(workshop.getByText('Competition judge unavailable')).toBeVisible()
    await expect(workshop.getByRole('button',{name:'Create Battle'})).toBeDisabled()
    if(screenshots)await teacher.screenshot({path:screenshot('code-battle-workshop'),fullPage:true,animations:'disabled'})
    await workshop.getByRole('button',{name:'New problem'}).click()
    await workshop.getByLabel('Problem title').fill('Private test sum')
    await workshop.getByLabel('Problem description').fill('Read two integers and print their sum.')
    const visible=workshop.getByRole('group',{name:'Public examples'})
    await visible.getByLabel('Input',{exact:true}).fill('1 2')
    await visible.getByLabel('Expected output').fill('3')
    await workshop.getByRole('button',{name:'Add hidden test'}).click()
    const hidden=workshop.getByRole('group',{name:'Hidden tests'})
    await hidden.getByLabel('Input',{exact:true}).fill('77892 77432')
    await hidden.getByLabel('Expected output').fill('155324')
    await workshop.getByRole('button',{name:'Save problem'}).click()
    await expect(workshop.getByText('Problem saved')).toBeVisible()
    await expect(workshop.locator('option:checked').filter({hasText:'Private test sum'})).toHaveCount(1)
    const endpoint=web+'/api/learning/battles/'
    const library=await staff.request.get(endpoint+'lecturer')
    expect(library.ok()).toBeTruthy()
    expect(await library.text()).not.toContain('77892 77432')
    expect((await learner.request.get(endpoint+'lecturer')).status()).toBe(401)
    const student=await learner.newPage()
    await student.goto(web+'/student/code-battle?pin=012345')
    const lobby=student.locator('.battle')
    await expect(lobby.getByLabel('Battle PIN')).toHaveValue('012345')
    await expect(lobby.getByRole('button',{name:'Join Battle'})).toBeDisabled()
    await expect(lobby.getByRole('button',{name:'Create Battle'})).toBeDisabled()
    await expect(lobby).not.toContainText('Private test sum')
    await expect(lobby).not.toContainText('77892 77432')
    expect(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
    if(screenshots)await student.screenshot({path:screenshot('code-battle-mobile'),fullPage:true,animations:'disabled'})
  }finally{await staff.close();await learner.close()}
})

test('Code Battle mocked judge UI requires consent, preserves the PIN and separates run from submit',async({page,context})=>{
  await login(context,'student',learningPreview.independent)
  const pin='739151'
  const id=randomUUID()
  const profile={provider:'wandbox',compilers:{Python:'python',C:'gcc'},configuration:'fixture',maxPlayers:2,hidden:false}
  const problem={id:'example',title:'Compare two numbers',difficulty:'easy',description:'Compare a and b.',examples:[{input:'2 2',output:'READY'}],hiddenCount:0}
  let phase='lobby'
  const sent:Record<string,unknown>[]=[]
  await page.route('**/api/learning/battles/student**',async route=>{
    const req=route.request()
    const path=new URL(req.url()).pathname.split('/').pop()
    if(req.method()==='POST'){
      const body=req.postDataJSON()
      if(path==='join')expect(body).toEqual({pin})
      if(path==='ready')phase='running'
      if(path==='submit'){
        sent.push(body)
        if(body.mode==='submit')phase='finished'
      }
      return route.fulfill({json:{id}})
    }
    if(path==='student')return route.fulfill({json:{profile,problems:[problem],groups:[],history:[]}})
    const now=Date.now()
    const done=phase==='finished'
    return route.fulfill({json:{id,pin,title:problem.title,phase,host:false,now,created:now,starts:now,ends:now+60000,
      minutes:1,profile,available:true,groupId:null,languages:['Python','C'],problem:phase==='lobby'?null:problem,
      players:[{name:'Practice player',playerId:'p',me:true,ready:true,solved:done,elapsed:done?9600:null,rank:done?1:null,winner:done}],
      submissions:[],rematchId:null}})
  })
  await page.goto(web+'/student/code-battle?pin='+pin)
  const area=page.locator('.battle')
  await area.getByRole('button',{name:'Join Battle'}).click()
  await expect(area.getByRole('img',{name:'Scan the QR code to join'})).toBeVisible()
  await expect(area.getByText(pin)).toBeVisible()
  await area.getByRole('button',{name:'Not ready',exact:true}).click()
  const run=area.getByRole('button',{name:'Run Code'})
  const submit=area.getByRole('button',{name:'Submit Solution'})
  await expect(run).toBeDisabled()
  await expect(submit).toBeDisabled()
  await expect(area.getByLabel('Code editor')).toContainText('a == b')
  await area.getByLabel('I agree to send code and inputs to Wandbox').check()
  await area.getByLabel('Custom input').fill('invalid')
  await expect(run).toBeDisabled()
  await area.getByLabel('Custom input').fill('5 3')
  await area.getByLabel('Programming language').selectOption('C')
  await expect(area.getByLabel('Code editor')).toContainText('#include')
  await page.setViewportSize({width:375,height:812})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
  if(screenshots)await page.screenshot({path:screenshot('code-battle-editor'),fullPage:true,animations:'disabled'})
  await run.click()
  await expect.poll(()=>sent.length).toBe(1)
  expect(sent[0]).toMatchObject({mode:'run',input:'5 3',language:'C',external:true,consent:true})
  await submit.click()
  await expect(area.getByText('Winner · Practice player')).toBeVisible()
  expect(sent[1]).toMatchObject({mode:'submit',language:'C',external:true,consent:true})
  expect(sent[1]).not.toHaveProperty('input')
  expect(sent[1].submission).not.toEqual(sent[0].submission)
})

test('public practice asks consent, submits a separate request and keeps assignments private',async({page,context})=>{
  await login(context,'student',learningPreview.independent)
  await page.route('**/api/learning/code/catalog*',async route=>{
    const response=await route.fetch()
    await route.fulfill({response,json:{...await response.json(),practice:{enabled:true,languages:['Python']}}})
  })
  const requests:Record<string,unknown>[]=[]
  await page.route('**/api/learning/code/practice',async route=>{
    requests.push(route.request().postDataJSON())
    await route.fulfill({status:503,json:{error:'Wandbox is temporarily unavailable.'}})
  })
  await page.goto(web+'/student/code/weather-swing')
  const run=page.getByRole('button',{name:'Run Code'})
  await expect(run).toBeDisabled()
  await expect(page.getByLabel('Code editor',{exact:true})).toContainText('result = a + b')
  await page.getByLabel('Send my practice code and input to Wandbox').check()
  await page.getByLabel('Custom input').fill('4 3')
  await run.click()
  await expect(page.getByText('Wandbox is temporarily unavailable.')).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({input:'4 3',mode:'run',language:'Python',external:true,problem:'weather-swing'})
  await page.goto(web+'/student/code/weather-swing?assignment=private')
  await expect(page.getByRole('button',{name:'Submit to assignment'})).toBeDisabled()
  await expect(page.getByLabel('Send my practice code and input to Wandbox')).toHaveCount(0)
})
