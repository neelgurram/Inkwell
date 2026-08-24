import type { PageItem, Stroke } from '../types'
import { itemBBox } from './geom'

/**
 * Resizing a lasso selection.
 *
 * All of it is pure arithmetic over the geometry, kept out of the component so
 * the maths can be tested without a canvas: the scale factor a drag implies,
 * the point that stays still while it happens, and how a stroke or an item is
 * rewritten once the factor is known.
 */

export interface Bounds {
  x: number
  y: number
  w: number
  h: number
}

export type HandleId = 'nw' | 'ne' | 'se' | 'sw'

export const HANDLES: HandleId[] = ['nw', 'ne', 'se', 'sw']

/** Below this, a selection is too small to grab a handle on reliably. */
export const MIN_SELECTION_SIZE = 24

/** The box around everything selected, or null if nothing is. */
export function selectionBounds(strokes: Stroke[], items: PageItem[]): Bounds | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const s of strokes) {
    minX = Math.min(minX, s.bbox[0])
    minY = Math.min(minY, s.bbox[1])
    maxX = Math.max(maxX, s.bbox[2])
    maxY = Math.max(maxY, s.bbox[3])
  }
  for (const i of items) {
    const [x0, y0, x1, y1] = itemBBox(i)
    minX = Math.min(minX, x0)
    minY = Math.min(minY, y0)
    maxX = Math.max(maxX, x1)
    maxY = Math.max(maxY, y1)
  }

  if (!Number.isFinite(minX)) return null
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/** Where a handle sits, in page coordinates. */
export function handlePoint(b: Bounds, handle: HandleId): { x: number; y: number } {
  return {
    x: handle === 'nw' || handle === 'sw' ? b.x : b.x + b.w,
    y: handle === 'nw' || handle === 'ne' ? b.y : b.y + b.h,
  }
}

/**
 * The corner that stays put while the opposite one is dragged.
 *
 * Anchoring on the opposite corner is what makes a resize feel like grabbing
 * the paper rather than nudging the whole selection across the page: the half
 * you are not touching does not move.
 */
export function anchorFor(b: Bounds, handle: HandleId): { x: number; y: number } {
  const opposite: Record<HandleId, HandleId> = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' }
  return handlePoint(b, opposite[handle])
}

/**
 * The uniform scale a drag to (x, y) implies.
 *
 * Uniform on purpose. Stretching one axis of handwriting turns it into
 * something nobody wrote, so the factor is the drag projected onto the box's
 * own diagonal: it follows the corner closely while keeping the letters the
 * shape they were written in.
 *
 * Clamped so a selection can never be scaled to nothing, or inside out by
 * dragging a corner past the anchor.
 */
export function scaleFor(b: Bounds, handle: HandleId, x: number, y: number): number {
  const a = anchorFor(b, handle)
  const dx = handlePoint(b, handle).x - a.x
  const dy = handlePoint(b, handle).y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq === 0) return 1

  const k = ((x - a.x) * dx + (y - a.y) * dy) / lengthSq
  const floor = Math.max(
    b.w > 0 ? MIN_SELECTION_SIZE / b.w : 0,
    b.h > 0 ? MIN_SELECTION_SIZE / b.h : 0,
  )
  return Math.max(floor, Math.min(k, 20))
}

/** Keeps a resized selection on the page rather than half off the edge. */
export function clampToPage(
  b: Bounds,
  handle: HandleId,
  k: number,
  pageW: number,
  pageH: number,
): number {
  const a = anchorFor(b, handle)
  const corners = [
    { x: b.x, y: b.y },
    { x: b.x + b.w, y: b.y },
    { x: b.x, y: b.y + b.h },
    { x: b.x + b.w, y: b.y + b.h },
  ]
  let limit = k
  for (const c of corners) {
    for (const [offset, anchor, size] of [
      [c.x - a.x, a.x, pageW],
      [c.y - a.y, a.y, pageH],
    ] as const) {
      if (offset === 0) continue
      // anchor + offset * limit must stay within [0, size]
      const hi = (size - anchor) / offset
      const lo = (0 - anchor) / offset
      limit = Math.min(limit, Math.max(hi, lo))
    }
  }
  return Math.max(0, limit)
}

export function scaleStroke(stroke: Stroke, ax: number, ay: number, k: number): Stroke {
  const points = stroke.points.slice()
  for (let i = 0; i < points.length; i += 4) {
    points[i] = ax + (points[i] - ax) * k
    points[i + 1] = ay + (points[i + 1] - ay) * k
  }
  return {
    ...stroke,
    points,
    // The nib scales with the writing. Without this, shrinking a paragraph
    // leaves the strokes as thick as they were and the words fill in solid.
    size: stroke.size * k,
    bbox: [
      ax + (stroke.bbox[0] - ax) * k,
      ay + (stroke.bbox[1] - ay) * k,
      ax + (stroke.bbox[2] - ax) * k,
      ay + (stroke.bbox[3] - ay) * k,
    ],
  }
}

export function scaleItem(item: PageItem, ax: number, ay: number, k: number): PageItem {
  return {
    ...item,
    x: ax + (item.x - ax) * k,
    y: ay + (item.y - ay) * k,
    w: item.w * k,
    h: item.h * k,
    ...(item.fontSize === undefined ? {} : { fontSize: item.fontSize * k }),
    ...(item.size === undefined ? {} : { size: item.size * k }),
  }
}
