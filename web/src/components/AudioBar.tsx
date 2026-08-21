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
  const { isRecording, setRecording, playheadMs, setPlayhead, isPlaying, setPlaying } = useUI()
  const audioRef = useRef<HTMLAudioElement>(null)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState<string | null>(null)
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

  const start = async () => {
    setError(null)
    try {
      await recorder.start(noteId)
      setRecording(true)
      setPlayhead(null)
    } catch (e) {
      // Naming the actual failure matters more than a tidy sentence: the
      // generic version hid whether the microphone was refused, missing, or
      // blocked by the context, and those need different answers.
      const err = e as Error
      const detail = err?.name ? `${err.name}${err.message ? `: ${err.message}` : ''}` : String(e)
      setError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission denied — allow it in Settings › Safari › Microphone.'
          : err?.name === 'NotFoundError'
            ? 'No microphone was offered to the browser.'
            : `Could not start recording — ${detail}`,
      )
    }
  }

  const stop = async () => {
    await recorder.stop()
    setRecording(false)
    setElapsed(0)
  }

  const replayOn = playheadMs !== null

  return (
    <div className="audiobar">
      {isRecording ? (
        <>
          <button className="rec on" onClick={stop} title="Stop recording" aria-label="Stop recording">
            <Icon name="stop" size={14} />
          </button>
          <span className="rec-time">
            <span className="blink" />
            {fmt(elapsed)}
          </span>
          <span className="hint">Ink written now is timestamped to this recording.</span>
        </>
      ) : (
        <button className="rec" onClick={start} title="Record audio synced to your notes" aria-label="Start recording">
          <Icon name="record" size={16} />
        </button>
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

      {error && <span className="err">{error}</span>}
    </div>
  )
}
