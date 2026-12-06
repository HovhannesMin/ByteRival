import { setTimeout as sleep } from 'node:timers/promises'
import type { DB } from './db'

export type Outcome<T> = { value: T } | { error: Error }

// Reserve a position in the database lane on the first request. The short
// collection window shares a transaction without moving the whole burst behind
// host actions or timer transitions already queued after that first request.
export function roomBatch<Input, Output>(
  db: DB,
  work: (key: string, inputs: Input[]) => Promise<Outcome<Output>[]>,
) {
  type Entry = {
    input: Input
    resolve: (value: Output) => void
    reject: (error: unknown) => void
  }
  const waiting = new Map<string, { entries: Entry[]; until: number }>()
  async function collect(key: string, input: Input) {
    // Bulk seed and import work can already own the lane. Queuing behind
    // that transaction would make it wait on itself.
    if (db.inLane()) {
      const [result] = await work(key, [input])
      if ('error' in result) throw result.error
      return result.value
    }
    return new Promise<Output>((resolve, reject) => {
      const entry = { input, resolve, reject }
      const pending = waiting.get(key)
      if (pending && pending.entries.length < 128 && performance.now() < pending.until) {
        pending.entries.push(entry)
        return
      }
      const batch = { entries: [entry], until: performance.now() + 16 }
      waiting.set(key, batch)
      void db.enqueue(async () => {
        const remaining = batch.until - performance.now()
        if (remaining > 0) await sleep(Math.ceil(remaining))
        if (waiting.get(key) === batch) waiting.delete(key)
        const results = await work(key, batch.entries.map((item) => item.input))
        for (const [index, result] of results.entries()) {
          if ('error' in result) batch.entries[index].reject(result.error)
          else batch.entries[index].resolve(result.value)
        }
      }).catch((error) => {
        for (const item of batch.entries) item.reject(error)
      })
    })
  }
  return Object.assign(collect, { seal: (key: string) => waiting.delete(key) })
}
