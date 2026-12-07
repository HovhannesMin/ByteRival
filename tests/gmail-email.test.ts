import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeGmailMessage, gmailSender } from '../server/gmail-email'

const config = { from: 'configured-sender@gmail.com', clientId: 'fixture-client', clientSecret: 'fixture-secret', refreshToken: 'fixture-refresh' }
const message = { to: 'student@example.invalid', subject: 'ByteRival · Հաստատեք էլ․ հասցեն',
  text: 'Fictional text Հայաստան', html: '<b>Fictional HTML Հայաստան</b>' }
const tokenResponse = (access_token = 'fixture-access') => Response.json({ access_token, expires_in: 3600 })
const accepted = () => Response.json({ id: 'fixture-message' })
afterEach(() => vi.unstubAllGlobals())

describe('Gmail API delivery', () => {
  it('encodes bilingual text and HTML in a single-recipient RFC message', () => {
    const mime = Buffer.from(encodeGmailMessage(config, message), 'base64url').toString()
    expect(mime).toContain('From: ByteRival <configured-sender@gmail.com>\r\n')
    expect(mime).toContain('To: student@example.invalid\r\n')
    expect(mime).toContain('multipart/alternative')
    expect(mime).toContain(Buffer.from(message.text).toString('base64'))
    expect(mime).toContain(Buffer.from(message.html).toString('base64'))
    expect(() => encodeGmailMessage(config, { ...message, to: 'first@fake.invalid\r\nBcc: second@fake.invalid' })).toThrow()
  })
  it('refreshes once for concurrent requests and uses authenticated HTTPS', async () => {
    const fetch = vi.fn(async (url: string, _options: RequestInit) => url.includes('oauth2.') ? tokenResponse() : accepted())
    vi.stubGlobal('fetch', fetch)
    const send = gmailSender(config)
    await Promise.all([send(message),send(message),send(message)])
    expect(fetch.mock.calls.filter(([url]) => url.startsWith('https://oauth2.googleapis.com/'))).toHaveLength(1)
    expect((fetch.mock.calls[0][1].body as URLSearchParams).get('grant_type')).toBe('refresh_token')
    for (const [url, options] of fetch.mock.calls.slice(1)) {
      expect(url).toBe('https://gmail.googleapis.com/gmail/v1/users/configured-sender%40gmail.com/messages/send')
      expect(options.headers).toMatchObject({ authorization: 'Bearer fixture-access' })
      expect(options.redirect).toBe('error')
      expect(JSON.parse(String(options.body))).toHaveProperty('raw')
    }
  })
  it('renews an expired bearer once and reuses the same message after an explicit rejection', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(tokenResponse('expired-access')).mockResolvedValueOnce(new Response(null,{status:401}))
      .mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(accepted())
    vi.stubGlobal('fetch', fetch)
    await gmailSender(config)(message)
    expect(fetch.mock.calls[1][1]?.body).toBe(fetch.mock.calls[3][1]?.body)
    expect(fetch.mock.calls[3][1]?.headers).toMatchObject({ authorization: 'Bearer fixture-access' })
    expect(fetch).toHaveBeenCalledTimes(4)
  })
  it('respects quota Retry-After without a new send during the cooldown', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(null,{status:429,headers:{'Retry-After':'60'}}))
    vi.stubGlobal('fetch', fetch)
    const send = gmailSender(config)
    await expect(send(message)).rejects.toMatchObject({ reason: 'quota' })
    await expect(send(message)).rejects.toMatchObject({ reason: 'quota' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('does not repeat an ambiguous send or claim success without a message receipt', async () => {
    for (const response of [new Response(null, { status: 503 }), Response.json({})]) {
      const fetch = vi.fn().mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(response)
      vi.stubGlobal('fetch',fetch)
      await expect(gmailSender(config)(message)).rejects.toMatchObject({ reason: 'unconfirmed' })
      expect(fetch).toHaveBeenCalledTimes(2)
    }
  })
  it('reports revoked authorization without attempting delivery or echoing provider details', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ error: 'invalid_grant', details: 'fixture-private' }, {status:400}))
    vi.stubGlobal('fetch',fetch)
    const send = gmailSender(config)
    await expect(send(message)).rejects.toMatchObject({ reason: 'oauth_revoked', message: 'Gmail API did not confirm the send.' })
    await expect(send(message)).rejects.toMatchObject({ reason: 'oauth_revoked' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
