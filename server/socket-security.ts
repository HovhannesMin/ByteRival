import type { IncomingMessage } from 'node:http'
import { validOrigin } from './http'

export function allowedRoomRequest(req: Pick<IncomingMessage, 'headers' | 'method' | 'url'>) {
  const origin = req.headers.origin
  if (origin) return validOrigin(origin, req.headers.host)

  const transport = new URL(req.url ?? '/', 'http://quizarena.invalid').searchParams.get('transport')
  if (req.method !== 'GET' || transport !== 'polling') return false

  // Browsers omit fetch metadata on ordinary HTTP LAN addresses. Development
  // polling still authenticates its room and role using the HttpOnly cookie.
  const site = req.headers['sec-fetch-site']
  return site === 'same-origin' || (process.env.NODE_ENV !== 'production' && site === undefined)
}
