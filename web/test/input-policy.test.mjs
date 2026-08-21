// Pure input-policy tests. This is the rule that decides whether a contact
// draws, and getting it wrong means either a palm that writes or a stylus that
// cannot — so it is tested without a browser.
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const src = readFileSync(new URL('../src/ink/inputPolicy.ts', import.meta.url), 'utf8')
  .replace(/^export (type|interface)[\s\S]*?\n(}|.*\n)\n/gm, '')
  .replace(/: (Contact|Policy|Verdict|TouchMode|boolean|number|string)\b/g, '')
  .replace(/\bexport const PALM_SIZE = 45/, 'export const PALM_SIZE = 45')
const dir = mkdtempSync(join(tmpdir(), 'inkwell-'))
const file = join(dir, 'policy.mjs')
writeFileSync(file, src)
const { canDraw, touchDraws, PALM_SIZE } = await import(`file://${file}`)

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })

const pen = { pointerType: 'pen', width: 2, height: 2 }
const nib = { pointerType: 'touch', width: 12, height: 12 }   // capacitive stylus
const finger = { pointerType: 'touch', width: 30, height: 32 }
const palm = { pointerType: 'touch', width: 90, height: 120 }
const unknown = { pointerType: 'touch', width: 1, height: 1 } // browser won't say

// A real stylus always writes, in every mode.
for (const mode of ['auto', 'stylus', 'finger']) {
  t(`pen draws in ${mode}`, canDraw(pen, { mode, penActive: true }).draw === true)
}

// THE REGRESSION: a stylus reporting as touch, with no pen ever seen.
t('capacitive stylus can write (auto, no pen active)',
  canDraw(nib, { mode: 'auto', penActive: false }).draw === true)

// A palm is refused whatever the mode claims — even "finger draws".
t('palm refused in auto', canDraw(palm, { mode: 'auto', penActive: false }).reason === 'palm')
t('palm refused even in finger mode', canDraw(palm, { mode: 'finger', penActive: false }).reason === 'palm')
t('palm refused while a pen is active', canDraw(palm, { mode: 'auto', penActive: true }).reason === 'palm')

// With a real pen in hand, touch stops drawing so the hand can rest.
t('finger ignored while pen active', canDraw(finger, { mode: 'auto', penActive: true }).reason === 'stylus-only')
t('finger draws when no pen active', canDraw(finger, { mode: 'auto', penActive: false }).draw === true)

// Explicit modes still win for people who want them.
t('stylus-only refuses touch', canDraw(nib, { mode: 'stylus', penActive: false }).reason === 'stylus-only')
t('finger mode allows touch', canDraw(finger, { mode: 'finger', penActive: true }).draw === true)

// Unknown size must not be treated as a palm, or nothing would ever draw.
t('unknown contact size still draws', canDraw(unknown, { mode: 'auto', penActive: false }).draw === true)

// Boundary
t('exactly at threshold is not a palm',
  canDraw({ pointerType: 'touch', width: PALM_SIZE, height: PALM_SIZE }, { mode: 'auto', penActive: false }).draw === true)
t('one px over threshold is a palm',
  canDraw({ pointerType: 'touch', width: PALM_SIZE + 1, height: 10 }, { mode: 'auto', penActive: false }).reason === 'palm')

// touch-action companion
t('touchDraws false while pen active', touchDraws({ mode: 'auto', penActive: true }) === false)
t('touchDraws true with no pen', touchDraws({ mode: 'auto', penActive: false }) === true)

// The lockout that started all this must be impossible now.
t('NO configuration leaves a nib unable to write except explicit stylus-only',
  ['auto', 'finger'].every(mode => canDraw(nib, { mode, penActive: false }).draw === true))

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`)
console.log(checks.every(c => c.ok) ? '\nALL PASS' : '\nFAILURES')
process.exit(checks.every(c => c.ok) ? 0 : 1)
