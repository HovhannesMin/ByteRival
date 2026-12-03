(() => {
  let choice
  try { choice = localStorage.getItem('byterival.theme') ?? localStorage.getItem('auriqade.theme') } catch { /* Use the system preference. */ }
  if (choice !== 'light' && choice !== 'dark') choice = 'system'
  const theme = choice === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : choice
  document.documentElement.dataset.themeChoice = choice
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#131326' : '#F5F3FF')
})()
