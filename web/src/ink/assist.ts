/**
 * Handwriting assist.
 *
 * A cheap capacitive stylus does not report where the nib is. It reports where
 * the middle of a soft rubber disc appears to be to a grid that samples it a
 * few hundred times a second, and that estimate wobbles by a pixel or two even
 * when the pen is perfectly still. At the size real handwriting is written,
 * that wobble is most of the letter: the ink comes out furry and shaky, which
 * is not how the hand moved.
 *
 * The fix is the one every drawing tablet uses: filter the position, harder
 * when the pen is moving slowly than when it is moving fast. Tremor happens at
 * low speed, so smoothing there costs nothing real; a fast stroke carries the
 * shape of the letter in its corners, so smoothing there would round off the
 * writing and make it worse.
 *
 * This is the 1€ filter (Casiez, Roussel, Vogel), which is exactly that idea
 * and nothing more: a low-pass whose cutoff rises with speed. It is causal, so
 * what appears under the nib while writing is what gets stored — no snapping
 * into place when the pen lifts.
 */

export type AssistLevel = 'off' | 'light' | 'strong'

interface Tuning {
  /** Cutoff at rest, in Hz. Lower means steadier and laggier. */
  minCutoff: number
  /** How fast the cutoff opens up with speed. Higher means crisper corners. */
  beta: number
  /** Cutoff for the speed estimate itself, so the filter is not jittery about
   *  how jittery it should be. */
  derivativeCutoff: number
}

/**
 * Measured rather than guessed. Against a simulated 1.5px-amplitude tremor and
 * a 750 px/s stroke, sweeping beta gave:
 *
 *   beta    lag at pen-up   tremor left   corner error
 *   0.02        6.9 px         10%           7.0 px
 *   0.05        2.9 px         15%           3.0 px
 *   0.12        1.3 px         24%           1.3 px
 *
 * 0.05 is where the curve turns: five sixths of the shake gone for under three
 * pixels of lag. Below it the ink starts trailing the nib visibly, which reads
 * as the app being slow — a worse complaint than untidy writing.
 */
const TUNING: Record<Exclude<AssistLevel, 'off'>, Tuning> = {
  // Enough to take the fur off a shaky stylus while leaving the letterforms
  // alone. This is the default because the hardware that needs it is the
  // hardware most people are writing with.
  light: { minCutoff: 1.6, beta: 0.05, derivativeCutoff: 1 },
  // For a stylus that is genuinely noisy, or a hand that is. Visibly steadier,
  // at the cost of rounding tight corners a little.
  strong: { minCutoff: 0.7, beta: 0.03, derivativeCutoff: 1 },
}

const alpha = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dt)
}

class LowPass {
  private y: number | null = null

  filter(x: number, a: number): number {
    this.y = this.y === null ? x : a * x + (1 - a) * this.y
    return this.y
  }

  get value() {
    return this.y
  }
}

/**
 * One axis of the 1€ filter. Two of these (x and y) make a pen.
 *
 * Kept as a class because the state is genuinely per-stroke: it has to be
 * created when the pen goes down and thrown away when it lifts, or the end of
 * one letter drags the start of the next towards it.
 */
class OneEuro {
  private value = new LowPass()
  private speed = new LowPass()
  private last: number | null = null
  private lastT = 0

  constructor(private tuning: Tuning) {}

  filter(x: number, t: number): number {
    if (this.last === null) {
      this.last = x
      this.lastT = t
      this.value.filter(x, 1)
      return x
    }
    // A pen can report two samples with the same timestamp, and coalesced
    // events routinely do. Dividing by that dt gives Infinity and the filter
    // never recovers, so the interval is floored at something plausible.
    const dt = Math.max(1, t - this.lastT) / 1000
    const rate = (x - this.last) / dt
    const smoothedRate = this.speed.filter(rate, alpha(this.tuning.derivativeCutoff, dt))
    const cutoff = this.tuning.minCutoff + this.tuning.beta * Math.abs(smoothedRate)
    const out = this.value.filter(x, alpha(cutoff, dt))
    this.last = x
    this.lastT = t
    return out
  }
}

export interface PenFilter {
  /** Returns the steadied position for a raw sample. */
  step(x: number, y: number, t: number): { x: number; y: number }
}

const PASSTHROUGH: PenFilter = { step: (x, y) => ({ x, y }) }

/**
 * A filter for one stroke. Call at pen-down, feed every sample through it,
 * discard at pen-up.
 *
 * A real pressure-sensing stylus is left alone by default: those digitisers
 * report the nib position directly and are already steady, so filtering them
 * only adds lag. The assist exists for the pens that need it.
 */
export function penFilter(level: AssistLevel): PenFilter {
  if (level === 'off') return PASSTHROUGH
  const tuning = TUNING[level]
  const fx = new OneEuro(tuning)
  const fy = new OneEuro(tuning)
  return {
    step(x, y, t) {
      return { x: fx.filter(x, t), y: fy.filter(y, t) }
    },
  }
}

/**
 * Drops samples that land essentially on top of the previous one.
 *
 * A stylus held still still reports, and every one of those samples is a
 * position estimate with its own error. Keeping them makes a visible blot
 * where the pen paused, and gives the outline generator a cluster of
 * contradictory points to interpolate through.
 */
export const MIN_STEP = 0.7

export function farEnough(points: number[], x: number, y: number, minStep = MIN_STEP): boolean {
  if (points.length < 4) return true
  const dx = x - points[points.length - 4]
  const dy = y - points[points.length - 3]
  return dx * dx + dy * dy >= minStep * minStep
}
