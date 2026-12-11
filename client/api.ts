import { getLanguage } from './i18n'

export async function api<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,signal,
    headers: data === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(payload?.error || 'The server could not complete this request.')
  return payload as T
}

export function upload(file: File, progress?: (percent: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', '/api/upload')
    request.timeout = 15_000
    request.responseType = 'json'
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) progress?.(Math.round(event.loaded / event.total * 100))
    }
    request.onload = () => {
      const response = request.response as { url?: string; error?: string } | null
      if (request.status === 201 && response?.url) resolve(response.url)
      else reject(new Error(response?.error ?? 'Could not upload the image.'))
    }
    request.onerror = request.ontimeout = () => reject(new Error('The media request could not complete.'))
    request.send(file)
  })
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
