import { anonymousPractice, coachingAvailable, coachingLocale, learningCoaching } from './learning-coaching'
import { codeBattleRouter } from './code-battle'
import { publicBattleJudge } from './execution'
import { studentCodeRouter } from './learning-code'
import { interviewRouter } from './learning-interview'
import { askAiRouter } from './learning-ask'
import { aiProvider } from './learning-ai'
import { aiRouting } from './multi-ai'
import { quizGeneration, quizGenerationInput } from './learning-quiz-ai'
import {battleSeats} from '../shared/judge'
import {wasi} from './judge-gateway'
import {settings as judgeConfig,judgeRouter} from './online-judge'
import {sprintRouter,sprintCompetition} from './sprint'
import studyLibrary from './study-library.json'
import { verifiedLearner } from './learning-auth'
import { groupLearning, learnerAnalytics, learningDates } from './learning-analytics'
import { requireLearning, learningFlags } from './learning-modules'
import { answerInput } from '../shared/answer-policy'
import { applyBank, bankEntry, bankFilter, bankInput, bankList, writeBank } from './question-bank'
import { questionAnalytics, analyticsFilter } from './question-analytics'
import { characterIsSelectable } from '../shared/characters'
import { importMedia, maxMediaBytes, mediaTypes, storeMedia } from './media-import'
import express, { type Request, type Response } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { parseCookie, stringifySetCookie } from 'cookie'
import { randomBytes, randomInt } from 'node:crypto'
import { monitoringModes, reviewLabels } from '../shared/integrity'
import { integrityReport, reviewIntegrity, type MonitorPulse } from './integrity'
import { arenaThemeIds } from '../shared/arena-style'
import { z } from 'zod'
import {
  courses,
  dashboard,
  difficultQuestions,
  groups,
  leaderboard,
  quizzes,
  report,
  roster,
  sessions,
  studentProfile,
} from './academy'
import { hash, id, Problem, required, token, type DB } from './db'
import { accountEmail, currentPassword, matchesPassword, passwordFields, samePassword } from './credentials'
import { changeAccountPassword, eligibleAccount } from './account-lifecycle'
import { accountRoutes } from './platform-routes'
import { controlRouter, observeControl, publicAnnouncements } from './control-routes'
import type { ControlDeps } from './control-ops'
import { allowNewRooms, controlSettings } from './control-policy'
import {
  artStyles,
  coverField,
  gameIdSchema,
  hostActions,
  identifiers,
  preferencesSchema,
  quizIssue,
  quizSchema,
  questionAssets,
  shortColor,
  textField,
  type Lecturer, type Question, type QuizInput, type QuizStatus,
} from '../shared/model'
import { learnerOwner } from './learner-registration'
import { accuracyRatio, defaultRankingMode, leaderboardMetrics, rankingModes, type LeaderboardMetric } from '../shared/ranking'
import { practiceModes } from '../shared/practice'
import { activeGamePlayer, type GameEngine } from './game'
import { Practice, setPublicPracticePermission } from './practice'
import { studentRouter } from './student-routes'
import { setStudentLivePermission } from './student-live'
import { studentSession, studentToken } from './student-auth'
import { currentMonth, monthPeriod } from './student-portal'
import { planImport } from './student-management'
import { studentStaffRoutes } from './student-staff-routes'
import { guestCookie, GuestPractice, guestSessionMs, setGuestPermission } from './guest-practice'
import { publicationRequest } from '../shared/publication'
import { writePublication, type QuizSnapshot } from './quiz-publication'
import { guestDifficulties } from '../shared/guest'
export const guestToken = (cookie: string | undefined) => appCookie(cookie, guestCookie)

const authCookie = 'qa_staff'
const playerCookie = (room: string) => `qa_p_${room}`
const signInDuration = 86_400_000 * 7
const playerDuration = 86_400_000 * 30
const production = () => process.env.NODE_ENV === 'production'
const configOrigin = () => process.env.PUBLIC_ORIGIN
export const body = <T>(schema: z.ZodType<T>, input: unknown): T => {
  const parsed = schema.safeParse(input)
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]
  throw new Problem(422, `${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`)
}
export function appCookie(header: string | undefined, name: string) {
  return parseCookie(header ?? '')[name]
}
export function roomToken(header: string | undefined, room: string) {
  return appCookie(header, playerCookie(room))
}
export function playerToken(guests: GuestPractice | undefined, cookie: string | undefined, room: string) {
  return roomToken(cookie, room) ?? guests?.roomToken(guestToken(cookie), room)
}
function setCookie(res: Response, name: string, value: string, duration: number) {
  res.append(
    'Set-Cookie',
    stringifySetCookie({
      name,
      value,
      httpOnly: true,
      secure: production(),
      sameSite: 'strict',
      path: '/',
      maxAge: Math.floor(duration / 1000),
    }),
  )
}
export function validOrigin(origin: string | undefined, host: string | undefined) {
  if (!origin) return false
  if (configOrigin()) return origin === configOrigin()
  return Boolean(!production() && host && (origin === `http://${host}` || origin === `https://${host}`))
}
type LecturerRow = Omit<Lecturer, 'preferences' | 'demo'> & {
  preferences: string
  demo: number
  password: string
}
function lecturer(row: LecturerRow): Lecturer {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    demo: Boolean(row.demo),
    platformAdmin: false,
    preferences: preferencesSchema.parse(JSON.parse(row.preferences)),
  }
}
export async function signedIn(db: DB, header?: string) {
  const raw = appCookie(header, authCookie)
  return raw
    ? (await db.one<LecturerRow>(
        `SELECT l.* FROM lecturers l JOIN auth_sessions a ON a.lecturer_id=l.id
        WHERE a.token=? AND a.expires>? AND l.id<>? AND (?=0 OR l.demo=0)
        AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='lecturer' AND b.account_id=l.id)`,
        hash(raw),
        Date.now(),
        learnerOwner,
        Number(production()),
      ))
    : undefined
}
async function makeAuth(db: DB, res: Response, owner: string, previous?: string) {
  const raw = token()
  if (previous) await db.run('DELETE FROM auth_sessions WHERE token=?', hash(previous))
  await db.run('DELETE FROM auth_sessions WHERE expires<=?', Date.now())
  await db.run('INSERT INTO auth_sessions VALUES (?,?,?)', hash(raw), owner, Date.now() + signInDuration)
  setCookie(res, authCookie, raw, signInDuration)
}
export function limit(max: number, windowMs: number, message: string) {
  return rateLimit({
    limit: max,
    windowMs,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: message },
    keyGenerator: (req) =>
      ipKeyGenerator(
        !production() && req.ip === '127.0.0.1'
          ? (req.header('x-quiz-client') ?? req.ip)
          : (req.ip ?? 'unknown'),
      ),
  })
}

const courseInput = z.object({
  title: textField(),
  description: z.string().max(1200).default(''),
  color: shortColor,
  artwork: z.enum(artStyles).default('code'),
  cover: coverField,
})
const timezone = z
  .string()
  .max(80)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value })
      return true
    } catch {
      return false
    }
  })
const groupInput = z.object({
  course_id: identifiers,
  name: textField(),
  description: z.string().max(1200).default(''),
  color: shortColor,
  icon: z.enum(['users', 'rocket', 'sparkles', 'code', 'layers', 'target']).default('users'),
  start_date: z.iso.date().nullable().optional(),
  timezone: timezone.default('Asia/Yerevan'),
})
const studentInput = z.object({
  first_name: textField(60),
  last_name: textField(60),
  display_name: z.string().trim().max(100).optional(),
  group_id: identifiers.optional(),
})
const archive = z.object({ archived: z.boolean() })
const groupCode = /^[A-Z2-9]{12}$/
const codeChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function newStudentCode() {
  return Array.from(randomBytes(12), (value) => codeChars[value & 31]).join('')
}
function brandedCode(value: string) {
  return value.match(/.{4}/g)?.join('-') ?? value
}

