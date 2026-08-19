import { db } from '../db/schema';
import { addPage } from '../db/repo';
import { composePage } from './compose';
let pdfjsPromise = null;
function loadPdfJs() {
    pdfjsPromise ??= (async () => {
        const [pdfjs, worker] = await Promise.all([
            import('pdfjs-dist'),
            import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ]);
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        return pdfjs;
    })();
    return pdfjsPromise;
}
/** Target width for imported PDF pages; matches the app's A4 page width so ink
 *  coordinates stay consistent across blank and imported pages. */
const IMPORT_WIDTH = 1240;
function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.82) {
    return new Promise(resolve => canvas.toBlob(b => resolve(b), type, quality));
}
export async function importPdfIntoNote(noteId, file, onProgress) {
    const pdfjs = await loadPdfJs();
    const data = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data }).promise;
    const existing = await db.pages.where('noteId').equals(noteId).toArray();
    // A fresh note starts with one empty blank page; replace it rather than
    // leaving a stray sheet in front of the imported document. Hold the deletion
    // until the first page has actually rendered, so a failed import never
    // strands the note with zero pages.
    const placeholder = existing.length === 1 &&
        existing[0].background === 'blank' &&
        (await db.strokes.where('pageId').equals(existing[0].id).count()) === 0 &&
        (await db.items.where('pageId').equals(existing[0].id).count()) === 0
        ? existing[0]
        : null;
    for (let i = 1; i <= doc.numPages; i++) {
        const pdfPage = await doc.getPage(i);
        const base = pdfPage.getViewport({ scale: 1 });
        const scale = IMPORT_WIDTH / base.width;
        const viewport = pdfPage.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        // intent:'print' is not about printing here — it is the one render path
        // pdf.js drives without requestAnimationFrame. With the default 'display'
        // intent the promise never settles while the tab is hidden (rAF is frozen),
        // so backgrounding the app or switching apps on iPad would stall an import
        // forever. We are rasterising to an offscreen canvas, so the print path is
        // both correct and the only one that survives a hidden tab.
        await pdfPage.render({ canvasContext: ctx, viewport, canvas, intent: 'print' }).promise;
        const blob = await canvasToBlob(canvas);
        await addPage(noteId, 'pdf', undefined, blob, { width: canvas.width, height: canvas.height });
        if (placeholder && i === 1)
            await db.pages.delete(placeholder.id);
        onProgress?.(i, doc.numPages);
    }
    // Deleting the placeholder leaves a hole at index 0, and the rest of the app
    // assumes page indices are contiguous from zero.
    const finalPages = await db.pages.where('noteId').equals(noteId).sortBy('index');
    await Promise.all(finalPages.map((p, i) => (p.index === i ? undefined : db.pages.update(p.id, { index: i }))));
    await doc.destroy();
    return doc.numPages;
}
/** Extracts the PDF's own text layer so imported documents are searchable and
 *  can feed the AI layer without an OCR round-trip. */
export async function extractPdfText(file) {
    const pdfjs = await loadPdfJs();
    const data = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data }).promise;
    const out = [];
    for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        out.push(content.items.map(it => ('str' in it ? it.str : '')).join(' '));
    }
    await doc.destroy();
    return out.join('\n\n').trim();
}
function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const safeName = (s) => s.replace(/[^\w\-. ]+/g, '_').slice(0, 80) || 'note';
export async function exportNoteToPdf(note, scale = 1.5) {
    const pages = await db.pages.where('noteId').equals(note.id).sortBy('index');
    if (!pages.length)
        return;
    const { jsPDF } = await import('jspdf');
    let doc = null;
    for (const page of pages) {
        const canvas = await composePage(page, scale);
        const orientation = page.width >= page.height ? 'landscape' : 'portrait';
        const dims = [page.width, page.height];
        if (!doc)
            doc = new jsPDF({ orientation, unit: 'px', format: dims, compress: true });
        else
            doc.addPage(dims, orientation);
        doc.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, page.width, page.height);
    }
    doc.save(`${safeName(note.title)}.pdf`);
}
export async function exportPageToPng(pageId, title, index, scale = 2) {
    const page = await db.pages.get(pageId);
    if (!page)
        return;
    const canvas = await composePage(page, scale);
    const blob = await canvasToBlob(canvas, 'image/png', 1);
    download(blob, `${safeName(title)}-p${index + 1}.png`);
}
/** JPEG snapshot of a page, used as the vision input for handwriting OCR. */
export async function pageSnapshotDataUrl(pageId, scale = 1) {
    const page = await db.pages.get(pageId);
    if (!page)
        return null;
    const canvas = await composePage(page, scale);
    return canvas.toDataURL('image/jpeg', 0.85);
}
