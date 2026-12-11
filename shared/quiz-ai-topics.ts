export const publicQuizTopics = [
  'C programming', 'Python programming', 'JavaScript fundamentals', 'HTML and CSS',
  'Data structures', 'SQL fundamentals', 'Git basics', 'Algebra', 'Geometry',
  'Physics fundamentals', 'Astronomy', 'World geography',
] as const

export function catalogQuizTopic(value: string) {
  const normalized = value.trim().toLowerCase()
  return publicQuizTopics.find(topic => topic.toLowerCase() === normalized)
}
