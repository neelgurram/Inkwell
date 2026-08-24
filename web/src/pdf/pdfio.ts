import { db } from '../db/schema'
import { addPage } from '../db/repo'
import { composePage } from './compose'
import type { Note } from '../types'

/** pdf.js and jsPDF are ~1.5 MB together and only needed the moment someone
 *  actually imports or exports a PDF, so they load on demand. That keeps the
 *  app shell small enough to open instantly on an iPad. */
type PdfJs = typeof import('pdfjs-dist')
let pdfjsPromise: Promise<PdfJs> | null = null

function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= (async () => {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ])
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })()
  // A rejected promise must not be kept. If the engine fails to load once —
  // the connection dropped, the tab was suspended mid-fetch — caching that
  // rejection meant every later import replayed the same stale failure without
  // even retrying, so PDF import stayed broken until the whole app restarted.
  const pending = pdfjsPromise
  void pending.catch(() => {
    if (pdfjsPromise === pending) pdfjsPromise = null
  })
  return pending
}

/**
 * Turns a pdf.js failure into something a student can act on.
 *
 * The raw messages are written for whoever is debugging pdf.js, not for whoever
 * is trying to get a lecture into their notes: the real one behind a missing
 * engine is `Setting up fake worker failed: "Failed to fetch dynamically
 * imported module"`, which names neither the problem nor the fix.
 */
export function describeImportFailure(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/fake worker|dynamically imported module|Loading chunk|importScripts/i.test(msg)) {
    return 'The PDF engine could not load. It ships inside the app, so this almost always means the app updated while it was offline. Reconnect, close and reopen Sedge, then import again.'
  }
  if (/password/i.test(msg)) {
    return 'That PDF is password-protected. Remove the password and try again.'
  }
  if (/InvalidPDF|Invalid PDF|corrupt|structure/i.test(msg)) {
    return "That file isn't a PDF the app can read — it may be damaged or still downloading."
  }
  if (/quota|storage|QuotaExceeded/i.test(msg)) {
    return 'There is no room left on this device for that PDF. Free up space, or export and delete an old note.'
  }
  return msg || 'The PDF could not be imported.'
}

/** Target width for imported PDF pages; matches the app's A4 page width so ink
 *  coordinates stay consistent across blank and imported pages. */
const IMPORT_WIDTH = 1240

function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/jpeg', quality = 0.82): Promise<Blob> {
  return new Promise(resolve => canvas.toBlob(b => resolve(b!), type, quality))
}

export async function importPdfIntoNote(
  noteId: string,
  file: File | ArrayBuffer,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const pdfjs = await loadPdfJs()
  const data = file instanceof ArrayBuffer ? file : await file.arrayBuffer()
  const doc = await pdfjs.getDocument({ data }).promise
  try {
    return await renderAllPages(doc, noteId, onProgress)
  } finally {
    // Runs on the failure path too. A half-finished import used to leave the
    // document, its worker and its page buffers alive, which on an iPad is a
    // meaningful amount of memory to lose for the rest of the session.
    await doc.destroy().catch(() => {})
  }
}

async function renderAllPages(
  doc: Awaited<ReturnType<PdfJs['getDocument']>['promise']>,
  noteId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const existing = await db.pages.where('noteId').equals(noteId).toArray()
  // A fresh note starts with one empty blank page; replace it rather than
  // leaving a stray sheet in front of the imported document. Hold the deletion
  // until the first page has actually rendered, so a failed import never
  // strands the note with zero pages.
  const placeholder =
    existing.length === 1 &&
    existing[0].background === 'blank' &&
    (await db.strokes.where('pageId').equals(existing[0].id).count()) === 0 &&
    (await db.items.where('pageId').equals(existing[0].id).count()) === 0
      ? existing[0]
      : null

  for (let i = 1; i <= doc.numPages; i++) {
    const pdfPage = await doc.getPage(i)
    const base = pdfPage.getViewport({ scale: 1 })
    const scale = IMPORT_WIDTH / base.width
    const viewport = pdfPage.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    // intent:'print' is not about printing here — it is the one render path
    // pdf.js drives without requestAnimationFrame. With the default 'display'
    // intent the promise never settles while the tab is hidden (rAF is frozen),
    // so backgrounding the app or switching apps on iPad would stall an import
    // forever. We are rasterising to an offscreen canvas, so the print path is
    // both correct and the only one that survives a hidden tab.
    await pdfPage.render({ canvasContext: ctx, viewport, canvas, intent: 'print' } as never).promise
    const blob = await canvasToBlob(canvas)

    // The page is already parsed, so lift its text layer here rather than
    // opening the document a second time. Without this an imported slide deck
    // is a stack of pictures and none of its words can be searched.
    let text = ''
    try {
      const content = await pdfPage.getTextContent()
      text = content.items
        .map(it => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    } catch {
      /* a scanned page has no text layer; the OCR pass still covers it */
    }

    const page = await addPage(noteId, 'pdf', undefined, blob, { width: canvas.width, height: canvas.height })
    if (text) await db.pages.update(page.id, { text })
    if (placeholder && i === 1) await db.pages.delete(placeholder.id)
    // Release this page's parsed resources now rather than holding all of them
    // until the document is destroyed. On a long lecture deck that is the
    // difference between a steady import and Safari killing the tab.
    pdfPage.cleanup()
    onProgress?.(i, doc.numPages)
  }
  // Deleting the placeholder leaves a hole at index 0, and the rest of the app
  // assumes page indices are contiguous from zero.
  const finalPages = await db.pages.where('noteId').equals(noteId).sortBy('index')
  await Promise.all(
    finalPages.map((p, i) => (p.index === i ? undefined : db.pages.update(p.id, { index: i }))),
  )

  return doc.numPages
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const safeName = (s: string) => s.replace(/[^\w\-. ]+/g, '_').slice(0, 80) || 'note'

export async function exportNoteToPdf(note: Note, scale = 1.5) {
  const pages = await db.pages.where('noteId').equals(note.id).sortBy('index')
  if (!pages.length) return
  const { jsPDF } = await import('jspdf')
  let doc: InstanceType<typeof jsPDF> | null = null
  for (const page of pages) {
    const canvas = await composePage(page, scale)
    const orientation = page.width >= page.height ? 'landscape' : 'portrait'
    const dims: [number, number] = [page.width, page.height]
    if (!doc) doc = new jsPDF({ orientation, unit: 'px', format: dims, compress: true })
    else doc.addPage(dims, orientation)
    doc.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, page.width, page.height)
  }
  doc!.save(`${safeName(note.title)}.pdf`)
}

export async function exportPageToPng(pageId: string, title: string, index: number, scale = 2) {
  const page = await db.pages.get(pageId)
  if (!page) return
  const canvas = await composePage(page, scale)
  const blob = await canvasToBlob(canvas, 'image/png', 1)
  download(blob, `${safeName(title)}-p${index + 1}.png`)
}

/** JPEG snapshot of a page, used as the vision input for handwriting OCR. */
export async function pageSnapshotDataUrl(pageId: string, scale = 1): Promise<string | null> {
  const page = await db.pages.get(pageId)
  if (!page) return null
  const canvas = await composePage(page, scale)
  return canvas.toDataURL('image/jpeg', 0.85)
}
