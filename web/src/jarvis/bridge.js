import { db } from '../db/schema';
import { createNote, createNotebook, keywordSearch, noteText, uid } from '../db/repo';
import { semanticSearch, summarizeNote, transcribeNote } from '../ai';
import { useUI } from '../state/store';
/**
 * Jarvis integration seam.
 *
 * Jarvis (C:\Users\gurra\Jarvis) is a FastAPI host on :8020 whose modules all
 * talk over one WebSocket event bus carrying `{"topic", "data"}` frames.
 * Inkwell joins that bus as another client: it publishes what the user is
 * writing, and accepts a small allowlist of commands back.
 *
 * Disabled unless VITE_JARVIS_URL is set, e.g.
 *   VITE_JARVIS_URL=ws://victus.local:8020/ws
 *
 * Everything below is deliberately local-only — a command can create or read
 * notes on this device. Nothing here sends note content anywhere except back
 * over the same socket, in reply to an explicit request.
 */
const JARVIS_URL = import.meta.env.VITE_JARVIS_URL;
let socket = null;
let retry = 0;
let closed = false;
export function jarvisPublish(topic, data) {
    if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ topic, data }));
    }
}
async function activePageId(noteId) {
    const page = await db.pages.where('noteId').equals(noteId).sortBy('index');
    return page[0]?.id ?? null;
}
/** Drops a typed block onto a note — how Jarvis writes dictation into Inkwell. */
async function appendText(noteId, text) {
    const pageId = await activePageId(noteId);
    if (!pageId)
        return;
    const existing = await db.items.where('pageId').equals(pageId).filter(i => i.kind === 'text').count();
    const item = {
        id: uid(),
        pageId,
        noteId,
        kind: 'text',
        x: 120,
        y: 140 + existing * 120,
        w: 900,
        h: 100,
        text,
        fontSize: 28,
        color: '#111418',
        createdAt: Date.now(),
        audioStart: null,
    };
    await db.items.add(item);
}
const HANDLERS = {
    /** jarvis -> inkwell: "take a note about X" */
    async 'inkwell.note.create'(data) {
        const title = String(data.title ?? 'Note from Jarvis');
        const notebookName = String(data.notebook ?? 'Jarvis');
        let nb = (await db.notebooks.toArray()).find(n => n.name === notebookName);
        if (!nb)
            nb = await createNotebook(notebookName);
        const note = await createNote(nb.id, title);
        if (data.text)
            await appendText(note.id, String(data.text));
        useUI.getState().setActiveNote(note.id);
        return { noteId: note.id, title: note.title };
    },
    /** jarvis -> inkwell: dictation continues into the open note */
    async 'inkwell.note.append'(data) {
        const noteId = String(data.noteId ?? useUI.getState().activeNoteId ?? '');
        if (!noteId)
            throw new Error('no active note');
        await appendText(noteId, String(data.text ?? ''));
        return { ok: true };
    },
    /** jarvis -> inkwell: "what did I write about mitochondria?" */
    async 'inkwell.search'(data) {
        const query = String(data.query ?? '');
        const hits = data.semantic ? await semanticSearch(query, 5) : await keywordSearch(query);
        return {
            hits: hits.slice(0, 5).map(h => ({ noteId: h.note.id, title: h.note.title, snippet: h.snippet })),
        };
    },
    /** jarvis -> inkwell: hand the full text of a note to the assistant */
    async 'inkwell.note.read'(data) {
        const noteId = String(data.noteId ?? useUI.getState().activeNoteId ?? '');
        if (!noteId)
            throw new Error('no active note');
        const note = await db.notes.get(noteId);
        return { noteId, title: note?.title, text: await noteText(noteId) };
    },
    async 'inkwell.note.transcribe'(data) {
        const noteId = String(data.noteId ?? useUI.getState().activeNoteId ?? '');
        if (!noteId)
            throw new Error('no active note');
        return { text: await transcribeNote(noteId) };
    },
    async 'inkwell.note.summarize'(data) {
        const noteId = String(data.noteId ?? useUI.getState().activeNoteId ?? '');
        if (!noteId)
            throw new Error('no active note');
        const r = await summarizeNote(noteId);
        return { summary: r.text };
    },
    async 'inkwell.note.open'(data) {
        const noteId = String(data.noteId ?? '');
        if (!(await db.notes.get(noteId)))
            throw new Error('unknown note');
        useUI.getState().setActiveNote(noteId);
        return { ok: true };
    },
};
function connect() {
    if (!JARVIS_URL || closed)
        return;
    socket = new WebSocket(JARVIS_URL);
    socket.onopen = () => {
        retry = 0;
        jarvisPublish('inkwell.hello', {
            client: 'inkwell',
            version: 1,
            commands: Object.keys(HANDLERS),
        });
    };
    socket.onmessage = async (event) => {
        let frame;
        try {
            frame = JSON.parse(String(event.data));
        }
        catch {
            return;
        }
        const handler = HANDLERS[frame.topic];
        if (!handler)
            return;
        const requestId = frame.data?.requestId;
        try {
            const result = await handler(frame.data ?? {});
            jarvisPublish(`${frame.topic}.result`, { requestId, ok: true, ...result });
        }
        catch (err) {
            jarvisPublish(`${frame.topic}.result`, {
                requestId,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
            });
        }
    };
    socket.onclose = () => {
        socket = null;
        if (closed)
            return;
        retry = Math.min(retry + 1, 6);
        setTimeout(connect, 1000 * 2 ** retry);
    };
    socket.onerror = () => socket?.close();
}
export function startJarvisBridge() {
    if (!JARVIS_URL)
        return () => undefined;
    closed = false;
    connect();
    return () => {
        closed = true;
        socket?.close();
        socket = null;
    };
}
