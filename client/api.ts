import { getLanguage } from './i18n'

export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: data === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(payload?.error || 'The server could not complete this request.')
  return payload as T
}

export async function upload(file: File) {
  const response = await fetch('/api/upload', {
    method: 'POST',
    headers: { 'Content-Type': file.type },
    body: file,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Could not upload the image.')
  return result.url as string
}
export const uid = () => {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('')
}
export const number = (value: number) => new Intl.NumberFormat(getLanguage()).format(Math.round(value))
export const date = (value: number | string) =>
  new Intl.DateTimeFormat(getLanguage(), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Asia/Yerevan',
  }).format(new Date(value))
export const percent = (value: number) => `${Math.round(value * 100)}%`
export const saveFile = (name: string, text: string, type = 'text/csv') => {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
