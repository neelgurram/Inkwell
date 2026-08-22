export type ThemeMode = 'light' | 'dark' | 'system'

/** Pre-rename key, kept so the choice survives the move to Sedge. */
const KEY = 'inkwell.theme'

export function loadTheme(): ThemeMode {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'light'
}

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode !== 'system') return mode
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** Writes the resolved theme onto <html> so CSS variables switch, and keeps the
 *  browser chrome (status bar, form controls) in step. */
export function applyTheme(mode: ThemeMode) {
  const resolved = resolveTheme(mode)
  const root = document.documentElement
  root.dataset.theme = resolved
  root.style.colorScheme = resolved
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0d1117' : '#e9ecf0')
  return resolved
}

export function saveTheme(mode: ThemeMode) {
  localStorage.setItem(KEY, mode)
  return applyTheme(mode)
}

/** Follow the OS while the user has chosen 'system'. */
export function watchSystemTheme(onChange: () => void) {
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
  if (!mq) return () => undefined
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
