// Where a Word document gets cut into pages, and how many pages are rasterised
// at once. Both are pure arithmetic over measured block positions, and both are
// the kind of loop that either terminates or hangs the import forever, so they
// are worth pinning down away from the browser.
import { loadTs } from './loadTs.mjs'

const m = await loadTs(new URL('../src/docx/docxio.ts', import.meta.url), {
  // Dexie and the repo need a browser; the maths does not.
  strip: [/^import \{ db \}[^\n]*\n/m, /^import \{ addPage \}[^\n]*\n/m],
  // A4 is read at module load, so it needs a stand-in rather than deleting.
  replace: [[/^import \{ A4 \}[^\n]*\n/m, 'const A4 = { width: 1240, height: 1754 }\n']],
})

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })

const PAGE = 1000
// A run of equal blocks laid end to end, the ordinary case.
const evenly = (count, height, heading = false) =>
  Array.from({ length: count }, (_, i) => ({ top: i * height, height, heading }))

// --- page breaks
t('an empty document is still one page', m.pageBreaks([], PAGE).length === 1)

const exact = m.pageBreaks(evenly(10, 100), PAGE)
t('blocks that fill a page exactly do not spill', exact.length === 1, exact)

const two = m.pageBreaks(evenly(11, 100), PAGE)
t('one block past the end starts a second page', two.length === 2, two)
t('the second page starts at the block, not at the page height', two[1] === 1000, two)

// A block that does not fit moves down whole rather than being sliced.
const ragged = [
  { top: 0, height: 600, heading: false },
  { top: 600, height: 600, heading: false },
]
const raggedBreaks = m.pageBreaks(ragged, PAGE)
t('a block that would straddle the break moves down whole', raggedBreaks[1] === 600, raggedBreaks)

// A heading is never left alone at the foot of a page.
const orphan = [
  { top: 0, height: 800, heading: false },
  { top: 800, height: 100, heading: true },
  { top: 900, height: 400, heading: false },
]
const orphanBreaks = m.pageBreaks(orphan, PAGE)
t('a heading follows its content to the next page', orphanBreaks[1] === 800, orphanBreaks)

// Something taller than a page has nowhere to go and must be cut.
const giant = [{ top: 0, height: 3400, heading: false }]
const giantBreaks = m.pageBreaks(giant, PAGE)
t('a block taller than a page is cut across pages', giantBreaks.length === 4, giantBreaks)
t('cutting a giant block advances a whole page each time', giantBreaks[1] === 1000 && giantBreaks[2] === 2000, giantBreaks)

// The loop must always terminate, whatever the measurements say.
const nasty = [
  { top: 0, height: 5000, heading: true },
  { top: 5000, height: 0, heading: false },
  { top: 5000, height: 2500, heading: false },
]
const nastyBreaks = m.pageBreaks(nasty, PAGE)
t('degenerate measurements still terminate', nastyBreaks.length > 0 && nastyBreaks.length < 50, nastyBreaks.length)
t('page starts never go backwards', nastyBreaks.every((v, i) => i === 0 || v >= nastyBreaks[i - 1]), nastyBreaks)

// --- chunking
const breaks = Array.from({ length: 10 }, (_, i) => i * 1000)
const chunks = m.chunkPages(breaks, PAGE, 3000)
t('pages are grouped to fill the canvas budget', chunks[0].count === 3, chunks[0])
t('every page lands in exactly one chunk', chunks.reduce((n, c) => n + c.count, 0) === breaks.length, chunks)
t('chunks start where the previous one left off', chunks.every((c, i) => i === 0 || c.first === chunks[i - 1].first + chunks[i - 1].count), chunks)
t('no chunk exceeds the canvas budget', chunks.every(c => c.height <= 3000), chunks.map(c => c.height))
t('the last chunk reaches the end of the document', chunks.at(-1).first + chunks.at(-1).count === breaks.length, chunks.at(-1))

// A budget too small for even one page must still make progress rather than
// looping forever on a chunk of zero pages.
const tight = m.chunkPages(breaks, PAGE, 10)
t('an impossible budget still takes one page at a time', tight.length === breaks.length, tight.length)

const single = m.chunkPages([0], PAGE, 3000)
t('a one-page document is one chunk', single.length === 1 && single[0].count === 1, single)

for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  -> ' + JSON.stringify(c.detail)}`)
const failed = checks.filter(c => !c.ok)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
