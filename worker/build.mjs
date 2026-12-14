import { execFileSync } from 'node:child_process'
if (
  process.env.RENDER_SERVICE_ID === 'srv-dc8jjqui0phs73ctcohg' &&
  process.env.BR_DISABLE_WASI !== '1'
) {
  execFileSync('/usr/bin/python3', ['-B', 'worker/install.py'], {
    stdio: 'inherit',
    env: { PATH: '/usr/bin:/bin', RENDER_SERVICE_ID: process.env.RENDER_SERVICE_ID },
  })
}
