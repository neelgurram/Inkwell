// Rotating a lasso selection.
//
// The quiet failures here are geometric: a selection that drifts across the
// page instead of turning on the spot, a rectangle that orbits the centre while
// staying stubbornly upright, or a bounding box that no longer contains what it
// is drawn around once the contents are at an angle.
import { loadTs } from './loadTs.mjs'

const geom = await loadTs(new URL('../src/ink/geom.ts', import.meta.url), {
  strip: [/^import type[^\n]*\n/m],
})
const m = await loadTs(new URL('../src/ink/transform.ts', import.meta.url), {
  strip: [/^import type[^\n]*\n/m],
  replace: [[
    /^import \{ itemBBox \}[^\n]*\n/m,
    `const itemBBox = ${geom.itemBBox.toString()}\n`,
  ]],
})

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })
const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol
const DEG = Math.PI / 180

const stroke = (pts, over = {}) => ({
  id: 's', pageId: 'p', noteId: 'n', tool: 'pen', color: '#000', size: 4,
  points: pts, bbox: [0, 0, 0, 0], createdAt: 0, audioStart: null, audioEnd: null, ...over,
})
const item = over => ({ id: 'i', pageId: 'p', noteId: 'n', kind: 'rect', x: 0, y: 0, w: 10, h: 10, createdAt: 0, audioStart: null, ...over })

// --- rotating ink
const s = stroke([100, 0, 0.5, 0, 200, 0, 0.5, 10])
const quarter = m.rotateStroke(s, 0, 0, 90 * DEG)
t('a quarter turn about the origin lands on the other axis',
  near(quarter.points[0], 0, 1e-9) && near(quarter.points[1], 100, 1e-9), quarter.points.slice(0, 2))
t('pressure and timing survive a rotation',
  quarter.points[2] === 0.5 && quarter.points[7] === 10)
t('the original stroke is not mutated', s.points[0] === 100)

const full = m.rotateStroke(m.rotateStroke(s, 50, 50, 180 * DEG), 50, 50, 180 * DEG)
t('two half turns return the ink exactly where it started',
  near(full.points[0], 100, 1e-9) && near(full.points[4], 200, 1e-9), full.points)

// The box of a rotated shape is not the rotation of its box.
const diagonal = stroke([0, 0, 0.5, 0, 100, 0, 0.5, 10], { size: 0 })
const turned = m.rotateStroke(diagonal, 0, 0, 45 * DEG)
t('the bounding box is rebuilt from the rotated points',
  near(turned.bbox[2], 70.71, 0.01) && near(turned.bbox[3], 70.71, 0.01), turned.bbox)

// --- rotating items
// The item's centre is (110, 5); a quarter turn about the origin sends it to
// (-5, 110), not (0, 110) -- the y offset becomes an x offset.
const r = m.rotateItem(item({ x: 100, y: 0, w: 20, h: 10 }), 0, 0, 90 * DEG)
t('an item swings round the centre it was given',
  near(r.x + r.w / 2, -5, 1e-9) && near(r.y + r.h / 2, 110, 1e-9), { cx: r.x + r.w / 2, cy: r.y + r.h / 2 })
t('an item also turns to face the new direction', near(r.rotation, 90 * DEG))
t('rotation accumulates rather than replacing',
  near(m.rotateItem(r, 0, 0, 90 * DEG).rotation, 180 * DEG))
t('an unrotated item starts from zero, not undefined',
  near(m.rotateItem(item({}), 0, 0, 30 * DEG).rotation, 30 * DEG))

// --- the grip and the angle it implies
const box = { x: 100, y: 100, w: 200, h: 100 }
const grip = m.rotateGripPoint(box)
t('the grip sits above the middle of the box', grip.x === 200 && grip.y === 100 - m.ROTATE_ARM, grip)
t('holding the grip still is no rotation at all', near(m.angleFor(box, grip.x, grip.y), 0))

const centre = m.boundsCentre(box)
const right = m.angleFor(box, centre.x + 100, centre.y)
t('dragging the grip to the right is a quarter turn clockwise', near(right, 90 * DEG, 1e-9), right / DEG)

// --- snapping
t('a near-vertical angle snaps upright', near(m.snapAngle(2 * DEG), 0))
t('a near-square angle snaps square', near(m.snapAngle(88 * DEG), 90 * DEG))
t('a deliberate slant is left alone', near(m.snapAngle(37 * DEG), 37 * DEG))
t('the snap window is narrow enough to escape', !near(m.snapAngle(8 * DEG), 0))

// --- bounding boxes have to grow when contents turn
const upright = geom.itemBBox(item({ x: 0, y: 0, w: 100, h: 20 }))
const tilted = geom.itemBBox(item({ x: 0, y: 0, w: 100, h: 20, rotation: 45 * DEG }))
// A long thin box turned 45 degrees gets narrower across, not wider: what has
// to grow is the box's area, and its height.
const area = b => (b[2] - b[0]) * (b[3] - b[1])
t('a rotated item needs a bigger upright box to contain it', area(tilted) > area(upright), { upright: area(upright), tilted: area(tilted) })
t('the box grows on the axis the shape now spans', (tilted[3] - tilted[1]) > (upright[3] - upright[1]), { upright, tilted })
t('a square turned 45 degrees grows on both axes', (() => {
  const sq = geom.itemBBox(item({ x: 0, y: 0, w: 40, h: 40, rotation: 45 * DEG }))
  return (sq[2] - sq[0]) > 40 && (sq[3] - sq[1]) > 40
})())
t('a rotated box stays centred on the item',
  near((tilted[0] + tilted[2]) / 2, 50, 1e-9) && near((tilted[1] + tilted[3]) / 2, 10, 1e-9), tilted)

// --- hit-testing has to follow the rotation
const tall = item({ x: 0, y: 0, w: 100, h: 20, rotation: 90 * DEG })
t('a point inside the rotated shape is a hit', geom.itemHit(tall, 50, 50, 0))
t('a point inside the old upright shape is now a miss', !geom.itemHit(tall, 95, 10, 0))

for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  -> ' + JSON.stringify(c.detail)}`)
const failed = checks.filter(c => !c.ok)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
