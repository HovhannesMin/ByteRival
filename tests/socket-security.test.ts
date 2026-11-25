import { afterEach, describe, expect, it, vi } from 'vitest'
import { allowedRoomRequest } from '../server/socket-security'

const request = {
  method: 'GET',
  url: '/socket.io/?EIO=4&transport=polling',
  headers: { host: '192.168.32.84:5173' },
}
afterEach(() => vi.unstubAllEnvs())

describe('browser room handshakes', () => {
  it('accepts HTTP LAN polling without fetch metadata in development', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(allowedRoomRequest(request)).toBe(true)
    expect(
      allowedRoomRequest({
        ...request,
        headers: { ...request.headers, 'sec-fetch-site': 'same-origin' },
      }),
    ).toBe(true)
  })

  it('rejects cross-site fetch metadata and foreign origins', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(
      allowedRoomRequest({
        ...request,
        headers: { ...request.headers, 'sec-fetch-site': 'cross-site' },
      }),
    ).toBe(false)
    expect(
      allowedRoomRequest({
        ...request,
        headers: { ...request.headers, origin: 'https://unrelated.test' },
      }),
    ).toBe(false)
  })

  it('requires an origin for a direct WebSocket handshake', () => {
    vi.stubEnv('NODE_ENV', 'development')
    const websocket = { ...request, url: '/socket.io/?EIO=4&transport=websocket' }
    expect(allowedRoomRequest(websocket)).toBe(false)
    expect(
      allowedRoomRequest({
        ...websocket,
        headers: { ...request.headers, origin: 'http://192.168.32.84:5173' },
      }),
    ).toBe(true)
    expect(allowedRoomRequest({ ...request, method: 'POST' })).toBe(false)
  })

  it('keeps production handshakes on the configured HTTPS origin', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('PUBLIC_ORIGIN', 'https://quiz.example.edu')
    expect(allowedRoomRequest(request)).toBe(false)
    expect(
      allowedRoomRequest({
        ...request,
        headers: { ...request.headers, 'sec-fetch-site': 'same-origin' },
      }),
    ).toBe(true)
    expect(
      allowedRoomRequest({
        ...request,
        headers: { ...request.headers, origin: 'http://192.168.32.84:5173' },
      }),
    ).toBe(false)
    expect(
      allowedRoomRequest({
        ...request,
        headers: { ...request.headers, origin: 'https://quiz.example.edu' },
      }),
    ).toBe(true)
  })
})
