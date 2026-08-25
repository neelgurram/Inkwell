import type { PageItem, Stroke } from '../types'
import { itemBBox } from './geom'

/**
 * Reshaping a lasso selection: resizing it, and turning it.
 *
 * All of it is pure arithmetic over the geometry, kept out of the component so
 * the maths can be tested without a canvas — the scale a drag implies, the
 * point that stays still while it happens, the angle a grip has been swung to,
 * and how a stroke or an item is rewritten once either is known.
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

// ------------------------------------------------------------- rotation

/** Where the rotation grip sits: above the box, clear of the corner handles. */
export const ROTATE_ARM = 34

export function rotateGripPoint(b: Bounds): { x: number; y: number } {
  return { x: b.x + b.w / 2, y: b.y - ROTATE_ARM }
}

/** Angles this close to a multiple of the snap step are pulled onto it. */
export const SNAP_WITHIN = (4 * Math.PI) / 180
export const SNAP_STEP = (15 * Math.PI) / 180

/**
 * Snaps to fifteen degrees when the drag is nearly there.
 *
 * Upright, square and forty-five degrees are what people are almost always
 * reaching for, and hitting them exactly by hand on a tablet is not realistic.
 * The window is deliberately narrow so a genuinely slanted angle is still
 * possible — a snap you cannot escape is worse than none.
 */
export function snapAngle(angle: number, within = SNAP_WITHIN, step = SNAP_STEP): number {
  const nearest = Math.round(angle / step) * step
  return Math.abs(angle - nearest) <= within ? nearest : angle
}

/**
 * The rotation implied by dragging the grip to (x, y).
 *
 * Measured from where the grip started, not from straight up, so the selection
 * does not jump a quarter turn the instant the grip is touched.
 */
export function angleFor(b: Bounds, x: number, y: number): number {
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  const from = Math.atan2(rotateGripPoint(b).y - cy, rotateGripPoint(b).x - cx)
  const to = Math.atan2(y - cy, x - cx)
  return to - from
}

export function rotateStroke(stroke: Stroke, cx: number, cy: number, angle: number): Stroke {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const points = stroke.points.slice()
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (let i = 0; i < points.length; i += 4) {
    const dx = points[i] - cx
    const dy = points[i + 1] - cy
    const x = cx + dx * cos - dy * sin
    const y = cy + dx * sin + dy * cos
    points[i] = x
    points[i + 1] = y
    minX = Math.min(minX, x); minY = Math.min(minY, y)
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
  }
  // Recomputed from the rotated points rather than rotating the old box: the
  // box of a rotated shape is not the rotation of its box.
  const pad = stroke.size / 2
  return { ...stroke, points, bbox: [minX - pad, minY - pad, maxX + pad, maxY + pad] }
}

/**
 * Rotates an item about an outside point.
 *
 * Two things move: where the item sits, and which way it faces. Rotating only
 * the position swings a rectangle around the centre while it stubbornly stays
 * upright, which is not what anyone means by rotating a selection.
 */
export function rotateItem(item: PageItem, cx: number, cy: number, angle: number): PageItem {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const ix = item.x + item.w / 2
  const iy = item.y + item.h / 2
  const dx = ix - cx
  const dy = iy - cy
  const nx = cx + dx * cos - dy * sin
  const ny = cy + dx * sin + dy * cos
  return {
    ...item,
    x: nx - item.w / 2,
    y: ny - item.h / 2,
    rotation: (item.rotation ?? 0) + angle,
  }
}

export const boundsCentre = (b: Bounds) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

// --------------------------------------------------------------- flipping

export type Axis = 'x' | 'y'

/**
 * Mirrors a stroke across the middle of the selection.
 *
 * Sample order is deliberately left alone. Mirroring changes where the ink is,
 * not when it was written, so the stroke still replays from the end it was
 * started at — reversing it would make the playback run backwards.
 */
export function flipStroke(stroke: Stroke, b: Bounds, axis: Axis): Stroke {
  const points = stroke.points.slice()
  const mid = axis === 'x' ? b.x + b.w / 2 : b.y + b.h / 2
  const offset = axis === 'x' ? 0 : 1
  for (let i = 0; i < points.length; i += 4) {
    points[i + offset] = 2 * mid - points[i + offset]
  }
  const bbox: Stroke['bbox'] = axis === 'x'
    ? [2 * mid - stroke.bbox[2], stroke.bbox[1], 2 * mid - stroke.bbox[0], stroke.bbox[3]]
    : [stroke.bbox[0], 2 * mid - stroke.bbox[3], stroke.bbox[2], 2 * mid - stroke.bbox[1]]
  return { ...stroke, points, bbox }
}

/**
 * Mirrors an item across the middle of the selection.
 *
 * A rotated item has to have its angle mirrored too: reflecting a shape turned
 * thirty degrees clockwise leaves it turned thirty degrees anticlockwise, and
 * moving the box without the angle would leave it facing the wrong way.
 */
export function flipItem(item: PageItem, b: Bounds, axis: Axis): PageItem {
  const mid = axis === 'x' ? b.x + b.w / 2 : b.y + b.h / 2
  const rotation = item.rotation ? -item.rotation : item.rotation
  if (axis === 'x') {
    return { ...item, x: 2 * mid - (item.x + item.w), rotation }
  }
  return { ...item, y: 2 * mid - (item.y + item.h), rotation }
}
