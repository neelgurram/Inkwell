import { useEffect, useRef, useState } from 'react'
import { readNote, tutorReply, type NoteReadout } from '../ai'
import { useUI } from '../state/store'
import { Icon } from './Icon'
import { Kbd } from './Kbd'

interface Turn {
  role: 'student' | 'tutor'
  text: string
}

/**
 * Explainer mode.
 *
 * A tutor that reads the note — the handwriting on it and the text of any PDF
 * imported into it — and then refuses to do the work. It asks where you are
 * stuck, then asks the next question, and keeps asking until you have got
 * there yourself.
 *
 * The refusal is the feature. Somewhere to type a question and get an answer
 * back already exists in the AI panel, and it is the wrong tool the night
 * before an exam: reading a worked solution feels exactly like understanding
 * one, right up until the next question.
 */
export function ExplainerPanel({ noteId }: { noteId: string }) {
  const { setPanel } = useUI()
  const [readout, setReadout] = useState<NoteReadout | null>(null)
  const [reading, setReading] = useState<string | null>('Reading your note…')
  const [error, setError] = useState<string | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [thinking, setThinking] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  // Reading the note happens once, when the panel opens, rather than on the
  // first question: transcribing handwriting takes real seconds, and the place
  // to spend them is while they are typing what they are stuck on.
  useEffect(() => {
    let alive = true
    setReadout(null)
    setTurns([])
    setError(null)
    setReading('Reading your note…')
    void (async () => {
      try {
        const r = await readNote(noteId, (done, total) =>
          alive && setReading(total > 1 ? `Reading your note… page ${done + 1} of ${total}` : 'Reading your note…'),
        )
        if (!alive) return
        setReadout(r)
        setReading(null)
      } catch (e) {
        if (!alive) return
        setError(e instanceof Error ? e.message : 'Could not read this note.')
        setReading(null)
      }
    })()
    return () => {
      alive = false
    }
  }, [noteId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [turns, thinking])

  const send = async (text: string) => {
    const message = text.trim()
    if (!message || !readout || thinking) return
    const history = [...turns, { role: 'student' as const, text: message }]
    setTurns(history)
    setDraft('')
    setThinking(true)
    setError(null)
    try {
      const reply = await tutorReply(readout, message, history)
      setTurns([...history, { role: 'tutor', text: reply }])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The tutor could not answer just now.')
    } finally {
      setThinking(false)
    }
  }

  const what = readout ? describe(readout) : null

  return (
    <div className="panel explainer">
      <div className="panel-head">
        <h3>Explainer</h3>
        <button className="ghost-btn tiny" title="Close" aria-label="Close panel" onClick={() => setPanel('explain')}>
          <Icon name="close" size={16} />
        </button>
      </div>

      {reading && <div className="muted">{reading}</div>}

      {what && (
        <p className="fineprint explainer-sources">
          Reading {what}. It will not give you the answer — it asks you questions until you get
          there.
        </p>
      )}

      <div className="explainer-thread">
        {readout && !turns.length && !thinking && (
          <div className="explainer-openers">
            {OPENERS.map(o => (
              <button key={o} onClick={() => void send(o)}>{o}</button>
            ))}
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`bubble ${t.role}`}>
            {t.text}
          </div>
        ))}
        {thinking && <div className="bubble tutor thinking">thinking…</div>}
        <div ref={endRef} />
      </div>

      {error && <div className="err">{error}</div>}

      <form
        className="explainer-input"
        onSubmit={e => {
          e.preventDefault()
          void send(draft)
        }}
      >
        <textarea
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            // Enter sends, shift+Enter starts a line: this is a conversation,
            // not a document.
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send(draft)
            }
          }}
          placeholder={readout ? 'What are you stuck on?' : 'Reading your note…'}
          rows={2}
          disabled={!readout || thinking}
        />
        <button type="submit" className="solid-btn" disabled={!readout || thinking || !draft.trim()}>
          Ask
        </button>
      </form>
      <div className="composer-hint" aria-hidden="true">
        <Kbd keys={['↵']} /> send <Kbd keys={['⇧', '↵']} /> new line
      </div>
    </div>
  )
}

/** Ways in, for the blank-page problem: "what are you stuck on" is a hard
 *  question when you are stuck on everything. */
const OPENERS = [
  'Walk me through this page',
  "I don't understand this topic at all",
  'Quiz me on this',
]

function describe(r: NoteReadout): string {
  const parts: string[] = []
  if (r.sources.handwriting) parts.push('your handwriting')
  if (r.sources.slides) parts.push(`${r.sources.slides} imported page${r.sources.slides === 1 ? '' : 's'}`)
  if (r.sources.typed) parts.push('your typed notes')
  if (r.sources.lecture) parts.push('the lecture recording')
  if (!parts.length) return 'this note (nothing readable on it yet)'
  if (parts.length === 1) return parts[0]
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}
