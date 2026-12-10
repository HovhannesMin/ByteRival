import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { closedLearningFlags, type LearningFlags } from '../shared/learning-modules'

const Context = createContext<LearningFlags>(closedLearningFlags)
export const useLearningFlags = () => useContext(Context)

export function LearningProvider({ children }: { children: ReactNode }) {
  const [flags, setFlags] = useState(closedLearningFlags)
  useEffect(() => {
    let active = true
    function refresh() {
      void api<LearningFlags>('/learning/features').then(value => { if (active) setFlags(value) }).catch(() => {})
    }
    refresh()
    window.addEventListener('online', refresh)
    return () => { active = false; window.removeEventListener('online', refresh) }
  }, [])
  return <Context.Provider value={flags}>{children}</Context.Provider>
}
