export type PersonalRecord = {
  slug: string
  attempts: number
  accepted: number
  first_solved: number | null
  last_solution: string | null
}
export type Progress = {
  records: PersonalRecord[]
  bookmarks: string[]
  versions: { slug: string; version: string }[]
  restricted: boolean
}
export type PersonalJob = {
  id: string
  version: string
  received: number
  ordinal: number
  language: import('./judge').Language
  status: string
  passed: number | null
  total: number | null
  duration: number | null
  retained: number
}
export const problemState = (r?: PersonalRecord) =>
  r?.accepted ? 'solved' : r?.attempts ? 'attempted' : 'todo'
