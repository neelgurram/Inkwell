/**
 * Shape recognition: what a rough stroke was meant to be.
 *
 * Hold the pen still at the end of a stroke and the ink is replaced with the
 * clean version of what you drew. Holding is the trigger rather than doing it
 * automatically, because a note is mostly handwriting and letters are full of
 * things that look like circles and lines — silently straightening those would
 * make the app unusable. Deciding to hold is the person saying "I meant a
 * shape", and lifting straight away means "I meant that as it is".
 *
 * The result stays a stroke rather than becoming a shape object, so it keeps
 * its colour, width and pressure and can still be erased, lassoed, moved and
 * scaled like everything else on the page.
 */

export type ShapeKind = 'line' | 'rect' | 'triangle' | 'ellipse' | 'curve'

export interface Recognised {
  kind: ShapeKind
  /** Flat [x, y, ...] of the idealised shape, ready to become stroke points. */
  points: number[]
}

/** How long the pen must sit still before the shape is offered. */
export const HOLD_MS = 550
/** How far it may drift in that time and still count as held. */
export const HOLD_SLOP = 6

// -------------------------------------------------------------- helpers

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay)

/** Flat stroke points [x, y, pressure, t, ...] to plain [x, y] pairs. */
export function toXY(points: number[]): number[][] {
  const out: number[][] = []
  for (let i = 0; i < points.length; i += 4) out.push([points[i], points[i + 1]])
  return out
}

function pathLength(p: number[][]): number {
  let total = 0
  for (let i = 1; i < p.length; i++) total += dist(p[i - 1][0], p[i - 1][1], p[i][0], p[i][1])
  return total
}

function bounds(p: number[][]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of p) {
    minX = Math.min(minX, x); minY = Math.min(minY, y)
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY }
}

/** Perpendicular distance from a point to the line through a and b. */
function lineError(p: number[][], a: number[], b: number[]): number {
  const len = dist(a[0], a[1], b[0], b[1])
  if (len === 0) return Infinity
  let worst = 0
  for (const [x, y] of p) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / len
    if (d > worst) worst = d
  }
  return worst
}

/**
 * Ramer-Douglas-Peucker. Reduces a stroke to the few points that carry its
 * shape, which is what turns "a few hundred wobbles" into "four corners".
 */
export function simplify(p: number[][], tolerance: number): number[][] {
  if (p.length < 3) return p.slice()
  let index = 0
  let worst = 0
  const a = p[0]
  const b = p[p.length - 1]
  const len = dist(a[0], a[1], b[0], b[1])
  for (let i = 1; i < p.length - 1; i++) {
    const d = len === 0
      ? dist(a[0], a[1], p[i][0], p[i][1])
      : Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / len
    if (d > worst) {
      worst = d
      index = i
    }
  }
  if (worst <= tolerance) return [a, b]
  return [...simplify(p.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(p.slice(index), tolerance)]
}

// ------------------------------------------------------------- builders

function linePoints(a: number[], b: number[]): number[] {
  return [a[0], a[1], b[0], b[1]]
}

function polygon(corners: number[][], close = true): number[] {
  const out: number[] = []
  for (const [x, y] of corners) out.push(x, y)
  if (close) out.push(corners[0][0], corners[0][1])
  return out
}

function ellipsePoints(cx: number, cy: number, rx: number, ry: number, steps = 64): number[] {
  const out: number[] = []
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2
    out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a))
  }
  return out
}

/**
 * A smooth curve through the stroke, for everything that is a deliberate curve
 * rather than a named shape — a parabola, an arc, a swoosh.
 *
 * The stroke is reduced to its few carrying points and then re-drawn through
 * them with a Catmull-Rom spline, which passes through every one rather than
 * merely near them. What comes back is the same curve with the tremor gone,
 * not an approximation of a different curve.
 */
function smoothCurve(p: number[][], tolerance: number): number[] {
  const key = simplify(p, tolerance)
  if (key.length < 3) return linePoints(key[0], key[key.length - 1])
  const out: number[] = []
  const at = (i: number) => key[Math.max(0, Math.min(key.length - 1, i))]
  for (let i = 0; i < key.length - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2)
    const steps = 12
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      const t2 = t * t
      const t3 = t2 * t
      out.push(
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      )
    }
  }
  const last = key[key.length - 1]
  out.push(last[0], last[1])
  return out
}

// ---------------------------------------------------------- recognition

/**
 * What this stroke was probably meant to be, or null if it is handwriting.
 *
 * The order matters. A straight line is checked first because it is the most
 * common intent and the least ambiguous; closed shapes are then split by how
 * many corners survive simplification; and anything left that is long and
 * smooth becomes a tidied curve rather than being forced into a box.
 */
