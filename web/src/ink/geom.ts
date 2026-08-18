import type { PageItem, Stroke } from '../types'

export type BBox = [number, number, number, number]

export function bboxOf(points: number[], pad = 0): BBox {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < points.length; i += 4) {
    const x = points[i]
    const y = points[i + 1]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  if (!Number.isFinite(minX)) return [0, 0, 0, 0]
  return [minX - pad, minY - pad, maxX + pad, maxY + pad]
}

export const bboxHit = (b: BBox, x: number, y: number, slack = 0) =>
  x >= b[0] - slack && x <= b[2] + slack && y >= b[1] - slack && y <= b[3] + slack

export const bboxOverlap = (a: BBox, b: BBox) =>
  a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  const cx = ax + t * dx
  const cy = ay + t * dy
  return Math.hypot(px - cx, py - cy)
}

/** True when (x, y) lands within `radius` of the stroke's centreline. */
export function strokeHit(stroke: Stroke, x: number, y: number, radius: number): boolean {
  const slack = radius + stroke.size
  if (!bboxHit(stroke.bbox, x, y, slack)) return false
  const pts = stroke.points
  if (pts.length < 8) {
    return Math.hypot(pts[0] - x, pts[1] - y) <= slack
  }
  for (let i = 4; i < pts.length; i += 4) {
    if (distToSegment(x, y, pts[i - 4], pts[i - 3], pts[i], pts[i + 1]) <= slack) return true
  }
  return false
}

export function itemBBox(item: PageItem): BBox {
  const x1 = Math.min(item.x, item.x + item.w)
  const y1 = Math.min(item.y, item.y + item.h)
  const x2 = Math.max(item.x, item.x + item.w)
  const y2 = Math.max(item.y, item.y + item.h)
  return [x1, y1, x2, y2]
}

export function itemHit(item: PageItem, x: number, y: number, slack = 6): boolean {
  const b = itemBBox(item)
  if (item.kind === 'line' || item.kind === 'arrow') {
    return distToSegment(x, y, item.x, item.y, item.x + item.w, item.y + item.h) <= slack + (item.size ?? 2)
  }
  return bboxHit(b, x, y, slack)
}

/** Point-in-polygon, used by the lasso selection tool. */
export function pointInPolygon(x: number, y: number, poly: number[]): boolean {
  let inside = false
  const n = poly.length / 2
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2]
    const yi = poly[i * 2 + 1]
    const xj = poly[j * 2]
    const yj = poly[j * 2 + 1]
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

export function strokeInPolygon(stroke: Stroke, poly: number[]): boolean {
  let inside = 0
  let total = 0
  for (let i = 0; i < stroke.points.length; i += 4) {
    total++
    if (pointInPolygon(stroke.points[i], stroke.points[i + 1], poly)) inside++
  }
  return total > 0 && inside / total > 0.6
}

export function translateStroke(stroke: Stroke, dx: number, dy: number): Stroke {
  const points = stroke.points.slice()
  for (let i = 0; i < points.length; i += 4) {
    points[i] += dx
    points[i + 1] += dy
  }
  return {
    ...stroke,
    points,
    bbox: [stroke.bbox[0] + dx, stroke.bbox[1] + dy, stroke.bbox[2] + dx, stroke.bbox[3] + dy],
  }
}
