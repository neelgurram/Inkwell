/**
 * Minimal hash router.
 *
 * Without this the app had no history entries at all, so the browser/iPad back
 * gesture left the page entirely and landed on a blank tab — which reads as
 * "the app went black". Now the home screen and each note are real history
 * entries, so back goes home instead of leaving.
 *
 * Hash-based on purpose: a path like /n/<id> would 404 on first load unless the
 * host is configured to rewrite every route to index.html, and the app has to
 * work from a Home Screen icon and offline. A hash never reaches the server.
 */

const NOTE_RE = /^#\/n\/([A-Za-z0-9_-]+)$/

export function routeNoteId(): string | null {
  const m = NOTE_RE.exec(window.location.hash)
  return m ? m[1] : null
}

export function routeUrlFor(noteId: string | null): string {
  return noteId ? `#/n/${noteId}` : '#/'
}

/** Point the URL at a note (or home) without adding a duplicate entry. */
export function syncUrl(noteId: string | null, mode: 'push' | 'replace' = 'push') {
  const target = routeUrlFor(noteId)
  if (window.location.hash === target) return
  const url = window.location.pathname + window.location.search + target
  if (mode === 'replace') window.history.replaceState({ noteId }, '', url)
  else window.history.pushState({ noteId }, '', url)
}

/** The cross-note daily review queue. Its own route so it survives a reload
 *  and can be opened straight from a Home Screen shortcut. */
export const isReview = () => window.location.hash === '#/review'

export const isPointerLab = () => window.location.hash === '#/pointer'
export const isMicLab = () => window.location.hash === '#/mic'

export function onRouteChange(fn: () => void) {
  window.addEventListener('popstate', fn)
  window.addEventListener('hashchange', fn)
  return () => {
    window.removeEventListener('popstate', fn)
    window.removeEventListener('hashchange', fn)
  }
}
