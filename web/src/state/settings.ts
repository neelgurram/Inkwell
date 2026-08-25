import type { AssistLevel } from '../ink/assist'

/** Small persisted-settings helper. These are device preferences, not note
 *  data, so they live in localStorage rather than IndexedDB and never sync. */

/** Pre-rename key, kept so settings survive the move to Sedge. */
const KEY = 'inkwell.settings'

export interface Settings {
  /** How finger touches behave on the page.
   *  'auto'    — finger draws until a stylus is seen, then it navigates
   *  'stylus'  — only a stylus draws; finger always scrolls and pinches
   *  'finger'  — finger draws too (no stylus, or you want it that way) */
  touchMode: 'auto' | 'stylus' | 'finger'
  /** Set once a pointerType==='pen' event has ever been seen on this device. */
  penSeen: boolean
  /** Transcribe and embed notes in the background when they go idle. */
  autoIndex: boolean
  /** Whether this device's stylus reports genuine pressure, once measured.
   *  Many cheap styluses report 'pen' with one constant value for ever. */
  stylusPressure: 'unknown' | 'real' | 'flat'
  /** How hard to steady the pen. See ink/assist.ts for what it actually does. */
  assist: AssistLevel
  /** Hold the pen still at the end of a stroke to snap it to a clean shape. */
  shapeAssist: boolean
}

/**
 * Assist is on by default, lightly.
 *
 * The hardware that needs steadying — a capacitive stylus with no digitiser of
 * its own — is what most people are writing with, and someone whose writing
 * looks shaky has no reason to guess that a setting exists to fix it. A real
 * pressure-sensing pen loses very little to the light setting, and anyone who
 * wants the raw signal can turn it off.
 */
const DEFAULTS: Settings = {
  touchMode: 'auto', penSeen: false, autoIndex: true, stylusPressure: 'unknown', assist: 'light',
  shapeAssist: true,
}

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(patch: Partial<Settings>) {
  const next = { ...loadSettings(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* private mode; settings just will not persist */
  }
  return next
}

/** True when a finger touch should put ink on the page. A stylus always draws;
 *  this only decides what fingers and palms do. */
export function fingerDraws(s: Settings): boolean {
  if (s.touchMode === 'finger') return true
  if (s.touchMode === 'stylus') return false
  return !s.penSeen
}
