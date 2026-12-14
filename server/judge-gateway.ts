import { z } from 'zod'
import { judgeResults } from '../shared/learning-code'
import type { Exercise, Language, Policy } from '../shared/judge'
import { boundedJson } from './multi-ai'
import { equalOutput } from './execution'

export const pin = 'wasi-51+clang-8.0.1+python-3.15.2-v1'
export function compare(actual: string, expected: string, policy: Policy) {
  if (policy.mode === 'exact') return actual === expected
  if (policy.mode === 'lines') return equalOutput(actual, expected)
  const a = actual.trim().split(/\s+/),
    b = expected.trim().split(/\s+/)
  const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
  return (
    a.length === b.length &&
    b.every((s, i) =>
      policy.mode === 'tokens'
        ? s === a[i]
        : numeric.test(s) &&
          numeric.test(a[i]) &&
          Number.isFinite(+s) &&
          Number.isFinite(+a[i]) &&
          Math.abs(+a[i] - +s) <= policy.epsilon,
    )
  )
}
const row = z.object({
  status: z.enum(judgeResults),
  stdout: z.string().max(8192).optional(),
  stderr: z.string().max(8192).optional(),
  exit: z.number().nullable().optional(),
  wall: z.number().finite().nonnegative().optional(),
})
export type Execution = { lang: Language; source: string; inputs: string[]; ms: number; mb: number }
export interface Gateway {
  pin: string
  healthy: boolean
  probe(): Promise<boolean>
  execute(work: Execution): Promise<z.infer<typeof row>[]>
}
export class Wasi implements Gateway {
  pin = pin
  healthy = false
  private verified = false
  retryAt = 0
  private async post(path: string, body: unknown) {
    const key = process.env.BR_WASI_KEY
    if (!key || key.length < 48) throw Error('Missing worker')
    const r = await fetch('http://127.0.0.1:54829/' + path, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(path === 'status' ? 3500 : 45000),
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!r.ok) {
      if (r.status === 429) {
        const retry = r.headers.get('retry-after') || ''
        const ms = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()
        if (Number.isFinite(ms)) this.retryAt = Math.max(this.retryAt, Date.now() + Math.max(0, ms))
      }
      await r.body?.cancel()
      throw Error('Unavailable')
    }
    const result = z
      .object({ pin: z.literal(pin), rows: z.array(row).min(1).max(22).optional() })
      .parse(await boundedJson(r, 2500000))
    return result
  }
  async probe() {
    if (Date.now() < this.retryAt) return false
    try {
      await this.post('status', {})
      if (!this.verified) {
        const sample: Exercise = {
          slug: 'check',
          title: 'Sum',
          hy: '',
          description: 'Sum',
          armenian: '',
          constraints: '',
          input: '',
          difficulty: 'easy',
          topic: 'Arithmetic',
          examples: [{ input: '22 20', output: '42' }],
          hidden: [{ input: '-3 3', output: '0' }],
          ms: 2000,
          mb: 96,
          policy: { mode: 'lines' },
        }
        const source = 'print(sum(map(int,input().split())))'
        const good = await evaluate(this, 'Python', source, '', sample, 8192)
        const bad = await evaluate(this, 'Python', 'print(42)', '', sample, 8192)
        if (good.status !== 'Accepted' || bad.status !== 'Wrong Answer' || bad.passed !== 1)
          throw Error('Self-check failed')
        this.verified = true
        console.info(
          JSON.stringify({
            event: 'judge_ready',
            compilers: ['C', 'C++', 'Python'],
            positive: good.status,
            negative: bad.status,
          }),
        )
      }
      this.healthy = true
    } catch {
      this.down()
    }
    return this.healthy
  }
  down() {
    this.verified = false
    this.healthy = false
    this.retryAt = Math.max(this.retryAt, Date.now() + 6000)
  }
  async execute(work: Execution) {
    const { rows } = await this.post('judge', work)
    if (
      !rows ||
      rows.length > work.inputs.length ||
      rows.some((v, i) =>
        v.status === 'Accepted'
          ? v.stdout === undefined || v.exit !== 0
          : i !== rows.length - 1 || v.status === 'Internal Judge Error' || v.status === 'Wrong Answer',
      ) ||
      (rows.length !== work.inputs.length && rows.at(-1)?.status === 'Accepted')
    )
      throw Error('Invalid worker reply')
    return rows
  }
}
export const wasi = new Wasi()
export async function evaluate(
  provider: Gateway,
  language: Language,
  source: string,
  stdin: string,
  b: Exercise | null,
  cap: number,
) {
  const cases = b ? [...b.examples, ...b.hidden] : [{ input: stdin, output: '' }]
  const rows = await provider.execute({
    lang: language,
    source,
    inputs: cases.map((c) => c.input),
    ms: b?.ms ?? 2000,
    mb: b?.mb ?? 96,
  })
  if (
    !rows.length ||
    rows.some((r) => r.status === 'Internal Judge Error' || r.status === 'Wrong Answer') ||
    rows.length > cases.length ||
    (rows.length < cases.length && rows.at(-1)?.status === 'Accepted')
  )
    throw Error('Incomplete execution')
  let passed = 0,
    status = b ? 'Accepted' : 'Executed'
  for (const [i, r] of rows.entries()) {
    if (r.status !== 'Accepted') {
      status = r.status
      break
    }
    if (Buffer.byteLength(r.stdout!) > cap || Buffer.byteLength(r.stderr || '') > cap) {
      status = 'Output Limit Exceeded'
      break
    }
    if (b && !compare(r.stdout!, cases[i].output, b.policy)) {
      status = 'Wrong Answer'
      break
    }
    if (b) passed++
  }
  if (status === 'Accepted' && passed !== cases.length) throw Error('Incomplete')
  // No stdout, stderr, actual test input, per-test timing or expected output on submission.
  return {
    status,
    passed,
    total: b ? cases.length : 0,
    diagnostic: b
      ? null
      : JSON.stringify({
          ...rows[0],
          stdout: rows[0].stdout?.slice(0, cap),
          stderr: rows[0].stderr?.slice(0, cap),
        }),
  }
}
