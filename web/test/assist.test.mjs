// Handwriting assist: the filter that takes the wobble out of a cheap stylus.
//
// The properties that matter are not "the numbers are these numbers" but the
// trade the filter is making: it has to remove jitter, follow a real movement
// closely enough that the ink stays under the nib, and not round off the
// corners that make letters legible. Each of those is checked against signals
// built to look like the thing it is meant to handle.
import { loadTs } from './loadTs.mjs'

const m = await loadTs(new URL('../src/ink/assist.ts', import.meta.url))

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })

/** Deterministic pseudo-noise: a real stylus wobbles, and Math.random cannot
 *  be used in these tests without making failures unrepeatable. */
function noise(i) {
  const x = Math.sin(i * 12.9898) * 43758.5453
  return (x - Math.floor(x)) * 2 - 1
}

const RATE = 8 // ms between samples, roughly 120 Hz

/** Total path length: how far the pen "travelled", jitter included. */
const pathLength = pts => pts.reduce((sum, p, i) =>
  i === 0 ? 0 : sum + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y), 0)

const run = (level, samples) => {
  const f = m.penFilter(level)
  return samples.map((s, i) => f.step(s.x, s.y, i * RATE))
}

// --- a pen held still, wobbling
const still = Array.from({ length: 60 }, (_, i) => ({ x: 100 + noise(i) * 1.5, y: 100 + noise(i + 99) * 1.5 }))
const stillRaw = pathLength(still)
const stillLight = pathLength(run('light', still))
const stillStrong = pathLength(run('strong', still))

t('a still pen travels a long way when it is not filtered', stillRaw > 40, stillRaw)
t('steadying removes most of that travel', stillLight < stillRaw * 0.35, { stillRaw, stillLight })
t('extra steadying removes more still', stillStrong < stillLight, { stillLight, stillStrong })

// --- a straight fast stroke, wobbling: the line must still arrive
const stroke = Array.from({ length: 60 }, (_, i) => ({ x: 100 + i * 6 + noise(i) * 1.2, y: 200 + noise(i + 7) * 1.2 }))
const filtered = run('light', stroke)
const endGap = Math.hypot(
  filtered[filtered.length - 1].x - stroke[stroke.length - 1].x,
  filtered[filtered.length - 1].y - stroke[stroke.length - 1].y,
)
t('a fast stroke ends within a few pixels of where the pen lifted', endGap < 4, endGap)
t('the ink does not lag far behind the nib mid-stroke',
  Math.abs(filtered[30].x - stroke[30].x) < 10, { filtered: filtered[30].x, raw: stroke[30].x })

const straightness = pts => {
  // Mean distance from the straight line between first and last point.
  const a = pts[0], b = pts[pts.length - 1]
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  return pts.reduce((sum, p) =>
    sum + Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len, 0) / pts.length
}
t('a straight stroke comes out straighter than it went in',
  straightness(filtered) < straightness(stroke), { raw: straightness(stroke), filtered: straightness(filtered) })

// --- a sharp corner, as in the turn of a 'v': it must survive
const corner = [
  ...Array.from({ length: 25 }, (_, i) => ({ x: 100 + i * 5, y: 100 + i * 5 })),
  ...Array.from({ length: 25 }, (_, i) => ({ x: 225 + i * 5, y: 225 - i * 5 })),
]
const corneredLight = run('light', corner)
const apex = corneredLight[24]
t('a corner is still a corner after steadying', Math.abs(apex.y - corner[24].y) < 14, { apex: apex.y, raw: corner[24].y })

// --- off means untouched
const off = run('off', still)
t('off changes nothing at all', off.every((p, i) => p.x === still[i].x && p.y === still[i].y))

// --- robustness: the filter must survive what real events actually do
const dupTime = m.penFilter('light')
dupTime.step(0, 0, 1000)
const same = dupTime.step(5, 5, 1000) // coalesced events share a timestamp
t('samples sharing a timestamp do not blow up the filter', Number.isFinite(same.x) && Number.isFinite(same.y), same)
const backwards = dupTime.step(6, 6, 900) // clocks do go backwards
t('a timestamp going backwards does not blow up the filter', Number.isFinite(backwards.x), backwards)

const fresh = m.penFilter('light')
const first = fresh.step(42, 77, 0)
t('the first sample is never moved', first.x === 42 && first.y === 77, first)

// --- the dedup gate
t('a sample on top of the last one is dropped', !m.farEnough([10, 10, 0.5, 0], 10.1, 10.1))
t('a sample a real distance away is kept', m.farEnough([10, 10, 0.5, 0], 12, 12))
t('the first sample of a stroke is always kept', m.farEnough([], 0, 0))

for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  -> ' + JSON.stringify(c.detail)}`)
const failed = checks.filter(c => !c.ok)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
