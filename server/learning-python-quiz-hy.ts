import type { Question } from '../shared/model'

const functions = [
  ['len', 'վերադարձնում է հաջորդականության տարրերի քանակը'],
  ['sum', 'վերադարձնում է թվերի հաջորդականության տարրերի գումարը'],
  ['min', 'վերադարձնում է հաջորդականության փոքրագույն տարրը'],
  ['max', 'վերադարձնում է հաջորդականության մեծագույն տարրը'],
  ['sorted', 'վերադարձնում է տարրերի նոր դասավորված ցուցակ'],
  ['abs', 'վերադարձնում է թվի բացարձակ արժեքը'],
] as const

const types = [
  {left:'str', right:'տեքստային տող'},
  {left:'int', right:'ամբողջ թիվ'},
  {left:'list', right:'փոփոխելի հերթականություն'},
  {left:'tuple', right:'անփոփոխ հերթականություն'},
  {left:'dict', right:'բանալին և արժեքը կապող հավաքածու'},
  {left:'set', right:'չկրկնվող տարրերի հավաքածու'},
] as const

const pythonList = (values: number[]) => '[' + values.join(', ') + ']'

export function armenianPythonQuestion(kind:Question['type'], variant:number, index:number, difficulty:NonNullable<Question['difficulty']>) {
  const start=2+variant+index+(difficulty==='hard'?12:difficulty==='medium'?6:0)
  const values=[start,start+1,start+2]
  switch(kind){
    case 'single': {
      const length=variant+2
      const source=pythonList(Array.from({length},(_,i)=>start+i))
      return {text:'Ի՞նչ արժեք է վերադարձնում Python-ի `len('+source+')` արտահայտությունը։',
        choices:[length-1,length,length+1,length+2].map(String),correct:[1],
        explanation:source+' ցուցակն ունի '+length+' տարր, ուստի `len`-ը վերադարձնում է '+length+'։'}
    }
    case 'boolean': {
      const position=variant%2
      return {text:'Python-ի '+pythonList(values)+' ցուցակի առաջին տարրի ինդեքսը '+position+' է։',
        truth:position===0,explanation:'Python-ում ցուցակի առաջին տարրի ինդեքսը 0 է, քանի որ ինդեքսավորումը սկսվում է զրոյից։'}
    }
    case 'multiple': {
      const candidates=[start-1,start,start+1,start+2]
      const expression='range('+start+', '+(start+2)+')'
      return {text:'Ո՞ր երկու թվերն է պարունակում Python-ի `'+expression+'` արտահայտությունը։',
        choices:candidates.map(String),correct:[1,2],
        explanation:'Սկզբի '+start+' թիվն ընդգրկվում է, իսկ վերջի '+(start+2)+' թիվը՝ ոչ։ Ստացվում են '+start+' և '+(start+1)+' թվերը։'}
    }
    case 'code': {
      const source=pythonList(values)
      const squares=values.map(value=>value*value)
      const output=pythonList(squares)
      return {text:'Ի՞նչ է արտածում հետևյալ Python կոդը։',code:'print([value ** 2 for value in '+source+'])',language:'Python',
        choices:[String(squares.reduce((sum,value)=>sum+value,0)),source,output,String(squares[2])],correct:[2],
        explanation:'Կոդը հաշվում է յուրաքանչյուր տարրի քառակուսին ու արտածում '+output+' ցուցակը։ Արտածվող արժեքը ցուցակ է։'}
    }
    case 'poll': {
      const topics=['Ցուցակներ','Ցիկլեր','Ֆունկցիաներ','Բառարաններ','Տողեր','Սխալների մշակում']
      return {text:'Python-ի ո՞ր թեման կուզեիք ավելի շատ վարժել։',
        choices:Array.from({length:4},(_,i)=>topics[(variant+i)%topics.length]),
        explanation:'Սա նախընտրության հարց է։ Յուրաքանչյուր տարբերակ ընդունելի ընտրություն է։'}
    }
    case 'puzzle': {
      return {text:'Դասավորեք Python-ի տողերը, որպեսզի `x`-ը սկզբում լինի '+start+', ապա կրկնապատկվի և արտածվի։',
        ordered:['x = '+start,'x = x * 2','print(x)'],
        explanation:'Սկզբում սահմանում ենք `x`-ը, հետո կրկնապատկում այն։ Վերջում `print(x)`-ը արտածում է '+(start*2)+'։'}
    }
    case 'typed': {
      const [name,definition]=functions[variant]
      return {text:'Python-ի ո՞ր ներկառուցված ֆունկցիան '+definition+'։ Գրեք միայն անունը՝ առանց փակագծերի։',
        accepted:[name],explanation:'`'+name+'` ֆունկցիան '+definition+'։'}
    }
    case 'match': {
      const pairs=Array.from({length:3},(_,i)=>types[(variant+i)%types.length])
      return {text:'Համապատասխանեցրեք Python-ի տվյալների տիպերը դրանց նշանակություններին։',pairs,
        explanation:pairs.map(pair=>'`'+pair.left+'`՝ '+pair.right).join(', ')+'։'}
    }
  }
}
