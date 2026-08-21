import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { renameNote } from '../db/repo'
import {
  api, askNotes, autoTagNote, generateFlashcards, summarizeNote, transcribeNote,
} from '../ai'
import { useUI } from '../state/store'
import { Icon } from './Icon'

type Busy = null | 'transcribe' | 'summarize' | 'flashcards' | 'tags' | 'ask'

export function AIPanel({ noteId }: { noteId: string }) {
  const { setPanel } = useUI()
  const note = useLiveQuery(() => db.notes.get(noteId), [noteId])
  const [busy, setBusy] = useState<Busy>(null)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<{ text: string; provider: string } | null>(null)
  const [scopeAll, setScopeAll] = useState(false)
  const [providers, setProviders] = useState<string>('')

  useEffect(() => {
    api
      .health()
      .then(h => {
        const live = h.providers.filter(p => p.available).map(p => p.name)
        setProviders(live.length ? live.join(' → ') : 'offline fallback only')
      })
      .catch(() => setProviders('backend unreachable'))
  }, [])

  const guard = async (kind: Busy, fn: () => Promise<void>) => {
    setBusy(kind)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
      setProgress('')
    }
  }

  if (!note) return null

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>AI</h3>
        <button
          className="ghost-btn tiny"
          title="Close"
          aria-label="Close panel"
          onClick={() => setPanel('ai')}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="provider">Providers: {providers || '…'}</div>

      <div className="ai-actions">
        <button
          disabled={busy !== null}
          onClick={() =>
            guard('transcribe', async () => {
              await transcribeNote(noteId, (d, t) => setProgress(`page ${d}/${t}`))
            })
          }
        >
          {busy === 'transcribe' ? `Transcribing ${progress}…` : 'Transcribe handwriting'}
        </button>

        <button disabled={busy !== null} onClick={() => guard('summarize', async () => { await summarizeNote(noteId) })}>
          {busy === 'summarize' ? 'Summarising…' : 'Summarise'}
        </button>

        <button
          disabled={busy !== null}
          onClick={() => guard('flashcards', async () => { await generateFlashcards(noteId) })}
        >
          {busy === 'flashcards' ? 'Writing cards…' : 'Make flashcards'}
        </button>

        <button
          disabled={busy !== null}
          onClick={() =>
            guard('tags', async () => {
              const r = await autoTagNote(noteId)
              if (r.title && note.title.startsWith('Untitled')) await renameNote(noteId, r.title)
            })
          }
        >
          {busy === 'tags' ? 'Tagging…' : 'Auto-tag & title'}
        </button>
      </div>

      {error && <div className="err block">{error}</div>}

      {note.tags?.length ? (
        <div className="tags">
          {note.tags.map(t => (
            <span className="tag" key={t}>
              {t}
            </span>
          ))}
        </div>
      ) : null}

      {note.summary && (
        <section>
          <h4>Summary</h4>
          <div className="prose">{note.summary}</div>
        </section>
      )}

      <section>
        <h4>Ask your notes</h4>
        <form
          onSubmit={e => {
            e.preventDefault()
            if (!question.trim()) return
            void guard('ask', async () => {
              const r = await askNotes(question, scopeAll ? undefined : noteId)
              setAnswer({ text: r.text, provider: r.provider })
            })
          }}
        >
          <input
            value={question}
            placeholder="e.g. what did I say about ATP synthase?"
            onChange={e => setQuestion(e.target.value)}
          />
          <label className="check">
            <input type="checkbox" checked={scopeAll} onChange={e => setScopeAll(e.target.checked)} />
            Search every note, not just this one
          </label>
          <button type="submit" disabled={busy !== null}>
            {busy === 'ask' ? 'Thinking…' : 'Ask'}
          </button>
        </form>
        {answer && (
          <div className="prose">
            {answer.text}
            <div className="fineprint">via {answer.provider}</div>
          </div>
        )}
      </section>

      {note.transcript && (
        <section>
          <h4>Transcript</h4>
          <div className="prose small">{note.transcript}</div>
        </section>
      )}
    </div>
  )
}

export function FlashcardsPanel({ noteId }: { noteId: string }) {
  const { setPanel } = useUI()
  const cards = useLiveQuery(() => db.flashcards.where('noteId').equals(noteId).toArray(), [noteId]) ?? []
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)

  const card = cards[index]

  /** SM-2-lite: "Again" resets, "Good" grows the interval by the ease factor. */
  const grade = async (good: boolean) => {
    if (!card) return
    const interval = good ? Math.max(1, Math.round((card.interval || 1) * card.ease)) : 0
    const ease = Math.max(1.3, card.ease + (good ? 0.1 : -0.2))
    await db.flashcards.update(card.id, {
      interval,
      ease,
      due: Date.now() + interval * 86_400_000,
    })
    setRevealed(false)
    setIndex(i => (i + 1) % Math.max(1, cards.length))
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Flashcards</h3>
        <button
          className="ghost-btn tiny"
          title="Close"
          aria-label="Close panel"
          onClick={() => setPanel('flashcards')}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      {!cards.length && <div className="muted">No cards yet. Generate some from the AI panel.</div>}

      {card && (
        <>
          <button
            type="button"
            className="card"
            aria-expanded={revealed}
            onClick={() => setRevealed(r => !r)}
          >
            <div className="card-front">{card.front}</div>
            {revealed && <div className="card-back">{card.back}</div>}
            {!revealed && <div className="fineprint">tap to reveal</div>}
          </button>
          <div className="card-actions">
            <button onClick={() => void grade(false)}>Again</button>
            <button onClick={() => void grade(true)}>Good</button>
          </div>
          <div className="fineprint">
            {index + 1} / {cards.length}
            {' · '}
            <button
              className="linkish"
              onClick={async () => {
                if (confirm('Delete all flashcards for this note?')) {
                  await db.flashcards.where('noteId').equals(noteId).delete()
                  setIndex(0)
                }
              }}
            >
              clear deck
            </button>
          </div>
        </>
      )}
    </div>
  )
}
