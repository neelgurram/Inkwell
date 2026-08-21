import getStroke from 'perfect-freehand'
import type { Stroke } from '../types'

export interface PenOptions {
  size: number
  thinning: number
  smoothing: number
  streamline: number
  simulatePressure: boolean
}

/** Pen reacts to pressure; highlighter is deliberately flat and wide. */
export const PEN_OPTS: PenOptions = {
  size: 4,
  thinning: 0.62,
  smoothing: 0.5,
  streamline: 0.42,
  simulatePressure: true,
}

export const HIGHLIGHTER_OPTS: PenOptions = {
  size: 22,
  thinning: 0,
  smoothing: 0.4,
  streamline: 0.5,
  simulatePressure: false,
}

/**
 * Whether the stylus in use actually measures pressure.
 *
 * Plenty of styluses report `pointerType: 'pen'` with one hard-coded pressure
 * for every sample — 0.12 for ever, in the case this was written for. Fed
 * through `thinning`, that draws the line at roughly half its nominal weight: a
 * size-3 pen measured 1.59px wide. The fix is to substitute a mid pressure so
 * the stroke lands at the width the user actually chose (measured 3.02px, next
 * to 2.93px for a genuine pressure-sensing pen).
 *
 * Velocity simulation was tried first and made it worse, not better — 1.15px —
 * because a quick pen reads as low pressure. Simulation is right for a mouse,
 * where there is no pressure signal at all to correct.
 *
 * 'unknown' until a stroke has been measured; see `isFlatPressure`.
 */
export type PressureSupport = 'unknown' | 'real' | 'flat'
let pressureSupport: PressureSupport = 'unknown'

export function setPressureSupport(v: PressureSupport) {
  if (v === pressureSupport) return
  pressureSupport = v
  // Cached outlines were built under the old assumption.
  pathCache = new WeakMap()
}

export const getPressureSupport = () => pressureSupport

/** True when a stroke's pressure never moved, i.e. the hardware is faking it.
 *  Needs a few samples before it can tell the difference from a steady hand. */
export function isFlatPressure(points: number[]): boolean {
  if (points.length < 8 * 4) return false
  let min = Infinity
  let max = -Infinity
  for (let i = 2; i < points.length; i += 4) {
    const p = points[i]
    if (p < min) min = p
    if (p > max) max = p
  }
  return max - min < 0.001
}

/** The pressure to use when the device's own reading is meaningless. Mid-range,
 *  so `thinning` neither starves nor bloats the line. */
export const NEUTRAL_PRESSURE = 0.5

/** True when this stroke's stored pressures should be ignored in favour of
 *  NEUTRAL_PRESSURE: a stylus that does not really measure. */
export function shouldNormalisePressure(isPen: boolean): boolean {
  return isPen && pressureSupport !== 'real'
}

export function optionsFor(tool: Stroke['tool'], size: number, isPen: boolean) {
  const base = tool === 'highlighter' ? HIGHLIGHTER_OPTS : PEN_OPTS
  return {
    ...base,
    size,
    // A mouse or finger has no pressure at all, so let perfect-freehand invent
    // it from velocity. A pen supplies its own — real or normalised above.
    simulatePressure: base.simulatePressure && !isPen,
    last: false,
  }
}

/** Flat [x, y, pressure, t, ...] -> the [x, y, pressure][] perfect-freehand
 *  wants. `force` replaces the stored pressure for devices that fake it. */
export function unpack(points: number[], force?: number): number[][] {
  const out: number[][] = []
  for (let i = 0; i < points.length; i += 4) {
    out.push([points[i], points[i + 1], force ?? points[i + 2]])
  }
  return out
}

function outlineToPath(outline: number[][]): Path2D {
  const path = new Path2D()
  if (!outline.length) return path
  path.moveTo(outline[0][0], outline[0][1])
  for (let i = 1; i < outline.length; i++) {
    const [x0, y0] = outline[i - 1]
    const [x1, y1] = outline[i]
    path.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  path.closePath()
  return path
}

let pathCache = new WeakMap<Stroke, Path2D>()

export function strokePath(stroke: Stroke, isPen = true): Path2D {
  const cached = pathCache.get(stroke)
  if (cached) return cached
  const force = shouldNormalisePressure(isPen) ? NEUTRAL_PRESSURE : undefined
  const outline = getStroke(unpack(stroke.points, force), {
    ...optionsFor(stroke.tool, stroke.size, isPen),
    last: true,
  }) as number[][]
  const path = outlineToPath(outline)
  pathCache.set(stroke, path)
  return path
}

/** Live path for the stroke currently under the pen (not yet committed). */
export function livePath(points: number[], tool: Stroke['tool'], size: number, isPen: boolean): Path2D {
  const force = shouldNormalisePressure(isPen) ? NEUTRAL_PRESSURE : undefined
  const outline = getStroke(unpack(points, force), optionsFor(tool, size, isPen)) as number[][]
  return outlineToPath(outline)
}

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  opts: { dim?: boolean; highlight?: boolean } = {},
) {
  ctx.save()
  if (stroke.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply'
    ctx.globalAlpha = opts.dim ? 0.12 : 0.32
  } else {
    ctx.globalAlpha = opts.dim ? 0.22 : 1
  }
  ctx.fillStyle = opts.highlight ? '#ffd166' : stroke.color
  ctx.fill(strokePath(stroke))
  ctx.restore()
}
