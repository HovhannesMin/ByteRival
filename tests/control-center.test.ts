import { randomBytes, randomUUID } from 'node:crypto'
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import pg from 'pg'
import { openDatabase, type DB } from '../server/db'
import { beginControlRecovery,controlSession,finishControl,finishControlRecovery,loginControl,prepareControl,provisionControl,totpAt } from '../server/control-auth'
import { controlList,manageCourse,manageGroup,manageOrganization,setLecturerAssignment } from '../server/control-data'
import { baselineSettings,controlSettings,saveControlSettings } from '../server/control-policy'
import { withControlChange } from '../server/control-ops'

const usePostgres=process.env.QA_TEST_POSTGRES==='1'
const url=process.env.DATABASE_URL_UNPOOLED
if(usePostgres&&(!url||new URL(url).hostname!=='127.0.0.1')) throw Error('Control Center tests require isolated loopback PostgreSQL.')
let db:DB
let schema:string
beforeEach(async()=>{
  vi.stubEnv('BYTERIVAL_CONTROL_KEY',randomBytes(32).toString('hex'))
  schema='qa_control_'+randomUUID().replaceAll('-','')
  vi.stubEnv('DATABASE_BACKEND',usePostgres?'postgres':'sqlite')
  vi.stubEnv('PG_SCHEMA',schema)
  db=await openDatabase(usePostgres?undefined:':memory:')
})
afterEach(async()=>{
  await db?.close()
  if(usePostgres){
    const client=new pg.Client({connectionString:url})
    try{await client.connect();await client.query('DROP SCHEMA IF EXISTS "'+schema+'" CASCADE')}
    finally{await client.end()}
  }
  vi.unstubAllEnvs()
})

const owner={email:'owner@example.invalid',password:'Fictional Super Admin password'}
const operator='b'.repeat(32)
function decode(seed:string) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits=[...seed].map(value=>alphabet.indexOf(value).toString(2).padStart(5,'0')).join('')
  return Buffer.from((bits.match(/.{8}/g)??[]).map(value=>Number.parseInt(value,2)))
}
async function enroll() {
  const pending=await provisionControl(db,owner.email,operator)
  await expect(prepareControl(db,pending.raw,'f'.repeat(32))).rejects.toMatchObject({status:401})
  const {secret}=await prepareControl(db,pending.raw,operator)
  const seed=decode(secret)
  const step=Math.floor(Date.now()/30_000)
  const code=totpAt(seed,step)
  const result=await finishControl(db,pending.raw,operator,owner.password,code)
  return {...result,seed,step,code,pending}
}

describe('sole Super Admin authentication',()=>{
  it('matches the RFC 6238 SHA-1 reference vector',()=>{
    expect(totpAt(Buffer.from('12345678901234567890'),1,8)).toBe('94287082')
  })
  it('requires both setup proofs, rejects replay, and never promotes a lecturer',async()=>{
    await db.run("INSERT INTO lecturers(id,email,name,password) VALUES ('legacy',?,'Legacy fixture','fictional')",owner.email)
    await db.run("INSERT INTO platform_admins VALUES ('legacy',1)")
    await expect(loginControl(db,owner.email,owner.password,'123456')).rejects.toMatchObject({status:401})
    const registered=await enroll()
    expect(registered.recovery).toHaveLength(10)
    await expect(finishControl(db,registered.pending.raw,operator,owner.password,registered.code)).rejects.toMatchObject({status:401})
    await expect(provisionControl(db,'other@example.invalid',operator)).rejects.toMatchObject({status:409})
    await expect(loginControl(db,owner.email,owner.password,registered.code)).rejects.toMatchObject({status:401})
    expect(await controlSession(db,'qa_auth='+registered.session)).toBeUndefined()
    expect(await controlSession(db,'br_control='+registered.session)).toMatchObject({email:owner.email})
    await db.run('UPDATE control_sessions SET expires=0')
    expect(await controlSession(db,'br_control='+registered.session)).toBeUndefined()
  })
  it('consumes recovery codes, revokes old sessions, and safely replaces the authenticator',async()=>{
    const existing=await enroll()
    const recovered=await loginControl(db,owner.email,owner.password,existing.recovery[0])
    await expect(loginControl(db,owner.email,owner.password,existing.recovery[0])).rejects.toMatchObject({status:401})
    expect(await controlSession(db,'br_control='+existing.session)).toBeUndefined()
    const session=(await controlSession(db,'br_control='+recovered))!
    const work=vi.fn(async()=>true)
    await expect(withControlChange(db,session,'settings-updated',undefined,'Fictional reason',work)).rejects.toMatchObject({status:428})
    expect(work).not.toHaveBeenCalled()
    const candidate=await beginControlRecovery(db,session,owner.password)
    const seed=decode(candidate.secret)
    const replaced=await finishControlRecovery(db,session,owner.password,totpAt(seed,Math.floor(Date.now()/30_000)))
    expect(replaced.recovery).toHaveLength(10)
    expect(await controlSession(db,'br_control='+recovered)).toBeUndefined()
    await expect(loginControl(db,owner.email,owner.password,existing.recovery[1])).rejects.toMatchObject({status:401})
  })
  it('protects ownership and historical groups while auditing changes and applying settings',async()=>{
    await db.run("INSERT INTO lecturers(id,email,name,password) VALUES ('owner','staff@example.invalid','Fixture','fixture'),('other','other@example.invalid','Other','fixture')")
    const auth=await enroll()
    const session=(await controlSession(db,'br_control='+auth.session))!
    const config=baselineSettings()
    await withControlChange(db,session,'settings-updated',undefined,'Fictional record only',()=>saveControlSettings(db,{...config,guests:false}))
    expect((await controlSettings(db)).guests).toBe(false)
    const groupOrg=await manageOrganization(db,{name:'Fictional Academy',description:'',website:null,visibility:'public',enrollment:true,suspended:false,archived:false})
    await setLecturerAssignment(db,groupOrg,'owner',true)
    const courseInput={title:'School',description:'',color:'#6954b9',lecturer:'owner',organization:groupOrg,archived:false}
    const course=await manageCourse(db,courseInput)
    const group=await manageGroup(db,{name:'Preserved group',description:'',color:'#6954b9',course,visibility:'open',archived:false})
    await expect(manageCourse(db,{...courseInput,lecturer:'other',organization:null},course)).rejects.toMatchObject({status:409})
    await expect(setLecturerAssignment(db,groupOrg,'owner',false)).rejects.toMatchObject({status:409})
    expect(await db.one('SELECT course_id FROM groups WHERE id=?',group)).toEqual({course_id:course})
    expect((await controlList(db,'courses',{q:"' OR 1=1--",status:'',page:1})).rows).toEqual([])
    expect(await db.one("SELECT success,actor FROM control_events WHERE action='settings-updated'")).toEqual({success:1,actor:1})
  })
})
