import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { wasi } from './judge-gateway'

// Launch only the pinned sandbox, never student source, shell commands or native student executables.
// No inherited credentials. Runtime modules are outside the static site and precompiled at build time.
export function supervise() {
  const root = resolve('dist/judge-runtime')
  if (
    process.env.RENDER_SERVICE_ID !== 'srv-dc8jjqui0phs73ctcohg' ||
    process.env.NODE_ENV !== 'production' ||
    process.env.BR_DISABLE_WASI === '1' ||
    !existsSync(root + '/ready')
  )
    return () => {}
  const key = randomBytes(32).toString('hex')
  process.env.BR_WASI_KEY = key
  let stop = false,
    restarts = 0,
    timer: NodeJS.Timeout | undefined,
    terminate = () => {}
  function start() {
    const worker = spawn('/usr/bin/python3', ['-B', 'worker/judge.py'], {
      shell: false,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: {
        PATH: '/usr/bin:/bin',
        PYTHONPATH: root,
        BR_WASI_HOME: root,
        BR_WASI_KEY: key,
        BR_SUPERVISED: '1',
      },
    })
    let reason = 'exit',
      peak = 0
    worker.stdout.on('data', (b: Buffer) => {
      for (const msg of b.toString().split('\n')) {
        if (
          /^sandbox_(?:error [a-zA-Z]+ \d+|loaded (?:clang|Python|lld)|passed (?:C|C\+\+|Python)|check \d+|rejected \d+ [A-Za-z]+)$/.test(
            msg,
          )
        )
          console.info('judge_' + msg)
      }
    })
    terminate = () => worker.kill('SIGKILL')
    worker.on('error', () => wasi.down())
    const guard = setInterval(() => {
      if (!worker.pid) return
      try {
        const mem = readFileSync('/proc/' + worker.pid + '/status', 'utf8')
        const used = (mem.match(/VmRSS:\s+(\d+)/) || [])[1]
        peak = Math.max(peak, Number(used) || 0)
        if (
          !used ||
          Number(used) > 300 * 1024 ||
          Number(used) * 1024 + process.memoryUsage.rss() > 396 * 1048576
        ) {
          reason = 'rss'
          terminate()
        }
      } catch {
        reason = 'proc'
        terminate()
      }
    }, 200)
    worker.once('close', (code, signal) => {
      clearInterval(guard)
      wasi.down()
      if (!stop) {
        console.warn(
          JSON.stringify({
            event: 'judge_sandbox_stopped',
            code,
            signal,
            reason,
            peakKiB: peak,
            nodeMiB: Math.round(process.memoryUsage.rss() / 1048576),
          }),
        )
        if (++restarts <= 3) timer = setTimeout(start, restarts * 15000)
      }
    })
  }
  start()
  return () => {
    stop = true
    clearTimeout(timer)
    terminate()
  }
}
