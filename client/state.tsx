import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api } from './api'
import type { Dashboard, Lecturer, Preferences } from '../shared/model'

type Workspace = {
  user: Lecturer
  data: Dashboard
  refresh: () => void
  signOut: () => Promise<void>
  preferences: (value: Preferences) => Promise<void>
}
export const WorkspaceContext = createContext<Workspace | null>(null)
export function useWorkspace() {
  const result = useContext(WorkspaceContext)
  if (!result) throw new Error('Workspace context is unavailable.')
  return result
}
export function useResource<T>(path: string, revision = 0, preserveOnDisconnect = false) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path })
  const [generation, setGeneration] = useState(0)
  const refresh = useCallback(() => setGeneration((n) => n + 1), [])
  useEffect(() => {
    let active = true
    api<T>(path).then(
      (data) => {
        if (active) setState({ path, data })
      },
      (error) => {
        if (active) setState((prior) => preserveOnDisconnect && error instanceof TypeError && prior.path === path && prior.data
          ? prior : { path, error: error.message })
      },
    )
    return () => {
      active = false
    }
  }, [path, revision, generation, preserveOnDisconnect])
  return { ...(state.path === path ? state : { path }), refresh }
}
