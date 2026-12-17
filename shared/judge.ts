import { z } from 'zod'
import { judgeLanguages } from './learning-code'
export const language = z.enum(judgeLanguages)
export type Language = z.infer<typeof language>
export const comparison = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('exact') }),
  z.object({ mode: z.literal('lines') }),
  z.object({ mode: z.literal('tokens') }),
  z.object({ mode: z.literal('numeric'), epsilon: z.number().positive().max(0.01) }),
])
export type Policy = z.infer<typeof comparison>
export const maxBattleSeats = 50
export const maxQueue = 60
export const battleSeats = (cfg: { seats: number; queue: number; daily: number }) =>
  Math.min(maxBattleSeats, cfg.seats, cfg.queue, cfg.daily)
export const options = z.strictObject({
  enabled: z.boolean(),
  daily: z.number().int().min(1).max(5000),
  perMinute: z.number().int().min(1).max(12),
  queue: z.number().int().min(1).max(maxQueue),
  seats: z.number().int().min(2).max(maxBattleSeats),
  maxTests: z.number().int().min(2).max(22),
  maxSource: z.number().int().min(200).max(16000),
  maxOutput: z.number().int().min(512).max(8192),
})
export type Job = {
  id: string
  version: string | null
  room: string | null
  kind: string
  language: Language
  position?: number | null
  received: number
  status: string
  passed: number | null
  total: number | null
  diagnostic: string | null
  duration: number | null
  source?: string
  stdin?: string
  card?: number
}
export const caseSchema = z.object({ input: z.string().max(4096), output: z.string().max(4096) })
export const exercise = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,110}$/),
  title: z.string().min(2).max(140),
  hy: z.string().max(180),
  description: z.string().min(3).max(5000),
  armenian: z.string().max(5000),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  topic: z.string().max(80),
  constraints: z.string().max(650),
  input: z.string().max(650),
  examples: z.array(caseSchema).min(1).max(5),
  hidden: z.array(caseSchema).min(1).max(17),
  ms: z.number().int().min(500).max(2500),
  mb: z.number().int().min(64).max(128),
  policy: comparison.default({ mode: 'lines' }),
})
export type Exercise = z.infer<typeof exercise>
export type IndexEntry = {
  slug: string
  title: string
  version: string
  difficulty: string
  topic: string
}
export type Status = {
  ready: boolean
  reason: string
  pin: string
  cfg: z.infer<typeof options>
  catalog: IndexEntry[]
}
export type Dashboard = Status & {
  rateLimited: number
  busy: boolean
  last: number | null
  daily: number
  counts: { status: string; n: number; latency: number | null }[]
}
export const jobRequest = z.strictObject({
  request: z.uuid(),
  language,
  source: z
    .string()
    .max(16000)
    .refine((s) => !!s.trim() && !s.includes('\0')),
  stdin: z.string().max(4096),
  kind: z.enum(['run', 'submit']),
  version: z.string().length(64).optional(),
  room: z.uuid().optional(),
  card: z.number().int().min(0).max(10).optional(),
})
export type Ticket = z.infer<typeof jobRequest>
export const pending = (v: string) => v === 'Running' || v === 'Queued'
