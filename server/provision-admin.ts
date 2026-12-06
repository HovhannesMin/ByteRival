import { accountEmail } from './credentials'
import { openDatabase } from './db'
import { accountEvent } from './account-lifecycle'

const email = accountEmail.safeParse(process.argv[2])
if (!email.success || process.argv[3] !== '--confirm' || process.argv.length !== 4) {
  console.error('Usage: npm run platform:admin -- owner@example.edu --confirm')
  process.exit(1)
}
const postgres = process.env.DATABASE_BACKEND === 'postgres' || process.env.NODE_ENV === 'production'
if (postgres && process.env.BYTERIVAL_CONFIRM_PRODUCTION_ADMIN !== 'yes') {
  console.error('An operator must explicitly authorize provisioning against PostgreSQL.')
  process.exit(1)
}
const db = await openDatabase()
try {
  await db.transaction(async () => {
    const lecturer = await db.one<{id:string}>(`SELECT id FROM lecturers WHERE email=? AND demo=0 AND id<>'auriqade-independent-learners'
      AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='lecturer' AND b.account_id=lecturers.id)`, email.data)
    if (!lecturer) throw new Error('An active operator-created or approved lecturer account is required.')
    if ((await db.run('INSERT INTO platform_admins(lecturer_id,granted) VALUES (?,?) ON CONFLICT(lecturer_id) DO NOTHING',lecturer.id,Date.now())).changes) {
      await db.run('DELETE FROM auth_sessions WHERE lecturer_id=?',lecturer.id)
      await accountEvent(db, null, 'lecturer', lecturer.id, 'administrator-provisioned')
    }
  })
  console.log('Platform administrator access verified.')
} finally { await db.close() }
