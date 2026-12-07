import { readFileSync, statSync } from 'node:fs'
import { accountEmail } from './credentials'
import { accountLink, requireAccountEmail, sendAccountEmail } from './account-email'
import { openDatabase } from './db'
import { provisionControl } from './control-auth'

const input = accountEmail.safeParse(process.argv[2])
const filename = process.argv[3]
if (!input.success || !filename || process.argv[4] !== '--confirm' || process.argv.length!==5)
  throw Error('Usage: npm run platform:admin -- owner@example.edu /absolute/private-code-file --confirm')
if ((process.env.DATABASE_BACKEND==='postgres' || process.env.NODE_ENV==='production') &&
    process.env.BYTERIVAL_CONFIRM_PRODUCTION_ADMIN!=='yes') throw Error('Explicit PostgreSQL provisioning authorization is required.')
if (!filename.startsWith('/') || (statSync(filename).mode & 0o077)!==0) throw Error('Use a private code file with mode 0600.')
const operatorCode=readFileSync(filename,'utf8').trim()
if(!/^[a-f0-9]{32}$/.test(operatorCode)) throw Error('The private file must contain a random 32-character hexadecimal setup code.')
requireAccountEmail()
const db=await openDatabase(undefined,undefined,false)
try {
  const setup=await provisionControl(db,input.data,operatorCode)
  await sendAccountEmail(input.data,'admin-setup',accountLink('/admin/setup',setup.raw),setup.expires)
  console.log('The configured provider accepted the private Super Admin setup email.')
} finally {await db.close()}
