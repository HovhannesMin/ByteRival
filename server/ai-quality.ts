// Reproduce with scripts/benchmark-learning.ts. Each locale has eight factual
// checks plus one language check. These observations are not general accuracy.
export const measuredModels:Record<string,{en:number;hy:number;code:number;latency:number;armenian:boolean}>={
  'openai/gpt-oss-20b':{en:9,hy:8,code:3,latency:860,armenian:false},
  '@cf/google/gemma-4-26b-a4b-it':{en:8,hy:8,code:2,latency:3321,armenian:true},
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast':{en:8,hy:8,code:2,latency:6664,armenian:true},
}
export const strategies=['balanced','auto','quality','fastest','conserve','structured','coding','manual'] as const
export type Strategy=typeof strategies[number]
type Signals={success:number; latency:number|null;remaining:number; model:string;armenian:boolean}

export function rankModel(strategy:Strategy,s:Signals) {
  const sample=measuredModels[s.model]
  const latency=s.latency??sample?.latency
  const speed=latency===undefined ? .5:1/(1+latency/3000)
  const coding=sample?sample.code/3:.5
  const language=sample&&s.armenian?Number(sample.armenian):1
  const quality=sample?(s.armenian?sample.hy:sample.en)/9:.5
  const verified=quality*.6+language*.15+s.success*.25
  switch(strategy){
    case 'manual':return 0
    case 'coding':return coding*.65+verified*.35
    case 'fastest':return speed*.8+s.success*.2
    case 'quality':return verified
    case 'conserve':return s.remaining*.75+verified*.25
    case 'structured':return s.success*.75+quality*.25
    case 'auto':return verified*.6+speed*.15+s.success*.15+s.remaining*.1
    case 'balanced':return verified*.5+speed*.25+s.success*.15+s.remaining*.1
  }
}
