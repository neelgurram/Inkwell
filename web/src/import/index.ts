import { importDocxIntoNote } from '../docx/docxio'
import { importPdfIntoNote } from '../pdf/pdfio'

export { describeImportFailure } from './errors'

/**
 * One way in for anything that becomes pages.
 *
 * The picker, the toolbar button and a file dragged in from Files all land
 * here, so the rules about what is accepted live in one place instead of being
 * restated (and drifting) at every entry point.
 */
export type ImportKind = 'pdf' | 'docx' | 'image' | 'unsupported'

export function classifyImport(file: File): ImportKind {
  const name = file.name.toLowerCase()
  // Extension first, MIME second. iOS hands back an empty type for files from
  // some providers, and Word documents in particular arrive as
  // application/octet-stream often enough that trusting the type alone would
  // reject documents that import perfectly well.
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf'
  if (
    name.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx'
  }
  if (file.type.startsWith('image/')) return 'image'
  return 'unsupported'
}

/** What the file picker should offer. Extensions are listed alongside the MIME
 *  types because iOS filters on both, and greys out files it cannot match. */
export const IMPORT_ACCEPT =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * The older .doc format is a different thing entirely — a binary format from
 * before the XML one, which nothing in the browser can read. Naming it is worth
 * a branch of its own: otherwise it fails as "damaged", and the student goes
 * looking for a problem with a file that is perfectly fine.
 */
export function unsupportedReason(file: File): string {
  const name = file.name.toLowerCase()
  if (name.endsWith('.doc')) {
    return `"${file.name}" is in the old Word format. Open it in Word and use Save As to make a .docx, then import that.`
  }
  if (name.endsWith('.pages')) {
    return `"${file.name}" is a Pages document. Export it as PDF or Word from Pages, then import that.`
  }
  if (name.endsWith('.pptx') || name.endsWith('.ppt') || name.endsWith('.key')) {
    return `"${file.name}" is a slide deck. Export it as a PDF and import that — the slides come in as pages you can write on.`
  }
  return `"${file.name}" is not a PDF, a Word document or an image, so there is nothing to put on the page.`
}

export function importFileIntoNote(
  noteId: string,
  file: File,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const kind = classifyImport(file)
  if (kind === 'docx') return importDocxIntoNote(noteId, file, onProgress)
  if (kind === 'pdf') return importPdfIntoNote(noteId, file, onProgress)
  throw new Error(unsupportedReason(file))
}
