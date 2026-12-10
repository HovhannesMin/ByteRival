import { z } from 'zod'
import { identifiers, textField } from '../shared/model'
import { accountEmail, capability } from './credentials'
import { beginRecovery, eligibleAccount, resendLecturerVerification, reviewLecturer, revokeSessions, setAccountBlocked } from './account-lifecycle'
import { accountNotice, emailReady } from './account-email'
import { requestStudentRegistration } from './student-registration-links'
import { controlAudit, isRecentControl, type ControlSession } from './control-auth'
import { courseInput, groupInput, manageCourse, manageGroup, manageOrganization, organizationInput, setLecturerAssignment } from './control-data'
import { saveControlSettings, settingsInput } from './control-policy'
import { hash, id, Problem, required, type DB } from './db'
import { reviewEnrollment } from './enrollment'
import type { GameEngine } from './game'
import { discardPracticeSubmissions } from './practice'

export const confirmation = {confirm:z.literal(true),reason:z.string().trim().min(5).max(240)}
const accountType=z.enum(['lecturer','student'])
const part=<T extends string, S extends z.ZodType>(action:T, payload:S)=>z.strictObject({action:z.literal(action),payload,...confirmation})
const keyed=<S extends z.ZodType>(data:S)=>z.strictObject({id:identifiers.optional(),data})
const announcementInput=z.strictObject({
  title:textField(100), title_hy:z.string().trim().max(100), message:textField(800), message_hy:z.string().trim().max(800),
  audience:z.enum(['all','lecturer','student','guest','organization']), organization:identifiers.nullable(),
  publishAt:z.number().int().min(0).max(4_102_444_800_000).nullable(), archived:z.boolean(),
})
export const controlChange=z.discriminatedUnion('action',[
  part('organization',keyed(organizationInput)),part('course',keyed(courseInput)),part('group',keyed(groupInput)),
  part('announcement',keyed(announcementInput)),part('settings',settingsInput),
  part('assignment',z.strictObject({id:identifiers,lecturer:identifiers,assigned:z.boolean()})),
  part('application',z.strictObject({email:accountEmail,decision:z.enum(['approve','reject'])})),
  part('account',z.strictObject({id:identifiers,role:accountType,change:z.enum(['suspend','restore','revoke','recovery'])})),
  part('verification',z.strictObject({email:accountEmail,role:accountType})),
  part('enrollment',z.strictObject({id:identifiers,decision:z.enum(['approve','reject']),record:identifiers.optional(),
    create:z.boolean().optional(),confirmAmbiguous:z.boolean().optional(),linkCode:capability.optional(),message:z.string().max(300).optional()})),
  part('quiz',z.strictObject({id:identifiers,change:z.enum(['restrict','unpublish'])})),
  part('room',z.strictObject({id:identifiers})),
])
export type ControlDeps = {games:GameEngine; notify:(room:string)=>void; practiceNotify:(room:string)=>void;
  connections:()=>{sockets:number; players:number; connected:(room:string)=>number}}
type Change=z.infer<typeof controlChange>

export async function withControlChange<T>(db:DB,session:ControlSession,action:string,target:string|undefined,reason:string,work:()=>Promise<T>) {
  try {
    return await db.transaction(async()=>{
      const now=Date.now()
      const active=await db.one<{reauthenticated:number}>(`SELECT reauthenticated FROM control_sessions WHERE digest=? AND expires>? AND last_seen>?`,
        session.digest,now,now-30*60_000)
      if(!active || !isRecentControl({...session,reauthenticated:active.reauthenticated},now))
        throw new Problem(428,'Confirm your password and authenticator code first.')
      const result=await work()
      await controlAudit(db,'admin',action,true,{actor:true,target,reason})
      return result
    })
  } catch(error) {
    await controlAudit(db,'admin',action,false,{actor:true,target,reason}).catch(()=>{})
    throw error
  }
}

