import { appendFile } from 'node:fs/promises'
import { hash, Problem } from './db'
import { accountEmail } from './credentials'
import { GmailDeliveryError, gmailSender, type GmailConfig } from './gmail-email'

type EmailKind = 'student-activation' | 'student-invitation' | 'lecturer-verification' | 'lecturer-approved' | 'student-reset' | 'lecturer-reset' | 'password-changed'
const unavailable = 'Account email is temporarily unavailable.'
const subject: Record<EmailKind, [string,string]> = {
  'student-activation': ['Verify your student email', 'Հաստատեք ուսանողական էլ․ հասցեն'],
  'student-invitation': ['Your student account invitation', 'Ուսանողական հաշվի հրավեր'],
  'lecturer-verification': ['Verify your lecturer email', 'Հաստատեք դասախոսի էլ․ հասցեն'],
  'lecturer-approved': ['Your lecturer account was approved', 'Դասախոսի հաշիվը հաստատվել է'],
  'student-reset': ['Reset your student password', 'Վերականգնեք ուսանողի գաղտնաբառը'],
  'lecturer-reset': ['Reset your lecturer password', 'Վերականգնեք դասախոսի գաղտնաբառը'],
  'password-changed': ['Your password changed', 'Ձեր գաղտնաբառը փոխվել է'],
}
function outbox() {
  return (process.env.NODE_ENV === 'test' ||
    (process.env.NODE_ENV === 'development' && process.env.DATABASE_BACKEND === 'sqlite' && process.env.BYTERIVAL_AUTH_LOCAL_FIXTURE === '1'))
    ? process.env.QA_EMAIL_OUTBOX : undefined
}
type Provider = { provider: 'gmail_api'; config: GmailConfig } | { provider: 'brevo' | 'resend'; key: string; from: string; reply?: string }

function providerConfig(): Provider | undefined {
  const provider = process.env.EMAIL_PROVIDER ?? 'brevo'
  const reply = process.env.EMAIL_REPLY_TO
  if (reply && !accountEmail.safeParse(reply).success) return
  if (provider === 'gmail_api') {
    const from = process.env.GMAIL_USER?.trim().toLowerCase()
    const sendAs = process.env.EMAIL_FROM?.trim().toLowerCase() || from
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim()
    const refreshToken = process.env.GOOGLE_REFRESH_TOKEN?.trim()
    if (!from || !/^[a-z0-9.]+@gmail\.com$/.test(from) || sendAs !== from || !clientId || !clientSecret || !refreshToken) return
    return { provider, config: { from, reply, clientId, clientSecret, refreshToken } }
  }
  if (provider !== 'brevo' && provider !== 'resend') return
  const key = provider === 'brevo' ? process.env.BREVO_API_KEY : process.env.RESEND_API_KEY
  const from = process.env.EMAIL_FROM || process.env.VERIFICATION_EMAIL_FROM
  if (key && from && accountEmail.safeParse(from).success) return { provider, key, from, reply }
}

let gmail: { key: string; send: ReturnType<typeof gmailSender> } | undefined

function configuredGmail(config: GmailConfig) {
  const key = hash(JSON.stringify(config))
  if (gmail?.key !== key) gmail = { key, send: gmailSender(config) }
  return gmail.send
}

export async function checkGmailStartup() {
  if (process.env.EMAIL_PROVIDER !== 'gmail_api') return
  const provider = providerConfig()
  try {
    if (provider?.provider !== 'gmail_api') throw new GmailDeliveryError('rejected')
    await configuredGmail(provider.config).authorize()
    console.info(JSON.stringify({ event: 'gmail_oauth_ready' }))
  } catch (error) {
    console.warn(JSON.stringify({ event: 'gmail_oauth_unavailable',
      reason: error instanceof GmailDeliveryError ? error.reason : 'rejected' }))
  }
}

export class EmailDeliveryProblem extends Problem {
  constructor(readonly uncertain: boolean) {
    super(503, uncertain ? 'Email delivery could not be confirmed. Check your inbox before requesting another email.'
      : 'Could not send the email. Try again shortly.')
  }
}

