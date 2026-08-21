// Pressure-capability detection, using the values a real Amazon stylus reported
// on the user's iPad: pointerType 'pen', width 0.5, pressure 0.12 on EVERY
// sample. Trusting that draws a uniformly thin line, so the app has to notice
// and fall back to velocity-simulated pressure.
import { loadTs } from './loadTs.mjs'

const m = await loadTs(new URL('../src/ink/render.ts', import.meta.url), {
  // perfect-freehand and Path2D are browser-side; the logic under test is not.
  strip: [/^import getStroke[^\n]*\n/m, /^import type[^\n]*\n/m],
})

const checks = []
const t = (name, ok) => checks.push({ name, ok })
const mk = pressures => pressures.flatMap((p, i) => [i * 5, i * 3, p, i * 8])

const flat = mk(Array(30).fill(0.12))   // the user's actual stylus
const real = mk(Array.from({ length: 30 }, (_, i) => 0.2 + 0.5 * Math.sin(i / 5)))

t('the reported stylus (0.12 constant) is detected as flat', m.isFlatPressure(flat) === true)
t('a genuinely varying stylus is detected as real', m.isFlatPressure(real) === false)
t('a too-short stroke is not judged either way', m.isFlatPressure(mk(Array(4).fill(0.12))) === false)
t('constant 0.5 (mouse/finger) reads as flat', m.isFlatPressure(mk(Array(30).fill(0.5))) === true)

// Rendering follows the verdict. A faking stylus has its pressure replaced
// rather than simulated: velocity simulation measured *thinner* (1.15px) than
// trusting the device (1.59px), while substituting a mid pressure gives 3.02px
// for a size-3 pen, matching a genuine pressure pen at 2.93px.
m.setPressureSupport('flat')
t('faking stylus has its pressure normalised', m.shouldNormalisePressure(true) === true)
t('faking stylus is NOT velocity-simulated', m.optionsFor('pen', 3, true).simulatePressure === false)

m.setPressureSupport('real')
t('genuine stylus keeps its own pressure', m.shouldNormalisePressure(true) === false)
t('genuine stylus is not simulated either', m.optionsFor('pen', 3, true).simulatePressure === false)

m.setPressureSupport('unknown')
t('unknown stylus is normalised, not trusted', m.shouldNormalisePressure(true) === true)

// A mouse has no pressure signal at all, so simulation is right there.
t('mouse is simulated, not normalised', m.optionsFor('pen', 3, false).simulatePressure === true)
t('mouse is not pressure-normalised', m.shouldNormalisePressure(false) === false)
t('highlighter never simulates', m.optionsFor('highlighter', 20, true).simulatePressure === false)

// unpack must actually substitute the value.
const pts = [0, 0, 0.12, 0, 10, 10, 0.12, 8]
t('unpack keeps stored pressure by default', m.unpack(pts)[0][2] === 0.12)
t('unpack substitutes when forced', m.unpack(pts, m.NEUTRAL_PRESSURE)[1][2] === 0.5)

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`)
console.log(checks.every(c => c.ok) ? '\nALL PASS' : '\nFAILURES')
process.exit(checks.every(c => c.ok) ? 0 : 1)