async function getCourse(db: DB, owner: string, record: string) {
  return required(
    (await db.one<{ id: string; archived: number; cover: string | null; url: string | null }>(
      'SELECT id,archived,cover,url FROM courses WHERE id=? AND owner=?',
      record,
      owner,
    )),
  )
}
async function getGroup(db: DB, owner: string, record: string) {
  return required(
    (await db.one<{ id: string; course_id: string; archived: number; closed: number; timezone: string }>(
      `SELECT g.*,c.archived AS closed
    FROM groups g JOIN courses c ON c.id=g.course_id WHERE g.id=? AND c.owner=?`,
      record,
      owner,
    )),
  )
}
async function getStudent(db: DB, owner: string, record: string) {
  return required(
    (await db.one<{ id: string; avatar: number; archived: number }>(
      'SELECT id,avatar,archived FROM students WHERE id=? AND owner=?',
      record,
      owner,
    )),
  )
}
async function getQuiz(db: DB, owner: string, record: string) {
  return required((await quizzes(db, owner, record))[0])
}
async function publicationDraft(db: DB, owner: string, quiz: string) {
  return required(await db.one<QuizSnapshot & { status: QuizStatus; official: number | null }>(
    `SELECT q.id,q.title,q.description,q.course_id,q.cover,q.questions,q.ranking_mode,q.status,pub.official
      FROM quizzes q LEFT JOIN quiz_publications pub ON pub.quiz_id=q.id WHERE q.id=? AND q.owner=?`, quiz, owner))
}
function draftSnapshot(previous: QuizSnapshot, input: QuizInput): QuizSnapshot {
  return { id: previous.id, title: input.title, course_id: input.course_id, description: input.description,
    cover: input.cover ?? null, questions: JSON.stringify(input.questions), ranking_mode: input.rankingMode ?? previous.ranking_mode }
}
async function persistDraft(db: DB, snapshot: QuizSnapshot, status: QuizStatus, now: number) {
  await db.run('UPDATE quizzes SET course_id=?,title=?,description=?,cover=?,questions=?,status=?,updated=?,ranking_mode=? WHERE id=?',
    snapshot.course_id,snapshot.title,snapshot.description,snapshot.cover,snapshot.questions,status,now,snapshot.ranking_mode,snapshot.id)
}
async function validateUploadOwnership(db: DB, owner: string, quiz: QuizInput) {
  const assets = new Map<string, number>()
  quiz.questions.forEach((question,index) => {
    for (const asset of questionAssets(question)) if (asset && !assets.has(asset)) assets.set(asset,index + 1)
  })
  await validAssets(db, owner, [quiz.cover, ...assets.keys()], assets)
}
async function validAssets(db: DB, owner: string, assets: (string | null | undefined)[], questions?: ReadonlyMap<string, number>) {
  for (const asset of new Set(assets)) {
    if (
      asset &&
      !(await db.one('SELECT id FROM uploads WHERE id=? AND owner=?', asset.slice('/media/'.length), owner))
    )
      throw new Problem(422, questions?.has(asset)
        ? `Question ${questions.get(asset)} must use an image uploaded to this workspace.`
        : 'Choose an image uploaded to this workspace.')
  }
}
async function audit(db: DB, owner: string, action: string, entity: string, detail: string) {
  await db.run('INSERT INTO audit_logs VALUES (?,?,?,?,?,?)', id(), owner, action, entity, detail, Date.now())
}
async function avatar(db: DB, group?: string, previous?: number) {
  const used = group
    ? (await db
        .all<{ avatar: number }>(
          `SELECT s.avatar FROM students s JOIN memberships m ON m.student_id=s.id
    WHERE m.group_id=? AND m.archived=0 AND s.archived=0`,
          group,
        ))
        .map((s) => s.avatar)
    : []
  const all = Array.from({ length: 20 }, (_, i) => i).filter((i) => i !== previous)
  const free = all.filter((i) => !used.includes(i))
  const choices = free.length ? free : all
  return choices[randomInt(choices.length)]
}
async function createStudent(db: DB, owner: string, info: z.infer<typeof studentInput>) {
  const student = id()
  const code = newStudentCode()
  if (info.group_id) {
    const group = (await getGroup(db, owner, info.group_id))
    if (group.archived || group.closed)
      throw new Problem(409, 'Restore the group and course before enrolling students.')
  }
  await db.run(
    'INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
    student,
    owner,
    info.first_name,
    info.last_name,
    info.display_name || `${info.first_name} ${info.last_name}`,
    (await avatar(db, info.group_id)),
    hash(code),
    0,
    Date.now(),
  )
  if (info.group_id)
    await db.run('INSERT INTO memberships VALUES (?,?,?,0)', info.group_id, student, Date.now())
  return {
    id: student,
    display_name: info.display_name || `${info.first_name} ${info.last_name}`,
    code: brandedCode(code),
  }
}

function dateParts(time: number, zone: string) {
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(time)
  return date.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)])
}
function midnight(date: string, zone: string) {
  const wanted = Date.parse(`${date}T00:00:00Z`)
  let guess = wanted
  for (let i = 0; i < 4; i++) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(guess)
    const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]))
    const delta = wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
    if (delta === 0) break
    guess += delta
  }
  return guess
}
function groupBoardQuery(query: unknown, zone: string): [number | null, number | null, LeaderboardMetric] {
  const { month, metric } = body(z.object({
    month: z.string().optional(), metric: z.enum(leaderboardMetrics).default('points'),
  }), query)
  const [from, to] = !month ? boardPeriod(query, zone) : month === 'all' ? [null, null] : monthPeriod(month, zone)
  return [from, to, metric]
}
function boardPeriod(query: unknown, zone: string) {
  const filter = body(
    z.object({
      period: z.enum(['all', 'week', 'month', 'custom']).default('all'),
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
    }),
    query,
  )
  if (filter.period === 'all') return [null, null] as const
  if (filter.period === 'custom') {
    if (!filter.from || !filter.to || filter.from > filter.to)
      throw new Problem(422, 'Select a valid date range.')
    const inclusiveEnd = new Date(Date.parse(filter.to) + 86_400_000).toISOString().slice(0, 10)
    return [midnight(filter.from, zone), midnight(inclusiveEnd, zone)] as const
  }
  const p = Object.fromEntries(dateParts(Date.now(), zone))
  const today = new Date(Date.UTC(p.year, p.month - 1, p.day))
  if (filter.period === 'week') today.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7))
  else today.setUTCDate(1)
  return [midnight(today.toISOString().slice(0, 10), zone), null] as const
}
export function csv(rows: (string | number | null | undefined)[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? '')
          const safe = typeof cell === 'string' && /^[\s\uFEFF]*[=+@-]/.test(value) ? `'${value}` : value
          return `"${safe.replaceAll('"', '""')}"`
        })
        .join(','),
    )
    .join('\r\n')
}
function exportCsv(res: Response, file: string, rows: (string | number | null | undefined)[][]) {
  res
    .attachment(file)
    .type('text/csv')
    .send('\ufeff' + csv(rows))
}

