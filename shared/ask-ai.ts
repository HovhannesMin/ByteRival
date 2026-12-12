export const askTopics = [
  { id:'python', en:'Understand Python lists', hy:'Հասկանալ Python-ի ցուցակները' },
  { id:'pointers', en:'Understand pointers in C', hy:'Հասկանալ C-ի ցուցիչները' },
  { id:'search', en:'Learn binary search', hy:'Սովորել երկուական որոնումը' },
  { id:'linux', en:'Learn Linux file permissions', hy:'Սովորել Linux-ի ֆայլերի թույլտվությունները' },
  { id:'lesson', en:'Plan a lesson on functions', hy:'Կազմել ֆունկցիաների դասի պլան' },
  { id:'interview', en:'Practice junior interview concepts', hy:'Պատրաստվել սկսնակ ծրագրավորողի հարցազրույցին' },
] as const
export const askAngles = [
  {id:'overview',en:'Explain it',hy:'Բացատրել'},
  {id:'example',en:'Give another example',hy:'Բերել ևս մեկ օրինակ'},
  {id:'practice',en:'Give me a practice exercise',hy:'Տալ վարժություն'},
] as const
export type AskRole = 'student'|'lecturer'|'admin'
export type AskMode = 'public'|'private'
export type AskChat = {id:string;title:string;mode:AskMode;updated:number}
export type AskTurn = {id:string;prompt:string;response:string;provider:string;model:string;created:number}
export type AskAccess = {external?:boolean;public:boolean;private:boolean;restricted:boolean}
