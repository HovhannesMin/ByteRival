import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { createHash } from 'node:crypto'
import ipaddr from 'ipaddr.js'
import sharp from 'sharp'
import { id, Problem, type DB } from './db'

const configuredLimit = Number(process.env.QA_MEDIA_MAX_BYTES)
export const maxMediaBytes = Number.isInteger(configuredLimit) && configuredLimit > 0 && configuredLimit <= 8 * 1024 ** 2
  ? configuredLimit : 3 * 1024 ** 2
export const mediaTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const pixels = 12_000_000
let processing = 0

export async function decodeMedia(input: Buffer) {
  if (input.length > maxMediaBytes) throw new Problem(413, 'This upload is too large.')
  const format = input.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png'
    : input.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpeg'
    : /^GIF8[79]a$/.test(input.toString('ascii', 0, 6)) ? 'gif'
    : input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP' ? 'webp'
    : undefined
  if (!format) throw new Problem(422, 'Choose a PNG, JPEG, WebP, or GIF image.')
  if (processing >= 2) throw new Problem(429, 'Media processing is busy. Please try again.')
  processing++
  try {
    const image = sharp(input, { animated: true, failOn: 'warning', limitInputPixels: pixels, sequentialRead: true }).timeout({ seconds: 4 })
    const meta = await image.metadata()
    const frames = meta.pages ?? 1
    const height = meta.pageHeight ?? meta.height ?? 0
    if (meta.format !== format || !meta.width || !height || meta.width > 4096 || height > 4096 ||
      frames > 100 || meta.width * height * frames > pixels) throw Error('media bounds')
    const normalized = image.resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    const output = await (format === 'gif' ? normalized.gif({ effort: 2 }) : normalized.webp({ quality: 82, effort: 2 }))
      .toBuffer({ resolveWithObject: true })
    if (output.data.length > maxMediaBytes) throw Error('output size')
    return { data: output.data, mime: 'image/' + (format === 'gif' ? 'gif' : 'webp'), width: output.info.width,
      height: (output.info.pageHeight ?? output.info.height / (output.info.pages ?? 1)) }
  } catch { throw new Problem(422, 'This image is damaged or exceeds the media limits.') }
  finally { processing-- }
}

export async function storeMedia(db: DB, owner: string, bytes: Buffer) {
  const file = await decodeMedia(bytes)
  const fingerprint = createHash('sha256').update(file.data).digest('hex')
  return db.transaction(async () => {
    const existing = await db.one<{ id: string }>('SELECT id FROM uploads WHERE owner=? AND digest=?', owner, fingerprint)
    const key = existing?.id ?? id()
    if (!existing) await db.run('INSERT INTO uploads (id,owner,mime,data,digest,width,height) VALUES (?,?,?,?,?,?,?)',
      key, owner, file.mime, file.data, fingerprint, file.width, file.height)
    return { url: '/media/' + key }
  })
}

const publicAddress = (value: string) => {
  try { return ipaddr.process(value).range() === 'unicast' }
  catch { return false }
}

let downloads = 0
export async function importMedia(value: string): Promise<Buffer> {
  if (downloads >= 2) throw new Problem(429, 'Media imports are busy. Please try again.')
  downloads++
  try { return await download(value, AbortSignal.timeout(8000), 0) }
  catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem(422, 'The HTTPS image could not be downloaded.')
  } finally { downloads-- }
}

async function download(value: string, signal: AbortSignal, redirects: number): Promise<Buffer> {
  const target = new URL(value)
  if (target.protocol !== 'https:' || target.username || target.password || target.port || redirects > 3)
    throw new Problem(422, 'Use a public HTTPS image URL.')
  const host = target.hostname.replace(/^\[|\]$/g, '')
  const addresses = await Promise.race([
    lookup(host, { all: true }),
    new Promise<never>((_, reject) => {
      if (signal.aborted) reject(signal.reason)
      else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }),
  ])
  if (!addresses.length || !addresses.every(({ address }) => publicAddress(address)))
    throw new Problem(422, 'Use a public HTTPS image URL.')
  const pinned = addresses[0]
  return new Promise((resolve, reject) => {
    const req = request(target, {
      signal, agent: false, family: pinned.family,
      lookup: (_hostname, _options, callback) => callback(null, pinned.address, pinned.family),
      headers: { Accept: mediaTypes.join(', '), 'Accept-Encoding': 'identity' },
    }, (res) => {
      res.on('error', reject)
      if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0) && res.headers.location) {
        // Drop the old socket and validate the new destination independently.
        res.destroy()
        void Promise.resolve().then(() => download(new URL(res.headers.location!, target).href, signal, redirects + 1)).then(resolve, reject)
        return
      }
      if (res.statusCode !== 200 || Number(res.headers['content-length']) > maxMediaBytes ||
         (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')) {
        res.destroy()
        reject(new Problem(422, 'The image could not be downloaded within the media limits.'))
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > maxMediaBytes) {
          reject(new Problem(413, 'This upload is too large.'))
          res.destroy()
        } else chunks.push(chunk)
      })
      res.on('end', () => resolve(Buffer.concat(chunks)))
    })
    req.on('error', reject)
    req.end()
  })
}
