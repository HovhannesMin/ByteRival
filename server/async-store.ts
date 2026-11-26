import { AsyncLocalStorage } from 'node:async_hooks'

export type Value = string | number | bigint | null | Uint8Array
export interface Driver {
  query(sql: string, values: Value[]): Promise<{ rows: unknown[]; changes: number }>
  exec(sql: string): Promise<void>
  close(): Promise<void>
  beginSql: string
  lockSql?: string
  recordQueue?: (ms: number) => void
  acquire?: () => Promise<void>
  release?: () => void
}

// One FIFO lane per application instance, preserving the original SQLite game's
// atomic transition semantics across asynchronous queries. Nested transactions
// use savepoints. Callbacks must await their work sequentially.
export function createStore(driver: Driver) {
  let tail = Promise.resolve()
  const context = new AsyncLocalStorage<{ depth: number; active: boolean }>()
  async function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const current = context.getStore()
    if (current?.active) return work()
    return enqueue(work)
  }
  async function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const queued = driver.recordQueue ? performance.now() : 0
    const previous = tail
    let release!: () => void
    tail = new Promise<void>((resolve) => { release = resolve })
    await previous
    driver.recordQueue?.(performance.now() - queued)
    const state = { depth: 0, active: true }
    try { return await context.run(state, work) }
    finally { state.active = false; release() }
  }
  return {
    exclusive,
    enqueue,
    inLane: () => Boolean(context.getStore()?.active),
    async one<T>(sql: string, ...values: Value[]) {
      return exclusive(async () => (await driver.query(sql, values)).rows[0] as T | undefined)
    },
    async all<T>(sql: string, ...values: Value[]) {
      return exclusive(async () => (await driver.query(sql, values)).rows as T[])
    },
    async run(sql: string, ...values: Value[]) {
      return exclusive(async () => ({ changes: (await driver.query(sql, values)).changes }))
    },
    async exec(sql: string) { return exclusive(() => driver.exec(sql)) },
    async transaction<T>(work: () => Promise<T>): Promise<T> {
      return exclusive(async () => {
        const state = context.getStore()!
        const outer = state.depth === 0
        const savepoint = `qa_savepoint_${state.depth}`
        if (outer) await driver.acquire?.()
        try {
          await driver.exec(outer ? driver.beginSql : `SAVEPOINT ${savepoint}`)
          state.depth++
          try {
            if (outer && driver.lockSql) await driver.exec(driver.lockSql)
            const result = await work()
            await driver.exec(outer ? 'COMMIT' : `RELEASE SAVEPOINT ${savepoint}`)
            return result
          } catch (error) {
            await driver.exec(outer ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${savepoint}`)
            if (!outer) await driver.exec(`RELEASE SAVEPOINT ${savepoint}`)
            throw error
          } finally { state.depth-- }
        } finally { if (outer) driver.release?.() }
      })
    },
    async close() { return exclusive(() => driver.close()) },
  }
}
export type DB = ReturnType<typeof createStore>
