import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { textField } from '../shared/model'
import { addOfficialCourses } from './academy'
import { id, openDatabase, passwordHash } from './db'

const input = z
  .tuple([
    z
      .email()
      .max(200)
      .transform((email) => email.toLowerCase()),
    textField(),
  ])
  .safeParse(process.argv.slice(2))

if (!input.success) {
  console.error('Usage: npm run lecturer:create -- lecturer@example.edu "Lecturer Name"')
  process.exit(1)
}

const [email, name] = input.data
const password = randomBytes(18).toString('base64url')
const db = (await openDatabase())
try {
  await db.transaction(async () => {
    if ((await db.one('SELECT id FROM lecturers WHERE email=?', email))) {
      throw new Error('A lecturer account with this email already exists.')
    }
    const owner = id()
    await db.run(
      'INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)',
      owner,
      email,
      name,
      passwordHash(password),
    )
    await addOfficialCourses(db, owner)
  })
  console.log(`Email     ${email}\nPassword  ${password}`)
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
} finally {
  await db.close()
}
