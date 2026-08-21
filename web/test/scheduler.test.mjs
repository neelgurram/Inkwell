// Spaced-repetition scheduling. These are the sums that decide when a student
// sees a fact again, so they are worth pinning down: an "Again" that schedules
// for right now makes a due-only queue loop forever, and an ease that can drift
// upward without limit turns a deck into a deck you never see.
import { loadTs } from './loadTs.mjs'

const m = await loadTs(new URL('../src/study/scheduler.ts', import.meta.url), {
  // Dexie needs a browser; the maths under test does not.
  strip: [/^import \{ db \}[^\n]*\n/m, /^import type[^\n]*\n/m],
})

const checks = []
const t = (name, ok) => checks.push({ name, ok })
const card = (over = {}) => ({ id: 'c', noteId: 'n', front: 'f', back: 'b', createdAt: 0, due: 0, interval: 0, ease: 2.5, ...over })
const NOW = 1_700_000_000_000
const DAY = 86_400_000

// --- grading
const first = m.nextSchedule(card(), true, NOW)
t('a brand-new card answered right comes back tomorrow', first.interval === 1 && first.due === NOW + DAY)

const second = m.nextSchedule(card({ interval: 1, ease: 2.6 }), true, NOW)
t('the second success is a fixed short step, not a multiplication', second.interval === 3)

const third = m.nextSchedule(card({ interval: 3, ease: 2.6 }), true, NOW)
t('a settled card grows by its ease factor', third.interval === 8)

const missed = m.nextSchedule(card({ interval: 30, ease: 2.5 }), false, NOW)
t('a missed card resets its interval', missed.interval === 0)
t('a missed card returns in minutes, not instantly', missed.due > NOW && missed.due < NOW + 3600_000)
t('a missed card loses ease', missed.ease < 2.5)

let e = 1.4
for (let i = 0; i < 10; i++) e = m.nextSchedule(card({ ease: e }), false, NOW).ease
t('ease has a floor, so a hard card stays learnable', e >= 1.3)

let up = 2.5
for (let i = 0; i < 20; i++) up = m.nextSchedule(card({ ease: up }), true, NOW).ease
t('ease has a ceiling, so an easy card cannot escape the queue', up <= 3)

// --- wording
t('a minutes-away card is described in minutes', m.describeInterval({ due: NOW + 10 * 60_000 }, NOW) === '10 min')
t('a one-day card reads singular', m.describeInterval({ due: NOW + DAY }, NOW) === '1 day')
t('a long card reads in months', m.describeInterval({ due: NOW + 90 * DAY }, NOW) === '3 months')

// --- interleaving
const deck = [
  card({ id: 'a1', noteId: 'A' }), card({ id: 'a2', noteId: 'A' }), card({ id: 'a3', noteId: 'A' }),
  card({ id: 'b1', noteId: 'B' }), card({ id: 'b2', noteId: 'B' }),
]
const mixed = m.interleave(deck)
t('interleaving keeps every card', mixed.length === deck.length && new Set(mixed.map(c => c.id)).size === 5)
t('interleaving alternates notes while both have cards', mixed[0].noteId !== mixed[1].noteId)
t('interleaving drains the longer deck at the end', mixed.at(-1).noteId === 'A')
t('a single-note queue survives interleaving', m.interleave([card({ id: 'x' })]).length === 1)
t('an empty queue interleaves to empty', m.interleave([]).length === 0)

const failed = checks.filter(c => !c.ok)
for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}`)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
