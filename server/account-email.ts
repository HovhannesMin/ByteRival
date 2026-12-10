import { appendFile, readFile } from 'node:fs/promises'
import { hash, Problem } from './db'
import { accountEmail } from './credentials'
import { GmailDeliveryError, gmailLogoId, gmailSender, type GmailConfig } from './gmail-email'

type EmailKind = 'admin-setup' | 'student-registration' | 'student-activation' | 'student-invitation' | 'lecturer-verification' | 'lecturer-approved' | 'student-reset' | 'lecturer-reset' | 'password-changed'
const unavailable = 'Account email is temporarily unavailable.'
const subject: Record<EmailKind, [string,string]> = {
  'admin-setup': ['Set up your Super Admin account', 'Կարգավորեք գլխավոր ադմինիստրատորի հաշիվը'],
  'student-registration': ['Verify your email', 'Հաստատեք ձեր էլ․ հասցեն'],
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
let emailObserver: undefined | ((event:string,success:boolean)=>void)
export function observeEmailDelivery(observer:(event:string,success:boolean)=>void) { emailObserver=observer }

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
    emailObserver?.('gmail-oauth-ready',true)
    console.info(JSON.stringify({ event: 'gmail_oauth_ready' }))
  } catch (error) {
    emailObserver?.('gmail-oauth-unavailable',false)
    console.warn(JSON.stringify({ event: 'gmail_oauth_unavailable',
      reason: error instanceof GmailDeliveryError ? error.reason : 'rejected' }))
  }
}

export class EmailDeliveryProblem extends Problem {
  constructor(readonly uncertain: boolean, readonly retryable = false) {
    super(503, uncertain ? 'Email delivery could not be confirmed. Check your inbox before requesting another email.'
      : 'Could not send the email. Try again shortly.')
  }
}

