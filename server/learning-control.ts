import { providerInput, checkSwitch, executionStatus } from './execution'
import { pruneBattles } from './code-battle'
import { z } from 'zod'
import { aiProvider, aiSettings, aiSettingsInput } from './learning-ai'
import { careerInput, careerOptions, pruneInterviews } from './learning-interview'
import { judgeConfigured, judgeLimits, judgeSettings, pruneCoding } from './learning-code'
import { learningFlags } from './learning-modules'
import { learningModules } from '../shared/learning-modules'
import type { DB } from './db'
import { aiRouting, aiRoutingInput, multiAiStatus } from './multi-ai'
import { askSettings, askSettingsInput } from './learning-ask-settings'
import { pruneAskChats } from './learning-ask'

const flagsInput = z.strictObject({pwa:z.boolean(),analytics:z.boolean(),quizAi:z.boolean(),interview:z.boolean(),code:z.boolean()})
export const learningControlInput = z.strictObject({
  execution:providerInput.optional(), flags:flagsInput, ai:aiSettingsInput, routing:aiRoutingInput.optional(), careers:careerInput, judge:judgeLimits,
  askAi:askSettingsInput.optional(),confirm:z.literal(true),reason:z.string().trim().min(5).max(240),
})
export async function changeLearningSettings(db:DB,input:z.infer<typeof learningControlInput>) {
  await checkSwitch(db,input.execution,input.flags.code)
  for(const module of learningModules)
    await db.run(`INSERT INTO learning_module_flags VALUES (?,?) ON CONFLICT(module)
     DO UPDATE SET enabled=excluded.enabled`,module,Number(input.flags[module]))
  for(const [key,value] of Object.entries({...(input.execution?{execution:input.execution}:{}),ai:input.ai,careers:input.careers,judge:input.judge,...(input.askAi?{'ask-ai':input.askAi}:{}),...(input.routing?{'multi-ai':input.routing}:{})}))
    await db.run('INSERT INTO learning_settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,JSON.stringify(value))
}
export async function learningControl(db:DB) {
  const cutoff=Date.now()-30*86_400_000
  const [flags,ai,careers,judge,usage,coding,interviews,mastery,problems,routing,providers,askAi]=await Promise.all([
    learningFlags(db),aiSettings(db),careerOptions(db),judgeSettings(db),
    db.all<{purpose:string;model:string;status:string;requests:number;input_tokens:number|null;output_tokens:number|null;cost_microusd:number|null}>(`
      SELECT purpose,model,status,count(*) AS requests,sum(input_tokens) AS input_tokens,
      sum(output_tokens) AS output_tokens,sum(cost_microusd) AS cost_microusd
      FROM learning_ai_usage WHERE created>? GROUP BY purpose,model,status ORDER BY requests DESC LIMIT 36`,cutoff),
    db.all<{status:string;total:number}>("SELECT status,count(*) AS total FROM coding_submissions WHERE status IN ('Queued','Running') OR created>? GROUP BY status ORDER BY status",cutoff),
    db.all<{state:string;total:number}>('SELECT state,count(*) AS total FROM learning_interviews WHERE updated>? GROUP BY state ORDER BY state',cutoff),
    db.one<{attempts:number;learners:number}>('SELECT coalesce(sum(attempts),0) AS attempts,count(DISTINCT student_id) AS learners FROM learning_mastery'),
    db.all<{id:string;title:string;slug:string;difficulty:string;status:string}>(
      'SELECT id,title,slug,difficulty,status FROM coding_problems ORDER BY updated DESC,id LIMIT 50'),
    aiRouting(db),multiAiStatus(db),askSettings(db),
  ])
  const transitions=await db.all<{source:string;destination:string;reason:string;attempts:number;recovered:number}>(`
    SELECT a.provider AS source,b.provider AS destination,a.status AS reason,
      count(*) AS attempts,sum(CASE WHEN b.status='complete' THEN 1 ELSE 0 END) AS recovered
    FROM learning_ai_attempts a JOIN learning_ai_attempts b ON a.usage_id=b.usage_id AND a.id<>b.id
    WHERE a.created>=? AND a.status NOT IN ('complete','reserved','cancelled')
      AND (a.created<b.created OR (a.created=b.created AND b.status='complete'))
    GROUP BY a.provider,b.provider,a.status ORDER BY attempts DESC LIMIT 30`,cutoff)
  return {execution:await executionStatus(db),flags,ai,routing,providers,transitions,askAi,careers,judge,usage,coding,interviews,mastery,problems,provider:aiProvider('quiz',true,routing,true),judgeConfigured:judgeConfigured()}
}

export function startLearningRetention(db:DB) {
  const timer=setInterval(()=>{
    const now=Date.now()
    void (async()=>{
      await pruneInterviews(db,now)
      await pruneAskChats(db,now)
      await pruneCoding(db,now)
      await pruneBattles(db,now)
      await db.run(`DELETE FROM learning_practice_mistakes WHERE room_id IN (SELECT id FROM practice_rooms
        WHERE completed<=? AND EXISTS(SELECT 1 FROM learning_practice_mistakes m WHERE m.room_id=practice_rooms.id)
        ORDER BY completed LIMIT 250)`,now-90*86_400_000)
      await db.run('DELETE FROM learning_ai_usage WHERE id IN (SELECT id FROM learning_ai_usage WHERE created<=? ORDER BY created LIMIT 250)',
        now-120*86_400_000)
    })().catch(()=>console.warn(JSON.stringify({event:'learning_retention_unavailable'})))
  },3600_000)
  timer.unref()
  return ()=>clearInterval(timer)
}
