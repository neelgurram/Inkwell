import { db } from '../db/schema'
import { uid } from '../db/repo'
import { selectionBounds } from './transform'
import type { PageItem, Stroke } from '../types'

/**
 * Copy and paste for a lasso selection.
 *
 * Deliberately the app's own clipboard rather than the system one. What is
 * being copied is a set of pressure-stamped strokes and page items, and there
 * is no clipboard flavour that carries them: putting an image on the system
 * clipboard would paste a picture of your handwriting, which cannot then be
 * erased stroke by stroke, resized without going fuzzy, or searched. This keeps
 * the real thing, at the cost of not crossing into other apps.
 *
 * It lives outside React because it outlives the editor: copy on one note,
 * open another, paste. A component's state would be gone by then.
 */

interface Clip {
  strokes: Stroke[]
  items: PageItem[]
  /** Where it was cut from, so a paste can be offset rather than landing
   *  exactly on top of the original and looking like nothing happened. */
  origin: { x: number; y: number }
}

let clip: Clip | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach(fn => fn())
}

export function subscribeClipboard(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export const clipboardCount = () => (clip ? clip.strokes.length + clip.items.length : 0)

/**
 * Takes a copy of what is selected.
 *
 * The rows are cloned, not referenced. A copy that pointed at the live rows
 * would follow every later edit to them, so pasting after moving the original
 * would paste the moved version — and after deleting it, nothing at all.
 * Blobs are the exception and are shared: they are immutable, and duplicating
 * a lecture photo per paste would be megabytes each time.
 */
export function copySelection(strokes: Stroke[], items: PageItem[]) {
  if (!strokes.length && !items.length) return
  const bounds = selectionBounds(strokes, items)
  clip = {
    strokes: strokes.map(s => ({ ...s, points: s.points.slice(), bbox: [...s.bbox] as Stroke['bbox'] })),
    items: items.map(i => ({ ...i })),
    origin: bounds ? { x: bounds.x, y: bounds.y } : { x: 0, y: 0 },
  }
  emit()
}

export interface PasteResult {
  strokes: Stroke[]
  items: PageItem[]
}

/**
 * Drops the clipboard onto a page.
 *
 * `at` is where the top-left of the pasted block should land. Without it the
 * block is offset from where it was copied, which is the behaviour that makes
 * repeated pastes fan out instead of stacking invisibly.
 */
export async function pasteInto(
  pageId: string,
  noteId: string,
  at?: { x: number; y: number },
  offset = 28,
): Promise<PasteResult | null> {
  if (!clip) return null
  const dx = (at ? at.x : clip.origin.x + offset) - clip.origin.x
  const dy = (at ? at.y : clip.origin.y + offset) - clip.origin.y

  const strokes: Stroke[] = clip.strokes.map(s => ({
    ...s,
    id: uid(),
    pageId,
    noteId,
    points: shift(s.points, dx, dy),
    bbox: [s.bbox[0] + dx, s.bbox[1] + dy, s.bbox[2] + dx, s.bbox[3] + dy],
    createdAt: Date.now(),
    // Pasted ink is not a recording of anything. Carrying the original's audio
    // stamps would put a copy on the playback timeline at a moment it was never
    // written, and scrub the recording to the wrong place when tapped.
    audioStart: null,
    audioEnd: null,
  }))
  const items: PageItem[] = clip.items.map(i => ({
    ...i,
    id: uid(),
    pageId,
    noteId,
    x: i.x + dx,
    y: i.y + dy,
    createdAt: Date.now(),
    audioStart: null,
  }))

  if (strokes.length) await db.strokes.bulkAdd(strokes)
  if (items.length) await db.items.bulkAdd(items)

  // Paste again and it steps further along, rather than landing back on the
  // copy just made.
  clip = { ...clip, origin: { x: clip.origin.x + dx, y: clip.origin.y + dy } }
  return { strokes, items }
}

function shift(points: number[], dx: number, dy: number): number[] {
  const out = points.slice()
  for (let i = 0; i < out.length; i += 4) {
    out[i] += dx
    out[i + 1] += dy
  }
  return out
}
