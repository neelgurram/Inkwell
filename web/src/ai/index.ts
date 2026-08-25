import { db } from '../db/schema'
import { noteText, uid, updateNote, type SearchHit } from '../db/repo'
import { pageSnapshotDataUrl } from '../pdf/pdfio'
import * as api from './client'
import type { Note } from '../types'

export * as api from './client'

/** Transcribes every page of a note with the vision provider and stores the
 *  result, then refreshes the note's embedding so search sees it immediately. */
export async function transcribeNote(
  noteId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<string> {
  const note = await db.notes.get(noteId)
  if (!note) throw new Error('note not found')
  const pages = await db.pages.where('noteId').equals(noteId).sortBy('index')
  const chunks: string[] = []

  for (let i = 0; i < pages.length; i++) {
    onProgress?.(i, pages.length)
    const strokeCount = await db.strokes.where('pageId').equals(pages[i].id).count()
    const itemCount = await db.items.where('pageId').equals(pages[i].id).count()
    if (!strokeCount && !itemCount && pages[i].background !== 'pdf') continue
    const snapshot = await pageSnapshotDataUrl(pages[i].id, 0.85)
    if (!snapshot) continue
    const result = await api.transcribe([snapshot], note.title)
    if (result.text.trim()) chunks.push(`[page ${i + 1}]\n${result.text.trim()}`)
  }
  onProgress?.(pages.length, pages.length)

  const transcript = chunks.join('\n\n')
  if (!transcript.trim()) {
    // Silently doing nothing reads as "the button is broken". Say what happened.
    throw new Error(
      pages.length
        ? 'Nothing readable on these pages yet. Write or import something first.'
        : 'This note has no pages.',
    )
  }
  await updateNote(noteId, { transcript, transcribedAt: Date.now() })
  await reindexNote(noteId)
  return transcript
}

export function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1)
}

export async function reindexNote(noteId: string) {
  const text = await noteText(noteId)
  if (!text.trim()) return
  const { vectors, model } = await api.embed([text.slice(0, 8000)])
  await updateNote(noteId, { embedding: vectors[0], embeddingModel: model })
}

/** Embeds every note that has text but no current vector. Safe to call often —
 *  it skips anything already indexed with the same model. */
export async function reindexAll(onProgress?: (done: number, total: number) => void) {
  const notes = await db.notes.toArray()
  const pending: { note: Note; text: string }[] = []
  for (const note of notes) {
    const text = await noteText(note.id)
    if (!text.trim()) continue
    if (note.embedding?.length) continue
    pending.push({ note, text: text.slice(0, 8000) })
  }
  const BATCH = 16
  for (let i = 0; i < pending.length; i += BATCH) {
    const slice = pending.slice(i, i + BATCH)
    const { vectors, model } = await api.embed(slice.map(p => p.text))
    await Promise.all(
      slice.map((p, j) => updateNote(p.note.id, { embedding: vectors[j], embeddingModel: model })),
    )
    onProgress?.(Math.min(i + BATCH, pending.length), pending.length)
  }
  return pending.length
}

export async function semanticSearch(query: string, limit = 12): Promise<SearchHit[]> {
  const q = query.trim()
  if (!q) return []
  const notes = (await db.notes.toArray()).filter(n => n.embedding?.length)
  if (!notes.length) return []
  const { vectors } = await api.embed([q])
  const qv = vectors[0]
  const notebooks = new Map((await db.notebooks.toArray()).map(n => [n.id, n]))
  const scored = await Promise.all(
    notes.map(async note => {
      const score = cosine(qv, note.embedding!)
      const text = await noteText(note.id)
      return {
        note,
        notebook: notebooks.get(note.notebookId),
        score,
        snippet: text.replace(/\s+/g, ' ').slice(0, 180),
        kind: 'semantic' as const,
      }
    }),
  )
  return scored.filter(h => h.score > 0.15).sort((a, b) => b.score - a.score).slice(0, limit)
}

