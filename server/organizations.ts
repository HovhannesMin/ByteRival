import { required, type DB } from './db'
import type { discoveryModes } from './enrollment'

export async function setGroupDiscovery(db: DB, owner: string, group: string, visibility: typeof discoveryModes[number]) {
  await db.transaction(async () => {
    required(await db.one('SELECT g.id FROM groups g JOIN courses c ON c.id=g.course_id WHERE g.id=? AND c.owner=? AND g.archived=0 AND c.archived=0', group, owner))
    await db.run(`INSERT INTO group_discovery VALUES (?,?) ON CONFLICT(group_id) DO UPDATE SET visibility=excluded.visibility`, group, visibility)
  })
}
