import { z } from 'zod'
import { Problem, type DB } from './db'

export const settingsInput = z.strictObject({
  independent: z.boolean(), lecturerApplications: z.boolean(), guests: z.boolean(),
  studentLive: z.boolean(), discovery: z.boolean(), enrollment: z.boolean(), maintenance: z.boolean(),
  roomPlayers: z.number().int().min(2).max(100), studentRooms: z.number().int().min(1).max(5),
})
export type ControlSettings = z.infer<typeof settingsInput>
export function baselineSettings(): ControlSettings {
  return {
    independent:process.env.BYTERIVAL_INDEPENDENT_REGISTRATION==='1',
    lecturerApplications:process.env.BYTERIVAL_LECTURER_APPLICATIONS==='1',
    guests:true,studentLive:true,discovery:true,enrollment:true,maintenance:false,roomPlayers:100,studentRooms:3,
  }
}
export async function controlSettings(db: DB) {
  const row = await db.one<{settings:string}>('SELECT settings FROM control_settings WHERE id=1')
  return row ? settingsInput.parse(JSON.parse(row.settings)) : baselineSettings()
}
export async function allowNewRooms(db: DB) {
  const settings = await controlSettings(db)
  if (settings.maintenance) throw new Problem(503,'ByteRival is under maintenance. New rooms are temporarily unavailable.')
  return settings
}
export const activeGames = "g.phase NOT IN ('COMPLETED','CANCELLED','FINAL_PODIUM') AND g.updated>?"
export const activePractice = "p.phase IN ('lobby','question','reveal') AND p.expires>?"

export async function saveControlSettings(db: DB, values: ControlSettings) {
  const before = await controlSettings(db)
  if (values.maintenance && !before.maintenance) {
    const now = Date.now()
    const live = await db.one<{total:number}>(`SELECT (SELECT count(*) FROM games g WHERE ${activeGames})+
      (SELECT count(*) FROM practice_rooms p WHERE ${activePractice}) AS total`,now-43_200_000,now)
    if (live?.total) throw new Problem(409,'Finish active rooms before enabling maintenance mode.')
  }
  await db.run('INSERT INTO control_settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET settings=excluded.settings', JSON.stringify(values))
}
