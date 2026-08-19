import { db } from './schema'

/**
 * Local durability.
 *
 * IndexedDB is "best effort" by default: Safari and Chrome may evict it when
 * the device is short on space, and on iOS a home-screen web app that goes
 * unused can lose script-writable storage. For a semester of notes that is not
 * acceptable, so we ask the browser to mark the origin as persistent, and give
 * the user a real file they can keep regardless.
 */

export type StorageState = {
  persisted: boolean
  /** Bytes currently used, when the browser will say. */
  usage?: number
  quota?: number
  supported: boolean
}

export async function requestPersistence(): Promise<StorageState> {
  const supported = Boolean(navigator.storage?.persist)
  let persisted = false
  if (navigator.storage?.persisted) {
    persisted = await navigator.storage.persisted()
  }
  // Chrome grants this silently on engagement; Safari grants it once the app is
  // added to the Home Screen. Asking repeatedly is harmless.
  if (!persisted && navigator.storage?.persist) {
    try {
      persisted = await navigator.storage.persist()
    } catch {
      persisted = false
    }
  }
  let usage: number | undefined
  let quota: number | undefined
  try {
    const est = await navigator.storage?.estimate?.()
    usage = est?.usage
    quota = est?.quota
  } catch {
    /* estimate is optional */
  }
  return { persisted, usage, quota, supported }
}

// ------------------------------------------------------------------ export

const BACKUP_VERSION = 2

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < buf.length; i += CHUNK) {
    binary += String.fromCharCode(...buf.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

function base64ToBlob(b64: string, type: string): Blob {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type })
}

/**
 * Everything, in one JSON file — including audio, PDF page rasters and inserted
 * images as base64. Big, but self-contained and openable anywhere, which is the
 * point of a backup you can actually trust.
 */
export async function exportBackup(onProgress?: (step: string) => void): Promise<Blob> {
  onProgress?.('notes')
  const [folders, notebooks, notes, pages, strokes, items, recordings, flashcards, segments] =
    await Promise.all([
      db.folders.toArray(),
      db.notebooks.toArray(),
      db.notes.toArray(),
      db.pages.toArray(),
      db.strokes.toArray(),
      db.items.toArray(),
      db.recordings.toArray(),
      db.flashcards.toArray(),
      db.segments.toArray(),
    ])

  onProgress?.('page images')
  const pagesOut = await Promise.all(
    pages.map(async p => ({
      ...p,
      pdfBitmap: undefined,
      pdfBitmapB64: p.pdfBitmap ? await blobToBase64(p.pdfBitmap) : undefined,
      pdfBitmapType: p.pdfBitmap?.type,
    })),
  )

  onProgress?.('images')
  const itemsOut = await Promise.all(
    items.map(async i => ({
      ...i,
      blob: undefined,
      blobB64: i.blob ? await blobToBase64(i.blob) : undefined,
      blobType: i.blob?.type,
    })),
  )

  onProgress?.('audio')
  const recordingsOut = await Promise.all(
    recordings.map(async r => ({
      ...r,
      blob: undefined,
      blobB64: await blobToBase64(r.blob),
      blobType: r.blob.type,
    })),
  )

  const payload = {
    app: 'inkwell',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    counts: {
      notes: notes.length,
      pages: pages.length,
      strokes: strokes.length,
      recordings: recordings.length,
    },
    folders,
    notebooks,
    notes,
    pages: pagesOut,
    strokes,
    items: itemsOut,
    recordings: recordingsOut,
    flashcards,
    segments,
  }
  onProgress?.('writing file')
  return new Blob([JSON.stringify(payload)], { type: 'application/json' })
}

export async function downloadBackup(onProgress?: (step: string) => void) {
  const blob = await exportBackup(onProgress)
  const stamp = new Date().toISOString().slice(0, 10)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `inkwell-backup-${stamp}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return blob.size
}

// ------------------------------------------------------------------ import

export interface RestoreReport {
  notes: number
  pages: number
  strokes: number
  recordings: number
  skipped: number
}

/** Merges a backup in. Existing rows win, so restoring twice is harmless and
 *  restoring an old file can never delete newer work. */
export async function importBackup(file: File | Blob): Promise<RestoreReport> {
  const text = await (file instanceof Blob ? file.text() : Promise.resolve(String(file)))
  const data = JSON.parse(text)
  if (data.app !== 'inkwell') throw new Error('That does not look like an Inkwell backup.')

  const report: RestoreReport = { notes: 0, pages: 0, strokes: 0, recordings: 0, skipped: 0 }

  const addMissing = async <T extends { id: string }>(
    table: { get: (id: string) => Promise<T | undefined>; add: (row: T) => Promise<unknown> },
    rows: T[],
    count?: keyof RestoreReport,
  ) => {
    for (const row of rows ?? []) {
      if (await table.get(row.id)) {
        report.skipped++
        continue
      }
      await table.add(row)
      if (count) report[count]++
    }
  }

  await addMissing(db.folders, data.folders ?? [])
  await addMissing(db.notebooks, data.notebooks ?? [])
  await addMissing(db.notes, data.notes ?? [], 'notes')

  for (const p of data.pages ?? []) {
    if (await db.pages.get(p.id)) {
      report.skipped++
      continue
    }
    const { pdfBitmapB64, pdfBitmapType, ...rest } = p
    await db.pages.add({
      ...rest,
      pdfBitmap: pdfBitmapB64 ? base64ToBlob(pdfBitmapB64, pdfBitmapType ?? 'image/jpeg') : undefined,
    })
    report.pages++
  }

  await addMissing(db.strokes, data.strokes ?? [], 'strokes')

  for (const i of data.items ?? []) {
    if (await db.items.get(i.id)) {
      report.skipped++
      continue
    }
    const { blobB64, blobType, ...rest } = i
    await db.items.add({
      ...rest,
      blob: blobB64 ? base64ToBlob(blobB64, blobType ?? 'application/octet-stream') : undefined,
    })
  }

  for (const r of data.recordings ?? []) {
    if (await db.recordings.get(r.id)) {
      report.skipped++
      continue
    }
    const { blobB64, blobType, ...rest } = r
    await db.recordings.add({ ...rest, blob: base64ToBlob(blobB64, blobType ?? 'audio/webm') })
    report.recordings++
  }

  await addMissing(db.flashcards, data.flashcards ?? [])
  await addMissing(db.segments, data.segments ?? [])

  return report
}
