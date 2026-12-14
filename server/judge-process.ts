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
    const worker = spawn('python3', ['-B', 'worker/judge.py'], {
      shell: false,
      stdio: 'ignore',
      env: {
        PATH: process.env.PATH,
        PYTHONPATH: root,
        BR_WASI_HOME: root,
        BR_WASI_KEY: key,
        BR_SUPERVISED: '1',
      },
    })
    terminate = () => worker.kill('SIGKILL')
    worker.on('error', () => wasi.down())
    const guard = setInterval(() => {
      if (!worker.pid) return
      try {
        const mem = readFileSync('/proc/' + worker.pid + '/status', 'utf8')
        const used = (mem.match(/VmRSS:\s+(\d+)/) || [])[1]
        if (
          !used ||
          Number(used) > 300 * 1024 ||
          Number(used) * 1024 + process.memoryUsage.rss() > 396 * 1048576
        )
          terminate()
      } catch {
        terminate()
      }
    }, 200)
    worker.once('close', () => {
      clearInterval(guard)
      wasi.down()
      if (!stop) {
        console.warn('judge_sandbox_stopped')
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
