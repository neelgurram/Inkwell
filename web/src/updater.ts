/**
 * Keeping the installed app on the current build.
 *
 * A service worker without skipWaiting stays in control until every client
 * closes, and an installed home-screen app effectively never closes — so a
 * shipped fix can sit on the server for hours while the device keeps serving
 * the old shell. That happened here: the server was returning the new bundle
 * and the iPad was still showing a build from three deploys earlier.
 *
 * Three things close that gap:
 *   1. ask the browser to re-check for a new worker on launch and periodically,
 *   2. reload as soon as a new worker takes control, so the fresh HTML is used,
 *   3. never do that mid-stroke — an unannounced reload while writing would be
 *      far worse than running a version behind for another minute.
 */

const CHECK_MS = 60_000

let pendingReload = false

/** Set while a stroke is in progress, so an update never interrupts writing. */
let busy = false
export function setUpdateBlocked(v: boolean) {
  busy = v
  if (!v && pendingReload) applyReload()
}

function applyReload() {
  if (busy) {
    pendingReload = true
    return
  }
  pendingReload = false
  window.location.reload()
}

export function startUpdater() {
  if (!('serviceWorker' in navigator)) return () => undefined

  // A worker replacing the current one means the cached shell just changed
  // underneath us; the page has to be re-fetched to actually use it.
  let reloading = false
  const onControllerChange = () => {
    if (reloading) return
    reloading = true
    applyReload()
  }
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)

  const check = async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      if (!reg) return
      await reg.update()
      // An update that installed while an older worker still controls the page
      // would otherwise wait for every tab to close, which for an installed app
      // is close to never.
      if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' })
    } catch {
      /* offline, or the worker is not ready yet — try again on the next tick */
    }
  }

  void check()
  const timer = window.setInterval(check, CHECK_MS)
  // Coming back to the app is exactly when a missed update should be noticed.
  const onVisible = () => {
    if (document.visibilityState === 'visible') void check()
  }
  document.addEventListener('visibilitychange', onVisible)

  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
  }
}
