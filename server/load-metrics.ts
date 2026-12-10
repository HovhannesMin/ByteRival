import { timingSafeEqual } from 'node:crypto'
import { createHistogram, monitorEventLoopDelay, performance } from 'node:perf_hooks'

const databaseName = 'quizarena_loadtest'
export const remoteStagingOrigin = /^https:\/\/byterival-beta-staging-[a-z0-9-]+\.onrender\.com$/
export const remoteStagingDatabaseHost = /^dpg-[a-z0-9-]+(?:\.ohio-postgres\.render\.com)?$/

export function requireRemoteStaging(connection: URL, schema: string, origin: string | undefined) {
  if (!origin || !remoteStagingOrigin.test(origin) || !remoteStagingDatabaseHost.test(connection.hostname)
      || connection.pathname !== '/' + databaseName || !/^qa_load_[a-f0-9]{12}$/.test(schema)
      || (process.env.QA_LOAD_KEY ?? '').length < 32)
    throw new Error('Remote staging requires its restricted origin, key and dedicated database.')
}

export function loadDatabaseIdentity() {
  if (process.env.QA_LOAD_LOCAL_SQLITE === '1') {
    const path = process.env.DATABASE_PATH ?? ''
    if (process.env.NODE_ENV !== 'test' || process.env.DATABASE_BACKEND !== 'sqlite' ||
        process.env.BIND_HOST !== '127.0.0.1' || !/^data\/load\/v11_[a-f0-9]{12}\.sqlite$/.test(path))
      throw new Error('Local load testing requires a named disposable SQLite file and loopback binding.')
    return path
  }
  const url = process.env.DATABASE_URL_UNPOOLED
  const schema = process.env.PG_SCHEMA ?? ''
  if (!url || new URL(url).pathname !== '/' + databaseName || !/^qa_load_[a-f0-9]{12}$/.test(schema) ||
      (process.env.NODE_ENV !== 'production' && process.env.DATABASE_BACKEND !== 'postgres'))
    throw new Error('Load staging requires a dedicated load database and a qa_load schema.')
  return schema
}

function stagingKey() {
  const key = process.env.QA_LOAD_KEY
  if (!key) {
    if (process.env.PG_SCHEMA?.startsWith('qa_load_') || process.env.QA_LOAD_LOCAL_SQLITE === '1') throw new Error('Load staging requires QA_LOAD_KEY.')
    return undefined
  }
  if (key.length < 32) throw new Error('Load staging requires a long key.')
  return Buffer.from(key)
}

export function setupLoadMetrics() {
  const key = stagingKey()
  if (!key) return undefined
  const database = loadDatabaseIdentity()
  const db = createHistogram()
  const lane = createHistogram()
  const loop = monitorEventLoopDelay({ resolution: 20 })
  let started = performance.now()
  let cpu = process.cpuUsage()
  let peakRss = process.memoryUsage.rss()
  let packets = 0
  let writes = 0
  let writtenRows = 0
  loop.enable()
  setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage.rss()) }, 100).unref()

  const summarize = (h: typeof db) => ({
    count: h.count,
    p50Ms: h.count ? h.percentile(50) / 1e6 : 0,
    p95Ms: h.count ? h.percentile(95) / 1e6 : 0,
    p99Ms: h.count ? h.percentile(99) / 1e6 : 0,
    maxMs: h.count ? h.max / 1e6 : 0,
  })
  return {
    allowed(header: string | string[] | undefined) {
      if (typeof header !== 'string') return false
      const supplied = Buffer.from(header)
      return supplied.length === key.length && timingSafeEqual(supplied, key)
    },
    reset() {
      started = performance.now()
      cpu = process.cpuUsage()
      peakRss = process.memoryUsage.rss()
      packets = 0
      writes = 0
      writtenRows = 0
      db.reset()
      lane.reset()
      loop.reset()
    },
    recordDb(ms: number) { db.record(Math.max(1, Math.round(ms * 1e6))) },
    recordWrite(rows: number) { writes++; writtenRows += rows },
    recordQueue(ms: number) { lane.record(Math.max(1, Math.round(ms * 1e6))) },
    recordPackets(count: number) { packets += count },
    snapshot() {
      const wallMs = performance.now() - started
      const used = process.cpuUsage(cpu)
      return {
        schema: database,
        wallMs,
        cpuMs: (used.user + used.system) / 1000,
        cpuPercentOneCore: (used.user + used.system) / (10 * wallMs),
        peakRssMiB: Math.max(peakRss, process.memoryUsage.rss()) / 2 ** 20,
        db: { ...summarize(db), writes, writtenRows },
        queue: summarize(lane),
        eventLoopP99Ms: loop.percentile(99) / 1e6,
        statePackets: packets,
      }
    },
  }
}
export type LoadMetrics = NonNullable<ReturnType<typeof setupLoadMetrics>>
