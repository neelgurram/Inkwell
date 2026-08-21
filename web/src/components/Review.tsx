import { useCallback, useEffect, useMemo, useState } from 'react'
import { db } from '../db/schema'
import { useUI } from '../state/store'
import {
  describeInterval, dueCards, gradeCard, interleave, nextDueAt, nextSchedule,
} from '../study/scheduler'
import { InkwellMark } from '../brand/Logo'
import { Icon } from './Icon'
import type { Flashcard } from '../types'

/**
 * The daily review queue — every card that is due, from every note, in one run.
 *
 * The session works from a snapshot taken when it opens rather than from a live
 * query. A live query would rewrite the queue underneath the student on every
 * grade: cards would jump position, and a missed card would reappear the
 * instant it was buried. A fixed list ends, and ending is the point.
 *
 * A missed card is pushed to the back of this run instead of being dropped, so
 * "Again" means "ask me again today", which is what the word promises.
 */
export function Review() {
  const { setActiveNote } = useUI()
  const [queue, setQueue] = useState<Flashcard[] | null>(null)
  const [titles, setTitles] = useState<Map<string, string>>(new Map())
  const [pos, setPos] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [reviewed, setReviewed] = useState(0)
  const [again, setAgain] = useState(0)
  const [nextAt, setNextAt] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      const [cards, notes, soonest] = await Promise.all([dueCards(), db.notes.toArray(), nextDueAt()])
      if (!alive) return
      setTitles(new Map(notes.map(n => [n.id, n.title])))
      setNextAt(soonest)
      // Interleave notes rather than marching through one deck at a time.
      // Mixing subjects is the part of spaced repetition that actually makes
      // recall stick, and due-order alone would group a whole note together.
      setQueue(interleave(cards))
    })()
    return () => {
      alive = false
    }
  }, [])

  const card = queue?.[pos]
  const remaining = queue ? queue.length - pos : 0

  const answer = useCallback(
    async (good: boolean) => {
      if (!card) return
      await gradeCard(card, good)
      setRevealed(false)
      setReviewed(n => n + 1)
      if (good) {
        setPos(p => p + 1)
      } else {
        setAgain(n => n + 1)
        // Re-ask it later in this same run, with the freshly written schedule
        // so a second miss keeps stepping the ease down.
        const updated = (await db.flashcards.get(card.id)) ?? card
        setQueue(q => (q ? [...q.slice(0, pos), ...q.slice(pos + 1), updated] : q))
      }
    },
    [card, pos],
  )

  // Reviewing is repetitive by design, so it should be possible without moving
  // your hand: space reveals, 1 and 2 grade.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card) return
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        setRevealed(r => !r)
      } else if (revealed && (e.key === '1' || e.key === '2')) {
        e.preventDefault()
        void answer(e.key === '2')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [card, revealed, answer])

  const goHome = () => {
    window.location.hash = '#/'
  }

  const openSource = () => {
    if (!card) return
    window.location.hash = `#/n/${card.noteId}`
    setActiveNote(card.noteId)
  }

  const preview = useMemo(
    () =>
      card
        ? {
            again: describeInterval(nextSchedule(card, false)),
            good: describeInterval(nextSchedule(card, true)),
          }
        : null,
    [card],
  )

  return (
    <div className="review">
      <header className="review-head">
        <button className="ghost-btn mark-btn" onClick={goHome} title="All notes" aria-label="All notes">
          <InkwellMark size={22} />
        </button>
        <h1>Today's review</h1>
        <span className="review-count">{queue ? `${remaining} left` : ''}</span>
      </header>

      {!queue && <div className="review-empty muted">Gathering your cards…</div>}

      {queue && !card && (
        <div className="review-done">
          <div className="review-tick">
            <Icon name="check" size={34} />
          </div>
          {reviewed > 0 ? (
            <>
              <h2>Done for today</h2>
              <p className="muted">
                {reviewed} card{reviewed === 1 ? '' : 's'} reviewed
                {again > 0 && `, ${again} you'll see again`}.
              </p>
            </>
          ) : nextAt === null ? (
            <>
              <h2>No cards yet</h2>
              <p className="muted">
                Open a note, then use the AI panel to turn it into flashcards. They'll show up here
                when they're due.
              </p>
            </>
          ) : (
            <>
              <h2>Nothing due</h2>
              <p className="muted">Your next card comes back {relativeDay(nextAt)}.</p>
            </>
          )}
          <button className="review-primary" onClick={goHome}>
            Back to notes
          </button>
        </div>
      )}

      {card && (
        <div className="review-stage">
          <button className="review-source" onClick={openSource} title="Open the note this came from">
            <Icon name="book" size={14} />
            {titles.get(card.noteId) ?? 'Untitled note'}
          </button>

          <button
            type="button"
            className="review-card"
            aria-expanded={revealed}
            onClick={() => setRevealed(r => !r)}
          >
            <div className="review-front">{card.front}</div>
            {revealed ? (
              <div className="review-back">{card.back}</div>
            ) : (
              <div className="fineprint">tap to reveal · space</div>
            )}
          </button>

          {revealed && (
            <div className="review-actions">
              <button className="grade again" onClick={() => void answer(false)}>
                <span>Again</span>
                <small>{preview?.again}</small>
              </button>
              <button className="grade good" onClick={() => void answer(true)}>
                <span>Good</span>
                <small>{preview?.good}</small>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function relativeDay(at: number): string {
  const days = Math.round((at - Date.now()) / 86_400_000)
  if (days <= 0) return 'in a few minutes'
  if (days === 1) return 'tomorrow'
  if (days < 30) return `in ${days} days`
  return `on ${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}
