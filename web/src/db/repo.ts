import { db } from './schema'
import {
  A4,
  type Folder,
  type Note,
  type Notebook,
  type Page,
  type PageBackground,
  type PageItem,
  type Stroke,
} from '../types'

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2)}`

const now = () => Date.now()

/** Every mutation drops a row here; the Supabase layer drains it when enabled. */
async function enqueue(table: string, rowId: string, op: 'upsert' | 'delete' = 'upsert') {
  try {
    await db.syncQueue.add({ table, rowId, op, at: now() })
  } catch {
    /* sync is best-effort and must never block a local edit */
  }
}

/**
 * Deleting anything goes through here.
 *
 * Two things have to happen and both were being skipped for ink. The delete has
 * to reach the server, and it has to be remembered locally — because the pull
 * restores any remote row it cannot find on this device. Erased strokes were
 * never queued for deletion and never recorded, so the server kept them for
 * ever and handed them straight back on the next launch. Rubbing something out
 * did not stick.
 */
export async function forget(table: string, rowIds: string[]) {
  if (!rowIds.length) return
  const at = now()
  try {
    await db.tombstones.bulkPut(rowIds.map(rowId => ({ key: `${table}:${rowId}`, table, rowId, at })))
  } catch {
    /* a missing tombstone is recoverable; a blocked delete is not */
  }
  for (const rowId of rowIds) await enqueue(table, rowId, 'delete')
}

/** Undo bringing something back has to lift its tombstone, or the next pull
 *  would see a deleted id and refuse to restore a row that is alive again. */
export async function remember(table: string, rowIds: string[]) {
  if (!rowIds.length) return
  try {
    await db.tombstones.bulkDelete(rowIds.map(rowId => `${table}:${rowId}`))
  } catch {
    /* best effort */
  }
}

export async function isForgotten(table: string, rowId: string): Promise<boolean> {
  return Boolean(await db.tombstones.get(`${table}:${rowId}`))
}

// ---------------------------------------------------------------- folders

export async function createFolder(name = 'New Folder', parentId: string | null = null): Promise<Folder> {
  const folder: Folder = { id: uid(), parentId, name, createdAt: now() }
  await db.folders.add(folder)
  await enqueue('folders', folder.id)
  return folder
}

export async function renameFolder(id: string, name: string) {
  await db.folders.update(id, { name })
  await enqueue('folders', id)
}

export async function deleteFolder(id: string) {
  const books = await db.notebooks.where('folderId').equals(id).toArray()
  for (const b of books) await deleteNotebook(b.id)
  const kids = await db.folders.where('parentId').equals(id).toArray()
  for (const k of kids) await deleteFolder(k.id)
  await db.folders.delete(id)
  await forget('folders', [id])
}

// -------------------------------------------------------------- notebooks

const PALETTE = ['#5ea8ff', '#f2994a', '#27ae60', '#eb5757', '#bb6bd9', '#f2c94c', '#56ccf2']

export async function createNotebook(name = 'New Notebook', folderId: string | null = null): Promise<Notebook> {
  const count = await db.notebooks.count()
  const nb: Notebook = {
    id: uid(),
    folderId,
    name,
    color: PALETTE[count % PALETTE.length],
    createdAt: now(),
  }
  await db.notebooks.add(nb)
  await enqueue('notebooks', nb.id)
  return nb
}

export async function renameNotebook(id: string, name: string) {
  await db.notebooks.update(id, { name })
  await enqueue('notebooks', id)
}

export async function setNotebookFolder(id: string, folderId: string | null) {
  await db.notebooks.update(id, { folderId })
  await enqueue('notebooks', id)
}

/**
 * Removes a class without touching the work inside it: its notes are moved to
 * another class first. Classes are organisation, and deleting a folder should
 * never be a way to lose a semester — `deleteNotebook` below cascades into the
 * notes and exists only for genuinely destructive intent.
 */
export async function deleteClassKeepingNotes(id: string): Promise<number> {
  const notes = await db.notes.where('notebookId').equals(id).toArray()
  let home = (await db.notebooks.toArray()).find(n => n.id !== id)
  if (!home) home = await createNotebook('My Notes')
  for (const n of notes) await moveNote(n.id, home.id)
  await db.notebooks.delete(id)
  await forget('notebooks', [id])
  return notes.length
}

export async function deleteNotebook(id: string) {
  const notes = await db.notes.where('notebookId').equals(id).toArray()
  for (const n of notes) await deleteNote(n.id)
  await db.notebooks.delete(id)
  await forget('notebooks', [id])
}

// ------------------------------------------------------------------ notes

export async function createNote(notebookId: string, title = 'Untitled Note'): Promise<Note> {
  const note: Note = { id: uid(), notebookId, title, createdAt: now(), updatedAt: now() }
  await db.notes.add(note)
  await addPage(note.id, 'blank')
  await enqueue('notes', note.id)
  return note
}

export async function renameNote(id: string, title: string) {
  await db.notes.update(id, { title, updatedAt: now() })
  await enqueue('notes', id)
}

export async function updateNote(id: string, patch: Partial<Note>) {
  await db.notes.update(id, { ...patch, updatedAt: now() })
  await enqueue('notes', id)
}

/**
 * Every stroke, shape, text box and image goes through here. It must enqueue a
 * sync op: without it, drawing alone never marked anything dirty, so a whole
 * lecture of handwriting would sit on one device and never reach the backup.
 * The queue collapses repeats by row id before uploading, so one entry per
 * stroke costs nothing at drain time.
 */
export async function touchNote(id: string) {
  await db.notes.update(id, { updatedAt: now() })
  await enqueue('notes', id)
}

export async function moveNote(id: string, notebookId: string) {
  await db.notes.update(id, { notebookId, updatedAt: now() })
  await enqueue('notes', id)
}

export async function deleteNote(id: string) {
  const pages = await db.pages.where('noteId').equals(id).toArray()
  // Every child id is recorded too. Deleting the note alone left its ink on the
  // server with nothing marking it dead, so a later pull rebuilt the pages
  // under a note that no longer existed.
  const strokeIds = (await db.strokes.where('noteId').equals(id).primaryKeys()) as string[]
  const itemIds = (await db.items.where('noteId').equals(id).primaryKeys()) as string[]
  const recordingIds = (await db.recordings.where('noteId').equals(id).primaryKeys()) as string[]
  await db.strokes.where('noteId').equals(id).delete()
  await db.items.where('noteId').equals(id).delete()
  await db.recordings.where('noteId').equals(id).delete()
  await db.flashcards.where('noteId').equals(id).delete()
  await db.pages.bulkDelete(pages.map(p => p.id))
  await db.notes.delete(id)
  await forget('strokes', strokeIds)
  await forget('items', itemIds)
  await forget('recordings', recordingIds)
  await forget('pages', pages.map(p => p.id))
  await forget('notes', [id])
}

export async function duplicateNote(id: string): Promise<Note | null> {
  const src = await db.notes.get(id)
  if (!src) return null
  const copy: Note = { ...src, id: uid(), title: `${src.title} copy`, createdAt: now(), updatedAt: now() }
  await db.notes.add(copy)
  const pages = await db.pages.where('noteId').equals(id).sortBy('index')
  for (const p of pages) {
    const newPageId = uid()
    await db.pages.add({ ...p, id: newPageId, noteId: copy.id })
    const strokes = await db.strokes.where('pageId').equals(p.id).toArray()
    await db.strokes.bulkAdd(strokes.map(s => ({ ...s, id: uid(), pageId: newPageId, noteId: copy.id })))
    const items = await db.items.where('pageId').equals(p.id).toArray()
    await db.items.bulkAdd(items.map(i => ({ ...i, id: uid(), pageId: newPageId, noteId: copy.id })))
  }
  await enqueue('notes', copy.id)
  return copy
}

// ------------------------------------------------------------------ pages

export async function addPage(
  noteId: string,
  background: PageBackground = 'blank',
  atIndex?: number,
  pdfBitmap?: Blob,
  size?: { width: number; height: number },
): Promise<Page> {
  const existing = await db.pages.where('noteId').equals(noteId).sortBy('index')
  const index = atIndex ?? existing.length
  if (atIndex !== undefined) {
    for (const p of existing.filter(p => p.index >= atIndex)) {
      await db.pages.update(p.id, { index: p.index + 1 })
    }
  }
  const page: Page = {
    id: uid(),
    noteId,
    index,
    width: size?.width ?? A4.width,
    height: size?.height ?? A4.height,
    background,
    pdfBitmap,
    createdAt: now(),
  }
  await db.pages.add(page)
  await touchNote(noteId)
  await enqueue('pages', page.id)
  return page
}

export async function setPageBackground(id: string, background: PageBackground) {
  await db.pages.update(id, { background })
  await enqueue('pages', id)
}

export async function deletePage(id: string) {
  const page = await db.pages.get(id)
  if (!page) return
  const siblings = await db.pages.where('noteId').equals(page.noteId).sortBy('index')
  if (siblings.length <= 1) return // a note always keeps at least one page
  const strokeIds = (await db.strokes.where('pageId').equals(id).primaryKeys()) as string[]
  const itemIds = (await db.items.where('pageId').equals(id).primaryKeys()) as string[]
  await db.strokes.where('pageId').equals(id).delete()
  await db.items.where('pageId').equals(id).delete()
  await db.pages.delete(id)
  await forget('strokes', strokeIds)
  await forget('items', itemIds)
  for (const p of siblings.filter(p => p.index > page.index)) {
    await db.pages.update(p.id, { index: p.index - 1 })
  }
  await touchNote(page.noteId)
  await forget('pages', [id])
}

export async function movePage(id: string, delta: number) {
  const page = await db.pages.get(id)
  if (!page) return
  const siblings = await db.pages.where('noteId').equals(page.noteId).sortBy('index')
  const target = page.index + delta
  if (target < 0 || target >= siblings.length) return
  const other = siblings[target]
  await db.pages.update(page.id, { index: target })
  await db.pages.update(other.id, { index: page.index })
  await touchNote(page.noteId)
}

// ---------------------------------------------------------------- content

export async function addStroke(stroke: Stroke) {
  await db.strokes.add(stroke)
  await touchNote(stroke.noteId)
}

export async function deleteStrokes(ids: string[]) {
  if (!ids.length) return
  await db.strokes.bulkDelete(ids)
  await forget('strokes', ids)
}

export async function deleteItems(ids: string[]) {
  if (!ids.length) return
  await db.items.bulkDelete(ids)
  await forget('items', ids)
}

export async function addItem(item: PageItem) {
  await db.items.add(item)
  await touchNote(item.noteId)
}

export async function updateItem(id: string, patch: Partial<PageItem>) {
  await db.items.update(id, patch)
}

export async function deleteItem(id: string) {
  await db.items.delete(id)
  await forget('items', [id])
}

// ----------------------------------------------------------------- search

export interface SearchHit {
  note: Note
  notebook?: Notebook
  score: number
  snippet: string
  kind: 'keyword' | 'semantic'
  /** Set when the match came from the lecture transcript, so the UI can offer
   *  to jump the recording straight to the moment it was said. */
  atMs?: number
  /** Set when the match came from an imported page's own text, so the result
   *  can name the page and open the note scrolled to it. Finding a term on
   *  page 34 of a lecture deck and landing on page 1 is barely a result. */
  pageIndex?: number
  pageId?: string
}

/** Literal keyword search across titles, typed text boxes and OCR transcripts. */
export async function keywordSearch(query: string): Promise<SearchHit[]> {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const notes = await db.notes.toArray()
  const notebooks = new Map((await db.notebooks.toArray()).map(n => [n.id, n]))
  const hits: SearchHit[] = []
  for (const note of notes) {
    const haystacks: string[] = [
      note.title,
      note.transcript ?? '',
      note.summary ?? '',
      (note.tags ?? []).join(' '),
    ]
    const typed = await db.items.where('noteId').equals(note.id).filter(i => i.kind === 'text').toArray()
    haystacks.push(typed.map(t => t.text ?? '').join(' '))
    const blob = haystacks.join('\n')
    const idx = blob.toLowerCase().indexOf(q)

    // The lecture transcript is searched separately from the written note so a
    // hit can carry the moment it was spoken rather than just the note it lives in.
    const segments = await db.segments.where('noteId').equals(note.id).sortBy('start')
    const spoken = segments.find(s => s.text.toLowerCase().includes(q))

    // An imported slide's own text, so a term printed on the deck is findable
    // and the result can say which page it is on.
    const pages = await db.pages.where('noteId').equals(note.id).sortBy('index')
    const slide = pages.find(p => (p.text ?? '').toLowerCase().includes(q))

    if (idx === -1 && !spoken && !slide) continue
    const titleHit = note.title.toLowerCase().includes(q)
    hits.push({
      note,
      notebook: notebooks.get(note.notebookId),
      score: titleHit ? 1 : idx !== -1 ? 0.6 : slide ? 0.55 : 0.5,
      snippet:
        idx !== -1
          ? blob.slice(Math.max(0, idx - 60), idx + 120).replace(/\s+/g, ' ').trim()
          : slide
            ? (() => {
                const t = slide.text ?? ''
                const at = t.toLowerCase().indexOf(q)
                return t.slice(Math.max(0, at - 50), at + 110).trim()
              })()
            : `🎤 ${spoken!.text}`,
      kind: 'keyword',
      atMs: idx === -1 && !slide && spoken ? spoken.start : undefined,
      pageIndex: idx === -1 && slide ? slide.index : undefined,
      pageId: idx === -1 && slide ? slide.id : undefined,
    })
  }
  return hits.sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt)
}

// ------------------------------------------------------------------- seed

let seeding: Promise<void> | null = null

/** Idempotent even when React StrictMode runs the mount effect twice — without
 *  the shared promise both calls read count() === 0 and seed a duplicate. */
export async function ensureSeed() {
  seeding ??= (async () => {
    if (await db.notebooks.count()) return
    // Just a home for notes — the home screen shows its own empty state, so
    // inventing a placeholder note would only be clutter to delete.
    await createNotebook('My Notes')
  })()
  return seeding
}

/** Plain-text projection of a note, used for search indexing and AI prompts.
 *  Handwriting and typed text come first so that callers which truncate still
 *  keep what the student actually wrote; the lecture transcript follows. */
export async function noteText(noteId: string): Promise<string> {
  const note = await db.notes.get(noteId)
  if (!note) return ''
  const typed = await db.items.where('noteId').equals(noteId).filter(i => i.kind === 'text').toArray()
  const segments = await db.segments.where('noteId').equals(noteId).sortBy('start')
  const lecture = segments.map(s => s.text).join(' ')
  // Imported slides carry most of the actual content of a lecture note, and a
  // rendered PDF page is only pixels, so without its text layer here, every
  // summary, flashcard and answer would be drawn from the handful of words the
  // student wrote in the margin.
  const pages = await db.pages.where('noteId').equals(noteId).sortBy('index')
  const slides = pages
    .map(p => (p.text ? `[p${p.index + 1}] ${p.text}` : ''))
    .filter(Boolean)
    .join('\n')
  return [
    note.title,
    note.transcript ?? '',
    typed.map(t => t.text ?? '').join('\n'),
    slides ? `Slides:\n${slides}` : '',
    lecture ? `Lecture transcript:\n${lecture}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .trim()
}
