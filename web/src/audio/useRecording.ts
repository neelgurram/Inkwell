import { useCallback, useEffect, useState } from 'react'
import { recorder } from './recorder'
import { useUI } from '../state/store'

/**
 * One place that knows how to start and stop recording.
 *
 * It was previously private to the audio bar, which meant the only control was
 * an unlabelled circle in a corner — and the microphone button in the header,
 * the thing anyone would actually reach for, opened the transcript panel
 * instead. Sharing the behaviour lets the obvious control do the obvious thing.
 */
export function useRecording(noteId: string) {
  const { isRecording, setRecording, setPlayhead, setAudioOpen } = useUI()
  const [error, setError] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (!isRecording) return
    const id = window.setInterval(() => setElapsed(recorder.currentMs(noteId) ?? 0), 200)
    return () => window.clearInterval(id)
  }, [isRecording, noteId])

  const start = useCallback(async () => {
    setError(null)
    try {
      // A permission request does not always reject: it can simply never
      // settle, if the prompt is suppressed or the OS swallows it. Without a
      // deadline the user taps Record and gets silence for ever, which is
      // indistinguishable from the feature being broken.
      await Promise.race([
        recorder.start(noteId),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('the microphone request was never answered')), 15_000),
        ),
      ])
      setRecording(true)
      setPlayhead(null)
      setAudioOpen(true)
    } catch (e) {
      // Name the actual failure. A single catch-all message made a denied
      // permission indistinguishable from a missing microphone.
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
  }, [noteId, setRecording, setPlayhead, setAudioOpen])

  const stop = useCallback(async () => {
    await recorder.stop()
    setRecording(false)
    setElapsed(0)
  }, [setRecording])

  const toggle = useCallback(() => (isRecording ? stop() : start()), [isRecording, start, stop])

  return { isRecording, elapsed, error, start, stop, toggle, clearError: () => setError(null) }
}

export const formatElapsed = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
