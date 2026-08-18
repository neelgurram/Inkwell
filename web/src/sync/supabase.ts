import { db } from '../db/schema'
import type { Page, Recording, PageItem } from '../types'

/**
 * Optional Supabase sync. Disabled unless both env vars are set:
 *   VITE_SUPABASE_URL=https://xxxx.supabase.co
 *   VITE_SUPABASE_ANON_KEY=...
 *
 * Talks to PostgREST and Storage over plain fetch — no SDK, so the bundle
 * stays small and the app keeps working offline. Local IndexedDB stays the
 * source of truth; this only mirrors it. Run supabase/schema.sql first.
 */

const URL_BASE = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const BUCKET = (import.meta.env.VITE_SUPABASE_BUCKET as string | undefined) ?? 'inkwell'

export const syncEnabled = Boolean(URL_BASE && ANON)

/** Stable per-browser id so multiple devices can share one anon project. */
function deviceId() {
  const key = 'inkwell.device'
  let id = localStorage.getItem(key)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(key, id)
  }
  return id
}

const headers = () => ({
  apikey: ANON!,
  authorization: `Bearer ${ANON!}`,
  'content-type': 'application/json',
})

async function upsert(table: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return
  const res = await fetch(`${URL_BASE}/rest/v1/${table}?on_conflict=id`, {
    method: 'POST',
    headers: { ...headers(), prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows),
  })
  if (!res.ok) throw new Error(`${table} upsert ${res.status}: ${(await res.text()).slice(0, 200)}`)
}

async function remove(table: string, id: string) {
  const res = await fetch(`${URL_BASE}/rest/v1/${table}?id=eq.${id}`, {
    method: 'DELETE',
    headers: headers(),
  })
  if (!res.ok && res.status !== 404) throw new Error(`${table} delete ${res.status}`)
}

/** Binary (PDF page bitmaps, audio, inserted images) lives in Storage, not the
 *  row, so the 500 MB Postgres free tier is spent on text and geometry only. */
async function putBlob(path: string, blob: Blob): Promise<string> {
  const res = await fetch(`${URL_BASE}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      apikey: ANON!,
      authorization: `Bearer ${ANON!}`,
      'content-type': blob.type || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: blob,
  })
  if (!res.ok && res.status !== 409) throw new Error(`storage ${res.status}`)
  return path
}

async function rowFor(table: string, id: string): Promise<Record<string, unknown> | null> {
  const owner = deviceId()
  switch (table) {
    case 'folders': {
      const r = await db.folders.get(id)
      return r ? { ...r, owner } : null
    }
    case 'notebooks': {
      const r = await db.notebooks.get(id)
      return r ? { ...r, owner } : null
    }
    case 'notes': {
      const r = await db.notes.get(id)
      if (!r) return null
      return {
        id: r.id, notebook_id: r.notebookId, title: r.title,
        created_at: new Date(r.createdAt).toISOString(),
        updated_at: new Date(r.updatedAt).toISOString(),
        transcript: r.transcript ?? null, summary: r.summary ?? null,
        tags: r.tags ?? null, embedding: r.embedding ?? null, owner,
      }
    }
    case 'pages': {
      const r: Page | undefined = await db.pages.get(id)
      if (!r) return null
      let bitmapPath: string | null = null
      if (r.pdfBitmap) bitmapPath = await putBlob(`pages/${r.id}.jpg`, r.pdfBitmap)
      return {
        id: r.id, note_id: r.noteId, index: r.index, width: r.width, height: r.height,
        background: r.background, bitmap_path: bitmapPath,
        created_at: new Date(r.createdAt).toISOString(), owner,
      }
    }
    default:
      return null
  }
}

/** Strokes and items are pushed per-note in bulk — far fewer round-trips than
 *  one request per pen stroke. */
export async function pushNote(noteId: string) {
  if (!syncEnabled) return
  const owner = deviceId()
  const strokes = await db.strokes.where('noteId').equals(noteId).toArray()
  await upsert(
    'strokes',
    strokes.map(s => ({
      id: s.id, page_id: s.pageId, note_id: s.noteId, tool: s.tool, color: s.color,
      size: s.size, points: s.points, bbox: s.bbox,
      audio_start: s.audioStart, audio_end: s.audioEnd,
      created_at: new Date(s.createdAt).toISOString(), owner,
    })),
  )

  const items: PageItem[] = await db.items.where('noteId').equals(noteId).toArray()
  const itemRows = []
  for (const i of items) {
    let path: string | null = null
    if (i.blob) path = await putBlob(`items/${i.id}`, i.blob)
    itemRows.push({
      id: i.id, page_id: i.pageId, note_id: i.noteId, kind: i.kind,
      x: i.x, y: i.y, w: i.w, h: i.h, text: i.text ?? null,
      font_size: i.fontSize ?? null, color: i.color ?? null, size: i.size ?? null,
      blob_path: path, audio_start: i.audioStart,
      created_at: new Date(i.createdAt).toISOString(), owner,
    })
  }
  await upsert('items', itemRows)

  const recs: Recording[] = await db.recordings.where('noteId').equals(noteId).toArray()
  const recRows = []
  for (const r of recs) {
    const path = await putBlob(`audio/${r.id}`, r.blob)
    recRows.push({
      id: r.id, note_id: r.noteId, mime_type: r.mimeType, duration_ms: r.durationMs,
      blob_path: path, created_at: new Date(r.createdAt).toISOString(), owner,
    })
  }
  await upsert('recordings', recRows)
}

let draining = false

export async function drainQueue() {
  if (!syncEnabled || draining || !navigator.onLine) return
  draining = true
  try {
    const batch = await db.syncQueue.orderBy('at').limit(200).toArray()
    if (!batch.length) return
    // Collapse repeats: only the latest op per row matters.
    const latest = new Map<string, (typeof batch)[number]>()
    for (const op of batch) latest.set(`${op.table}:${op.rowId}`, op)

    const touchedNotes = new Set<string>()
    for (const op of latest.values()) {
      if (op.op === 'delete') {
        await remove(op.table, op.rowId)
        continue
      }
      const row = await rowFor(op.table, op.rowId)
      if (row) await upsert(op.table, [row])
      if (op.table === 'notes') touchedNotes.add(op.rowId)
      if (op.table === 'pages') {
        const page = await db.pages.get(op.rowId)
        if (page) touchedNotes.add(page.noteId)
      }
    }
    for (const noteId of touchedNotes) await pushNote(noteId)
    await db.syncQueue.bulkDelete(batch.map(b => b.id!).filter(Boolean))
  } catch (err) {
    // Leave the queue intact and try again on the next tick.
    console.warn('[inkwell] sync deferred:', err instanceof Error ? err.message : err)
  } finally {
    draining = false
  }
}

export function startSync() {
  if (!syncEnabled) return () => undefined
  const id = window.setInterval(() => void drainQueue(), 20_000)
  const onOnline = () => void drainQueue()
  window.addEventListener('online', onOnline)
  void drainQueue()
  return () => {
    window.clearInterval(id)
    window.removeEventListener('online', onOnline)
  }
}
