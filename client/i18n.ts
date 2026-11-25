import { useSyncExternalStore } from 'react'
import { armenian } from './armenian'

export type Language = 'en' | 'hy'
const preferenceKey = 'qa.language'
let language: Language = localStorage.getItem(preferenceKey) === 'hy' ? 'hy' : 'en'
const listeners = new Set<() => void>()

document.documentElement.lang = language

export function getLanguage() {
  return language
}

export function setLanguage(next: Language) {
  if (language === next) return
  language = next
  localStorage.setItem(preferenceKey, next)
  document.documentElement.lang = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useTranslation() {
  const locale = useSyncExternalStore(subscribe, getLanguage)
  const t = (message: string, ...values: (string | number)[]) => {
    // Quiz validation reports the question number as part of the message.
    const question = locale === 'hy' && /^Question (\d+) (.+)$/.exec(message)
    if (question) {
      const template = `Question {0} ${question[2]}`
      if (Object.hasOwn(armenian, template)) {
        return armenian[template].replace('{0}', question[1])
      }
    }
    const localized = locale === 'hy' && Object.hasOwn(armenian, message) ? armenian[message] : message
    return localized.replace(/\{(\d+)\}/g, (placeholder, index: string) =>
      values[Number(index)] === undefined ? placeholder : String(values[Number(index)]),
    )
  }
  return { t, language: locale }
}
