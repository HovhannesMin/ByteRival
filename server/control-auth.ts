import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { parseCookie, stringifySetCookie } from 'cookie'
import type { Response } from 'express'
import QRCode from 'qrcode'
import { digestPassword, matchesPassword } from './credentials'
import { hash, id, Problem, token, type DB } from './db'

const secretKey = () => {
  const value = process.env.BYTERIVAL_CONTROL_KEY
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) throw new Problem(503, 'Administrator authentication is unavailable.')
  return Buffer.from(value, 'hex')
}
const hour = 3_600_000
const absoluteAge = 8 * hour
const idleAge = 30 * 60_000
const stepUpAge = 5 * 60_000
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const invalid = 'Administrator credentials or confirmation code are invalid.'
const ownerId = 1
type Profile = { email: string; password: string; seed: string; last_step: number }
type Setup = { email: string; seed: string }
export type ControlSession = { email: string; reauthenticated: number; digest: string }
export type ControlEventCategory = 'admin' | 'security' | 'email' | 'system'

export function controlAudit(db: DB, category: ControlEventCategory, action: string, success: boolean,
  options: { actor?: boolean; target?: string; reason?: string } = {}) {
  return db.run(`INSERT INTO control_events(id,actor,category,action,target,success,reason,created) VALUES (?,?,?,?,?,?,?,?)`,
    id(), options.actor ? ownerId : null, category, action, options.target ?? null, Number(success),
    options.reason?.replace(/[\w.+-]+@[\w.-]+\.[\w-]+/g,'[email]').replace(/https?:\/\/\S+/gi,'[link]')
      .replace(/[A-Za-z0-9_-]{24,}/g,'[redacted]') ?? null,Date.now())
}

function seal(seed: Buffer) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm',secretKey(),iv)
  const value = Buffer.concat([cipher.update(seed),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),value]).toString('base64url')
}

function unseal(value: string) {
  const bytes = Buffer.from(value,'base64url')
  const cipher = createDecipheriv('aes-256-gcm',secretKey(),bytes.subarray(0,12))
  cipher.setAuthTag(bytes.subarray(12,28))
  return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()])
}

function encodeBase32(seed: Buffer) {
  const bits = [...seed].map(byte => byte.toString(2).padStart(8,'0')).join('')
  return (bits.match(/.{1,5}/g) ?? []).map(digit => alphabet[Number.parseInt(digit.padEnd(5,'0'),2)]).join('')
}

export function totpAt(seed: Buffer, step: number, digits=6) {
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1',seed).update(bytes).digest()
  const offset = digest.at(-1)! & 15
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % (10 ** digits)).padStart(digits,'0')
}

function confirmStep(seed: string, code: string, last: number, now: number) {
  const current = Math.floor(now / 30_000)
  if (!/^\d{6}$/.test(code)) return
  const raw = unseal(seed)
  return [current,current-1,current+1].find(step => step > last && timingSafeEqual(Buffer.from(totpAt(raw,step)),Buffer.from(code)))
}

export async function provisionControl(db: DB, email: string, operatorCode: string) {
  const raw = token()
  const expires = Date.now() + 30 * 60_000
  const seed = seal(randomBytes(20))
  await db.transaction(async () => {
    if (await db.one('SELECT id FROM control_owner')) throw new Problem(409, 'The Super Admin account already exists.')
    await db.run(`INSERT INTO control_setup(id,email,digest,operator_digest,seed,expires) VALUES (1,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET email=excluded.email,digest=excluded.digest,operator_digest=excluded.operator_digest,seed=excluded.seed,expires=excluded.expires`,
      email,hash(raw),hash(operatorCode),seed,expires)
    await controlAudit(db,'security','owner-setup-issued',true)
  })
  return { raw,expires }
}

function setupRecord(db: DB, raw: string, operatorCode: string) {
  return db.one<Setup>('SELECT email,seed FROM control_setup WHERE id=1 AND digest=? AND operator_digest=? AND expires>?',
    hash(raw),hash(operatorCode),Date.now())
}

