// Shape recognition. What matters is not that it recognises shapes — it is
// that it refuses to recognise handwriting, because a note is mostly
// handwriting and a false positive rewrites something you meant.
import { loadTs } from './loadTs.mjs'

const m = await loadTs(new URL('../src/ink/shapes.ts', import.meta.url))

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })

/** Deterministic wobble, so a failure can be reproduced. */
function noise(i) {
  const x = Math.sin(i * 12.9898) * 43758.5453
  return (x - Math.floor(x)) * 2 - 1
}

/** Build flat stroke points [x, y, pressure, t, ...] from xy pairs. */
const flat = (pairs, shake = 0) =>
  pairs.flatMap(([x, y], i) => [x + noise(i) * shake, y + noise(i + 40) * shake, 0.5, i * 8])

const sample = (n, fn) => Array.from({ length: n }, (_, i) => fn(i / (n - 1)))
const kindOf = pts => m.recogniseShape(pts)?.kind ?? null

// --- the shapes people actually draw
t('a shaky straight line becomes a line',
  kindOf(flat(sample(40, u => [100 + u * 300, 200 + u * 40]), 4)) === 'line')

t('a shaky rectangle becomes a rectangle', kindOf(flat([
  ...sample(20, u => [100 + u * 240, 100]),
  ...sample(20, u => [340, 100 + u * 160]),
  ...sample(20, u => [340 - u * 240, 260]),
  ...sample(20, u => [100, 260 - u * 160]),
], 5)) === 'rect')

t('a shaky circle becomes an ellipse', kindOf(flat(
  sample(60, u => [300 + 120 * Math.cos(u * Math.PI * 2), 300 + 120 * Math.sin(u * Math.PI * 2)]), 6)) === 'ellipse')

t('a squashed circle is still an ellipse', kindOf(flat(
  sample(60, u => [300 + 160 * Math.cos(u * Math.PI * 2), 300 + 70 * Math.sin(u * Math.PI * 2)]), 5)) === 'ellipse')

t('a shaky triangle becomes a triangle', kindOf(flat([
  ...sample(20, u => [200 + u * 200, 300]),
  ...sample(20, u => [400 - u * 100, 300 - u * 180]),
  ...sample(20, u => [300 - u * 100, 120 + u * 180]),
], 5)) === 'triangle')

// The one the request named: a messy parabola should come back as a clean
// curve, not be forced into a box or flattened to a line.
const parabola = flat(sample(40, u => {
  const x = -1 + u * 2
  return [300 + x * 150, 400 - x * x * 160]
}), 6)
t('a messy parabola becomes a smooth curve', kindOf(parabola) === 'curve')
const curved = m.recogniseShape(parabola)
t('the smoothed curve keeps its ends where they were', (() => {
  const p = curved.points
  return Math.abs(p[0] - parabola[0]) < 12 && Math.abs(p[p.length - 2] - parabola[parabola.length - 4]) < 12
})(), curved.points.slice(0, 2))
t('the smoothed curve is smoother than what was drawn', (() => {
  // Sum of turn angles: a smooth curve turns steadily, a shaky one jitters.
  const turn = xy => {
    let total = 0
    for (let i = 2; i < xy.length / 2 - 1; i++) {
      const a = Math.atan2(xy[i * 2 + 1] - xy[i * 2 - 1], xy[i * 2] - xy[i * 2 - 2])
      const b = Math.atan2(xy[i * 2 + 3] - xy[i * 2 + 1], xy[i * 2 + 2] - xy[i * 2])
      total += Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
    }
    return total
  }
  const drawnXY = m.toXY(parabola).flat()
  return turn(curved.points) < turn(drawnXY)
})())

// --- what it must NOT do
t('a dot is not a shape', kindOf(flat(sample(6, u => [200 + u * 3, 200 + u * 3]), 1)) === null)
t('a tiny scribble is not a shape', kindOf(flat(sample(20, u => [200 + Math.sin(u * 20) * 6, 200 + u * 10]), 1)) === null)

// Cursive: a long stroke that doubles back over itself many times. This is the
// false positive that would matter, because it is what a word looks like.
const cursive = flat(sample(120, u => [
  150 + u * 260,
  300 + Math.sin(u * 26) * 26 + Math.sin(u * 11) * 10,
]), 2)
t('a word of cursive is not turned into a shape', kindOf(cursive) === null, kindOf(cursive))

const scribble = flat(sample(200, u => [
  200 + Math.sin(u * 40) * 90,
  300 + Math.cos(u * 37) * 90,
]), 2)
t('a dense scribble is not turned into a shape', kindOf(scribble) === null, kindOf(scribble))

// --- the rebuilt stroke has to be a usable stroke
const line = m.recogniseShape(flat(sample(30, u => [100 + u * 300, 200]), 3))
const rebuilt = m.applyShape(flat(sample(30, u => [100 + u * 300, 200]), 3), line)
t('a rebuilt stroke has four numbers per point', rebuilt.length % 4 === 0)
t('a rebuilt stroke carries a sensible pressure', rebuilt[2] > 0 && rebuilt[2] <= 1, rebuilt[2])
t('a rebuilt stroke keeps time moving forward',
  rebuilt[3] <= rebuilt[rebuilt.length - 1], [rebuilt[3], rebuilt[rebuilt.length - 1]])

// --- simplify, which everything above leans on
const straight = sample(50, u => [u * 100, 0])
t('a straight run simplifies to its two ends', m.simplify(straight, 1).length === 2)
t('a corner survives simplification',
  m.simplify([...sample(25, u => [u * 100, 0]), ...sample(25, u => [100, u * 100])], 1).length >= 3)

for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  -> ' + JSON.stringify(c.detail)}`)
const failed = checks.filter(c => !c.ok)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
