import { openDatabase } from './db'
await (await openDatabase()).close()
console.log('ByteRival database is up to date.')