export async function prepareControl(db: DB, raw: string, operatorCode: string) {
  const pending = await setupRecord(db,raw,operatorCode)
  if (!pending) throw new Problem(401,invalid)
  return setupImage(pending)
}
async function setupImage(pending:Setup) {
  const secret = encodeBase32(unseal(pending.seed))
  const uri = 'otpauth://totp/' + encodeURIComponent('ByteRival:'+pending.email)
    + '?secret='+secret+'&issuer=ByteRival&digits=6&period=30'
  return { secret, qr:await QRCode.toDataURL(uri,{width:232,margin:2,errorCorrectionLevel:'M'}) }
}

export async function finishControl(db: DB, raw: string, operatorCode: string, password: string, code: string) {
  const pending = await setupRecord(db,raw,operatorCode)
  if (!pending || confirmStep(pending.seed,code,-1,Date.now()) === undefined) throw new Problem(401,invalid)
  const digest = await digestPassword(password)
  return db.transaction(async () => {
    const current = await setupRecord(db,raw,operatorCode)
    if (!current || current.seed !== pending.seed || await db.one('SELECT id FROM control_owner')) throw new Problem(401,invalid)
    const now = Date.now()
    const step = confirmStep(current.seed,code,-1,now)
    if (step === undefined) throw new Problem(401,invalid)
    await db.run('INSERT INTO control_owner VALUES (1,?,?,?,?,?)',current.email,digest,current.seed,now,step)
    await db.run('DELETE FROM control_setup WHERE id=1')
    const recovery = await resetRecoveryCodes(db)
    await controlAudit(db,'security','owner-verified-and-mfa-enrolled',true,{actor:true})
    return { recovery, session:await createSession(db,now) }
  })
}

const normalizedRecovery = (code: string) => code.toLowerCase().replace(/-/g,'')
async function resetRecoveryCodes(db:DB) {
  const codes=Array.from({length:10},()=>randomBytes(12).toString('hex').match(/.{4}/g)!.join('-'))
  await db.run('DELETE FROM control_recovery_codes WHERE owner_id=1')
  for(const code of codes) await db.run('INSERT INTO control_recovery_codes VALUES (?,1)',hash(normalizedRecovery(code)))
  return codes
}

async function verifyRecoveryPassword(db:DB,session:ControlSession,password:string) {
  const profile=await db.one<{password:string}>('SELECT password FROM control_owner WHERE email=?',session.email)
  if(!await matchesPassword(password,profile?.password)||!profile) throw new Problem(401,invalid)
  if(session.reauthenticated!==0) throw new Problem(403,'Sign in with a recovery code to replace your authenticator.')
  return profile.password
}
export async function beginControlRecovery(db:DB,session:ControlSession,password:string) {
  const digest=await verifyRecoveryPassword(db,session,password)
  const seed=seal(randomBytes(20))
  await db.transaction(async()=>{
    const active=await db.one(`SELECT s.digest FROM control_sessions s JOIN control_owner o ON o.id=s.owner_id
      WHERE s.digest=? AND s.reauthenticated=0 AND s.expires>? AND s.last_seen>? AND o.password=?`,
      session.digest,Date.now(),Date.now()-idleAge,digest)
    if(!active) throw new Problem(401,invalid)
    await db.run(`INSERT INTO control_mfa_recovery VALUES (?,?,?) ON CONFLICT(session_digest)
      DO UPDATE SET seed=excluded.seed,expires=excluded.expires`,session.digest,seed,Date.now()+5*60_000)
  })
  return setupImage({email:session.email,seed})
}
export async function finishControlRecovery(db:DB,session:ControlSession,password:string,code:string) {
  const digest=await verifyRecoveryPassword(db,session,password)
  return db.transaction(async()=>{
    const now=Date.now()
    const pending=await db.one<{seed:string}>(`SELECT r.seed FROM control_mfa_recovery r JOIN control_sessions s ON s.digest=r.session_digest
      JOIN control_owner o ON o.id=s.owner_id WHERE r.session_digest=? AND r.expires>? AND s.reauthenticated=0
      AND s.expires>? AND s.last_seen>? AND o.password=?`,session.digest,now,now,now-idleAge,digest)
    const step=pending?confirmStep(pending.seed,code,-1,now):undefined
    if(step===undefined||!pending) throw new Problem(401,invalid)
    await db.run('UPDATE control_owner SET seed=?,last_step=? WHERE id=1',pending.seed,step)
    await db.run('DELETE FROM control_sessions WHERE owner_id=1')
    const recovery=await resetRecoveryCodes(db)
    await controlAudit(db,'security','owner-authenticator-replaced',true,{actor:true})
    return {recovery,session:await createSession(db,now)}
  })
}

