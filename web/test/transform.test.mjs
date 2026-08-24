// Resizing a lasso selection. The scale factor a drag implies, the point that
// stays still while it happens, and what a stroke looks like afterwards.
//
// Worth pinning down because the failures here are quiet ones: a selection that
// drifts instead of resizing, handwriting stretched out of shape, a shrunken
// paragraph whose nib never shrank so the letters fill in solid, or a corner
// dragged past its anchor turning the whole thing inside out.
import { loadTs } from './loadTs.mjs'

const m = await loadTs(new URL('../src/ink/transform.ts', import.meta.url), {
  strip: [/^import type[^\n]*\n/m],
  // itemBBox is three lines of arithmetic; importing geom.ts drags in the rest.
  replace: [[
    /^import \{ itemBBox \}[^\n]*\n/m,
    'const itemBBox = i => [Math.min(i.x, i.x + i.w), Math.min(i.y, i.y + i.h), Math.max(i.x, i.x + i.w), Math.max(i.y, i.y + i.h)]\n',
  ]],
})

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })
const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol

const stroke = (pts, over = {}) => ({
  id: 's', pageId: 'p', noteId: 'n', tool: 'pen', color: '#000', size: 4,
  points: pts,
  bbox: [
    Math.min(...pts.filter((_, i) => i % 4 === 0)),
    Math.min(...pts.filter((_, i) => i % 4 === 1)),
    Math.max(...pts.filter((_, i) => i % 4 === 0)),
    Math.max(...pts.filter((_, i) => i % 4 === 1)),
  ],
  createdAt: 0, audioStart: null, audioEnd: null, ...over,
})
const item = over => ({ id: 'i', pageId: 'p', noteId: 'n', kind: 'rect', x: 0, y: 0, w: 10, h: 10, createdAt: 0, audioStart: null, ...over })

// --- bounds
t('nothing selected has no bounds', m.selectionBounds([], []) === null)

const b = m.selectionBounds([stroke([100, 100, 0.5, 0, 200, 300, 0.5, 10])], [item({ x: 50, y: 250, w: 100, h: 100 })])
t('bounds cover strokes and items together', b.x === 50 && b.y === 100 && b.w === 150 && b.h === 250, b)

// --- anchors
const box = { x: 100, y: 100, w: 200, h: 100 }
t('dragging the SE handle pins the NW corner', JSON.stringify(m.anchorFor(box, 'se')) === JSON.stringify({ x: 100, y: 100 }))
t('dragging the NW handle pins the SE corner', JSON.stringify(m.anchorFor(box, 'nw')) === JSON.stringify({ x: 300, y: 200 }))
t('dragging the NE handle pins the SW corner', JSON.stringify(m.anchorFor(box, 'ne')) === JSON.stringify({ x: 100, y: 200 }))

// --- scale factor
t('a drag that lands on the handle changes nothing', near(m.scaleFor(box, 'se', 300, 200), 1))
t('dragging the corner twice as far doubles the size', near(m.scaleFor(box, 'se', 500, 300), 2))
t('dragging back toward the anchor shrinks it', m.scaleFor(box, 'se', 200, 150) < 1)
t('the NW handle scales the same way from its own corner', near(m.scaleFor(box, 'nw', 100 - 200, 100 - 100), 2))

// The clamps: never inside out, never vanishing, never absurd.
t('dragging past the anchor cannot invert the selection', m.scaleFor(box, 'se', 0, 0) > 0)
const tiny = { x: 0, y: 0, w: 40, h: 40 }
t('a selection cannot be shrunk below the minimum', tiny.w * m.scaleFor(tiny, 'se', 1, 1) >= m.MIN_SELECTION_SIZE - 1e-9)
t('the scale factor is capped at something sane', m.scaleFor(box, 'se', 1e6, 1e6) <= 20)

// --- staying on the page
const onPage = { x: 900, y: 100, w: 200, h: 100 }
const k = m.clampToPage(onPage, 'nw', 4, 1240, 1754)
t('growing is limited so the selection stays on the page', 1100 - (1100 - 900) * k >= -1e-6, k)
t('a resize that already fits is left alone', near(m.clampToPage({ x: 100, y: 100, w: 100, h: 100 }, 'se', 2, 1240, 1754), 2))

// --- applying it
const s = stroke([100, 100, 0.5, 0, 200, 200, 0.7, 10])
const doubled = m.scaleStroke(s, 100, 100, 2)
t('the anchored point does not move', doubled.points[0] === 100 && doubled.points[1] === 100)
t('the far point moves out by the factor', doubled.points[4] === 300 && doubled.points[5] === 300)
t('pressure and timing are left alone', doubled.points[2] === 0.5 && doubled.points[7] === 10)
t('the nib scales with the writing', doubled.size === 8)
t('the bounding box scales too', JSON.stringify(doubled.bbox) === JSON.stringify([100, 100, 300, 300]))
t('the original stroke is not mutated', s.points[4] === 200 && s.size === 4)

const halved = m.scaleStroke(doubled, 100, 100, 0.5)
t('scaling back returns the original geometry', halved.points[4] === 200 && halved.size === 4)

const scaledItem = m.scaleItem(item({ x: 100, y: 100, w: 40, h: 20, fontSize: 28, size: 3 }), 100, 100, 2)
t('an item scales about the anchor', scaledItem.x === 100 && scaledItem.w === 80 && scaledItem.h === 40)
t('type in a text box scales with the box', scaledItem.fontSize === 56)
t('a shape stroke weight scales too', scaledItem.size === 6)

const plain = m.scaleItem(item({ x: 0, y: 0, w: 10, h: 10 }), 0, 0, 3)
t('an item without a font size does not gain one', !('fontSize' in plain) || plain.fontSize === undefined)

for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  -> ' + JSON.stringify(c.detail)}`)
const failed = checks.filter(c => !c.ok)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
