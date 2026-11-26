export const arenaThemes = {
  cyberpunk: { label: 'Cyberpunk', glow: '#583082', edge: '#172d62', base: '#1a1332', accent: '#e6b8ff' },
  space: { label: 'Space', glow: '#25417f', edge: '#34235d', base: '#0b142d', accent: '#a6dbff' },
  arcade: { label: 'Arcade', glow: '#702765', edge: '#174d58', base: '#241131', accent: '#ffb4e2' },
  championship: { label: 'Championship', glow: '#775125', edge: '#42224f', base: '#241820', accent: '#ffe29d' },
  playful: { label: 'Playful', glow: '#6b3e8d', edge: '#1b645c', base: '#22173d', accent: '#c4ffdb' },
  minimal: { label: 'Minimal', glow: '#293749', edge: '#253148', base: '#161f2d', accent: '#deeaff' },
} as const
export type ArenaTheme = keyof typeof arenaThemes
export const arenaThemeIds = Object.keys(arenaThemes) as [ArenaTheme, ...ArenaTheme[]]
export const answerShapes = ['▲', '◆', '●', '■', '★', '⬢'] as const
export const avatarCount = 30
