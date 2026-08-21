// Pure-geometry tests for page virtualization. Runs in Node — no browser, so it
// is unaffected by whether a tab is compositing.
import { loadTs } from './loadTs.mjs'

const { visiblePageIds, pageSpans } = await loadTs(
  new URL('../src/ink/virtualize.ts', import.meta.url),
)

const A4 = 1754
const pages = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, height: A4 }))
const VIEW = 900

const checks = []
const check = (name, ok, detail) => checks.push({ name, ok, detail })

// geometry
const spans = pageSpans(pages, 1)
check('first page starts below the scroller padding', spans[0].top === 20, spans[0].top)
check('page pitch is height + gap', spans[1].top - spans[0].top === A4 + 22, spans[1].top - spans[0].top)

// top of a 50-page document
const top = visiblePageIds(pages, 1, 0, VIEW)
check('at the top, mounts a small window', top.length <= 3 && top[0] === 'p0', top)

// deep scroll — the case that used to render blank skeletons forever
const deepScroll = spans[30].top - 100
const deep = visiblePageIds(pages, 1, deepScroll, VIEW)
check('scrolled to page 30, page 30 is mounted', deep.includes('p30'), deep)
check('scrolled to page 30, page 0 is NOT mounted', !deep.includes('p0'), deep)

// the very last page must mount at the bottom
const bottomScroll = spans.at(-1).bottom - VIEW
const bottom = visiblePageIds(pages, 1, bottomScroll, VIEW)
check('last page mounts at the bottom', bottom.includes('p49'), bottom)

// memory bound: a 50-page PDF must never mount everything
const worst = Math.max(
  ...Array.from({ length: 60 }, (_, i) => visiblePageIds(pages, 1, i * 1500, VIEW).length),
)
check('never mounts more than 4 pages while scrolling a 50-page doc', worst <= 4, worst)
const mbPerPage = (1240 * 2 * A4 * 2 * 4) / 1048576
check(
  `peak canvas stays bounded (${(worst * mbPerPage).toFixed(0)} MB, not ${(50 * mbPerPage / 1024).toFixed(1)} GB)`,
  worst * mbPerPage < 300,
  `${(worst * mbPerPage).toFixed(0)} MB`,
)

// zoom must not break the mapping
const zoomed = visiblePageIds(pages, 2, pageSpans(pages, 2)[10].top, VIEW)
check('respects zoom when computing spans', zoomed.includes('p10'), zoomed)

// degenerate states must still show something
check('zero-height viewport still mounts a page', visiblePageIds(pages, 1, 0, 0).length === 1, visiblePageIds(pages, 1, 0, 0))
check('scrolled past the end still mounts the last page', visiblePageIds(pages, 1, 999999, VIEW).includes('p49'), true)
check('no pages yields no ids', visiblePageIds([], 1, 0, VIEW).length === 0, true)

// The active page is mounted wherever it sits. A search result or a page-list
// jump sets it and then moves the scroller, and the recompute that follows the
// move rides on a scroll event -- which does not fire in a tab that is not
// compositing. Anchoring on the active page makes the jump land regardless.
const far = visiblePageIds(pages, 1, 0, VIEW, 0.6, 'p40')
check('the active page is mounted even when far off screen', far.includes('p40'), far)
check('anchoring on the active page does not unmount the viewport', far.includes('p0'), far)
check('an active page already in view is not duplicated', visiblePageIds(pages, 1, 0, VIEW, 0.6, 'p0').filter(id => id === 'p0').length === 1, true)
check('an unknown active id is ignored', !visiblePageIds(pages, 1, 0, VIEW, 0.6, 'nope').includes('nope'), true)
check('a null active id changes nothing', visiblePageIds(pages, 1, 0, VIEW, 0.6, null).join() === visiblePageIds(pages, 1, 0, VIEW).join(), true)

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `  -> ${JSON.stringify(c.detail)}`}`)
console.log(checks.every(c => c.ok) ? '\nALL PASS' : '\nFAILURES PRESENT')
process.exit(checks.every(c => c.ok) ? 0 : 1)
