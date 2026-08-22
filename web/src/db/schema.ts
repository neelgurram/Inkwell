import Dexie, { type Table } from 'dexie'
import type {
  Flashcard, Folder, Note, Notebook, Page, PageItem, Recording, Stroke, SyncOp,
  TranscriptSegment,
} from '../types'

export class InkwellDB extends Dexie {
  folders!: Table<Folder, string>
  notebooks!: Table<Notebook, string>
  notes!: Table<Note, string>
  pages!: Table<Page, string>
  strokes!: Table<Stroke, string>
  items!: Table<PageItem, string>
  recordings!: Table<Recording, string>
  flashcards!: Table<Flashcard, string>
  segments!: Table<TranscriptSegment, string>
  meta!: Table<{ key: string; blob?: Blob; meta?: unknown }, string>
  syncQueue!: Table<SyncOp, number>

  constructor() {
    // Stays 'inkwell' through the rename to Sedge. This string is the
    // IndexedDB database name: changing it does not migrate anything, it
    // silently opens a different, empty database and every existing user
    // loses every note. The brand is the app's name, not its storage key.
    super('inkwell')
    this.version(1).stores({
      folders: 'id, parentId, name, createdAt',
      notebooks: 'id, folderId, name, createdAt',
      notes: 'id, notebookId, title, updatedAt, createdAt, starred',
      pages: 'id, noteId, [noteId+index], index',
      strokes: 'id, pageId, noteId, createdAt, audioStart',
      items: 'id, pageId, noteId, kind, createdAt',
      recordings: 'id, noteId, createdAt',
      flashcards: 'id, noteId, due',
      syncQueue: '++id, table, rowId, at',
    })
    this.version(2).stores({
      segments: 'id, noteId, recordingId, start, [noteId+start]',
    })
    // Rolling local snapshots, so there is always a fallback copy on the
    // device itself even when sync has never run.
    this.version(3).stores({
      meta: 'key',
    })
  }
}

export const db = new InkwellDB()