async function factors<T>(db:DB,email:string,password:string,code:string,now:number,recovery:boolean,
  complete:(usedRecovery:boolean)=>Promise<T>) {
  const profile = await db.one<Profile>('SELECT email,password,seed,last_step FROM control_owner WHERE verified>0 AND email=?',email)
  if (!await matchesPassword(password,profile?.password) || !profile) throw new Problem(401,invalid)
  return db.transaction(async () => {
    const current = await db.one<Profile>('SELECT email,password,seed,last_step FROM control_owner WHERE email=?',email)
    if (!current || current.password !== profile.password) throw new Problem(401,invalid)
    const step = confirmStep(current.seed,code,current.last_step,now)
    if (step !== undefined) {
      await db.run('UPDATE control_owner SET last_step=? WHERE id=1',step)
      return complete(false)
    }
    const normalized = normalizedRecovery(code)
    if (!recovery || !/^[0-9a-f]{24}$/.test(normalized) ||
      !(await db.run('DELETE FROM control_recovery_codes WHERE owner_id=1 AND digest=?',hash(normalized))).changes) throw new Problem(401,invalid)
    await db.run('DELETE FROM control_sessions WHERE owner_id=1')
    await controlAudit(db,'security','owner-recovery-code-used',true,{actor:true})
    return complete(true)
  })
}

async function createSession(db: DB, now: number, recent=now) {
  const raw = token()
  await db.run('DELETE FROM control_sessions WHERE expires<=? OR last_seen<=?',now,now-idleAge)
  await db.run('INSERT INTO control_sessions VALUES (?,1,?,?,?)',hash(raw),now+absoluteAge,now,recent)
  return raw
}

export async function loginControl(db: DB, email: string, password: string, code: string, now=Date.now()) {
  secretKey()
  return factors(db,email,password,code,now,true,async usedRecovery => {
    await controlAudit(db,'security','owner-sign-in',true,{actor:true})
    return createSession(db,now,usedRecovery?0:now)
  })
}

const cookieName = () => process.env.NODE_ENV === 'production' ? '__Host-br_control' : 'br_control'
export function controlCookie(res: Response, raw: string) {
  res.append('Set-Cookie',stringifySetCookie({
    name:cookieName(),value:raw,httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',
    path:'/',maxAge:raw?absoluteAge/1000:0,
  }))
}

export async function controlSession(db: DB, header?: string, touch=true) {
  const raw = parseCookie(header ?? '')[cookieName()]
  if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw) || !/^[a-f0-9]{64}$/i.test(process.env.BYTERIVAL_CONTROL_KEY ?? '')) return
  const now = Date.now()
  const result = await db.one<ControlSession & { last_seen: number }>(`SELECT s.digest,s.reauthenticated,s.last_seen,o.email
    FROM control_sessions s JOIN control_owner o ON o.id=s.owner_id WHERE digest=? AND o.verified>0 AND expires>? AND last_seen>?`,
    hash(raw),now,now-idleAge)
  if (touch && result && now-result.last_seen >= 60_000)
    await db.run('UPDATE control_sessions SET last_seen=? WHERE digest=?',now,result.digest)
  return result
}

export const isRecentControl = (session: ControlSession, now=Date.now()) => session.reauthenticated > now-stepUpAge

export async function renewControl(db: DB, session: ControlSession, password: string, code: string) {
  const now = Date.now()
  return factors(db,session.email,password,code,now,false,async () => {
    if (!(await db.run('DELETE FROM control_sessions WHERE digest=? AND expires>? AND last_seen>?',session.digest,now,now-idleAge)).changes)
      throw new Problem(401,'Sign in to the Control Center.')
    await controlAudit(db,'security','owner-reauthenticated',true,{actor:true})
    return createSession(db,now)
  })
}
