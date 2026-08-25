// Turning a model's LaTeX into readable maths. The inputs here are verbatim
// replies the tutor actually produced during testing, which is the only
// evidence worth writing a transformer against.
import { loadTs } from './loadTs.mjs'

const { plainMaths } = await loadTs(new URL('../src/ai/plainMaths.ts', import.meta.url))

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })
const eq = (name, input, expected) => t(name, plainMaths(input) === expected, { got: plainMaths(input), expected })

// A single backslash, built rather than typed, so nothing between here and the
// file can quietly eat it.
const B = String.fromCharCode(92)

// --- real replies, as they came back from the model
eq('a displayed derivative reads as a derivative',
  `What expression do you get for ${B}(${B}displaystyle ${B}frac{dV}{dr}${B})?`,
  'What expression do you get for dV/dr?')

eq('an inline equation keeps its shape',
  `From ${B}(100 = 4${B}pi(25)${B},dr/dt${B}), what next?`,
  'From 100 = 4π(25) dr/dt, what next?')

// --- the pieces
eq('greek becomes greek', `${B}pi and ${B}theta`, 'π and θ')
eq('operators become operators', `3 ${B}times 4 ${B}leq 20`, '3 × 4 ≤ 20')
eq('a square root is readable', `${B}sqrt{x+1}`, '√(x+1)')
eq('text inside maths survives', `${B}text{speed} = d/t`, 'speed = d/t')
eq('a simple fraction becomes a slash', `${B}frac{dV}{dr}`, 'dV/dr')
eq('a sum in a numerator is parenthesised', `${B}frac{a + b}{2}`, '(a + b)/2')
eq('nested fractions unwind', `${B}frac{${B}frac{1}{2}}{3}`, '(1/2)/3')
eq('superscripts lose their braces', `r^{2}`, 'r^2')
eq('subscripts lose their braces', 'x_{i} + x_{j}', 'x_i + x_j')

// --- and it must not damage ordinary prose
const prose = 'Good. Now what happens to the radius when the volume doubles?'
t('plain English is untouched', plainMaths(prose) === prose, plainMaths(prose))
const withMaths = 'You wrote dV/dt = 100. What is dV/dr?'
t('maths already written plainly is untouched', plainMaths(withMaths) === withMaths, plainMaths(withMaths))
t('an empty reply stays empty', plainMaths('') === '')

// A backslash-word that is not a known command should lose the backslash
// rather than the word: dropping the word would drop the meaning.
eq('an unknown command keeps its word', `${B}foobar here`, 'foobar here')

// Nothing may survive that would read on screen as markup.
const messy = `${B}[${B}frac{dV}{dt} = 4${B}pi r^{2} ${B}cdot ${B}frac{dr}{dt}${B}]`
const out = plainMaths(messy)
t('no backslashes survive', !out.includes(B), out)
t('no braces survive', !/[{}]/.test(out), out)
t('the equation is still legible', out === 'dV/dt = 4π r^2 · dr/dt', out)

for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  -> ' + JSON.stringify(c.detail)}`)
const failed = checks.filter(c => !c.ok)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
