import { openDatabase } from './db'
await (await openDatabase()).close()
console.log('Auriqade database is up to date.')