let pendingAccountEmails = 0
export function queueAccountEmail(deliver: () => Promise<void>) {
  if (pendingAccountEmails >= 32) return false
  pendingAccountEmails++
  void deliver().catch(() => console.warn(JSON.stringify({ event: 'account_email_delivery_failed' })))
    .finally(() => { pendingAccountEmails-- })
  return true
}
export function publicAccountOrigin() {
  const configured = process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL
    || (process.env.NODE_ENV !== 'production' ? 'http://localhost:' + (process.env.WEB_PORT || '5173') : '')
  try {
    const url = new URL(configured)
    if (url.origin === 'null' || url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || (process.env.NODE_ENV === 'production' ? url.protocol !== 'https:' : !['https:', 'http:'].includes(url.protocol)))
      throw new Error()
    return url.origin
  } catch { throw new Problem(503, unavailable) }
}
export function emailReady() {
  try { publicAccountOrigin(); return Boolean(outbox() || providerConfig()) } catch { return false }
}
export function requireAccountEmail() {
  if (!emailReady()) throw new Problem(503, unavailable)
}
export function accountLink(path: string, raw: string) {
  return publicAccountOrigin() + path + '#token=' + encodeURIComponent(raw)
}
function escaped(input: string) {
  return input.replace(/[&<>"']/g, (ch) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]!)
}
export async function sendAccountEmail(email: string, kind: EmailKind, link?: string, expires?: number) {
  const [english, armenian] = subject[kind]
  const title = 'ByteRival · ' + english + ' / ' + armenian
  const action = 'Open ByteRival / Բացել ByteRival-ը'
  const security = 'If you did not request this or do not recognize the change, contact your ByteRival administrator. / Եթե դուք չեք կատարել հարցումը կամ փոփոխությունը, դիմեք ByteRival-ի ադմինիստրատորին։'
  const validity = expires ? 'Link valid until / Հղումը վավեր է մինչև ' + new Date(expires).toISOString() : ''
  const text = [title, link && action + ': ' + link, validity, security].filter(Boolean).join('\n\n')
  await send(email, title, text, markup(english + ' / ' + armenian, security, link, validity), { kind, link, expires })
}
function markup(title: string, text: string, link?: string, validity?: string) {
  return '<div style="background:#f3f0fc;padding:20px"><div style="max-width:560px;margin:auto;background:#fff;padding:24px;border-radius:14px;color:#1d193b;font:16px/1.6 system-ui,sans-serif">'
    + '<img width="40" height="40" alt="" src="' + escaped(publicAccountOrigin()) + '/brand/byterival-icon-192.png" />'
    + '<strong style="color:#5343a4"> ByteRival</strong><h1 style="font-size:23px">' + escaped(title) + '</h1>'
    + (link ? '<p><a style="display:inline-block;padding:10px 16px;background:#5142a1;color:white;border-radius:8px" href="' + escaped(link) + '">Open ByteRival / Բացել ByteRival-ը</a></p>' : '')
    + (validity ? '<p>' + escaped(validity) + '</p>' : '') + '<p>' + escaped(text) + '</p></div></div>'
}
export async function sendRegistrationCode(email: string, code: string, expires: number) {
  const title = 'Your ByteRival verification code / ByteRival-ի հաստատման կոդը'
  const validity = 'Code valid until / Կոդը վավեր է մինչև ' + new Date(expires).toISOString()
  const instruction = 'Enter this code in ByteRival / Մուտքագրեք այս կոդը ByteRival-ում։ ' + code
  await send(email, title, instruction + '\n\n' + validity, markup(title, instruction, undefined, validity),
    { kind:'registration-code', code, expires })
}
async function send(email: string, subject: string, text: string, html: string, fixture: object) {
  const local = outbox()
  if (local) {
    await appendFile(local, JSON.stringify({ email, ...fixture }) + '\n', { mode: 0o600 })
    return
  }
  const config = providerConfig()
  if (!config) throw new Problem(503, unavailable)
  if (config.provider === 'gmail_api') {
    try { await configuredGmail(config.config)({ to: email, subject, text, html }) }
    catch (error) {
      const reason = error instanceof GmailDeliveryError ? error.reason : 'rejected'
      console.warn(JSON.stringify({ event: 'gmail_send_failed', reason }))
      throw new EmailDeliveryProblem(reason === 'unconfirmed')
    }
    return
  }
  const brevo = config.provider === 'brevo'
  try {
    const response = await fetch(brevo ? 'https://api.brevo.com/v3/smtp/email' : 'https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { 'content-type':'application/json', ...(brevo ? { 'api-key':config.key } : { Authorization:'Bearer ' + config.key }) },
      body: JSON.stringify(brevo
        ? { sender:{ email:config.from,name:'ByteRival' }, to:[{ email }], subject, htmlContent:html,textContent:text, ...(config.reply && { replyTo:{ email:config.reply } }) }
        : { from:'ByteRival <' + config.from + '>', to:[email], subject, html,text, ...(config.reply && { reply_to:config.reply }) }),
    })
    await response.body?.cancel().catch(() => undefined)
    if (!response.ok) throw new Error()
  } catch { throw new Problem(503, 'Could not send the email. Try again shortly.') }
}
export async function accountNotice(email: string, kind: 'lecturer-approved' | 'password-changed') {
  if (emailReady()) {
    try { await sendAccountEmail(email, kind) }
    catch { console.warn(JSON.stringify({ event: 'account_notice_delivery_failed', kind })) }
  }
}
