import { db } from '../db/schema'
import { uid, updateNote } from '../db/repo'
import { reindexNote } from './index'
import { apiHeaders } from './client'
import type { Stroke, TranscriptSegment } from '../types'

const API = import.meta.env.VITE_API_BASE ?? '/api'

interface RawSegment {
  start: number
  end: number
  text: string
}

/**
 * Transcribes the note's lecture recording and stores it as timestamped
 * segments on the same millisecond timeline strokes are stamped against.
 * That shared clock is the whole point: it lets the app answer "what was being
 * said while I wrote this" and "what did I write while she said that".
 */
export async function transcribeLecture(
  noteId: string,
  recordingId?: string,
): Promise<TranscriptSegment[]> {
  const recordings = await db.recordings.where('noteId').equals(noteId).sortBy('createdAt')
  const recording = recordingId ? recordings.find(r => r.id === recordingId) : recordings.at(-1)
  if (!recording) throw new Error('This note has no recording yet.')

  const ext = recording.mimeType.includes('mp4') ? 'm4a' : 'webm'
  const url = `${API}/ai/transcribe-audio?mime=${encodeURIComponent(recording.mimeType)}&filename=lecture.${ext}`
  const res = await fetch(url, {
    method: 'POST',
    headers: apiHeaders({ 'content-type': recording.mimeType || 'application/octet-stream' }),
    body: recording.blob,
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    let message = `Transcription failed (${res.status})`
    try {
      message = JSON.parse(detail).error ?? message
    } catch {
      if (detail) message = detail.slice(0, 300)
    }
    throw new Error(message)
  }
  const data = (await res.json()) as { segments: RawSegment[] }

  const rows: TranscriptSegment[] = (data.segments ?? []).map(s => ({
    id: uid(),
    noteId,
    recordingId: recording.id,
    start: s.start,
    end: s.end || s.start,
    text: s.text,
  }))

  // Replace rather than append, so re-running does not duplicate the lecture.
  await db.segments.where('recordingId').equals(recording.id).delete()
  await db.segments.bulkAdd(rows)
  await updateNote(noteId, {})
  // Fold the lecture into the note's embedding so semantic search covers what
  // was said, not just what was written.
  await reindexNote(noteId).catch(() => undefined)
  return rows
}

export async function lectureText(noteId: string): Promise<string> {
  const segments = await db.segments.where('noteId').equals(noteId).sortBy('start')
  return segments.map(s => s.text).join(' ')
}

export const hasLecture = async (noteId: string) =>
  (await db.segments.where('noteId').equals(noteId).count()) > 0

/** Strokes written while a segment was being spoken, plus a short lead-in —
 *  people usually start writing a beat after they hear something. */
export async function strokesDuring(
  noteId: string,
  start: number,
  end: number,
  leadInMs = 1500,
): Promise<Stroke[]> {
  const strokes = await db.strokes.where('noteId').equals(noteId).toArray()
  return strokes.filter(
    s => s.audioStart !== null && s.audioStart >= start - leadInMs && s.audioStart <= end + leadInMs,
  )
}

/** End is exclusive — adjacent segments share a boundary, and an inclusive
 *  test would resolve that instant to the segment that just ended. */
export const segmentAt = (segments: TranscriptSegment[], ms: number) =>
  segments.find(s => ms >= s.start && ms < s.end) ??
  [...segments].reverse().find(s => s.start <= ms) ??
  null
