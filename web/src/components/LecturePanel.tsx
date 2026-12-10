import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { seekBus } from '../audio/recorder'
import { transcribeLecture } from '../ai/lecture'
import { useUI } from '../state/store'
import { Icon } from './Icon'

const fmt = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function LecturePanel({ noteId }: { noteId: string }) {
  const { setPanel, playheadMs, setPlayhead, isPlaying } = useUI()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const activeRef = useRef<HTMLButtonElement>(null)

  const segments = useLiveQuery(
    () => db.segments.where('noteId').equals(noteId).sortBy('start'),
    [noteId],
  ) ?? []
  const recordings = useLiveQuery(
    () => db.recordings.where('noteId').equals(noteId).sortBy('createdAt'),
    [noteId],
  ) ?? []
  const strokes = useLiveQuery(
    () => db.strokes.where('noteId').equals(noteId).toArray(),
    [noteId],
  ) ?? []

  /** How many strokes were written while each segment was being spoken. */
  const inkPerSegment = useMemo(() => {
    const counts = new Map<string, number>()
    const timed = strokes.filter(s => s.audioStart !== null)
    for (const seg of segments) {
      counts.set(
        seg.id,
        timed.filter(s => s.audioStart! >= seg.start - 1500 && s.audioStart! <= seg.end + 1500).length,
      )
    }
    return counts
  }, [segments, strokes])

  const current = useMemo(() => {
    if (playheadMs === null) return null
    // End is exclusive: consecutive segments share a boundary, so `<= end`
    // would match the segment that just finished rather than the one starting.
    return (
      segments.find(s => playheadMs >= s.start && playheadMs < s.end) ??
      [...segments].reverse().find(s => s.start <= playheadMs) ??
      null
    )
  }, [segments, playheadMs])

  const inkTotal = useMemo(() => strokes.filter(s => s.audioStart !== null).length, [strokes])
  const totalMs = recordings.reduce((sum, r) => sum + (r.durationMs || 0), 0)

  // Follow along while the recording plays.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [current?.id])

  const shown = filter.trim()
    ? segments.filter(s => s.text.toLowerCase().includes(filter.trim().toLowerCase()))
    : segments

  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      await transcribeLecture(noteId)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Lecture</h3>
        <button
          className="ghost-btn tiny"
          title="Close"
          aria-label="Close panel"
          onClick={() => setPanel('lecture')}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      {!recordings.length && (
        <div className="muted">
          No recording on this note yet. Hit record while you take notes, and the audio will be
          transcribed and lined up with your handwriting.
        </div>
      )}

      {(recordings.length > 0 || segments.length > 0) && (
        <div className="chips panel-sub">
          {recordings.length > 0 && (
            <span className="chip">
              <Icon name="mic" size={12} />
              {recordings.length === 1 ? '1 recording' : `${recordings.length} recordings`}
              {totalMs > 0 && ` · ${fmt(totalMs)}`}
            </span>
          )}
          {segments.length > 0 && <span className="chip">{segments.length} lines</span>}
          {inkTotal > 0 && (
            <span className="chip"><Icon name="pen" size={12} />{inkTotal} strokes synced</span>
          )}
          {/* Live state: only while the recording is actually playing. */}
          {isPlaying && current && (
            <span className="chip live-follow"><span className="eq" aria-hidden="true"><i /><i /><i /></span>Following</span>
          )}
        </div>
      )}

      {recordings.length > 0 && (
        <button
          className={segments.length ? 'lecture-run' : 'lecture-run solid-btn'}
          disabled={busy}
          onClick={run}
        >
          {busy && <span className="spin" aria-hidden="true" />}
          {busy ? 'Transcribing lecture…' : segments.length ? 'Re-transcribe lecture' : 'Transcribe lecture'}
        </button>
      )}

      {error && <div className="err block">{error}</div>}

      {segments.length > 0 && (
        <>
          <div className="field">
            <Icon name="search" size={16} />
            <input
              value={filter}
              placeholder="Search what was said…"
              aria-label="Search the transcript"
              onChange={e => setFilter(e.target.value)}
            />
            {filter.trim() && <span className="chip">{shown.length} of {segments.length}</span>}
          </div>

          <div className="transcript">
            {shown.map(seg => {
              const isCurrent = current?.id === seg.id
              const ink = inkPerSegment.get(seg.id) ?? 0
              return (
                <button
                  key={seg.id}
                  ref={isCurrent ? activeRef : undefined}
                  className={`segment ${isCurrent ? 'on' : ''}`}
                  onClick={() => {
                    setPlayhead(seg.start)
                    seekBus.emit(seg.start)
                  }}
                  title="Jump the recording here"
                >
                  <span className="seg-time">{fmt(seg.start)}</span>
                  <span className="seg-text">{seg.text}</span>
                  {ink > 0 && (
                    <span className="seg-ink" title={`${ink} stroke(s) written here`}>
                      <Icon name="pen" size={10} />
                      {ink}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <p className="fineprint">
            Tap a line to jump the recording there. Ink you wrote at that moment is highlighted on
            the page in replay mode, and the transcript is included in search, summaries and
            flashcards.
          </p>
        </>
      )}
    </div>
  )
}
