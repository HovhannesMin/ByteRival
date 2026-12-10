import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { closedLearningFlags, type LearningFlags } from '../shared/learning-modules'

const Context = createContext<LearningFlags | null>(null)
export const useLearningConfiguration = () => useContext(Context)
export const useLearningFlags = () => useLearningConfiguration() ?? closedLearningFlags

export function LearningProvider({ children }: { children: ReactNode }) {
  const [flags, setFlags] = useState<LearningFlags | null>(null)
  useEffect(() => {
    let active = true
    function refresh() {
      void api<LearningFlags>('/learning/features').then(value => { if (active) setFlags(value) }).catch(() => {})
    }
    refresh()
    window.addEventListener('online', refresh)
    window.addEventListener('byterival-learning-settings',refresh)
    return () => {
      active = false
      window.removeEventListener('online', refresh)
      window.removeEventListener('byterival-learning-settings',refresh)
    }
  }, [])
  return <Context.Provider value={flags}>{children}</Context.Provider>
}
