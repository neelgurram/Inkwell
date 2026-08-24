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

/**
 * The vault id owns the rows in Supabase. It is deliberately NOT per-device:
 * restoring onto a new iPad or laptop means entering the same vault id there,
 * which is what makes "my notes came back" possible at all. A per-browser id
 * would scope every device to its own island and no restore could ever work.
 *
 * Treat it like a password — anyone with it and the anon key can read the vault.
 */
/** Pre-rename key. Changing it would strand every existing vault. */
const VAULT_KEY = 'inkwell.vault'

export function vaultId(): string {
  let id = localStorage.getItem(VAULT_KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(VAULT_KEY, id)
  }
  return id
}

/** Point this device at an existing vault, then pull to restore from it. */
export function setVaultId(id: string) {
  const trimmed = id.trim()
  if (!trimmed) throw new Error('Vault id cannot be empty')
  localStorage.setItem(VAULT_KEY, trimmed)
  localStorage.removeItem('inkwell.lastPull')
}

const deviceId = vaultId

/** The vault id travels as a header so row-level security can scope every
 *  query to it. Without this, anyone holding the (necessarily public) anon key
 *  could read the whole table; with it they also need to guess a uuid. */
const headers = () => ({
  apikey: ANON!,
  authorization: `Bearer ${ANON!}`,
  'content-type': 'application/json',
  'x-vault-id': vaultId(),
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
      'x-vault-id': vaultId(),
    },
    body: blob,
  })
  if (!res.ok && res.status !== 409) throw new Error(`storage ${res.status}`)
  return path
}

