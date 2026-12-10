import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

export function byteRivalPwa(): Plugin {
  const source = () => readFileSync(new URL('./byterival-sw.txt', import.meta.url), 'utf8')
  const fileName = 'byterival-sw.js'
  function worker(assets: string[]) {
    const template = source()
    const fingerprint = createHash('sha256').update(template).update(JSON.stringify(assets))
    for (const file of ['offline.html', 'brand/byterival-offline.css', 'brand/byterival-icon-192.png'])
      fingerprint.update(readFileSync('public/' + file))
    return template.replace('__REVISION__', fingerprint.digest('hex').slice(0, 16))
      .replace('__ASSETS__', JSON.stringify(assets))
  }
  return {
    name: 'byterival-pwa',
    configureServer(server) {
      server.middlewares.use('/' + fileName, (req, res, next) => {
        if (req.method !== 'GET') return next()
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(worker([]))
      })
    },
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).filter(name => /^assets\/[^/]+\.(?:js|css|woff2?)$/.test(name))
        .sort().map(name => '/' + name)
      this.emitFile({ type: 'asset', fileName, source: worker(assets) })
    },
  }
}
