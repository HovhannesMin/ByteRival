import { Problem } from './db'
import type { ExecutionLanguage } from '../shared/execution-provider'
import { practiceTemplate, isPracticeInput } from '../shared/practice-template'

// The public endpoint logs requests. Only the byte-for-byte bounded exercise
// template with a single small arithmetic expression can leave this server.
// Reject everything outside this grammar. Never eval or run any part locally.
function invalid():never { throw new Problem(400,'Only edit the result expression in the public practice template.') }

function checkExpression(value:string,language:ExecutionLanguage){
  if(!value.length||value.length>140||/[^a-z0-9 +*<>=!?:()-]/.test(value)||/(\+\+|--|\*\*|->)/.test(value))invalid()
  const tokens=value.match(/[a-z]+|\d+|==|!=|>=|<=|[^ ]/g)??[]
  if(tokens.length>44||tokens.filter(x=>x==='*').length>1)invalid()
  let i=0
  function eat(token:string){if(tokens[i]!==token)return false;i++;return true}
  function atom():void {
    if(eat('-')){atom();return}
    if(eat('abs')){
      if(!eat('('))invalid()
      arithmetic()
      if(!eat(')'))invalid()
    }else if(eat('(')){
      comparison()
      if(!eat(')'))invalid()
    }else if(!eat('a')&&!eat('b')&&!/^(?:0|[1-9]\d{0,2})$/.test(tokens[i++]??''))invalid()
  }
  function arithmetic(){atom();while(eat('+')||eat('-')||eat('*'))atom()}
  function comparison(){
    arithmetic()
    if(['<','>','==','!=','>=','<='].includes(tokens[i])){i++;arithmetic()}
  }
  comparison()
  if(language==='Python'&&eat('if')){
    comparison()
    if(!eat('else'))invalid()
    comparison()
  }else if(language!=='Python'&&eat('?')){
    comparison()
    if(!eat(':'))invalid()
    comparison()
  }
  if(i!==tokens.length)invalid()
}
export function assertWandboxProgram(language:ExecutionLanguage,source:string,input:string){
  if(!isPracticeInput(input))throw new Problem(400,'Use two integers between -100000 and 100000 separated by a space.')
  for(const words of [false,true]){
    const [start,end]=practiceTemplate(language,words,'@').split('@')
    if(source.startsWith(start)&&source.endsWith(end)){
      const expression=source.slice(start.length,-end.length)
      checkExpression(expression,language)
      if(source===practiceTemplate(language,words,expression))return
    }
  }
  invalid()
}
