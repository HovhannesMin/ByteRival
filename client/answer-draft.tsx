import { useEffect, useRef, useState } from 'react'
import type { AnswerInput, AnswerReceipt, PartialCredit, SavedAnswer } from '../shared/answer-policy'
import { useTranslation } from './i18n'
import './answer-draft.css'

type Update = AnswerInput & { round: number; revision: number }
type View = { selected?: string[]; status: 'idle' | 'saving' | 'saved' | 'waiting' | 'error' | 'synced' }
type DraftOptions = {
  round: number; question: string; active: boolean; connected?: boolean; saved?: SavedAnswer
  send: (input: Update) => Promise<AnswerReceipt>
}

// One in-flight revision and one current intent. A retry always carries the original revision.
export function useAnswerDraft(options: DraftOptions) {
  const [view, setView] = useState<View>(() => ({
    selected: options.saved?.selected, status: options.saved?.selected.length ? 'saved' : 'idle',
  }))
  const latest = useRef(options)
  latest.current = options
  const record = useRef({
    revision: options.saved?.revision ?? 0, edit: 0, pending: undefined as string[] | undefined,
    request: undefined as { input: Update; edit: number } | undefined, busy: false, attempts: 0,
  })
  const live = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const online = () => navigator.onLine && latest.current.connected !== false

  const pump = useRef<() => void>(() => {})
  pump.current = async () => {
    const state = record.current
    const { active, send, question, round } = latest.current
    if (!live.current || !active || state.busy || state.attempts >= 3) return
    if (!online()) {
      if (state.pending || state.request) setView((prior) => ({ ...prior, status: 'waiting' }))
      return
    }
    if (!state.request && state.pending) {
      state.request = { input: { question, round, revision: state.revision + 1, selected: state.pending }, edit: state.edit }
      state.pending = undefined
    }
    const request = state.request
    if (!request) return
    state.busy = true
    setView((prior) => prior.status === 'saving' ? prior : { ...prior, status: 'saving' })
    try {
      const receipt = await send(request.input)
      if (!live.current || !latest.current.active) return
      state.request = undefined
      state.attempts = 0
      state.revision = receipt.revision
      if (request.edit === state.edit) {
        setView({ selected: receipt.selected, status: receipt.stale ? 'synced' : receipt.selected.length ? 'saved' : 'idle' })
      }
    } catch {
      if (!live.current || !latest.current.active) return
      state.attempts++
      setView((prior) => ({ ...prior, status: online() ? state.attempts >= 3 ? 'error' : 'saving' : 'waiting' }))
      if (online() && state.attempts < 3) timer.current = window.setTimeout(() => pump.current(), 250 * state.attempts)
      return
    } finally { state.busy = false }
    pump.current()
  }
  const retry = () => {
    record.current.attempts = 0
    window.clearTimeout(timer.current)
    pump.current()
  }
  const reconnect = useRef(retry)
  reconnect.current = retry
  useEffect(() => {
    live.current = true
    const refresh = () => reconnect.current()
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      live.current = false
      window.clearTimeout(timer.current)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [])
  useEffect(() => { reconnect.current() }, [options.active, options.connected])
  useEffect(() => {
    const state = record.current
    const saved = options.saved
    if (!saved || saved.revision <= state.revision || state.request || state.pending) return
    state.revision = saved.revision
    setView({ selected: saved.selected, status: saved.selected.length ? 'saved' : 'idle' })
  }, [options.saved])
  function change(selected: string[]) {
    if (!latest.current.active) return
    record.current.edit++
    record.current.pending = selected
    setView({ selected, status: online() ? 'saving' : 'waiting' })
    retry()
  }
  return { ...view, change, retry }
}
export type AnswerDraft = ReturnType<typeof useAnswerDraft>

export function AnswerSaveStatus({ draft }: { draft: AnswerDraft }) {
  const { t } = useTranslation()
  const labels = {
    idle: 'You can edit your answer until time runs out.',
    saving: 'Saving answer…',
    saved: 'Answer saved automatically. You can still edit it.',
    waiting: 'Connection lost. Waiting to save your changes…',
    error: 'Your latest change could not be saved.',
    synced: 'Your answer was updated in another tab. The saved answer is shown.',
  }
  return <div className="answer-save-status" data-status={draft.status}>
    <span role="status">{t(labels[draft.status])}</span>
    {draft.status === 'error' && <button type="button" className="text-button" onClick={draft.retry}>{t('Retry saving')}</button>}
  </div>
}

export function PartialFeedback({ partial }: { partial: PartialCredit }) {
  const { t } = useTranslation()
  return <>{t('{0} of {1} correct answers selected · {2} points', partial.selectedCorrect, partial.totalCorrect, partial.points)}</>
}