export async function changeControl(db:DB,deps:ControlDeps,session:ControlSession,change:Change) {
  const {action,payload,reason}=change
  const canCreate=['organization','course','group','announcement'].includes(action)
  const target='email' in payload?hash(payload.email):'id' in payload && payload.id?payload.id:canCreate?id():undefined
  const event=action==='room'?'room-emergency-terminated':action+('decision' in payload?'-'+payload.decision:'change' in payload?'-'+payload.change:
    action==='assignment'?(payload.assigned?'-added':'-removed'):['organization','course','group','announcement'].includes(action)?(target&&'id' in payload&&payload.id?'-updated':'-created'):'-updated')
  let after:undefined|(()=>Promise<unknown>|void)
  const result=await withControlChange(db,session,event,target,reason,async()=>{
    switch(action) {
      case 'organization': return {id:await manageOrganization(db,payload.data,payload.id,target)}
      case 'course': return {id:await manageCourse(db,payload.data,payload.id,target)}
      case 'group': return {id:await manageGroup(db,payload.data,payload.id,target)}
      case 'assignment': return setLecturerAssignment(db,payload.id,payload.lecturer,payload.assigned)
      case 'settings': return saveControlSettings(db,payload)
      case 'application': {
        if(await reviewLecturer(db,payload.email,payload.decision)) after=()=>accountNotice(payload.email,'lecturer-approved')
        return
      }
      case 'account': {
        if(payload.change==='suspend'||payload.change==='restore')
          return setAccountBlocked(db,payload.role,payload.id,payload.change==='suspend')
        const user=required(await eligibleAccount(db,payload.role,payload.id),'Choose an active account.')
        if(payload.change==='revoke') return revokeSessions(db,payload.role,payload.id)
        if(!emailReady()) throw new Problem(503,'Account email is temporarily unavailable.')
        after=()=>beginRecovery(db,payload.role,user.email)
        return
      }
      case 'verification': {
        if(!emailReady()) throw new Problem(503,'Account email is temporarily unavailable.')
        if(payload.role==='student') {
          required(await db.one('SELECT email FROM student_registration_links WHERE email=? AND expires>?',payload.email,Date.now()),
            'No active verification request exists for this address.')
          after=()=>requestStudentRegistration(db,payload.email)
        } else {
          required(await db.one("SELECT email FROM lecturer_applications WHERE email=? AND status='unverified'",payload.email),
            'No pending verification request exists for this address.')
          after=()=>resendLecturerVerification(db,payload.email,true)
        }
        return
      }
      case 'enrollment': {
        const {owner}=required(await db.one<{owner:string}>(`SELECT c.owner FROM student_enrollment_requests r
          JOIN groups g ON g.id=r.group_id JOIN courses c ON c.id=g.course_id WHERE r.id=?`,payload.id))
        return reviewEnrollment(db,owner,payload.id,{...payload,reason:payload.message},true)
      }
      case 'quiz': {
        required(await db.one("SELECT id FROM quizzes WHERE id=? AND status='published'",payload.id),'Choose a published quiz.')
        for(const table of ['guest_quiz_permissions','student_live_permissions','public_practice_permissions'])
          await db.run('DELETE FROM '+table+' WHERE quiz_id=?',payload.id)
        if(payload.change==='unpublish') await db.run("UPDATE quizzes SET status='draft' WHERE id=?",payload.id)
        return
      }
      case 'room': {
        const game=await deps.games.game(payload.id)
        if(game) {
          if(['COMPLETED','CANCELLED','FINAL_PODIUM'].includes(game.phase)) throw new Problem(409,'This room has already ended.')
          await deps.games.action(game.id,game.student_host??game.owner,'cancel',undefined,Boolean(game.student_host))
          after=()=>deps.notify(game.id)
        } else {
          const closed=await db.run(`UPDATE practice_rooms SET phase='cancelled',deadline=NULL WHERE id=? AND kind='private'
            AND phase IN ('lobby','question','reveal') AND expires>?`,payload.id,Date.now())
          if(!closed.changes) throw new Problem(404,'Active room unavailable.')
          await discardPracticeSubmissions(db, payload.id)
          after=()=>deps.practiceNotify(payload.id)
        }
        return
      }
      case 'announcement': {
        const input=payload.data
        if(input.audience==='organization') {
          if(!input.organization) throw new Problem(422,'Choose an organization.')
          required(await db.one('SELECT id FROM organizations WHERE id=? AND archived=0',input.organization))
        }
        const key=target!
        if(payload.id) required(await db.one('SELECT id FROM control_announcements WHERE id=?',key))
        await db.run(`INSERT INTO control_announcements VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,
          title_hy=excluded.title_hy,message=excluded.message,message_hy=excluded.message_hy,audience=excluded.audience,
          organization_id=excluded.organization_id,publish_at=excluded.publish_at,archived=excluded.archived`,
          key,input.title,input.title_hy,input.message,input.message_hy,input.audience,
          input.audience==='organization'?input.organization:null,input.publishAt,Number(input.archived))
        return {id:key}
      }
    }
  })
  if(after) await after()
  return result
}