const emailQueue: (() => Promise<void>)[] = []
let activeAccountEmails = 0
function sendQueuedEmail() {
  if (activeAccountEmails >= 2) return
  const next = emailQueue.shift()
  if (!next) return
  activeAccountEmails++
  void next().catch(() => console.warn(JSON.stringify({ event: 'account_email_delivery_failed' })))
    .finally(() => { activeAccountEmails--; sendQueuedEmail() })
}
export function queueAccountEmail(deliver: () => Promise<void>) {
  if (emailQueue.length >= 128) { emailObserver?.('queue-capacity',false);return false }
  emailQueue.push(deliver)
  sendQueuedEmail()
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
  const verification = kind === 'student-registration' || kind === 'student-activation' || kind === 'lecturer-verification'
  const action = verification ? ['Verify Email Address', 'Հաստատել էլ․ հասցեն'] as const
    : kind === 'student-reset' || kind === 'lecturer-reset' ? ['Reset password', 'Վերականգնել գաղտնաբառը'] as const
    : ['Open ByteRival', 'Բացել ByteRival-ը'] as const
  const message = verification
    ? ['Confirm your email address to finish setting up your ByteRival account.', 'ByteRival-ի հաշվի կարգավորումն ավարտելու համար հաստատեք ձեր էլ․ հասցեն։'] as const
    : undefined
  const validity = expires ? 'Valid until / Վավեր է մինչև ' + emailDate.format(expires) : ''
  const manual = link && (kind === 'student-registration' || kind === 'admin-setup')
    ? { page:link.split('#')[0], code:new URLSearchParams(new URL(link).hash.slice(1)).get('token') ?? '' }
    : undefined
  const text = [title, message?.join('\n'), link && action.join(' / ') + ': ' + link,
    manual && 'If the button does not open, visit / Եթե կոճակը չի բացվում, բացեք ' + manual.page + '\nCode / Կոդ: ' + manual.code,
    validity && validity + ' (UTC+4)', securityNote.join('\n')].filter(Boolean).join('\n\n')
  await send(email, title, text, (logo) => markup({ heading: [english, armenian], message, link, validity, action, logo, manual }),
    { kind, link, expires })
}
const emailDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Yerevan', dateStyle: 'medium', timeStyle: 'short' })
const securityNote = [
  'If you did not request this or do not recognize the change, contact your ByteRival administrator.',
  'Եթե դուք չեք կատարել հարցումը կամ փոփոխությունը, դիմեք ByteRival-ի ադմինիստրատորին։',
] as const
const emailLogoPath = 'brand/byterival-email-logo.png'
const logoUrl = () => publicAccountOrigin() + '/' + emailLogoPath
type Bilingual = readonly [english: string, armenian: string]
function markup({ heading, message, link, validity, action, logo, manual }: {
  heading: Bilingual; message?: Bilingual; link?: string; validity?: string; action?: Bilingual; logo: string
  manual?: {page:string;code:string}
}) {
  const url = link && escaped(link)
  return `<div style="margin:0;background:#efedfa;padding:20px 12px;color:#1d193b;font:16px/1.6 Arial,sans-serif">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#fff;border:1px solid #ded9f3;border-radius:20px;overflow:hidden">
      <tr><td bgcolor="#17162e" style="padding:24px 28px;background-color:#17162e;background-image:linear-gradient(110deg,#17162e,#2d2855);border-bottom:3px solid #75e9c7">
        <img src="${escaped(logo)}" alt="ByteRival" width="192" height="63" style="display:block;width:192px;max-width:100%;height:auto;color:#f4f0ff;font:bold 26px Arial,sans-serif;border:0">
      </td></tr>
      <tr><td style="padding:26px 28px 30px">
        <h1 style="font-size:28px;line-height:1.23;letter-spacing:-.02em;margin:0 0 6px;color:#1d193b">${escaped(heading[0])}</h1>
        <p lang="hy" style="font-size:17px;font-weight:bold;color:#5142a1;margin:0 0 18px">${escaped(heading[1])}</p>
        ${message ? `<p style="margin:0 0 18px">${escaped(message[0])}<br><span lang="hy">${escaped(message[1])}</span></p>` : ''}
        ${url && action ? `<p style="margin:0 0 16px">
          <a href="${url}" style="display:inline-block;background-color:#5142a1;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-size:16px;font-weight:bold;line-height:1.4">
            ${escaped(action[0])}<br><span lang="hy" style="font-size:14px">${escaped(action[1])}</span>
          </a></p>
          <p style="margin:0 0 12px;font-size:14px"><a href="${url}" style="color:#5142a1">Open the link directly / Բացել հղումը</a></p>` : ''}
        ${manual ? `<div style="margin:0 0 16px;padding:12px 14px;background:#efedfa;border-radius:8px;font-size:14px">
          If the button does not open, visit the verification page and paste your code.<br>
          <span lang="hy">Եթե կոճակը չի բացվում, բացեք հաստատման էջը և տեղադրեք կոդը։</span><br>
          <a href="${escaped(manual.page)}" style="color:#5142a1;word-break:break-all">${escaped(manual.page)}</a><br>
          <strong style="word-break:break-all;overflow-wrap:anywhere">${escaped(manual.code)}</strong></div>` : ''}
        ${validity ? `<p style="color:#4c4765;font-size:14px;margin:0 0 18px">${escaped(validity)} (UTC+4)</p>` : ''}
        <p style="margin:0;padding-top:16px;border-top:1px solid #e5e0f4;color:#4c4765;font-size:13px">${escaped(securityNote[0])}
          <br><span lang="hy">${escaped(securityNote[1])}</span></p>
      </td></tr>
    </table></div>`
}
export async function sendRegistrationCode(email: string, code: string, expires: number) {
  const title = 'Your ByteRival verification code / ByteRival-ի հաստատման կոդը'
  const validity = 'Valid until / Վավեր է մինչև ' + emailDate.format(expires)
  const instruction = ['Enter this code in ByteRival: ' + code, 'Մուտքագրեք այս կոդը ByteRival-ում։ ' + code] as const
  await send(email, title, instruction.join('\n') + '\n\n' + validity + ' (UTC+4)',
    (logo) => markup({ heading:['Your verification code', 'Ձեր հաստատման կոդը'], message:instruction, validity, logo }),
    { kind:'registration-code', code, expires })
}
let gmailLogo: Promise<Buffer | undefined> | undefined
type EmailFixture = { kind: string; link?: string; code?: string; expires?: number }
async function send(email: string, subject: string, text: string, renderHtml: (logo: string) => string, fixture: EmailFixture) {
  try {
    await deliver(email,subject,text,renderHtml,fixture)
    if(!outbox()) emailObserver?.('send-'+fixture.kind,true)
  } catch(error) {
    emailObserver?.('send-'+fixture.kind,false)
    throw error
  }
}
async function deliver(email: string, subject: string, text: string, renderHtml: (logo: string) => string, fixture: EmailFixture) {
  const local = outbox()
  if (local) {
    await appendFile(local, JSON.stringify({ email, ...fixture }) + '\n', { mode: 0o600 })
    return
  }
  const config = providerConfig()
  if (!config) throw new Problem(503, unavailable)
  if (config.provider === 'gmail_api') {
    gmailLogo ??= readFile('public/' + emailLogoPath).catch(() => undefined)
    const logo = await gmailLogo
    const html = renderHtml(logo ? 'cid:' + gmailLogoId : logoUrl())
    try { await configuredGmail(config.config)({ to: email, subject, text, html, logo }) }
    catch (error) {
      const reason = error instanceof GmailDeliveryError ? error.reason : 'rejected'
      emailObserver?.('gmail-'+reason,false)
      console.warn(JSON.stringify({ event: 'gmail_send_failed', reason }))
      throw new EmailDeliveryProblem(reason === 'unconfirmed', ['quota','oauth_unavailable','busy'].includes(reason))
    }
    return
  }
  const brevo = config.provider === 'brevo'
  const html = renderHtml(logoUrl())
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
