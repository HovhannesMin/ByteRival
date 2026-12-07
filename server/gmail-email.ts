import { randomUUID } from 'node:crypto'
import { accountEmail } from './credentials'

export type GmailConfig = { from: string; reply?: string; clientId: string; clientSecret: string; refreshToken: string }
export const gmailLogoId = 'logo@byterival.email'
export type GmailMessage = { to: string; subject: string; text: string; html: string; logo?: Buffer }
type Failure = 'oauth_revoked' | 'oauth_unavailable' | 'api_disabled' | 'quota' | 'rejected' | 'unconfirmed' | 'busy'

export class GmailDeliveryError extends Error {
  constructor(readonly reason: Failure) {
    super('Gmail API did not confirm the send.')
  }
}

const tokenUrl = 'https://oauth2.googleapis.com/token'
const scope = 'https://www.googleapis.com/auth/gmail.send'
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const crlf = '\r\n'

function encodedSubject(value: string) {
  const parts: string[] = []
  let word = ''
  for (const char of value) {
    if (Buffer.byteLength(word + char) > 42) {
      parts.push(word)
      word = ''
    }
    word += char
  }
  parts.push(word)
  return parts.map((part) => '=?UTF-8?B?' + Buffer.from(part).toString('base64') + '?=').join(crlf + ' ')
}

function encodeBody(body: string) {
  return Buffer.from(body.replace(/\r?\n/g, crlf)).toString('base64').match(/.{1,76}/g)?.join(crlf) ?? ''
}

export function encodeGmailMessage(config: Pick<GmailConfig, 'from' | 'reply'>, message: GmailMessage) {
  const from = accountEmail.parse(config.from)
  const to = accountEmail.parse(message.to)
  const reply = config.reply && accountEmail.parse(config.reply)
  const boundary = 'byterival-' + randomUUID()
  const lines = [
    'From: ByteRival <' + from + '>',
    'To: ' + to,
    ...(reply ? ['Reply-To: ' + reply] : []),
    'Subject: ' + encodedSubject(message.subject),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + randomUUID() + '@' + from.split('@')[1] + '>',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    '',
  ]
  lines.push('--' + boundary, 'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64', '', encodeBody(message.text), '--' + boundary)
  if (message.logo) {
    const related = 'byterival-logo-' + randomUUID()
    lines.push('Content-Type: multipart/related; type="text/html"; boundary="' + related + '"', '', '--' + related)
    lines.push('Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', encodeBody(message.html))
    lines.push('--' + related, 'Content-Type: image/png', 'Content-ID: <' + gmailLogoId + '>',
      'Content-Disposition: inline', 'Content-Transfer-Encoding: base64', '',
      ...(message.logo.toString('base64').match(/.{1,76}/g) ?? []), '--' + related + '--')
  } else {
    lines.push('Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', encodeBody(message.html))
  }
  lines.push('--' + boundary + '--', '')
  return Buffer.from(lines.join(crlf)).toString('base64url')
}

function retryTime(header: string | null, fallback: number) {
  if (!header) return fallback
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()
  return Number.isFinite(ms) ? Math.max(1000, ms) : fallback
}

async function data(response: Response) {
  return await response.json().catch(() => undefined)
}

const request = () => ({ method: 'POST', redirect: 'error' as const, signal: AbortSignal.timeout(6500) })

export function gmailSender(config: GmailConfig) {
  let access: { token: string; expires: number } | undefined
  let refreshing: Promise<string> | undefined
  let active = 0
  let pausedUntil = 0
  let pauseReason: Failure = 'quota'

  async function refresh() {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(tokenUrl, {
        ...request(),
        body: new URLSearchParams({
          client_id: config.clientId, client_secret: config.clientSecret,
          refresh_token: config.refreshToken, grant_type: 'refresh_token',
        }),
      }).catch(() => undefined)
      const result = response && await data(response)
      if (response?.ok && typeof result?.access_token === 'string' && result.access_token &&
        Number.isFinite(result.expires_in) && result.expires_in > 0 &&
        (result.scope === undefined || typeof result.scope === 'string' && result.scope.trim() === scope)) {
        access = { token: result.access_token, expires: Date.now() + result.expires_in * 1000 }
        return access.token
      }
      if (['invalid_grant', 'invalid_client', 'unauthorized_client', 'invalid_scope'].includes(result?.error)) {
        pausedUntil = Date.now() + 5 * 60_000
        pauseReason = 'oauth_revoked'
        throw new GmailDeliveryError(pauseReason)
      }
      const transient = !response || response.status >= 500 || response.status === 429
      const delay = retryTime(response?.headers.get('Retry-After') ?? null, 1000)
      if (attempt === 0 && transient && delay <= 1500) { await sleep(delay); continue }
      if (transient) {
        pausedUntil = Date.now() + retryTime(response?.headers.get('Retry-After') ?? null, 30_000)
        pauseReason = 'oauth_unavailable'
      }
      throw new GmailDeliveryError('oauth_unavailable')
    }
    throw new GmailDeliveryError('oauth_unavailable')
  }

  function accessToken() {
    if (access && access.expires - 60_000 > Date.now()) return Promise.resolve(access.token)
    refreshing ??= refresh().finally(() => { refreshing = undefined })
    return refreshing
  }

  async function send(message: GmailMessage) {
    if (Date.now() < pausedUntil) throw new GmailDeliveryError(pauseReason)
    if (active >= 3) throw new GmailDeliveryError('busy')
    active++
    try {
      const body = JSON.stringify({ raw: encodeGmailMessage(config, message) })
      const url = 'https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(config.from) + '/messages/send'
      let renewed = false
      let retriedQuota = false
      for (;;) {
        const token = await accessToken()
        const response = await fetch(url, { ...request(), body,
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        }).catch(() => undefined)
        if (!response) throw new GmailDeliveryError('unconfirmed')
        const result = await data(response)
        if (response.ok && typeof result?.id === 'string' && result.id) return
        if (response.status === 401 && !renewed) {
          renewed = true
          if (access?.token === token) access = undefined
          continue
        }
        const reasons = (Array.isArray(result?.error?.errors) ? result.error.errors : []).map((entry: { reason?: string } | null) => entry?.reason)
        const details = Array.isArray(result?.error?.details) ? result.error.details : []
        if (response.status === 403 && (reasons.includes('accessNotConfigured') ||
          details.some((entry: { reason?: string } | null) => entry?.reason === 'SERVICE_DISABLED')))
          throw new GmailDeliveryError('api_disabled')
        const quota = response.status === 429 || response.status === 403 && reasons.some((reason: unknown) =>
          reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded' || reason === 'dailyLimitExceeded' || reason === 'quotaExceeded')
        if (quota) {
          const retryAfter = response.headers.get('Retry-After')
          const delay = retryTime(retryAfter, response.status === 429 || reasons.includes('dailyLimitExceeded') ? 60_000 : 1000)
          if (!retriedQuota && delay <= 1500) {
            retriedQuota = true
            await sleep(delay)
            continue
          }
          pausedUntil = Math.max(pausedUntil, Date.now() + delay)
          pauseReason = 'quota'
          throw new GmailDeliveryError(pauseReason)
        }
        // A timeout or server error can follow acceptance. There is no Gmail
        // send idempotency key, so leave ambiguous deliveries to user-initiated resend.
        if (response.ok || response.status >= 500) throw new GmailDeliveryError('unconfirmed')
        throw new GmailDeliveryError('rejected')
      }
    } finally { active-- }
  }
  return Object.assign(send, { async authorize() { await accessToken() } })
}
