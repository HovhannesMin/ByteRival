import { useLocation } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { useTranslation } from './i18n'
import { useResource } from './state'
import './platform-notices.css'

type Announcement={id:string;title:string;title_hy:string;message:string;message_hy:string}
function Announcements({ context }:{context:string}) {
  const {language,t}=useTranslation()
  const result=useResource<Announcement[]>('/announcements?context='+context)
  if(!result.data?.length) return null
  return <aside className="platform-notices" aria-label={t('Announcements')}>
    {result.data.map(item=><article key={item.id}>
      <Bell size={18} aria-hidden/><div><strong>{language==='hy'&&item.title_hy?item.title_hy:item.title}</strong>
        <p>{language==='hy'&&item.message_hy?item.message_hy:item.message}</p></div>
    </article>)}
  </aside>
}
export function PlatformNotices() {
  const {pathname}=useLocation()
  if(/^\/(admin|platform-admin|play\/|host\/|student-host\/|student\/room\/|guest\/solo\/|account\/)/.test(pathname)) return null
  const context=pathname.startsWith('/student')?'student':/^\/(guest|join)/.test(pathname)?'guest':'lecturer'
  return <Announcements context={context}/>
}
