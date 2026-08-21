/**
 * Spaced repetition, in one place.
 *
 * The scheduling maths already ran inside the per-note flashcard panel, but
 * nothing ever read `due` back — so cards were generated, scheduled, and then
 * only ever seen again by whoever reopened that exact note. The scheduling was
 * real and the review was not, which is the worst of both: the work of making
 * cards without the one thing that makes cards worth making.
 *
 * Everything that grades or counts a card goes through here, so the per-note
 * deck and the daily queue can never drift into two different algorithms.
 */

import { db } from '../db/schema'
import type { Flashcard } from '../types'

export const DAY = 86_400_000

/**
 * A missed card comes back in ten minutes, not tomorrow and not instantly.
 *
 * `interval` still resets to 0 so tomorrow's schedule restarts from scratch,
 * but `due` is nudged forward: a due-only queue that set due = now would serve
 * the same card forever, and the student would never reach the end.
 */
const RELEARN_MS = 10 * 60_000

export interface Schedule {
  interval: number
  ease: number
  due: number
}

/**
 * SM-2-lite: "Again" resets the interval, "Good" grows it by the ease factor.
 *
 * The first two successes are fixed steps rather than multiplications. Applying
 * the ease straight away sent a card you had seen exactly once three days out,
 * which is how a fact you had barely learned got away from you; 1 day then 3
 * gives it two close repetitions before the interval starts compounding.
 *
 * Ease is clamped at both ends: without a floor a repeatedly missed card sinks
 * below daily and jams the queue, and without a ceiling an easy card multiplies
 * itself out to intervals you will never actually reach.
 */
export function nextSchedule(card: Flashcard, good: boolean, at = Date.now()): Schedule {
  const ease = Math.max(1.3, Math.min(3, card.ease + (good ? 0.1 : -0.2)))
  if (!good) return { interval: 0, ease, due: at + RELEARN_MS }
  const interval =
    card.interval < 1 ? 1 : card.interval === 1 ? 3 : Math.max(1, Math.round(card.interval * card.ease))
  return { interval, ease, due: at + interval * DAY }
}

export async function gradeCard(card: Flashcard, good: boolean, at = Date.now()) {
  await db.flashcards.update(card.id, nextSchedule(card, good, at))
}

/** Human-readable "next seen in…", for the confirmation after a grade. */
export function describeInterval(s: Schedule, at = Date.now()): string {
  const ms = s.due - at
  if (ms < 90 * 60_000) return `${Math.max(1, Math.round(ms / 60_000))} min`
  const days = Math.round(ms / DAY)
  if (days < 30) return `${days} day${days === 1 ? '' : 's'}`
  const months = Math.round(days / 30)
  return `${months} month${months === 1 ? '' : 's'}`
}

/** Every card ready to be reviewed, across every note, oldest-due first. */
export function dueCards(at = Date.now()): Promise<Flashcard[]> {
  return db.flashcards.where('due').belowOrEqual(at).sortBy('due')
}

export function dueCount(at = Date.now()): Promise<number> {
  return db.flashcards.where('due').belowOrEqual(at).count()
}

/**
 * When the next card becomes due, or null if there are none at all. Used to
 * tell an empty queue "you're done for today" apart from "you have no cards".
 */
export async function nextDueAt(): Promise<number | null> {
  const soonest = await db.flashcards.orderBy('due').first()
  return soonest ? soonest.due : null
}

/**
 * Round-robins due cards by note so consecutive cards rarely share a source.
 *
 * Due order alone marches through one note's whole deck before touching the
 * next, and blocked practice like that is the arrangement spaced repetition
 * exists to avoid — you end up recalling the note, not the fact.
 */
export function interleave(cards: Flashcard[]): Flashcard[] {
  const byNote = new Map<string, Flashcard[]>()
  for (const c of cards) {
    const list = byNote.get(c.noteId)
    if (list) list.push(c)
    else byNote.set(c.noteId, [c])
  }
  const decks = [...byNote.values()]
  const out: Flashcard[] = []
  for (let i = 0; out.length < cards.length; i++) {
    for (const deck of decks) if (i < deck.length) out.push(deck[i])
  }
  return out
}