export function buildApi(db: DB, games: GameEngine, notify: (room: string) => void, sharedOrigin?: string, online: (room: string) => ReadonlySet<string> = () => new Set(), practice = new Practice(db), practiceNotify: (room: string) => void = () => {}, guests = new GuestPractice(db), pulses: (room: string) => ReadonlyMap<string, MonitorPulse> = () => new Map(),
  controlConnections: ControlDeps['connections'] = () => ({sockets:0,players:0,connected:()=>0})) {
  const api = express.Router()
  api.use(observeControl(db))
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      !validOrigin(req.headers.origin, req.headers.host)
    )
      return next(new Problem(403, 'Open ByteRival in the same browser origin.'))
    next()
  })
  api.use(express.json({ limit: '4mb' }))
  // Read-only exercises, with no judge, account writes, or academic submissions.
  api.get('/learning/study/:role',limit(120,60_000,'Too many library requests.'),async(req,res)=>{
    const role=body(z.enum(['student','lecturer']),req.params.role)
    const user=role==='student'?await verifiedLearner(db,req.headers.cookie):await signedIn(db,req.headers.cookie)
    if(!user)throw new Problem(401,'Sign in first.')
    res.json({scope:hash('study:'+role+':'+user.id),problems:studyLibrary})
  })
  api.get('/learning/judge-status',limit(15,60000,'Try again later.'),async(_,res)=>{
    const cfg=await judgeConfig(db)
    const {n}=required(await db.one<{n:number}>("SELECT count(*) AS n FROM judge_library WHERE owner='library' AND published=1"))
    const ready=wasi.healthy&&cfg.enabled
    res.set('Cache-Control','no-store').json({ready,problems:n,seats:ready?battleSeats(cfg):0,compiler:ready?wasi.pin:null})
  })
  api.get('/learning/features' , limit(60, 60_000, 'Too many requests.'), async (_req, res) => res.json(await learningFlags(db)))
  api.get('/learning/me', limit(45, 60_000, 'Too many requests.'), async (req,res) => {
    await requireLearning(db,'analytics')
    const learner = await verifiedLearner(db,req.headers.cookie)
    const data=await learnerAnalytics(db,learner.id,body(learningDates,req.query))
    const local=await coachingAvailable(db,'analytics')
    const externalCoach=!local&&await coachingAvailable(db,'analytics',true)
    res.json({...data,coach:local||externalCoach,externalCoach})
  })
  api.post('/learning/me/coach',limit(12,60_000,'Too many AI requests.'),async(req,res)=>{
    await requireLearning(db,'analytics')
    const learner=await verifiedLearner(db,req.headers.cookie)
    const input=body(z.strictObject({language:coachingLocale,consent:z.literal(true),processing:z.literal('external-education-v1').optional(),range:learningDates}),req.body)
    const practice=(await learnerAnalytics(db,learner.id,input.range)).practice
    const measured=practice.topics.filter(row=>row.attempts>=3&&row.topic).slice(0,8)
      .map(({topic,difficulty,attempts,correct})=>({topic,difficulty,attempts,correct}))
    if(!measured.length)throw new Problem(422,'Recommendations appear after enough graded attempts.')
    const external=Boolean(input.processing)
    res.json(await learningCoaching(db,learner.id,'analytics',input.language,external?anonymousPractice(measured):measured,external))
  })
  api.get('/learning/groups/:id', limit(45, 60_000, 'Too many requests.'), async (req,res) => {
    await requireLearning(db,'analytics')
    const staff = await signedIn(db,req.headers.cookie)
    if (!staff) throw new Problem(401, 'Sign in as a lecturer.')
    res.json(await groupLearning(db,staff.id,body(identifiers,req.params.id),body(learningDates,req.query)))
  })
  for (const role of ['lecturer','student'] as const) {
    const path = role === 'lecturer' ? '/learning/quiz-ai' : '/learning/student/quiz-ai'
    const quizIdentity = async (cookie?:string) => role === 'student' ? verifiedLearner(db,cookie) : signedIn(db,cookie)
    api.get(path, limit(45,60_000,'Too many requests.'), async (req,res) => {
    await requireLearning(db,'quizAi')
    if (!await quizIdentity(req.headers.cookie)) throw new Problem(401,'Sign in as a lecturer.')
    const routing = await aiRouting(db)
    const standard = aiProvider('quiz',role==='lecturer',routing)
    const provider = aiProvider('quiz',role==='lecturer',routing,true)
    res.json({ provider, externalMaterial:aiProvider('quiz',false,routing,false,true)!=='disabled',catalogOnly:standard==='disabled'&&provider!=='disabled',
      privateMaterial:aiProvider('quiz',false,routing)!=='disabled' })
  })
  api.post(path, limit(16,60_000,'Too many AI requests.'), async (req,res) => {
    await requireLearning(db,'quizAi')
    const principal = await quizIdentity(req.headers.cookie)
    if (!principal) throw new Problem(401,'Sign in as a lecturer.')
    const input=body(quizGenerationInput,req.body)
    const controller=new AbortController()
    const onClose=()=>controller.abort()
    res.once('close',onClose)
    try {
      const output=await quizGeneration(db,principal.id,input,controller.signal,role)
      if(!controller.signal.aborted)res.json(output)
    } catch(error) {
      if(!controller.signal.aborted)throw error
    } finally { res.off('close',onClose) }
  })
  }
  api.use('/learning/ask', limit(60,60_000,'Too many Ask AI requests.'), askAiRouter(db,cookie=>signedIn(db,cookie)))
  api.use('/learning/interviews', limit(65,60_000,'Too many requests.'), interviewRouter(db))
  api.use('/learning/judge',judgeRouter(db,cookie=>signedIn(db,cookie),sprintCompetition))
  api.use('/learning/sprints',sprintRouter(db,cookie=>signedIn(db,cookie)))
  api.use('/learning/battles',codeBattleRouter(db,cookie=>signedIn(db,cookie),publicBattleJudge))
  api.use('/learning/code', limit(100,60_000,'Too many requests.'), studentCodeRouter(db))
  api.use('/student', studentRouter(db, practice, practiceNotify, games, notify))
  api.use('/account', accountRoutes(db))
  api.use('/admin',controlRouter(db,{games,notify,practiceNotify,connections:controlConnections}))
  api.use('/platform',(_req,res)=>res.status(410).json({error:'Use the ByteRival Control Center.'}))
  api.get('/announcements',limit(60,60_000,'Too many requests.'),async(req,res)=>{
    const {context}=body(z.object({context:z.enum(['student','lecturer','guest']).default('guest')}),req.query)
    const user=context==='student'?await studentSession(db,studentToken(req.headers.cookie)):
      context==='lecturer'?await signedIn(db,req.headers.cookie):undefined
    res.json(await publicAnnouncements(db,user?context:'guest',user?.id))
  })
  api.get('/health', async (_req, res) => {
    try { await db.one('SELECT 1 AS ok'); res.json({ ok: true }) }
    catch { res.status(503).json({ ok: false }) }
  })
  api.get('/auth', async (req, res) => {
    const user = (await signedIn(db, req.headers.cookie))
    res.json({ user: user ? lecturer(user) : null })
  })
  const loginAttempts = limit(20, 60_000, 'Too many attempts. Try again in a minute.')
  api.post('/login', loginAttempts, rateLimit({
    windowMs:60_000, limit:12, standardHeaders:'draft-8', legacyHeaders:false,
    keyGenerator:(req) => hash(String(req.body?.email ?? '').slice(0,200).toLowerCase()),
    message:{ error:'Too many attempts. Try again in a minute.' },
  }), async (req, res) => {
    const { email,password } = body(z.object({ email:accountEmail,password:currentPassword }),req.body)
    const user = await eligibleAccount(db,'lecturer',email,true)
    if (!await matchesPassword(password,user?.password) || !user) throw new Problem(401, 'Email or password is incorrect.')
    const profile = await db.transaction(async () => {
      const active = await eligibleAccount(db,'lecturer',user.id)
      if (active?.password !== user.password) throw new Problem(401, 'Email or password is incorrect.')
      const row = required(await db.one<LecturerRow>('SELECT * FROM lecturers WHERE id=?',user.id))
      await makeAuth(db,res,user.id,appCookie(req.headers.cookie,authCookie))
      return lecturer(row)
    })
    res.json({user:profile})
  })
  const guestAccess = express.Router()
  const guestPin = z.string().regex(/^\d{6}$/)
  const guestTraffic = limit(1200, 60_000, 'Too many guest requests. Try again shortly.')
  const sessionTraffic = limit(100, 60_000, 'Too many guest requests. Try again shortly.')
  guestAccess.get('/session', (_req, res) => res.json({ active: guests.authenticated(guestToken(_req.headers.cookie)) }))
  guestAccess.post('/session', sessionTraffic, async (req, res) => {
    if (!(await allowNewRooms(db)).guests) throw new Problem(403,'Guest access is disabled.')
    const session = guests.open(guestToken(req.headers.cookie))
    if (session.created) setCookie(res, guestCookie, session.raw, guestSessionMs)
    res.status(session.created ? 201 : 200).json({ active: true })
  })
  guestAccess.delete('/session', (req, res) => {
    const raw = guestToken(req.headers.cookie)
    const rooms = [...guests.roomEntries(raw)].map(([room]) => room)
    guests.end(raw)
    for (const room of rooms) notify(room)
    setCookie(res, guestCookie, '', 0)
    res.status(204).end()
  })
  guestAccess.use(guestTraffic, (req, _res, next) => {
    guests.throttle(guestToken(req.headers.cookie), req.method === 'POST' && /^\/solo\/[^/]+\/answer$/.test(req.path))
    next()
  })
  guestAccess.get('/library', async (req, res) => {
    if (!(await controlSettings(db)).guests) throw new Problem(403,'Guest access is disabled.')
    const filters = body(z.object({
      search: z.string().trim().max(100).optional(), topic: z.string().trim().max(120).optional(),
      difficulty: z.enum(guestDifficulties).optional(), page: z.coerce.number().int().min(1).max(100).default(1),
    }), req.query)
    res.json(await guests.catalog(guestToken(req.headers.cookie), filters))
  })
  guestAccess.get('/library/:quiz', async (req, res) => {
    res.json(await guests.quiz(guestToken(req.headers.cookie), body(identifiers, req.params.quiz)))
  })
  guestAccess.post('/solo', async (req, res) => {
    if (!(await allowNewRooms(db)).guests) throw new Problem(403,'Guest access is disabled.')
    const settings = body(z.strictObject({ quiz: identifiers, mode: z.enum(practiceModes), seconds: z.number().int().optional() }), req.body)
    res.status(201).json(await guests.start(guestToken(req.headers.cookie), settings))
  })
  guestAccess.get('/solo/:room', async (req, res) => {
    res.json(await guests.state(guestToken(req.headers.cookie), body(gameIdSchema, req.params.room)))
  })
  guestAccess.post('/solo/:room/answer', async (req, res) => {
    const answer = body(answerInput, req.body)
    res.json(await guests.answer(guestToken(req.headers.cookie), body(gameIdSchema, req.params.room), answer.question, answer.selected, answer))
  })
  guestAccess.post('/solo/:room/next', async (req, res) => {
    const { index } = body(z.strictObject({ index: z.number().int().min(0).max(59) }), req.body)
    res.json(await guests.next(guestToken(req.headers.cookie), body(gameIdSchema, req.params.room), index))
  })
  guestAccess.get('/solo/:room/review', async (req, res) => {
    res.json(await guests.review(guestToken(req.headers.cookie), body(gameIdSchema, req.params.room)))
  })
  async function joinGuest(raw: string | undefined, input: { pin: string; nickname: string; avatar?: number }) {
    const room = await guests.join(raw, (lookup) => games.join(input, lookup, undefined, true))
    notify(room)
    return { id: room }
  }
  guestAccess.post('/join', limit(100, 60_000, 'Too many room attempts. Try again in a minute.'), async (req, res) => {
    const input = body(z.strictObject({ pin: guestPin, nickname: textField(40),
      avatar: z.number().int().refine(characterIsSelectable).optional() }), req.body)
    res.json(await joinGuest(guestToken(req.headers.cookie), input))
  })
  api.use('/guest', guestAccess)
  api.get('/join/:pin', limit(180, 60_000, 'Too many room attempts. Try again in a minute.'), async (req, res) => {
    const pin = body(guestPin, req.params.pin)
    res.set('Cache-Control','no-store').json(await practice.admission(pin) ?? await games.admission(pin))
  })
  api.post('/join', limit(125, 60_000, 'Too many room attempts. Try again in a minute.'), async (req, res) => {
    const input = body(
      z.object({
        pin: z.string().regex(/^\d{6}$/),
        code: z.string().max(30).optional(),
        guest: textField(40).optional(),
        nickname: textField(40).optional(),
        useAccount: z.boolean().default(false),
        guestMode: z.boolean().default(false),
        avatar: z.number().int().refine(characterIsSelectable).optional(),
      }),
      req.body,
    )
    if (await practice.admission(input.pin)) {
      const account = !input.guestMode && await studentSession(db, studentToken(req.headers.cookie))
      if (!account) throw new Problem(401, 'Sign in to your student account.')
      const id = await practice.join(account,input.pin)
      practiceNotify(id)
      res.json({ id, kind:'practice' })
      return
    }
    if (input.code && !groupCode.test(input.code.replace(/[\s-]/g, '').toUpperCase()))
      throw new Problem(403, 'This access code is invalid for the room.')
    const account = input.useAccount && !input.guestMode ? await studentSession(db, studentToken(req.headers.cookie)) : undefined
    if (input.useAccount && !input.guestMode && !account &&
      (!input.nickname || (await games.admission(input.pin)).mode !== 'guest'))
      throw new Problem(401, 'Sign in to your student account.')
    const cookie = req.headers.cookie
    const currentGuest = guestToken(cookie)
    if (!account && !input.code && (input.guestMode || guests.authenticated(currentGuest))) {
      const admission = await games.admission(input.pin)
      if (admission.answerPolicy === 1) {
        if (admission.mode !== 'guest') throw new Problem(403, 'This room requires an authorized student account.')
        const nickname = body(textField(40), input.nickname ?? input.guest)
        const session = guests.open(currentGuest)
        guests.throttle(session.raw)
        const result = await joinGuest(session.raw, { pin: input.pin, nickname, avatar: input.avatar })
        if (session.created) setCookie(res, guestCookie, session.raw, guestSessionMs)
        res.json(result)
        return
      }
    }
    const { gameId, raw } = await games.join(input, (room) => playerToken(guests, cookie, room), account?.digest, input.guestMode)
    setCookie(res, playerCookie(gameId), raw, playerDuration)
    notify(gameId)
    res.json({ id: gameId })
  })
  api.get('/player/:room/leaderboard', async (req, res) => {
    const gameId = body(gameIdSchema, req.params.room)
    const game = required((await games.game(gameId)))
    const raw = playerToken(guests, req.headers.cookie, gameId)
    const player = raw ? (await games.player(gameId, raw)) : undefined
    if (
      !player?.student_id ||
      !(await db.one(
        `SELECT 1 FROM memberships m JOIN students s ON s.id=m.student_id
      JOIN groups g ON g.id=m.group_id JOIN courses c ON c.id=g.course_id
      WHERE m.group_id=? AND s.id=? AND m.archived=0 AND s.archived=0 AND g.archived=0 AND c.archived=0`,
        game.group_id,
        player.student_id,
      ))
    )
      throw new Problem(403, 'This group leaderboard is private.')
    const group = required(await db.one<{ timezone: string }>('SELECT timezone FROM groups WHERE id=?', game.group_id))
    const month = typeof req.query.month === 'string' ? req.query.month : null
    const selected = month === 'current' ? currentMonth(group.timezone) : month
    const [from, to] = selected && selected !== 'all' ? monthPeriod(selected, group.timezone) : [null,null] as const
    res.json({
      group: game.group_name, month: selected,
      rows: (await leaderboard(db, game.group_id, from, to, body(z.enum(leaderboardMetrics).default('points'), req.query.metric))).map(({ id, ...row }) => ({
        ...row,
        id: hash(game.group_id + id).slice(0, 20),
        you: id === player.student_id,
      })),
    })
  })

  api.get('/player/:room/results', async (req, res) => {
    const room = body(gameIdSchema, req.params.room)
    const raw = playerToken(guests, req.headers.cookie, room)
    if (!raw) throw new Problem(403, 'This player session is unavailable.')
    const temporary = await games.temporaryPlayerResult(room, raw)
    if (temporary) { res.json(temporary); return }
    const result = required(await db.one<{
      name: string; avatar: number; rank: number; score: number; correct: number; questions: number; rankingMode: import('../shared/ranking').RankingMode; snapshot?: string
    }>(`SELECT p.display_name AS name,p.avatar,coalesce(r.shared_rank,r.rank) AS rank,r.score,r.correct,r.questions,g.ranking_mode AS "rankingMode",a.snapshot
        FROM participants p JOIN results r ON r.game_id=p.game_id AND r.participant_id=p.id
        JOIN games g ON g.id=p.game_id
        LEFT JOIN session_achievements a ON a.game_id=r.game_id AND a.participant_id=r.participant_id
        WHERE p.game_id=? AND p.token_hash=? AND p.removed=0 AND g.completed IS NOT NULL AND ${activeGamePlayer}`, room, hash(raw),Date.now()),
      'Your final result is unavailable.')
    const { snapshot, ...safe } = result
    res.json({ ...safe, performance: snapshot ? JSON.parse(snapshot) as unknown : undefined })
  })

  api.get('/shared-leaderboard/:token', limit(150, 60_000, 'Too many requests. Wait a moment.'), async (req, res) => {
    res.set({ 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer' })
    const key = req.params.token
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(key)) throw new Problem(404, 'This leaderboard link is unavailable.')
    const board = await db.transaction(async () => {
      const share = required(await db.one<{ group_id: string; name: string; course: string; show_all: number; timezone: string; month: string | null }>(
        `SELECT s.group_id,s.show_all,s.month,g.name,g.timezone,c.title AS course
        FROM leaderboard_shares s JOIN groups g ON g.id=s.group_id JOIN courses c ON c.id=g.course_id
        WHERE s.token=? AND g.archived=0 AND c.archived=0`, key,
      ), 'This leaderboard link is unavailable.')
      const rows = await leaderboard(db, share.group_id, ...(share.month ? monthPeriod(share.month, share.timezone) : [null, null] as const))
      return {
        group: share.name, course: share.course, month: share.month, showAll: Boolean(share.show_all), checkedAt: Date.now(),
        rows: rows.slice(0, share.show_all ? rows.length : 5).map(({ name, avatar, rank, score, played }) => ({
          name, avatar, rank, score, played,
        })),
      }
    })
    res.json(board)
  })

  const staff = express.Router()
  api.use(staff)
  staff.use(async (req, res, next) => {
    const user = (await signedIn(db, req.headers.cookie))
    if (!user) throw new Problem(401, 'Sign in to continue.')
    res.locals.user = user
    next()
  })
  const owner = (res: Response) => (res.locals.user as LecturerRow).id
  const access = rateLimit({
    windowMs:60_000, limit:20, standardHeaders:'draft-8', legacyHeaders:false,
    keyGenerator:(_req,res) => owner(res),
    message:{ error:'Too many attempts. Try again in a minute.' },
  })
  studentStaffRoutes(staff, db, games, owner, access)
  staff.post('/logout', async (req, res) => {
    const raw = appCookie(req.headers.cookie, authCookie)
    if (raw) await db.run('DELETE FROM auth_sessions WHERE token=?', hash(raw))
    setCookie(res, authCookie, '', 0)
    res.json({ ok: true })
  })
  staff.put('/password', access, async (req, res) => {
    const data = body(z.strictObject({ current:currentPassword,...passwordFields }).refine(samePassword, 'Passwords do not match.'), req.body)
    await changeAccountPassword(db,'lecturer',owner(res),data.current,data.password)
    setCookie(res,authCookie,'',0)
    res.sendStatus(204)
  })
  staff.put('/preferences', async (req, res) => {
    const preferences = body(preferencesSchema, req.body)
    await db.run('UPDATE lecturers SET preferences=? WHERE id=?', JSON.stringify(preferences), owner(res))
    res.json(preferences)
  })
  staff.get('/dashboard', async (_req, res) => {
    res.json((await dashboard(db, owner(res))))
  })
  staff.post('/courses', async (req, res) => {
    const input = body(courseInput, req.body)
    await validAssets(db, owner(res), [input.cover])
    const course = id()
    await db.run(
      'INSERT INTO courses(id,owner,title,description,color,artwork,cover) VALUES (?,?,?,?,?,?,?)',
      course,
      owner(res),
      input.title,
      input.description,
      input.color,
      input.artwork,
      input.cover ?? null,
    )
    res.status(201).json({ id: course })
  })
  staff.put('/courses/:id', async (req, res) => {
    const course = (await getCourse(db, owner(res), req.params.id))
    const input = body(courseInput, req.body)
    await validAssets(db, owner(res), [input.cover])
    await db.run(
      'UPDATE courses SET title=?,description=?,color=?,artwork=?,cover=? WHERE id=?',
      input.title,
      input.description,
      input.color,
      input.artwork,
      input.cover ?? null,
      course.id,
    )
    res.json({ ok: true })
  })
  staff.patch('/courses/:id/archive', async (req, res) => {
    const course = (await getCourse(db, owner(res), req.params.id))
    await db.run(
      'UPDATE courses SET archived=? WHERE id=?',
      Number(body(archive, req.body).archived),
      course.id,
    )
    res.json({ ok: true })
  })
  staff.get('/courses', async (_req, res) => {
    res.json((await courses(db, owner(res))))
  })
  staff.get('/groups', async (_req, res) => {
    res.json((await groups(db, owner(res))))
  })
  staff.post('/groups', async (req, res) => {
    const input = body(groupInput, req.body)
    if ((await getCourse(db, owner(res), input.course_id)).archived)
      throw new Problem(409, 'Restore the course to add a group.')
    const group = id()
    await db.run(
      'INSERT INTO groups(id,course_id,name,description,color,icon,start_date,timezone) VALUES (?,?,?,?,?,?,?,?)',
      group,
      input.course_id,
      input.name,
      input.description,
      input.color,
      input.icon,
      input.start_date ?? null,
      input.timezone,
    )
    res.status(201).json({ id: group })
  })
  staff.get('/groups/:id', async (req, res) => {
    const owned = (await getGroup(db, owner(res), req.params.id))
    const group = required((await groups(db, owner(res))).find((g) => g.id === owned.id))
    const assigned = (await quizzes(db, owner(res)))
      .flatMap((q) => q.assignments)
      .filter((a) => a.group_id === group.id)
    res.json({
      group,
      students: (await roster(db, owner(res), group.id)),
      assignments: assigned,
      sessions: (await sessions(db, owner(res), group.id)),
      leaders: (await leaderboard(db, group.id)),
      difficulty: (await difficultQuestions(db, group.id)),
      discovery:(await db.one<{visibility:string}>('SELECT visibility FROM group_discovery WHERE group_id=?',group.id))?.visibility??'private',
    })
  })
  staff.put('/groups/:id', async (req, res) => {
    const group = (await getGroup(db, owner(res), req.params.id))
    const input = body(groupInput, req.body)
    if (group.course_id !== input.course_id)
      throw new Problem(422, 'A group stays in its original course.')
    await db.run(
      'UPDATE groups SET name=?,description=?,color=?,icon=?,start_date=?,timezone=? WHERE id=?',
      input.name,
      input.description,
      input.color,
      input.icon,
      input.start_date ?? null,
      input.timezone,
      group.id,
    )
    res.json({ ok: true })
  })
  staff.patch('/groups/:id/archive', async (req, res) => {
    const group = (await getGroup(db, owner(res), req.params.id))
    await db.run('UPDATE groups SET archived=? WHERE id=?', Number(body(archive, req.body).archived), group.id)
    res.json({ ok: true })
  })
  const shareLink = (req: express.Request, key: string) =>
    new URL('/leaderboard/share/' + key, sharedOrigin ?? process.env.PUBLIC_ORIGIN ?? `http://${req.headers.host}`).href
  const shareState = async (req: express.Request, group: string) => {
    const share = await db.one<{ token: string; show_all: number; month: string | null }>(
      'SELECT token,show_all,month FROM leaderboard_shares WHERE group_id=?', group,
    )
    return { url: share ? shareLink(req, share.token) : null, showAll: Boolean(share?.show_all), month: share?.month ?? null }
  }
  staff.get('/groups/:id/leaderboard-share', async (req, res) => {
    const group = await getGroup(db, owner(res), req.params.id)
    res.json(await shareState(req, group.id))
  })
  staff.put('/groups/:id/leaderboard-share', async (req, res) => {
    const input = body(z.object({ enabled: z.boolean(), showAll: z.boolean().default(false), rotate: z.boolean().default(false), month: z.string().max(7).nullable().optional() }), req.body)
    const status = await db.transaction(async () => {
      const group = await getGroup(db, owner(res), req.params.id)
      if (!input.enabled) await db.run('DELETE FROM leaderboard_shares WHERE group_id=?', group.id)
      else {
        if (group.archived || group.closed) throw new Problem(409, 'Restore the group before sharing.')
        if (input.month) monthPeriod(input.month, group.timezone)
        const existing = await db.one<{ token: string; month: string | null }>('SELECT token,month FROM leaderboard_shares WHERE group_id=?', group.id)
        const month = input.month === undefined ? existing?.month ?? null : input.month
        if (existing && !input.rotate) {
          await db.run('UPDATE leaderboard_shares SET show_all=?,month=? WHERE group_id=?', Number(input.showAll), month, group.id)
        } else {
          await db.run(
            `INSERT INTO leaderboard_shares (group_id,token,show_all,created,month) VALUES (?,?,?,?,?)
              ON CONFLICT(group_id) DO UPDATE SET token=excluded.token,show_all=excluded.show_all,created=excluded.created,month=excluded.month`,
            group.id, token(), Number(input.showAll), Date.now(), month,
          )
        }
      }
      return shareState(req, group.id)
    })
    res.json(status)
  })
  staff.get('/groups/:id/leaderboard', async (req, res) => {
    const group = (await getGroup(db, owner(res), req.params.id))
    res.json(await leaderboard(db, group.id, ...groupBoardQuery(req.query, group.timezone)))
  })
  staff.get('/groups/:id/leaderboard.csv', async (req, res) => {
    const group = (await getGroup(db, owner(res), req.params.id))
    const filter = groupBoardQuery(req.query, group.timezone)
    const accuracy = filter[2] === 'accuracy'
    exportCsv(res, accuracy ? 'group-accuracy.csv' : 'group-leaderboard.csv', [
      ['Rank', 'Student', 'Points', 'Correct', 'Questions', 'Ranked assignments', ...(accuracy ? ['Accuracy (%)'] : [])],
      ...(await leaderboard(db, group.id, ...filter)).map((r) => [
        r.rank,
        r.name,
        r.score,
        r.correct,
        r.questions,
        r.played,
        ...(accuracy ? [(accuracyRatio(r.correct, r.questions) * 100).toFixed(2)] : []),
      ]),
    ])
  })
  staff.get('/groups/:id/roster.csv', async (req, res) => {
    const group = (await getGroup(db, owner(res), req.params.id))
    exportCsv(res, 'group-roster.csv', [
      ['Student ID', 'First name', 'Last name', 'Display name', 'Enrolled', 'Status'],
      ...(await roster(db, owner(res), group.id)).map((s) => [
        s.id,
        s.first_name,
        s.last_name,
        s.display_name,
        new Date(s.enrolled ?? s.created).toISOString(),
        s.archived || s.membership_archived ? 'Archived' : 'Active',
      ]),
    ])
  })
  staff.get('/students', async (_req, res) => {
    res.json((await roster(db, owner(res))))
  })
  staff.post('/students', async (req, res) => {
    const info = body(studentInput, req.body)
    res.status(201).json((await db.transaction(async () => (await createStudent(db, owner(res), info)))))
  })
  const rosterImport = z.object({ group_id: identifiers, students: z.array(z.unknown()).min(1).max(500), report: z.boolean().optional() })
  staff.post('/students/import/preview', async (req, res) => {
    const input = body(rosterImport, req.body)
    await getGroup(db, owner(res), input.group_id)
    const plan = await planImport(db, owner(res), input.students)
    res.json({ counts: plan.counts, rows: plan.rows.map(({ row, status }) => ({ row, status })) })
  })
  staff.post('/students/import', async (req, res) => {
    const input = body(rosterImport, req.body)
    const result = await db.transaction(async () => {
      const staffId = owner(res)
      const group = await getGroup(db, staffId, input.group_id)
      if (group.archived || group.closed) throw new Problem(409, 'Choose an active group.')
      const plan = await planImport(db, staffId, input.students)
      const added = []
      for (const row of plan.rows) {
        if (row.status !== 'new') continue
        const student = await createStudent(db, staffId, { ...row.student, group_id: group.id })
        if (row.external) await db.run('INSERT INTO student_import_identities VALUES (?,?,?)', staffId, row.external, student.id)
        added.push(student)
      }
      return { added, counts: plan.counts, rows: plan.rows.map(({ row, status }) => ({ row, status })) }
    })
    res.status(201).json(input.report ? result : result.added)
  })
  staff.get('/students/:id', async (req, res) => {
    res.json((await studentProfile(db, owner(res), req.params.id)))
  })
  staff.get('/students/:id/results.csv', async (req, res) => {
    const profile = (await studentProfile(db, owner(res), req.params.id))
    exportCsv(res, 'student-results.csv', [
      ['Quiz', 'Group', 'Completed', 'Rank', 'Score', 'Correct', 'Questions'],
      ...profile.history.map((x) => [
        x.title,
        x.group,
        new Date(x.completed).toISOString(),
        x.rank,
        x.score,
        x.correct,
        x.questions,
      ]),
    ])
  })
  staff.put('/students/:id', async (req, res) => {
    const student = (await getStudent(db, owner(res), req.params.id))
    const input = body(studentInput, req.body)
    await db.run(
      'UPDATE students SET first_name=?,last_name=?,display_name=? WHERE id=?',
      input.first_name,
      input.last_name,
      input.display_name || `${input.first_name} ${input.last_name}`,
      student.id,
    )
    res.json({ ok: true })
  })
  staff.patch('/students/:id/archive', async (req, res) => {
    const student = (await getStudent(db, owner(res), req.params.id))
    await db.run(
      'UPDATE students SET archived=? WHERE id=?',
      Number(body(archive, req.body).archived),
      student.id,
    )
    res.json({ ok: true })
  })
  staff.post('/students/:id/code', async (req, res) => {
    const student = (await getStudent(db, owner(res), req.params.id))
    const code = newStudentCode()
    await db.run('UPDATE students SET code_hash=? WHERE id=?', hash(code), student.id)
    res.json({ code: brandedCode(code) })
  })
  staff.post('/students/:id/avatar', async (req, res) => {
    const student = (await getStudent(db, owner(res), req.params.id))
    const group = (await db.one<{ group_id: string }>(
      'SELECT group_id FROM memberships WHERE student_id=? AND archived=0 ORDER BY enrolled LIMIT 1',
      student.id,
    ))
    await db.run(
      'UPDATE students SET avatar=? WHERE id=?',
      (await avatar(db, group?.group_id, student.avatar)),
      student.id,
    )
    res.json({ ok: true })
  })
  staff.put('/groups/:group/members/:student', async (req, res) => {
    const group = (await getGroup(db, owner(res), req.params.group))
    const student = (await getStudent(db, owner(res), req.params.student))
    const { archived } = body(archive, req.body)
    if (!archived && (group.archived || group.closed || student.archived))
      throw new Problem(409, 'Restore these records before enrolling the student.')
    await db.run(
      `INSERT INTO memberships VALUES (?,?,?,?) ON CONFLICT(group_id,student_id) DO UPDATE SET archived=excluded.archived`,
      group.id,
      student.id,
      Date.now(),
      Number(archived),
    )
    res.json({ ok: true })
  })
  staff.get('/question-bank', async (req, res) => {
    res.json(await bankList(db, owner(res), body(bankFilter, req.query)))
  })
  staff.post('/question-bank/apply', async (req, res) => {
    const input = body(z.object({ ids: z.array(identifiers).min(1).max(100),
      quiz: identifiers.optional(), course: identifiers.optional(), title: textField().optional(),
    }).refine((input) => new Set(input.ids).size === input.ids.length && Boolean(input.quiz || (input.course && input.title))), req.body)
    res.status(201).json(await applyBank(db, owner(res), input.ids, input))
  })
  staff.post('/question-bank', async (req, res) => {
    const input = body(z.array(bankInput).min(1).max(100), req.body)
    const staffId = owner(res)
    const rows = await db.transaction(async () => {
      for (const row of input) {
        if (row.course_id) await getCourse(db, staffId, row.course_id)
        await validAssets(db, staffId, questionAssets(row.question))
        const issue = quizIssue({ questions: [row.question] })
        if (issue) throw new Problem(422, issue)
      }
      const saved = []
      for (const row of input) saved.push(await writeBank(db, staffId, row))
      return saved
    })
    res.status(201).json(rows)
  })
  staff.put('/question-bank/:id', async (req, res) => {
    const input = body(bankInput, req.body)
    const staffId = owner(res)
    if (input.course_id) await getCourse(db, staffId, input.course_id)
    await validAssets(db, staffId, questionAssets(input.question))
    const issue = quizIssue({ questions: [input.question] })
    if (issue) throw new Problem(422, issue)
    res.json(await writeBank(db, staffId, input, req.params.id))
  })
  staff.patch('/question-bank/:id/archive', async (req, res) => {
    await bankEntry(db, owner(res), req.params.id)
    const input = body(z.object({ archived: z.boolean() }), req.body)
    await db.run('UPDATE question_bank SET archived=?,updated=? WHERE owner=? AND id=?',
      Number(input.archived), Date.now(), owner(res), req.params.id)
    res.json(await bankEntry(db, owner(res), req.params.id))
  })
  staff.get('/question-analytics', async (req, res) => {
    res.json(await questionAnalytics(db, owner(res), body(analyticsFilter, req.query)))
  })

  staff.get('/coding-assignments', async (_req,res)=>{
    await requireLearning(db,'code')
    const pool=await db.all("SELECT id,title FROM coding_problems WHERE status='published' ORDER BY title,id LIMIT 100")
    const assignments=await db.all(`SELECT a.id,a.deadline,g.name AS group_name,p.title,
      (SELECT count(*) FROM memberships m WHERE m.group_id=g.id AND m.archived=0) AS enrolled,
      (SELECT count(*) FROM memberships m WHERE m.group_id=g.id AND m.archived=0 AND EXISTS(
        SELECT 1 FROM coding_submissions s WHERE s.assignment_id=a.id AND s.mode='submit' AND s.status='Accepted'
        AND (s.learner_id=m.student_id OR EXISTS(
          SELECT 1 FROM student_account_links l WHERE l.student_id=m.student_id AND l.account_id=s.learner_id)))) AS completed
      FROM coding_assignments a JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id
      JOIN coding_problems p ON p.id=a.problem_id WHERE c.owner=? ORDER BY a.deadline DESC,a.id LIMIT 45`,owner(res))
    res.json({pool,assignments})
  })
  const assignmentSubmission = `FROM coding_submissions s JOIN coding_assignments a ON a.id=s.assignment_id
    JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id
    JOIN students learner ON learner.id=s.learner_id
    WHERE a.id=? AND c.owner=? AND s.mode='submit' AND EXISTS(
      SELECT 1 FROM memberships m WHERE m.group_id=g.id AND m.archived=0 AND (m.student_id=s.learner_id OR EXISTS(
        SELECT 1 FROM student_account_links l WHERE l.student_id=m.student_id AND l.account_id=s.learner_id)))`
  staff.get('/coding-assignments/:id/submissions',async(req,res)=>{
    await requireLearning(db,'code')
    const key=body(identifiers,req.params.id)
    const page=body(z.coerce.number().int().min(1).max(200).default(1),req.query.page)
    required(await db.one(`SELECT a.id FROM coding_assignments a JOIN groups g ON g.id=a.group_id
      JOIN courses c ON c.id=g.course_id WHERE a.id=? AND c.owner=?`,key,owner(res)))
    const rows=await db.all(`SELECT s.id,learner.display_name,s.language,s.status,s.created `+assignmentSubmission+
      ' ORDER BY s.created DESC,s.id LIMIT 26 OFFSET ?',key,owner(res),(page-1)*25)
    res.json({rows:rows.slice(0,25),more:rows.length>25})
  })
  staff.get('/coding-assignments/:id/submissions/:submission',async(req,res)=>{
    await requireLearning(db,'code')
    res.json(required(await db.one('SELECT s.source,s.language '+assignmentSubmission+' AND s.id=?',
      body(identifiers,req.params.id),owner(res),body(identifiers,req.params.submission))))
  })
  staff.post('/coding-assignments',access,async(req,res)=>{
    await requireLearning(db,'code')
    const value=body(z.strictObject({group:identifiers,problem:identifiers,deadline:z.number().int().max(4_102_444_800_000)}),req.body)
    const group=await getGroup(db,owner(res),value.group)
    const now=Date.now()
    if(group.archived||group.closed||value.deadline<=now)throw new Problem(400,'Choose an active group and a future deadline.')
    await db.transaction(async()=>{
      required(await db.one("SELECT id FROM coding_problems WHERE id=? AND status='published'",value.problem))
      await db.run('INSERT INTO coding_assignments VALUES (?,?,?,?,?)',id(),value.group,value.problem,value.deadline,now)
    })
    res.sendStatus(201)
  })
  staff.get('/quizzes', async (_req, res) => {
    res.json((await quizzes(db, owner(res))))
  })
  staff.post('/quizzes', async (req, res) => {
    const input = body(quizSchema.extend({ group_id: identifiers.optional() }), req.body)
    if ((await getCourse(db, owner(res), input.course_id)).archived)
      throw new Problem(409, 'Choose an active course.')
    await validAssets(db, owner(res), [
      input.cover,
      ...input.questions.flatMap(questionAssets),
    ])
    const group = input.group_id ? (await getGroup(db, owner(res), input.group_id)) : undefined
    if (group && (group.archived || group.closed))
      throw new Problem(409, 'Choose an active group for the new quiz.')
    const quiz = (await db.transaction(async () => {
      const quiz = id()
      const now = Date.now()
      await db.run(
        `INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated,ranking_mode) VALUES (?,?,?,?,?,?,?,'draft',?,?)`,
        quiz,
        owner(res),
        input.course_id,
        input.title,
        input.description,
        input.cover ?? null,
        JSON.stringify(input.questions),
        now,
        input.rankingMode ?? defaultRankingMode,
      )
      if (group)
        await db.run('INSERT INTO assignments VALUES (?,?,?,?,?)', id(), group.id, quiz, 'Default', now)
      return quiz
    }))
    res.status(201).json({ id: quiz, status: 'draft' })
  })
  staff.get('/quizzes/:id', async (req, res) => {
    res.json((await getQuiz(db, owner(res), req.params.id)))
  })
  staff.put('/quizzes/:id', async (req, res) => {
    const input = body(quizSchema, req.body)
    const staffId = owner(res)
    const quizId = body(identifiers, req.params.id)
    const result = await db.transaction(async () => {
      const previous = await publicationDraft(db, staffId, quizId)
      if (previous.status === 'archived' || (await getCourse(db, staffId, input.course_id)).archived)
        throw new Problem(409, 'Restore this quiz and choose an active course.')
      await validateUploadOwnership(db, staffId, input)
      const now = Date.now()
      // Freeze the old live content before saving edits to a legacy published quiz.
      if (previous.status === 'published' && previous.official === null) await writePublication(db, previous, true, now)
      await persistDraft(db, draftSnapshot(previous, input), previous.status, now)
      const quiz = await getQuiz(db, staffId, quizId)
      return { id: quizId, status: quiz.status, publication: quiz.publication }
    })
    res.json(result)
  })
  staff.patch('/quizzes/:id/publish', access, async (req, res) => {
    const request = body(publicationRequest, req.body)
    const staffId = owner(res)
    const quizId = body(identifiers, req.params.id)
    const result = await db.transaction(async () => {
      const previous = await publicationDraft(db, staffId, quizId)
      if (previous.status === 'archived') throw new Problem(409, 'Restore the quiz first.')
      const now = Date.now()
      if (!request.published) {
        await db.run("UPDATE quizzes SET status='draft',updated=? WHERE id=?", now, quizId)
      } else {
        const input = request.quiz ?? body(quizSchema, { ...previous, questions: JSON.parse(previous.questions) })
        const issue = quizIssue(input)
        if (issue) throw new Problem(422, issue)
        if ((await getCourse(db, staffId, input.course_id)).archived)
          throw new Problem(409, 'Choose an active course before publishing.')
        await validateUploadOwnership(db, staffId, input)
        const access = request.access
        const groups = access?.groups.filter((group) => group.solo || group.private)
        if (groups?.length) {
          const available = new Set((await db.all<{ id: string }>('SELECT id FROM groups WHERE course_id=? AND archived=0', input.course_id)).map((group) => group.id))
          if (groups.some((group) => !available.has(group.group))) throw new Problem(422, 'Choose active groups from this quiz’s course.')
        }
        const snapshot = request.quiz ? draftSnapshot(previous, input) : previous
        const version = await writePublication(db, snapshot, access?.official ?? (previous.official !== 0), now)
        await persistDraft(db, snapshot, 'published', now)
        if (access && groups) {
          await db.run('DELETE FROM practice_permissions WHERE quiz_id=?', quizId)
          for (const group of groups) await db.run('INSERT INTO practice_permissions VALUES (?,?,?,?,?)',
            quizId, group.group, version, Number(group.solo), Number(group.private))
          await setPublicPracticePermission(db, staffId, quizId, access.registeredSolo)
          await setGuestPermission(db, staffId, quizId, access.guest)
          if (access.studentLive) await setStudentLivePermission(db, staffId, quizId, access.studentLive.enabled, access.studentLive.guests)
        }
      }
      const quiz = await getQuiz(db, staffId, quizId)
      return { status: quiz.status, publication: quiz.publication }
    })
    res.json(result)
  })
  staff.patch('/quizzes/:id/archive', async (req, res) => {
    const quiz = (await getQuiz(db, owner(res), req.params.id))
    await db.run(
      'UPDATE quizzes SET status=?,updated=? WHERE id=?',
      body(archive, req.body).archived ? 'archived' : 'draft',
      Date.now(),
      quiz.id,
    )
    res.json({ ok: true })
  })
  staff.post('/quizzes/:id/duplicate', async (req, res) => {
    const quiz = (await getQuiz(db, owner(res), req.params.id))
    const copy = id()
    await db.run(
      `INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated,ranking_mode) VALUES (?,?,?,?,?,?,?,'draft',?,?)`,
      copy,
      owner(res),
      quiz.course_id,
      `${quiz.title.slice(0, 112)} (copy)`,
      quiz.description,
      quiz.cover ?? null,
      JSON.stringify(quiz.questions),
      Date.now(),
      quiz.rankingMode,
    )
    res.status(201).json({ id: copy })
  })
  staff.post('/quizzes/:id/assign', async (req, res) => {
    const quiz = (await getQuiz(db, owner(res), req.params.id))
    const input = body(
      z.object({ group_id: identifiers, name: textField().default('Default') }),
      req.body,
    )
    const group = (await getGroup(db, owner(res), input.group_id))
    if (group.archived || group.closed || quiz.status === 'archived')
      throw new Problem(409, 'Choose an active quiz and group.')
    const assignment = id()
    await db.run(
      'INSERT INTO assignments VALUES (?,?,?,?,?) ON CONFLICT(group_id,quiz_id,name) DO NOTHING',
      assignment,
      group.id,
      quiz.id,
      input.name,
      Date.now(),
    )
    res
      .status(201)
      .json(
        required(
          (await db.one<{ id: string }>(
            'SELECT id FROM assignments WHERE group_id=? AND quiz_id=? AND name=?',
            group.id,
            quiz.id,
            input.name,
          )),
        ),
      )
  })
  staff.post('/games', async (req, res) => {
    const input = body(
      z.object({
        assignment_id: identifiers,
        ranked: z.boolean().default(true),
        guests: z.boolean().default(false),
        arenaTheme: z.enum(arenaThemeIds).optional(),
        monitoring: z.enum(monitoringModes).default('monitoring'), fullscreenMonitoring: z.boolean().optional(),
        rankingMode: z.enum(rankingModes).optional(),
        gameMode: z.enum(practiceModes).optional(), lightningSeconds: z.number().int().optional(), accountOnly: z.boolean().optional(),
      }),
      req.body,
    )
    const teacher = lecturer(res.locals.user as LecturerRow)
    const result = await db.transaction(async () => {
      const room = await games.create(teacher.id, input.assignment_id, input.ranked, input.guests,
        input.arenaTheme ?? teacher.preferences.arenaTheme, input.monitoring, input.fullscreenMonitoring ?? input.monitoring === 'strict',
        { mode: input.gameMode, lightningSeconds: input.lightningSeconds, accountOnly: input.accountOnly, rankingMode: input.rankingMode })
      if (input.arenaTheme && input.arenaTheme !== teacher.preferences.arenaTheme) {
        await db.run('UPDATE lecturers SET preferences=? WHERE id=?',
          JSON.stringify({ ...teacher.preferences, arenaTheme: input.arenaTheme }), teacher.id)
      }
      return room
    })
    res.status(201).json(result)
  })
  staff.get('/integrity/:room', async (req, res) => {
    const room = body(gameIdSchema, req.params.room)
    res.json(await integrityReport(db, room, owner(res), online(room), pulses(room)))
  })
  staff.put('/integrity/:room/:player/review', async (req, res) => {
    const room = body(gameIdSchema, req.params.room)
    const player = body(gameIdSchema, req.params.player)
    const input = body(z.object({ label: z.enum(reviewLabels), note: z.string().trim().max(500).default('') }), req.body)
    await reviewIntegrity(db, room, owner(res), player, input.label, input.note)
    res.json({ ok: true })
  })
  staff.post('/games/:room/action', async (req, res) => {
    const game = body(gameIdSchema, req.params.room)
    const input = body(
      z.object({ action: z.enum(hostActions), participant: identifiers.optional() }),
      req.body,
    )
    await games.action(game, owner(res), input.action, input.participant)
    notify(game)
    res.json({ ok: true })
  })
  staff.get('/reports', async (_req, res) => {
    res.json((await sessions(db, owner(res))))
  })
  staff.get('/reports/:id.csv', async (req, res) => {
    if (!(await sessions(db, owner(res), undefined, req.params.id))[0]?.completed)
      throw new Problem(404, 'A completed report could not be found.')
    const result = (await report(db, owner(res), req.params.id))
    exportCsv(res, 'session-report.csv', [
      ['Quiz', 'Course', 'Group', 'Completed', 'Ranking mode'],
      [
        result.session.title,
        result.session.course,
        result.session.group_name,
        new Date(result.session.completed!).toISOString(),
        result.session.rankingMode === 'accuracy' ? 'Accuracy First' : 'Speed Based',
      ],
      [],
      ['Rank', 'Student', 'Points', 'Correct', 'Answered', 'Correct response time (ms)', 'Eligible questions', 'Accuracy (%)'],
      ...result.rankings.map((r) => [r.rank, r.name, r.score, r.correct, r.answered, r.correctTime, r.questions,
        r.questions ? (accuracyRatio(r.correct, r.questions) * 100).toFixed(2) : '']),
      ...(result.retainedAnswers ? [[],
        ['Student', 'Question', 'Selected', 'Correct', 'Points', 'Response time (ms)'],
        ...result.answers.map((a) => [
          a.name,
          a.question,
          a.selected.join(' / '),
          a.skipped ? 'Skipped' : a.correct ? 'Yes' : 'No',
          a.points,
          a.elapsed,
        ]),
      ] : []),
    ])
  })
  staff.get('/reports/:id', async (req, res) => {
    if (!(await sessions(db, owner(res), undefined, req.params.id))[0]?.completed)
      throw new Problem(404, 'A completed report could not be found.')
    res.json((await report(db, owner(res), req.params.id)))
  })
  staff.put('/reports/:id/participants/:participant/student', async (req, res) => {
    const { studentId } = body(z.object({ studentId: identifiers.nullable() }), req.body)
    const lecturerId = owner(res)
    await db.transaction(async () => {
      const session = (await sessions(db, lecturerId, undefined, req.params.id))[0]
      if (!session?.completed) throw new Problem(404, 'A completed report could not be found.')
      const participant = required(
        (await db.one<{
          id: string
          display_name: string
          student_id: string | null
          linked_student_id: string | null
          linked_name: string | null
          guest_workspace: number
        }>(
          `SELECT p.id,p.display_name,p.student_id,p.linked_student_id,p.guest_workspace,s.display_name AS linked_name
          FROM participants p JOIN results r ON r.game_id=p.game_id AND r.participant_id=p.id
          JOIN games x ON x.id=p.game_id AND x.retain_answers=1
          LEFT JOIN students s ON s.id=p.linked_student_id
          WHERE p.game_id=? AND p.id=? AND p.removed=0`,
          session.id,
          req.params.participant,
        )),
        'Participant not found in this report.',
      )
      if (participant.guest_workspace) throw new Problem(403, 'Guest practice results cannot be linked to a student.')
      if (participant.student_id) throw new Problem(409, 'This result belongs to a verified student.')
      if (participant.linked_student_id === studentId) return

      let studentName = participant.linked_name
      if (studentId !== null) {
        studentName = required(
          (await db.one<{ display_name: string }>(
            `SELECT s.display_name FROM memberships m JOIN students s ON s.id=m.student_id
            WHERE m.group_id=? AND s.id=? AND s.owner=? AND m.archived=0 AND s.archived=0`,
            session.group_id,
            studentId,
            lecturerId,
          )),
          'Choose an active student from this group.',
        ).display_name
        if (
          (await db.one(
            'SELECT id FROM participants WHERE game_id=? AND coalesce(student_id,linked_student_id)=?',
            session.id,
            studentId,
          ))
        )
          throw new Problem(409, 'This student already has a result for this game.')
      }
      await db.run('UPDATE participants SET linked_student_id=? WHERE id=?', studentId, participant.id)
      const names = [participant.display_name, participant.linked_name, studentId ? studentName : null]
      await audit(
        db,
        lecturerId,
        studentId === null ? 'unlink_student_result' : 'link_student_result',
        session.id,
        [...new Set(names.filter(Boolean))].join(' → '),
      )
    })
    res.json({ ok: true })
  })
  staff.patch('/reports/:id/eligibility', async (req, res) => {
    const input = body(z.object({ invalidated: z.boolean(), reason: textField(500) }), req.body)
    const session = (await sessions(db, owner(res), undefined, req.params.id))[0]
    if (!session?.completed) throw new Problem(404, 'A completed report could not be found.')
    await db.transaction(async () => {
      await db.run('UPDATE games SET invalidated=? WHERE id=?', Number(input.invalidated), session.id)
      await audit(
        db,
        owner(res),
        input.invalidated ? 'exclude_session' : 'restore_session',
        session.id,
        input.reason,
      )
    })
    res.json({ ok: true })
  })
  const mediaLimit = limit(24, 60_000, 'Too many media requests. Wait a moment.')
  staff.post('/upload', mediaLimit, express.raw({ type: mediaTypes, limit: maxMediaBytes }), async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new Problem(422, 'Choose a PNG, JPEG, WebP, or GIF image.')
    res.status(201).json(await storeMedia(db, owner(res), req.body))
  })
  staff.post('/upload-url', mediaLimit, async (req, res) => {
    const input = body(z.object({ url: z.string().url().max(2000) }), req.body)
    res.status(201).json(await storeMedia(db, owner(res), await importMedia(input.url)))
  })
  staff.get('/audit', async (_req, res) => {
    res.json(
      (await db.all(
        'SELECT action,entity,detail,created FROM audit_logs WHERE owner=? ORDER BY created DESC LIMIT 100',
        owner(res),
      )),
    )
  })
  staff.use((_req, _res, next) => {
    next(new Problem(404, 'This request could not be found.'))
  })
  return api
}

