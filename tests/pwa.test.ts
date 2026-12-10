import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../server/db'
import { learningEnabled, learningFlags } from '../server/learning-modules'

const origin = 'https://fixture.example'
function worker(path = '/') {
  const handlers = new Map<string, (event: Record<string, unknown>) => void>()
  const skipWaiting = vi.fn()
  const self = { location: { origin }, skipWaiting, addEventListener: (name: string, listener: (event: Record<string, unknown>) => void) => handlers.set(name, listener),
    clients: { matchAll: () => Promise.resolve([{ url: origin + path }]) } }
  const put = vi.fn(async () => undefined)
  const caches = { open: async () => ({ match: async () => undefined, put }) }
  const fetch = vi.fn(async () => new Response('fixture asset'))
  runInNewContext(readFileSync('scripts/byterival-sw.txt', 'utf8').replace('__ASSETS__', '["/assets/shell-Ab123.js"]'), { self, caches, URL, Response, fetch })
  return { handlers, skipWaiting, put, fetch }
}
describe('public application shell', () => {
  it('keeps APIs, player media, cross-origin requests and mutations outside the worker', () => {
    const { handlers } = worker()
    for (const [url, method] of [
      [origin + '/api/admin/settings', 'GET'], [origin + '/api/login', 'POST'],
      [origin + '/media/hidden-question', 'GET'], [origin + '/socket.io/?transport=polling', 'GET'],
      ['https://other.example/assets/shell-Ab123.js', 'GET'], [origin + '/assets/shell-Ab123.js?token=x', 'GET'],
      [origin + '/assets/shell-Ab123.js', 'PUT'],
    ]) {
      const respondWith = vi.fn()
      handlers.get('fetch')!({ request: { url, method, mode: 'cors' }, respondWith })
      expect(respondWith).not.toHaveBeenCalled()
    }
  })
  it('caches only known static assets with a credential-free request', async () => {
    const { handlers, put, fetch } = worker()
    let response: Promise<Response> | undefined
    handlers.get('fetch')!({ request: { url: origin + '/assets/shell-Ab123.js', method: 'GET', mode: 'cors' },
      respondWith: (pending: Promise<Response>) => { response = pending } })
    expect(await (await response)?.text()).toBe('fixture asset')
    expect(fetch).toHaveBeenCalledWith('/assets/shell-Ab123.js', { credentials: 'omit', redirect: 'error' })
    expect(put).toHaveBeenCalledOnce()
  })
  it('defers an update if another tab has a game and accepts it after games close', async () => {
    for (const [path, ready] of [['/play/example', false], ['/student/room/example', false], ['/student', true]] as const) {
      const { handlers, skipWaiting } = worker(path)
      const postMessage = vi.fn()
      let pending: Promise<void> | undefined
      handlers.get('message')!({ data: 'apply-update', source: { postMessage }, waitUntil: (value: Promise<void>) => { pending = value } })
      await pending
      expect(skipWaiting).toHaveBeenCalledTimes(Number(ready))
      if (!ready) expect(postMessage).toHaveBeenCalledWith('update-deferred')
    }
  })
  it('defaults production flags off even if the development preview variable is present', async () => {
    const db = await openDatabase(':memory:')
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('BYTERIVAL_PREVIEW_MODULES', '1')
    try {
      expect(Object.values(await learningFlags(db))).toEqual([false,false,false,false,false])
      await db.run("INSERT INTO learning_module_flags VALUES ('pwa',1)")
      expect(await learningEnabled(db,'pwa')).toBe(true)
      expect(await learningEnabled(db,'analytics')).toBe(false)
    } finally { vi.unstubAllEnvs(); await db.close() }
  })
})