export async function generateFlashcards(noteId: string, count = 10) {
  const text = await noteText(noteId)
  if (!text.trim()) throw new Error('Nothing to work from. Transcribe the note first.')
  const { cards } = await api.flashcards(text, count)
  const now = Date.now()
  const rows = cards.map(c => ({
    id: uid(),
    noteId,
    front: c.front,
    back: c.back,
    createdAt: now,
    due: now,
    interval: 0,
    ease: 2.5,
  }))
  await db.flashcards.bulkAdd(rows)
  return rows
}

export async function summarizeNote(noteId: string) {
  const note = await db.notes.get(noteId)
  const text = await noteText(noteId)
  if (!text.trim()) throw new Error('Nothing to summarise. Transcribe the note first.')
  const result = await api.summarize(text, note?.title)
  await updateNote(noteId, { summary: result.text })
  return result
}

export async function autoTagNote(noteId: string) {
  const text = await noteText(noteId)
  if (!text.trim()) throw new Error('Nothing to tag. Transcribe the note first.')
  const result = await api.autoTag(text)
  await updateNote(noteId, { tags: result.tags })
  return result
}

/** Answers a question grounded in the top semantic matches across all notes. */
export async function askNotes(question: string, scopeNoteId?: string) {
  let context: { title: string; text: string }[] = []
  if (scopeNoteId) {
    const note = await db.notes.get(scopeNoteId)
    context = [{ title: note?.title ?? 'Note', text: await noteText(scopeNoteId) }]
  } else {
    const hits = await semanticSearch(question, 4)
    context = await Promise.all(
      hits.map(async h => ({ title: h.note.title, text: await noteText(h.note.id) })),
    )
  }
  return api.ask(question, context)
}

// ------------------------------------------------------------- explainer

import { plainMaths } from './plainMaths'

export type { TutorTurn } from './client'

export interface NoteReadout {
  /** Everything the tutor can see, as one block. */
  text: string
  title: string
  /** What it is made of, so the panel can say so rather than leaving the
   *  student guessing whether their handwriting was read at all. */
  sources: { handwriting: boolean; slides: number; typed: boolean; lecture: boolean }
}

/**
 * Assembles what the tutor is allowed to read, transcribing first if it has to.
 *
 * A note is two different kinds of readable at once. An imported PDF carries
 * its own text layer, which is exact; handwriting has to be read off a picture
 * of the page by a vision model, which is not, and only happens when something
 * asks for it. Explainer mode asks for it, because "the AI cannot see my
 * handwriting until I press a different button first" is not something anyone
 * should have to know.
 */
export async function readNote(
  noteId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<NoteReadout> {
  const note = await db.notes.get(noteId)
  if (!note) throw new Error('note not found')

  const strokes = await db.strokes.where('noteId').equals(noteId).count()
  const staleTranscript = !note.transcript || (note.transcribedAt ?? 0) < (note.updatedAt ?? 0)
  if (strokes > 0 && staleTranscript) {
    // A failure here is not fatal: an imported deck is still perfectly
    // readable without the handwriting, and refusing to start the
    // conversation over it would be worse than starting with less.
    try {
      await transcribeNote(noteId, onProgress)
    } catch {
      /* carry on with whatever else the note has */
    }
  }

  const fresh = (await db.notes.get(noteId)) ?? note
  const pages = await db.pages.where('noteId').equals(noteId).sortBy('index')
  const typed = await db.items.where('noteId').equals(noteId).filter(i => i.kind === 'text').count()
  const segments = await db.segments.where('noteId').equals(noteId).count()

  return {
    text: await noteText(noteId),
    title: fresh.title,
    sources: {
      handwriting: Boolean(fresh.transcript?.trim()),
      slides: pages.filter(p => p.text?.trim()).length,
      typed: typed > 0,
      lecture: segments > 0,
    },
  }
}

export async function tutorReply(
  readout: NoteReadout,
  message: string,
  turns: TutorTurnLocal[],
): Promise<string> {
  const { text } = await api.tutor(message, {
    notes: readout.text,
    title: readout.title,
    turns,
  })
  // The tutor is asked to write maths plainly and mostly does. Mostly is not
  // good enough for something the student reads on every turn.
  return plainMaths(text)
}

type TutorTurnLocal = { role: 'student' | 'tutor'; text: string }
