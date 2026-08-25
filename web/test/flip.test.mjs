// Mirroring a lasso selection.
//
// A flip is easy to get subtly wrong: the contents land in the right place but
// the selection as a whole shifts, or a rotated shape keeps facing the way it
// did before the mirror, which looks like the flip half-worked.
import { loadTs } from './loadTs.mjs'

const geom = await loadTs(new URL('../src/ink/geom.ts', import.meta.url), {
  strip: [/^import type[^\n]*\n/m],
})
const m = await loadTs(new URL('../src/ink/transform.ts', import.meta.url), {
  strip: [/^import type[^\n]*\n/m],
  replace: [[/^import \{ itemBBox \}[^\n]*\n/m, `const itemBBox = ${geom.itemBBox.toString()}\n`]],
})

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol

const stroke = (pts, over = {}) => ({
  id: 's', pageId: 'p', noteId: 'n', tool: 'pen', color: '#000', size: 4,
  points: pts,
  bbox: [
    Math.min(...pts.filter((_, i) => i % 4 === 0)), Math.min(...pts.filter((_, i) => i % 4 === 1)),
    Math.max(...pts.filter((_, i) => i % 4 === 0)), Math.max(...pts.filter((_, i) => i % 4 === 1)),
  ],
  createdAt: 0, audioStart: null, audioEnd: null, ...over,
})
const item = over => ({ id: 'i', pageId: 'p', noteId: 'n', kind: 'rect', x: 0, y: 0, w: 10, h: 10, createdAt: 0, audioStart: null, ...over })

const box = { x: 100, y: 100, w: 200, h: 100 }   // mid x 200, mid y 150

// --- ink
const s = stroke([120, 110, 0.5, 0, 180, 190, 0.7, 10])
const h = m.flipStroke(s, box, 'x')
t('a point left of the middle lands the same distance right of it',
  near(h.points[0], 280) && near(h.points[4], 220), h.points)
t('a horizontal flip leaves the vertical alone', near(h.points[1], 110) && near(h.points[5], 190))
t('pressure and timing survive a flip', h.points[2] === 0.5 && h.points[7] === 10)
t('the box is mirrored too, and still reads low-to-high',
  h.bbox[0] < h.bbox[2] && near(h.bbox[0], 220) && near(h.bbox[2], 280), h.bbox)

const v = m.flipStroke(s, box, 'y')
t('a vertical flip mirrors y', near(v.points[1], 190) && near(v.points[5], 110), v.points)
t('a vertical flip leaves x alone', near(v.points[0], 120) && near(v.points[4], 180))

t('flipping twice returns the ink exactly',
  m.flipStroke(h, box, 'x').points.every((n, i) => near(n, s.points[i])))
t('the original stroke is not mutated', s.points[0] === 120)

// A flip must mirror the contents inside the selection, not move the selection.
const spread = [stroke([100, 100, 0.5, 0, 300, 200, 0.5, 10])]
const after = spread.map(x => m.flipStroke(x, box, 'x'))
const before = m.selectionBounds(spread, [])
const now = m.selectionBounds(after, [])
t('the selection stays exactly where it was',
  near(now.x, before.x) && near(now.w, before.w), { before, now })

// --- items
const it = m.flipItem(item({ x: 110, y: 100, w: 40, h: 20 }), box, 'x')
t('an item is mirrored by its far edge, not its origin', near(it.x, 250), it.x)
t('a vertical item flip mirrors y',
  near(m.flipItem(item({ x: 0, y: 110, w: 40, h: 20 }), box, 'y').y, 170))

const turned = m.flipItem(item({ x: 110, y: 100, w: 40, h: 20, rotation: 0.4 }), box, 'x')
t('a rotated item has its angle mirrored as well', near(turned.rotation, -0.4), turned.rotation)
t('an upright item does not gain a rotation', m.flipItem(item({}), box, 'x').rotation === undefined)
t('flipping a rotated item twice restores its angle',
  near(m.flipItem(turned, box, 'x').rotation, 0.4))

for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  -> ' + JSON.stringify(c.detail)}`)
const failed = checks.filter(c => !c.ok)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