export function recogniseShape(flatPoints: number[]): Recognised | null {
  const p = toXY(flatPoints)
  if (p.length < 4) return null

  const b = bounds(p)
  const span = Math.max(b.w, b.h)
  // Too small to have meant anything: a dot, or the tail of a letter.
  if (span < 24) return null

  const total = pathLength(p)
  const first = p[0]
  const last = p[p.length - 1]
  const gap = dist(first[0], first[1], last[0], last[1])
  // A shape that doubles back over itself many times is handwriting, not a
  // shape: a genuine outline is drawn roughly once round.
  if (total > span * 6) return null

  const closed = gap < Math.max(span * 0.22, 18)
  // Tolerance scales with the drawing so a big rough square and a small neat
  // one are judged the same way.
  const tol = Math.max(span * 0.045, 4)

  // --- a straight line
  if (!closed && lineError(p, first, last) < Math.max(span * 0.06, 5)) {
    return { kind: 'line', points: linePoints(first, last) }
  }

  const key = simplify(p, tol)
  // Simplify keeps both endpoints; on a closed shape they are the same corner.
  const corners = closed ? key.slice(0, -1) : key

  if (closed) {
    // --- a circle or ellipse: every point about the same distance from the
    // centre, relative to the radii it would have.
    const cx = (b.minX + b.maxX) / 2
    const cy = (b.minY + b.maxY) / 2
    const rx = b.w / 2
    const ry = b.h / 2
    if (rx > 4 && ry > 4) {
      let worst = 0
      for (const [x, y] of p) {
        const d = Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1)
        if (d > worst) worst = d
      }
      if (worst < 0.22) return { kind: 'ellipse', points: ellipsePoints(cx, cy, rx, ry) }
    }

    if (corners.length === 3) {
      return { kind: 'triangle', points: polygon(corners) }
    }
    if (corners.length === 4) {
      // Only a rectangle if it is actually square-ish to the page; a rotated
      // or irregular quadrilateral is kept as the quadrilateral it is.
      const upright = Math.abs(b.w * b.h) > 0 &&
        corners.every(([x, y]) =>
          (Math.abs(x - b.minX) < tol * 1.6 || Math.abs(x - b.maxX) < tol * 1.6) &&
          (Math.abs(y - b.minY) < tol * 1.6 || Math.abs(y - b.maxY) < tol * 1.6))
      if (upright) {
        return {
          kind: 'rect',
          points: polygon([[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]]),
        }
      }
      return { kind: 'triangle', points: polygon(corners) }
    }
  }

  // --- anything else long and deliberate: keep the curve, lose the shake
  //
  // Gated on how much the stroke turns, because this is the branch that would
  // otherwise swallow handwriting. A parabola or an arc bends one way and keeps
  // going; a word of cursive changes direction over and over, and smoothing
  // that rounds off the letters. Measured on the simplified path so tremor
  // cannot inflate the total on its own.
  if (p.length >= 8 && total > span * 0.8 && totalTurning(simplify(p, tol * 0.6)) < MAX_CURVE_TURN) {
    return { kind: 'curve', points: smoothCurve(p, tol * 0.6) }
  }
  return null
}

/** A little over a full turn: enough for an S or a deep arc, far short of the
 *  repeated reversals that make up joined-up writing. */
const MAX_CURVE_TURN = Math.PI * 2.2

/** Sum of the absolute angle change at each joint of a polyline. */
export function totalTurning(p: number[][]): number {
  let total = 0
  for (let i = 1; i < p.length - 1; i++) {
    const a = Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0])
    const b = Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0])
    total += Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
  }
  return total
}

/**
 * Rebuilds stroke points from a recognised shape.
 *
 * Pressure is flattened to the average of the original: a drawn shape should
 * have an even weight, and carrying the original's pressure would leave the
 * wobble visible in the line's thickness after its path had been straightened.
 */
export function applyShape(original: number[], shape: Recognised): number[] {
  let sum = 0
  let n = 0
  for (let i = 2; i < original.length; i += 4) {
    sum += original[i]
    n++
  }
  const pressure = n ? sum / n : 0.5
  const lastT = original.length >= 4 ? original[original.length - 1] : 0
  const out: number[] = []
  const count = shape.points.length / 2
  for (let i = 0; i < count; i++) {
    out.push(shape.points[i * 2], shape.points[i * 2 + 1], pressure, (lastT * i) / Math.max(1, count - 1))
  }
  return out
}
