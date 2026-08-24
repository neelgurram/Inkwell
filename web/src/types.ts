/** Core domain model. Everything is local-first: these shapes are what lives in
 *  IndexedDB and what the (optional) Supabase sync layer mirrors row-for-row. */

export type ToolKind =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'select'
  | 'text'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'hand'

export type PageBackground =
  | 'blank'
  | 'lined'
  | 'grid'
  | 'dots'
  | 'graph'
  | 'cornell'
  | 'music'
  | 'planner'
  | 'pdf'

/** Strokes store points flat — [x, y, pressure, tMs, ...] — which keeps a dense
 *  page of handwriting to a few hundred KB instead of a few MB of objects. */
export interface Stroke {
  id: string
  pageId: string
  noteId: string
  tool: 'pen' | 'highlighter'
  color: string
  size: number
  points: number[]
  /** [minX, minY, maxX, maxY] in page coordinates, used for hit-testing + erase. */
  bbox: [number, number, number, number]
  createdAt: number
  /** ms into the note's audio recording when this stroke started, if any. */
  audioStart: number | null
  audioEnd: number | null
}

export interface PageItem {
  id: string
  pageId: string
  noteId: string
  kind: 'text' | 'image' | 'rect' | 'ellipse' | 'line' | 'arrow'
  x: number
  y: number
  w: number
  h: number
  /** text items */
  text?: string
  fontSize?: number
  /** image items */
  blob?: Blob
  /** shapes + text */
  color?: string
  size?: number
  /**
   * Radians clockwise about the item's own centre, when it has been rotated
   * with a lasso selection. Absent means upright, which is what every item
   * written before rotation existed is — so this must stay optional rather
   * than defaulting to 0 in the row.
   */
  rotation?: number
  createdAt: number
  audioStart: number | null
}

export interface Page {
  id: string
  noteId: string
  index: number
  width: number
  height: number
  background: PageBackground
  /** rendered PDF page bitmap when background === 'pdf' */
  pdfBitmap?: Blob
  /** The PDF's own text layer for this page. A page rendered to a bitmap is
   *  just pixels, so without this the words printed on an imported slide are
   *  invisible to search — which is most of what a lecture deck contains. */
  text?: string
  createdAt: number
}

export interface Note {
  id: string
  notebookId: string
  title: string
  createdAt: number
  updatedAt: number
  /** handwriting transcription, filled in by the AI layer */
  transcript?: string
  transcribedAt?: number
  summary?: string
  tags?: string[]
  /** embedding of transcript+typed text for semantic search */
  embedding?: number[]
  embeddingModel?: string
  /** When the background indexer last transcribed+embedded this note. Written
   *  WITHOUT touching updatedAt, so `updatedAt > indexedAt` stays a reliable
   *  "content changed since indexing" test instead of retriggering forever. */
  indexedAt?: number
  starred?: boolean
}

export interface Notebook {
  id: string
  folderId: string | null
  name: string
  color: string
  createdAt: number
}

export interface Folder {
  id: string
  parentId: string | null
  name: string
  createdAt: number
}

export interface Recording {
  id: string
  noteId: string
  blob: Blob
  mimeType: string
  durationMs: number
  createdAt: number
}

/** One timestamped chunk of a transcribed lecture recording. Segments share the
 *  millisecond timeline strokes are stamped against, so what the lecturer said
 *  and the ink written at that moment line up exactly. */
export interface TranscriptSegment {
  id: string
  noteId: string
  recordingId: string
  /** ms from the start of the recording */
  start: number
  end: number
  text: string
}

export interface Flashcard {
  id: string
  noteId: string
  front: string
  back: string
  createdAt: number
  /** simple SM-2-lite scheduling so the cards are actually usable */
  due: number
  interval: number
  ease: number
}

/**
 * A row this device deleted.
 *
 * The sync pull only ever adds: a remote row missing locally means "restore
 * it", because treating it as a delete would let a stale device wipe work off
 * a fresh one. That rule needs its opposite written down somewhere, or a
 * deletion is indistinguishable from a device that has not caught up yet —
 * and erased ink comes back from the server on the next launch.
 */
export interface Tombstone {
  /** `${table}:${rowId}` — ids are only unique within their own table. */
  key: string
  table: string
  rowId: string
  at: number
}

/** Outbound queue for the optional Supabase sync layer. */
export interface SyncOp {
  id?: number
  table: string
  rowId: string
  op: 'upsert' | 'delete'
  at: number
}

export const A4 = { width: 1240, height: 1754 } as const
