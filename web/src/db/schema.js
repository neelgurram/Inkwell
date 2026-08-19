import Dexie from 'dexie';
export class InkwellDB extends Dexie {
    folders;
    notebooks;
    notes;
    pages;
    strokes;
    items;
    recordings;
    flashcards;
    segments;
    syncQueue;
    constructor() {
        super('inkwell');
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
        });
        this.version(2).stores({
            segments: 'id, noteId, recordingId, start, [noteId+start]',
        });
    }
}
export const db = new InkwellDB();
