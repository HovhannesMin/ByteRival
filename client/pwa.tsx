import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Download, RefreshCw, WifiOff } from 'lucide-react'
import { useTranslation } from './i18n'
import { useLearningConfiguration } from './learning-context'
import { Modal } from './ui'
import './pwa.css'

type InstallPrompt = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: string }> }
const gamePath = /^\/(?:play|host|student-host|student\/room|guest\/solo)(?:\/|$)/

export function PwaTools() {
  const pwa = useLearningConfiguration()?.pwa
  const { pathname } = useLocation()
  const { language } = useTranslation()
  const text = (en: string, hy: string) => language === 'hy' ? hy : en
  const [prompt, setPrompt] = useState<InstallPrompt>()
  const [installed, setInstalled] = useState(() => matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true)
  const [offline, setOffline] = useState(!navigator.onLine)
  const [reconnected, setReconnected] = useState(false)
  const [guide, setGuide] = useState(false)
  const [waiting, setWaiting] = useState<ServiceWorker>()
  const [deferred, setDeferred] = useState(false)
  const [updated, setUpdated] = useState(false)

  useEffect(() => {
    const events = new AbortController()
    const { signal } = events
    const capture = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt) }
    window.addEventListener('beforeinstallprompt', capture, { signal })
    window.addEventListener('appinstalled', () => { setInstalled(true); setPrompt(undefined) }, { signal })
    let timer: ReturnType<typeof setTimeout> | undefined
    window.addEventListener('offline', () => { setOffline(true); setReconnected(false) }, { signal })
    window.addEventListener('online', () => {
      setOffline(false); setReconnected(true); clearTimeout(timer)
      timer = setTimeout(() => setReconnected(false), 3500)
    }, { signal })
    return () => { events.abort(); clearTimeout(timer) }
  }, [])

  useEffect(() => {
    if (pwa === undefined || !('serviceWorker' in navigator)) return
    if (!pwa) {
      void navigator.serviceWorker.getRegistration('/').then(async registration => {
        const script = registration?.active ?? registration?.waiting ?? registration?.installing
        if (registration && script?.scriptURL === new URL('/byterival-sw.js',location.origin).href)
          await registration.unregister()
        if ('caches' in window)
          for (const key of await caches.keys()) if (key.startsWith('byterival-shell-')) await caches.delete(key)
      }).catch(() => {})
      return
    }
    const events = new AbortController()
    const { signal } = events
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data === 'update-deferred') setDeferred(true)
    }, { signal })
    let controlled = Boolean(navigator.serviceWorker.controller)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (controlled) { setUpdated(true); setWaiting(undefined) }
      controlled = true
    }, { signal })
    void navigator.serviceWorker.register('/byterival-sw.js', { updateViaCache: 'none' }).then(reg => {
      if (signal.aborted) return
      if (reg.waiting) setWaiting(reg.waiting)
      reg.addEventListener('updatefound', () => {
        reg.installing?.addEventListener('statechange', () => {
          if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting)
        }, { signal })
      }, { signal })
    }).catch(() => {})
    return () => events.abort()
  }, [pwa])

  async function install() {
    if (!prompt) { setGuide(true); return }
    setPrompt(undefined)
    try { await prompt.prompt(); if ((await prompt.userChoice).outcome === 'accepted') setInstalled(true) }
    catch { setGuide(true) }
  }

  if (!pwa) return null
  const inGame = gamePath.test(pathname)
  return <>
    {offline && <div className="pwa-network" role="status"><WifiOff size={17} />{text('Offline. Live features need a connection.', 'Անցանց եք։ Ուղիղ գործառույթներին կապ է անհրաժեշտ։')}</div>}
    {(reconnected || (!inGame && (waiting || updated || (!installed && pathname === '/')))) && <aside className="pwa-tools" aria-label="ByteRival">
      {reconnected && <span role="status">{text('Connection restored', 'Կապը վերականգնվեց')}</span>}
      {!inGame && waiting && <button className="secondary button" onClick={() => { setDeferred(false); waiting.postMessage('apply-update') }}><RefreshCw size={16} />{text('Apply update', 'Կիրառել թարմացումը')}</button>}
      {!inGame && updated && <button className="secondary button" onClick={() => location.reload()}>{text('Reload for the update', 'Վերբեռնել թարմացումը')}</button>}
      {!inGame && waiting && deferred && <span role="status">{text('Finish active games in all tabs first.', 'Նախ ավարտեք բաց խաղերը բոլոր ներդիրներում։')}</span>}
      {!inGame && !installed && pathname === '/' && <button className="secondary button" onClick={() => void install()}><Download size={16} />{text('Install ByteRival', 'Տեղադրել ByteRival-ը')}</button>}
    </aside>}
    {guide && <Modal title={text('Install ByteRival', 'Տեղադրել ByteRival-ը')} close={() => setGuide(false)}>
      <div className="pwa-install-intro"><img src="/brand/byterival-icon-192.png" width="64" height="64" alt=""/>
        <div><strong>ByteRival</strong><p>{text('Open ByteRival directly from your Home Screen. Classroom games and AI need an internet connection.',
          'Բացեք ByteRival-ը հիմնական էկրանից։ Դասարանային խաղերի և AI-ի համար անհրաժեշտ է ինտերնետ կապ։')}</p></div>
      </div>
      <ul className="pwa-install-platforms">
        <li>{text('iPhone or iPad · Safari → Share → Add to Home Screen.', 'iPhone կամ iPad · Safari → Share → Add to Home Screen։')}</li>
        <li>{text('Android · Chrome menu → Install app or Add to Home screen.', 'Android · Chrome → Install app կամ Add to Home screen։')}</li>
        <li>{text('Desktop · Use the install button in Chrome or Edge’s address bar.', 'Համակարգիչ · Օգտագործեք Chrome-ի կամ Edge-ի հասցեի տողի տեղադրման կոճակը։')}</li>
      </ul>
    </Modal>}
  </>
}