export async function media(db: DB, games: GameEngine, req: Request, res: Response, practice = new Practice(db), guests?: GuestPractice) {
  const fileId = body(gameIdSchema, req.params.id)
  const media = required(
    (await db.one<{ owner: string; mime: string }>(
      'SELECT owner,mime FROM uploads WHERE id=?',
      fileId,
    )),
  )
  const user = (await signedIn(db, req.headers.cookie))
  if (user?.id !== media.owner) {
    const cookies = parseCookie(req.headers.cookie ?? '')
    const reference = `/media/${fileId}`
    let allowed = false
    const roomCookies = Object.entries(cookies).filter(([key, raw]) => key.startsWith('qa_p_') && raw)
      .map(([key, raw]) => [key.slice(5), raw] as const)
    const guestRooms = guests?.roomEntries(guestToken(req.headers.cookie)) ?? []
    for (const [gameId, raw] of [...roomCookies, ...guestRooms]) {
      if (!raw) continue
      if (!gameIdSchema.safeParse(gameId).success || !(await games.player(gameId, raw))) continue
      const game = (await games.game(gameId))
      if (!game || game.quiz_owner !== media.owner || game.phase === 'CANCELLED') continue
      const questions = quizSchema.shape.questions.parse(JSON.parse(game.questions))
      allowed = questions
        .slice(0, game.phase === 'QUESTION_INTRO' ? game.question_index : game.question_index + 1)
        .some((q) => questionAssets(q).includes(reference))
      if (allowed) break
    }
    if (!allowed && typeof req.query.studentLive === 'string' && gameIdSchema.safeParse(req.query.studentLive).success) {
      const user = await studentSession(db, studentToken(req.headers.cookie))
      const game = user && await games.game(req.query.studentLive)
      if (game?.student_host === user?.id && game?.quiz_owner === media.owner && game.live_enabled && game.phase !== 'CANCELLED') {
        const questions = JSON.parse(game.questions) as Question[]
        const reached = ['LOBBY','QUESTION_INTRO'].includes(game.phase) ? game.question_index : game.question_index + 1
        allowed = questions.slice(0, reached).some(question => questionAssets(question).includes(reference))
      }
    }
    if (!allowed && typeof req.query.practice === 'string' && gameIdSchema.safeParse(req.query.practice).success) {
      const student = await studentSession(db, studentToken(req.headers.cookie))
      allowed = Boolean(student && await practice.permitsMedia(student, reference, media.owner, req.query.practice))
    }
    if (!allowed && guests && typeof req.query.guest === 'string' && gameIdSchema.safeParse(req.query.guest).success) {
      allowed = await guests.permitsMedia(guestToken(req.headers.cookie), reference, media.owner, req.query.guest)
    }
    if (!allowed) throw new Problem(404, 'Image unavailable.')
  }
  const file = required(await db.one<{ data: Uint8Array }>('SELECT data FROM uploads WHERE id=?', fileId))
  res.set('Cache-Control', 'private, no-cache').type(media.mime).send(Buffer.from(file.data))
}
