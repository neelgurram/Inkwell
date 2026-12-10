import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { renameNote } from '../db/repo'
import {
  api, askNotes, autoTagNote, generateFlashcards, summarizeNote, transcribeNote,
} from '../ai'
import { useUI } from '../state/store'
import { gradeCard } from '../study/scheduler'
import { Icon } from './Icon'
import { Kbd } from './Kbd'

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

      {/* Which models are actually reachable, as chips rather than a sentence. */}
      <div className="chips panel-sub" aria-label="AI providers">
        {!providers && <span className="chip"><span className="spin" aria-hidden="true" />Checking providers</span>}
        {providers === 'backend unreachable' && <span className="chip warn"><span className="chip-dot" />Backend unreachable</span>}
        {providers === 'offline fallback only' && <span className="chip warn"><span className="chip-dot" />Offline fallback only</span>}
        {providers && providers !== 'backend unreachable' && providers !== 'offline fallback only' &&
          providers.split(' → ').map((p, i) => (
            <span className="chip good" key={p} title={i === 0 ? 'Tried first' : `Fallback ${i}`}>
              <span className="chip-dot" />
              {p}
            </span>
          ))}
      </div>

      <section>
        <h4>Ask your notes</h4>
        <form
          className="composer"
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
            aria-label="Ask a question about your notes"
            onChange={e => setQuestion(e.target.value)}
          />
          <div className="composer-foot">
            <label className="scope">
              <input type="checkbox" checked={scopeAll} onChange={e => setScopeAll(e.target.checked)} />
              <span className="knob" aria-hidden="true" />
              {scopeAll ? 'Every note' : 'This note'}
            </label>
            <Kbd keys={['↵']} />
            <button type="submit" className="solid-btn" disabled={busy !== null}>
              {busy === 'ask' ? <><span className="spin" aria-hidden="true" />Thinking</> : 'Ask'}
            </button>
          </div>
        </form>
        {answer && (
          <div className="answer">
            <div className="prose">{answer.text}</div>
            <div className="chips">
              <span className="chip"><Icon name="sparkle" size={12} />via {answer.provider}</span>
              <span className="chip">{scopeAll ? 'All notes' : 'This note'}</span>
            </div>
          </div>
        )}
      </section>

      <section>
        <h4>Generate</h4>
        <div className="ai-actions">
          <button
            disabled={busy !== null}
            onClick={() =>
              guard('transcribe', async () => {
                await transcribeNote(noteId, (d, t) => setProgress(`page ${d}/${t}`))
              })
            }
          >
            <span className="act-icon"><Icon name="pen" size={16} /></span>
            <span className="act-text">
              <span className="act-name">{busy === 'transcribe' ? `Transcribing ${progress}…` : 'Transcribe handwriting'}</span>
              <span className="act-desc">Read the ink so search and AI can see it</span>
            </span>
            {busy === 'transcribe' && <span className="spin" aria-hidden="true" />}
          </button>

          <button disabled={busy !== null} onClick={() => guard('summarize', async () => { await summarizeNote(noteId) })}>
            <span className="act-icon"><Icon name="pages" size={16} /></span>
            <span className="act-text">
              <span className="act-name">{busy === 'summarize' ? 'Summarising…' : 'Summarise'}</span>
              <span className="act-desc">A short paragraph from ink and lecture</span>
            </span>
            {busy === 'summarize' && <span className="spin" aria-hidden="true" />}
          </button>

          <button
            disabled={busy !== null}
            onClick={() => guard('flashcards', async () => { await generateFlashcards(noteId) })}
          >
            <span className="act-icon"><Icon name="cards" size={16} /></span>
            <span className="act-text">
              <span className="act-name">{busy === 'flashcards' ? 'Writing cards…' : 'Make flashcards'}</span>
              <span className="act-desc">Spaced-repetition cards from this note</span>
            </span>
            {busy === 'flashcards' && <span className="spin" aria-hidden="true" />}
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
            <span className="act-icon"><Icon name="text" size={16} /></span>
            <span className="act-text">
              <span className="act-name">{busy === 'tags' ? 'Tagging…' : 'Auto-tag & title'}</span>
              <span className="act-desc">Name an untitled note and file it</span>
            </span>
            {busy === 'tags' && <span className="spin" aria-hidden="true" />}
          </button>
        </div>
      </section>

      {error && <div className="err block">{error}</div>}

      {(note.summary || note.tags?.length) ? (
        <section>
          <h4>Summary</h4>
          {note.tags?.length ? (
            <div className="tags" style={{ marginBottom: note.summary ? 12 : 0 }}>
              {note.tags.map(t => (
                <span className="tag" key={t}>
                  {t}
                </span>
              ))}
            </div>
          ) : null}
          {note.summary && <div className="prose">{note.summary}</div>}
        </section>
      ) : null}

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

  // Grading goes through the shared scheduler so this deck and the daily queue
  // can never end up running two different algorithms over the same cards.
  const grade = async (good: boolean) => {
    if (!card) return
    await gradeCard(card, good)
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
          <div className="chips">
            <span className="chip">{index + 1} of {cards.length}</span>
            <button
              className="linkish"
              onClick={async () => {
                if (confirm('Delete all flashcards for this note?')) {
                  await db.flashcards.where('noteId').equals(noteId).delete()
                  setIndex(0)
                }
              }}
            >
              Clear deck
            </button>
          </div>
        </>
      )}
    </div>
  )
}
