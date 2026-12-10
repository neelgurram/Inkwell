import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { recorder, seekBus } from '../audio/recorder'
import { useUI } from '../state/store'
import { Icon } from './Icon'

const fmt = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function AudioBar({ noteId }: { noteId: string }) {
  const { isRecording, playheadMs, setPlayhead, isPlaying, setPlaying, audioOpen, setAudioOpen } = useUI()
  const audioRef = useRef<HTMLAudioElement>(null)
  const [elapsed, setElapsed] = useState(0)
  const [activeId, setActiveId] = useState<string | null>(null)

  const recordings = useLiveQuery(
    () => db.recordings.where('noteId').equals(noteId).sortBy('createdAt'),
    [noteId],
  ) ?? []

  const active = useMemo(
    () => recordings.find(r => r.id === activeId) ?? recordings[recordings.length - 1],
    [recordings, activeId],
  )
  const url = useMemo(() => (active ? URL.createObjectURL(active.blob) : null), [active])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  // Live timer while recording.
  useEffect(() => {
    if (!isRecording) return
    const id = window.setInterval(() => setElapsed(recorder.currentMs(noteId) ?? 0), 200)
    return () => window.clearInterval(id)
  }, [isRecording, noteId])

  // The canvas asks us to jump when the user taps a stroke during replay.
  useEffect(
    () =>
      seekBus.on(ms => {
        const el = audioRef.current
        if (!el) return
        el.currentTime = Math.max(0, ms / 1000)
        setPlayhead(ms)
        void el.play().then(() => setPlaying(true)).catch(() => undefined)
      }),
    [setPlayhead, setPlaying],
  )

  // Starting and stopping live in the header's Record button now, via
  // useRecording — this component only plays back what exists.
  const replayOn = playheadMs !== null

  // Playback UI, so it appears when there is something to play or something
  // being recorded — not permanently across the bottom of every note.
  if (!isRecording && !audioOpen) return null

  const close = () => {
    audioRef.current?.pause()
    setPlayhead(null)
    setAudioOpen(false)
  }

  return (
    <div className={`audiobar ${isRecording ? 'is-recording' : ''}`}>
      {isRecording && (
        <>
          <span className="chip live rec-chip">
            <span className="chip-dot" />
            <span className="rec-time">{fmt(elapsed)}</span>
          </span>
          <span className="hint">Ink written now is timestamped to this recording.</span>
        </>
      )}

      {active && url && (
        <>
          <audio
            ref={audioRef}
            src={url}
            onTimeUpdate={e => setPlayhead((e.currentTarget.currentTime * 1000) | 0)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false)
              setPlayhead(active.durationMs)
            }}
          />
          <button
            className="play"
            onClick={() => {
              const el = audioRef.current!
              if (el.paused) void el.play()
              else el.pause()
            }}
            title={isPlaying ? 'Pause' : 'Play recording'}
            aria-label={isPlaying ? 'Pause' : 'Play recording'}
          >
            <Icon name={isPlaying ? 'pause' : 'play'} size={16} />
          </button>
          <input
            className="scrub"
            type="range"
            min={0}
            max={active.durationMs}
            value={playheadMs ?? 0}
            aria-label="Playback position"
            style={{ '--p': `${active.durationMs ? Math.min(100, ((playheadMs ?? 0) / active.durationMs) * 100) : 0}%` } as React.CSSProperties}
            onChange={e => {
              const ms = Number(e.target.value)
              setPlayhead(ms)
              if (audioRef.current) audioRef.current.currentTime = ms / 1000
            }}
          />
          <span className="rec-time">
            {fmt(playheadMs ?? 0)} / {fmt(active.durationMs)}
          </span>
          {recordings.length > 1 && (
            <select value={active.id} onChange={e => setActiveId(e.target.value)} title="Recording">
              {recordings.map((r, i) => (
                <option key={r.id} value={r.id}>
                  Take {i + 1} · {fmt(r.durationMs)}
                </option>
              ))}
            </select>
          )}
          <button
            className={replayOn ? 'replay on' : 'replay'}
            onClick={() => {
              if (replayOn) {
                audioRef.current?.pause()
                setPlayhead(null)
              } else {
                setPlayhead(0)
              }
            }}
            title="Replay mode ghosts ink that had not been written yet; tap any stroke to jump there"
          >
            {replayOn ? 'Exit replay' : 'Replay ink'}
          </button>
        </>
      )}

      {!isRecording && (
        <button className="ghost-btn tiny bar-close" onClick={close} title="Hide audio bar" aria-label="Hide audio bar">
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  )
}
