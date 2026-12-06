import { addOfficialCourses } from '../server/academy'
import { openDatabase, id } from '../server/db'
import { digestPassword } from '../server/credentials'

if (process.env.NODE_ENV !== 'development' || process.env.DATABASE_BACKEND !== 'sqlite' ||
    process.env.BYTERIVAL_AUTH_LOCAL_FIXTURE !== '1' || !process.env.DATABASE_PATH?.includes('byterival-auth-review.'))
  throw new Error('Start the isolated authentication preview first.')
const db = await openDatabase()
const password = await digestPassword('ByteRival-local-review-2026')
try {
  await db.transaction(async () => {
    const owner = id()
    await db.run('INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)',
      owner,'owner@byterival-preview.invalid','Preview Owner',password)
    await db.run('INSERT INTO platform_admins(lecturer_id,granted) VALUES (?,?)',owner,Date.now())
    await addOfficialCourses(db,owner)
  })
} finally { await db.close() }
