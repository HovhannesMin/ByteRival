import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [clientFile, sender, outputFile, audience] = process.argv.slice(2)
const scope = 'https://www.googleapis.com/auth/gmail.send'
const tokenEndpoint = 'https://oauth2.googleapis.com/token'
const repo = await realpath(fileURLToPath(new URL('..', import.meta.url)))
const outsideRepo = (file) => {
  const location = relative(repo, file)
  return location.startsWith('../') || isAbsolute(location)
}
let stage = 'Validate paths and sender'
try {
  if (!clientFile || !outputFile || !sender || !/^[a-z0-9.]+@gmail\.com$/i.test(sender) ||
    !['personal', 'external-production'].includes(audience)) {
    throw new Error('Usage: node scripts/authorize-gmail.mjs <Desktop OAuth JSON> <sender@gmail.com> <private .env file> <personal|external-production>')
  }
  const input = await realpath(clientFile)
  const output = resolve(outputFile)
  if (!outsideRepo(input) || !outsideRepo(output)) throw new Error()
  await mkdir(dirname(output), { recursive: true, mode: 0o700 })
  if (!outsideRepo(await realpath(dirname(output)))) throw new Error()
  const { installed } = JSON.parse(await readFile(input, 'utf8'))
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(installed?.client_id ?? '') ||
    !/^[\w-]+$/.test(installed?.client_secret ?? '')) throw new Error()

  stage = 'Google consent in the system browser'
  const state = randomBytes(32).toString('base64url')
  const stateBytes = Buffer.from(state)
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const browserCommand = process.platform === 'darwin' ? 'open' : 'xdg-open'
  let redirectUri
  const code = await new Promise((fulfill, reject) => {
    const stop = (error, value) => {
      clearTimeout(timer)
      server.close()
      if (error) reject(error)
      else fulfill(value)
    }
    const server = createServer((incoming, reply) => {
      const target = new URL(incoming.url, redirectUri)
      if (incoming.method !== 'GET' || incoming.headers.host !== new URL(redirectUri).host || target.pathname !== '/callback') {
        reply.writeHead(404).end()
        return
      }
      const received = Buffer.from(target.searchParams.get('state') ?? '')
      if (received.length !== stateBytes.length || !timingSafeEqual(received, stateBytes)) {
        reply.writeHead(400).end()
        return
      }
      const granted = target.searchParams.get('code')
      reply.writeHead(granted ? 200 : 400, {
        'Content-Type': 'text/plain; charset=UTF-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      }).end(granted ? 'Consent received. Return to ByteRival setup.' : 'Authorization was not completed. Return to ByteRival setup.')
      stop(granted ? undefined : new Error(), granted)
    })
    const timer = setTimeout(() => stop(new Error()), 300_000)
    server.on('error', (error) => stop(error))
    server.listen(0, '127.0.0.1', () => {
      redirectUri = 'http://127.0.0.1:' + server.address().port + '/callback'
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      url.search = new URLSearchParams({
        client_id: installed.client_id, redirect_uri: redirectUri, response_type: 'code', scope,
        state, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline',
        prompt: 'consent', login_hint: sender,
      }).toString()
      const browser = spawn(browserCommand, [url.href], { stdio: 'ignore' })
      browser.on('error', (error) => stop(error))
      browser.on('exit', (status) => { if (status) stop(new Error()) })
      console.log('Google consent opened. Choose the dedicated Gmail account.')
    })
  })
  stage = 'Exchange the code and validate the Gmail sending scope'
  const response = await fetch(tokenEndpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000),
    body: new URLSearchParams({
      client_id: installed.client_id, client_secret: installed.client_secret,
      grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri,
    }),
  })
  const result = await response.json()
  if (!response.ok || result.scope?.trim() !== scope || !/^[\w/-]+$/.test(result.refresh_token ?? '') ||
    (result.refresh_token_expires_in && result.refresh_token_expires_in <= 7 * 86_400)) throw new Error()
  stage = 'Save the refresh token privately'
  await writeFile(output, [
    'EMAIL_PROVIDER=gmail_api',
    'GMAIL_USER=' + sender.toLowerCase(),
    'GOOGLE_CLIENT_ID=' + installed.client_id,
    'GOOGLE_CLIENT_SECRET=' + installed.client_secret,
    'GOOGLE_REFRESH_TOKEN=' + result.refresh_token,
    '',
  ].join('\n'), { flag: 'wx', mode: 0o600 })
  console.log('Gmail OAuth credentials saved outside the repository with mode 0600.')
} catch {
  console.error('Gmail authorization stopped at: ' + stage)
  process.exitCode = 1
}
