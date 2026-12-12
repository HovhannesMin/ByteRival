import { z } from 'zod'
import type { DB } from './db'

export const askSettingsInput=z.strictObject({
  enabled:z.boolean(),students:z.boolean(),independent:z.boolean(),lecturers:z.boolean(),admin:z.boolean(),
  dailyUser:z.number().int().min(1).max(50),dailyTotal:z.number().int().min(1).max(1000),
  retentionDays:z.number().int().min(1).max(90),
})
export async function askSettings(db:DB) {
  const stored=await db.one<{value:string}>("SELECT value FROM learning_settings WHERE key='ask-ai'")
  if(stored)return askSettingsInput.parse(JSON.parse(stored.value))
  return {enabled:process.env.NODE_ENV!=='production'&&process.env.BYTERIVAL_PREVIEW_MODULES==='1',
    students:true,independent:true,lecturers:true,admin:true,dailyUser:5,dailyTotal:20,retentionDays:30}
}
