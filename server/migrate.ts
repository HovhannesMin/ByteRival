import { openDatabase } from './db'
await (await openDatabase()).close()
console.log('QuizArena database is up to date.')
