// Validates the exact jsPDF API exportNoteToPdf depends on, after the 2.x -> 4.x
// major bump. A build passing says nothing about runtime signatures.
const { jsPDF } = await import('jspdf')

// 1x1 red JPEG
const JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsL' +
  'DBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAAB' +
  'AAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='

const W = 1240, H = 1754
const checks = []
const ok = (name, cond, detail) => checks.push({ name, ok: !!cond, detail })

const doc = new jsPDF({ orientation: 'portrait', unit: 'px', format: [W, H], compress: true })
ok('constructor accepts {orientation, unit:px, format:[w,h], compress}', true)

doc.addImage(JPEG, 'JPEG', 0, 0, W, H)
ok('addImage(dataUrl, "JPEG", x, y, w, h)', true)

doc.addPage([W, H], 'portrait')
doc.addImage(JPEG, 'JPEG', 0, 0, W, H)
ok('addPage([w,h], orientation)', doc.internal.getNumberOfPages() === 2, doc.internal.getNumberOfPages())

const buf = new Uint8Array(doc.output('arraybuffer'))
const header = String.fromCharCode(...buf.slice(0, 5))
const tail = String.fromCharCode(...buf.slice(-8))
ok('output is a real PDF', header === '%PDF-', header)
ok('PDF is terminated', tail.includes('%%EOF'), JSON.stringify(tail))
ok('non-trivial size', buf.length > 1000, `${buf.length} bytes`)
ok('save() still exists', typeof doc.save === 'function')

// landscape path (wide PDF pages / imported slides)
const land = new jsPDF({ orientation: 'landscape', unit: 'px', format: [H, W], compress: true })
land.addImage(JPEG, 'JPEG', 0, 0, H, W)
ok('landscape orientation works', new Uint8Array(land.output('arraybuffer')).length > 1000)

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail !== undefined ? `  (${c.detail})` : ''}`)
console.log(checks.every(c => c.ok) ? '\nALL PASS' : '\nFAILURES')
process.exit(checks.every(c => c.ok) ? 0 : 1)