async function rowFor(table: string, id: string): Promise<Record<string, unknown> | null> {
  const owner = deviceId()
  switch (table) {
    // Map explicitly rather than spreading the Dexie row: local fields are
    // camelCase and Postgres columns are snake_case, so a spread sends
    // `createdAt` and PostgREST rejects the request (PGRST204).
    case 'folders': {
      const r = await db.folders.get(id)
      return r
        ? {
            id: r.id,
            parent_id: r.parentId,
            name: r.name,
            created_at: new Date(r.createdAt).toISOString(),
            owner,
          }
        : null
    }
    case 'notebooks': {
      const r = await db.notebooks.get(id)
      return r
        ? {
            id: r.id,
            folder_id: r.folderId,
            name: r.name,
            color: r.color,
            created_at: new Date(r.createdAt).toISOString(),
            owner,
          }
        : null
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
    const failed: string[] = []

    // Per-op error handling: one row the server rejects must not wedge the
    // whole queue. Previously a single bad row meant nothing ever uploaded
    // again, silently, which is the worst possible failure for a backup.
    for (const op of latest.values()) {
      try {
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
      } catch (err) {
        failed.push(`${op.table}/${op.rowId}: ${err instanceof Error ? err.message : err}`)
      }
    }
    for (const noteId of touchedNotes) {
      try {
        await pushNote(noteId)
      } catch (err) {
        failed.push(`note ${noteId}: ${err instanceof Error ? err.message : err}`)
      }
    }
    if (failed.length) console.warn('[inkwell] some rows did not sync:', failed.slice(0, 5))
    // Drop the batch regardless: the rows still exist locally and any later
    // edit re-queues them, so retrying the same poison row forever gains
    // nothing and starves everything behind it.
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
  // Deletions go up BEFORE anything comes down. Running these side by side
  // raced: the pull could reach the server while an erase was still sitting in
  // the queue, find the stroke still there, and restore what had just been
  // rubbed out.
  void (async () => {
    await drainQueue()
    // Restore anything this device is missing (a reinstall, a cleared browser,
    // or edits made on another device) without waiting to be asked.
    await pullAll()
  })().catch(err => console.warn('[inkwell] initial sync skipped:', err?.message ?? err))
  return () => {
    window.clearInterval(id)
    window.removeEventListener('online', onOnline)
  }
}

// ---------------------------------------------------------------- pulling

/**
 * Pull remote rows back into IndexedDB.
 *
 * Deliberately conservative: notes resolve by last-write-wins on updated_at,
 * and child rows (pages, strokes, items, recordings) are only ever added, never
 * deleted. A remote row missing locally means "restore it"; a local row missing
 * remotely means "this device has not pushed yet" — treating that as a delete
 * would let one stale device wipe work off another.
 *
 * That rule needs an exception, and not having one was a real bug: a row this
 * device deliberately deleted is also "missing locally", so every erased
 * stroke was restored from the server on the next launch. Anything carrying a
 * tombstone is therefore skipped — deletions are remembered even though they
 * do not propagate on their own.
 */

async function select<T>(table: string, query = ''): Promise<T[]> {
  const res = await fetch(`${URL_BASE}/rest/v1/${table}?select=*${query}`, { headers: headers() })
  if (!res.ok) throw new Error(`${table} select ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return res.json() as Promise<T[]>
}

async function getBlob(path: string | null): Promise<Blob | undefined> {
  if (!path) return undefined
  const res = await fetch(`${URL_BASE}/storage/v1/object/${BUCKET}/${path}`, {
    headers: { apikey: ANON!, authorization: `Bearer ${ANON!}`, 'x-vault-id': vaultId() },
  })
  if (!res.ok) return undefined
  return res.blob()
}

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : Date.now())

export interface PullReport {
  notebooks: number
  notes: number
  pages: number
  strokes: number
  items: number
  recordings: number
}

export async function pullAll(onProgress?: (step: string) => void): Promise<PullReport> {
  if (!syncEnabled) throw new Error('Cloud sync is not configured on this device.')
  const owner = deviceId()
  const scope = `&owner=eq.${encodeURIComponent(owner)}`
  const report: PullReport = { notebooks: 0, notes: 0, pages: 0, strokes: 0, items: 0, recordings: 0 }

  // One read, then a set lookup per row: a pull walks every stroke in the
  // vault, and asking the database about each one individually would turn a
  // sync into a stall.
  const graves = new Set((await db.tombstones.toArray()).map(t => t.key))
  const buried = (table: string, id: string) => graves.has(`${table}:${id}`)

  onProgress?.('folders and notebooks')
  for (const row of await select<any>('folders', scope)) {
    if (buried('folders', row.id)) continue
    if (!(await db.folders.get(row.id))) {
      await db.folders.add({ id: row.id, parentId: row.parent_id, name: row.name, createdAt: ms(row.created_at) })
    }
  }
  for (const row of await select<any>('notebooks', scope)) {
    if (buried('notebooks', row.id)) continue
    if (!(await db.notebooks.get(row.id))) {
      await db.notebooks.add({
        id: row.id, folderId: row.folder_id, name: row.name,
        color: row.color ?? '#5ea8ff', createdAt: ms(row.created_at),
      })
      report.notebooks++
    }
  }

  onProgress?.('notes')
  for (const row of await select<any>('notes', scope)) {
    if (buried('notes', row.id)) continue
    const local = await db.notes.get(row.id)
    const remoteAt = ms(row.updated_at)
    if (local && local.updatedAt >= remoteAt) continue
    const next = {
      id: row.id, notebookId: row.notebook_id, title: row.title,
      createdAt: ms(row.created_at), updatedAt: remoteAt,
      transcript: row.transcript ?? undefined, summary: row.summary ?? undefined,
      tags: row.tags ?? undefined, embedding: row.embedding ?? undefined,
    }
    if (local) await db.notes.update(row.id, next)
    else await db.notes.add(next)
    report.notes++
  }

  onProgress?.('pages')
  for (const row of await select<any>('pages', scope)) {
    if (buried('pages', row.id) || (await db.pages.get(row.id))) continue
    await db.pages.add({
      id: row.id, noteId: row.note_id, index: row.index,
      width: row.width, height: row.height, background: row.background,
      pdfBitmap: await getBlob(row.bitmap_path), createdAt: ms(row.created_at),
    })
    report.pages++
  }

  onProgress?.('ink')
  const remoteStrokes = await select<any>('strokes', scope)
  const haveStroke = new Set((await db.strokes.toArray()).map(s => s.id))
  const newStrokes = remoteStrokes
    .filter(r => !haveStroke.has(r.id) && !buried('strokes', r.id))
    .map(r => ({
      id: r.id, pageId: r.page_id, noteId: r.note_id, tool: r.tool, color: r.color,
      size: r.size, points: r.points, bbox: r.bbox,
      createdAt: ms(r.created_at), audioStart: r.audio_start, audioEnd: r.audio_end,
    }))
  if (newStrokes.length) await db.strokes.bulkAdd(newStrokes)
  report.strokes = newStrokes.length

  onProgress?.('text, shapes and images')
  for (const row of await select<any>('items', scope)) {
    if (buried('items', row.id) || (await db.items.get(row.id))) continue
    await db.items.add({
      id: row.id, pageId: row.page_id, noteId: row.note_id, kind: row.kind,
      x: row.x, y: row.y, w: row.w, h: row.h, text: row.text ?? undefined,
      fontSize: row.font_size ?? undefined, color: row.color ?? undefined,
      size: row.size ?? undefined, blob: await getBlob(row.blob_path),
      createdAt: ms(row.created_at), audioStart: row.audio_start,
    })
    report.items++
  }

  onProgress?.('recordings')
  for (const row of await select<any>('recordings', scope)) {
    if (buried('recordings', row.id) || (await db.recordings.get(row.id))) continue
    const blob = await getBlob(row.blob_path)
    if (!blob) continue
    await db.recordings.add({
      id: row.id, noteId: row.note_id, blob, mimeType: row.mime_type,
      durationMs: row.duration_ms, createdAt: ms(row.created_at),
    })
    report.recordings++
  }

  localStorage.setItem('inkwell.lastPull', String(Date.now()))
  return report
}

export const lastPullAt = () => Number(localStorage.getItem('inkwell.lastPull') ?? 0)
export const pendingOps = () => db.syncQueue.count()
