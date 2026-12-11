import { useEffect, useMemo, useState } from 'react'
import CodeMirror, { EditorState } from '@uiw/react-codemirror'
import { EditorView } from '@codemirror/view'
import { cpp } from '@codemirror/lang-cpp'
import { python } from '@codemirror/lang-python'
import { useTranslation } from './i18n'
import type { judgeLanguages } from '../shared/learning-code'

export default function CodeEditor({source,language,onChange}:{
  source:string;language:typeof judgeLanguages[number];onChange:(value:string)=>void
}){
  const {t}=useTranslation()
  const [dark,setDark]=useState(()=>document.documentElement.dataset.theme==='dark')
  const label=t('Code editor')
  const extensions=useMemo(()=>[
    language==='Python'?python():cpp(),
    EditorState.transactionFilter.of(transaction=>transaction.newDoc.length<=16_000?transaction:[]),
    EditorView.contentAttributes.of({'aria-label':label,spellcheck:'false'}),
  ],[language,label])
  useEffect(()=>{
    const root=document.documentElement
    const observer=new MutationObserver(()=>setDark(root.dataset.theme==='dark'))
    observer.observe(root,{attributeFilter:['data-theme']})
    return ()=>observer.disconnect()
  },[])
  return <div className="aurora2-editor"><CodeMirror value={source} extensions={extensions} theme={dark?'dark':'light'}
    minHeight="16rem" indentWithTab={false} onChange={onChange} basicSetup={{lineNumbers:true,autocompletion:false}}/></div>
}
