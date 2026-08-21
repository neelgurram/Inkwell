/**
 * Who is allowed to put ink on the page.
 *
 * Kept as a pure function so it can be tested without a browser — the previous
 * rule was scattered through the canvas component and produced a state where a
 * stylus that reports itself as `touch` could not draw at all, with no way out
 * except a toolbar button the user had no reason to suspect.
 *
 * Three facts decide it: what the browser says the contact is, whether a real
 * stylus is in play right now, and how big the contact is. The last one is what
 * makes palm rejection possible for the many styluses that are electrically
 * just a fingertip.
 */

export type TouchMode = 'auto' | 'stylus' | 'finger'

export interface Contact {
  pointerType: string
  /** Contact patch in CSS pixels. 0 or 1 means "the browser will not say". */
  width?: number
  height?: number
}

export interface Policy {
  mode: TouchMode
  /** A pointerType==='pen' event has arrived during this run of the app. */
  penActive: boolean
  /** Contacts at least this wide are a palm or a forearm, never a nib. */
  palmSize?: number
}

/** Above this, a contact patch is a hand rather than a fingertip or a nib.
 *  A fingertip lands around 20-40 css px; a resting palm is far larger. */
export const PALM_SIZE = 45

export type Verdict =
  | { draw: true }
  | { draw: false; reason: 'palm' | 'stylus-only' | 'non-primary-button' }

/**
 * `auto` is deliberately not "trust penSeen forever". A stylus seen last week
 * says nothing about what is touching the glass now, and treating it as
 * permanent is what locked writing out entirely. Only a stylus active in this
 * session suppresses touch drawing; otherwise touch draws and palms are
 * rejected by size.
 */
export function canDraw(contact: Contact, policy: Policy): Verdict {
  const { pointerType } = contact

  // A real stylus always draws, in every mode.
  if (pointerType === 'pen') return { draw: true }
  if (pointerType === 'mouse') return { draw: true }

  const palmSize = policy.palmSize ?? PALM_SIZE
  const size = Math.max(contact.width ?? 0, contact.height ?? 0)
  // A patch bigger than any fingertip is a hand, whatever the mode says.
  if (size > palmSize) return { draw: false, reason: 'palm' }

  if (policy.mode === 'finger') return { draw: true }
  if (policy.mode === 'stylus') return { draw: false, reason: 'stylus-only' }

  // auto
  return policy.penActive ? { draw: false, reason: 'stylus-only' } : { draw: true }
}

/** Whether finger contact can draw at all right now, for `touch-action` and
 *  for telling the user what the app is currently listening to. */
export function touchDraws(policy: Policy): boolean {
  if (policy.mode === 'finger') return true
  if (policy.mode === 'stylus') return false
  return !policy.penActive
}
