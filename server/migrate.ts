import { openDatabase } from './db'
openDatabase().connection.close()
console.log('QuizArena database is up to date.')
