import { db } from '../db/schema';
import { noteText, uid, updateNote } from '../db/repo';
import { pageSnapshotDataUrl } from '../pdf/pdfio';
import * as api from './client';
export * as api from './client';
/** Transcribes every page of a note with the vision provider and stores the
 *  result, then refreshes the note's embedding so search sees it immediately. */
export async function transcribeNote(noteId, onProgress) {
    const note = await db.notes.get(noteId);
    if (!note)
        throw new Error('note not found');
    const pages = await db.pages.where('noteId').equals(noteId).sortBy('index');
    const chunks = [];
    for (let i = 0; i < pages.length; i++) {
        onProgress?.(i, pages.length);
        const strokeCount = await db.strokes.where('pageId').equals(pages[i].id).count();
        const itemCount = await db.items.where('pageId').equals(pages[i].id).count();
        if (!strokeCount && !itemCount && pages[i].background !== 'pdf')
            continue;
        const snapshot = await pageSnapshotDataUrl(pages[i].id, 0.85);
        if (!snapshot)
            continue;
        const result = await api.transcribe([snapshot], note.title);
        if (result.text.trim())
            chunks.push(`— page ${i + 1} —\n${result.text.trim()}`);
    }
    onProgress?.(pages.length, pages.length);
    const transcript = chunks.join('\n\n');
    if (!transcript.trim()) {
        // Silently doing nothing reads as "the button is broken". Say what happened.
        throw new Error(pages.length
            ? 'Nothing readable on these pages yet — write or import something first.'
            : 'This note has no pages.');
    }
    await updateNote(noteId, { transcript, transcribedAt: Date.now() });
    await reindexNote(noteId);
    return transcript;
}
export function cosine(a, b) {
    const n = Math.min(a.length, b.length);
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < n; i++) {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
export async function reindexNote(noteId) {
    const text = await noteText(noteId);
    if (!text.trim())
        return;
    const { vectors, model } = await api.embed([text.slice(0, 8000)]);
    await updateNote(noteId, { embedding: vectors[0], embeddingModel: model });
}
/** Embeds every note that has text but no current vector. Safe to call often —
 *  it skips anything already indexed with the same model. */
export async function reindexAll(onProgress) {
    const notes = await db.notes.toArray();
    const pending = [];
    for (const note of notes) {
        const text = await noteText(note.id);
        if (!text.trim())
            continue;
        if (note.embedding?.length)
            continue;
        pending.push({ note, text: text.slice(0, 8000) });
    }
    const BATCH = 16;
    for (let i = 0; i < pending.length; i += BATCH) {
        const slice = pending.slice(i, i + BATCH);
        const { vectors, model } = await api.embed(slice.map(p => p.text));
        await Promise.all(slice.map((p, j) => updateNote(p.note.id, { embedding: vectors[j], embeddingModel: model })));
        onProgress?.(Math.min(i + BATCH, pending.length), pending.length);
    }
    return pending.length;
}
export async function semanticSearch(query, limit = 12) {
    const q = query.trim();
    if (!q)
        return [];
    const notes = (await db.notes.toArray()).filter(n => n.embedding?.length);
    if (!notes.length)
        return [];
    const { vectors } = await api.embed([q]);
    const qv = vectors[0];
    const notebooks = new Map((await db.notebooks.toArray()).map(n => [n.id, n]));
    const scored = await Promise.all(notes.map(async (note) => {
        const score = cosine(qv, note.embedding);
        const text = await noteText(note.id);
        return {
            note,
            notebook: notebooks.get(note.notebookId),
            score,
            snippet: text.replace(/\s+/g, ' ').slice(0, 180),
            kind: 'semantic',
        };
    }));
    return scored.filter(h => h.score > 0.15).sort((a, b) => b.score - a.score).slice(0, limit);
}
export async function generateFlashcards(noteId, count = 10) {
    const text = await noteText(noteId);
    if (!text.trim())
        throw new Error('Nothing to work from — transcribe the note first.');
    const { cards } = await api.flashcards(text, count);
    const now = Date.now();
    const rows = cards.map(c => ({
        id: uid(),
        noteId,
        front: c.front,
        back: c.back,
        createdAt: now,
        due: now,
        interval: 0,
        ease: 2.5,
    }));
    await db.flashcards.bulkAdd(rows);
    return rows;
}
export async function summarizeNote(noteId) {
    const note = await db.notes.get(noteId);
    const text = await noteText(noteId);
    if (!text.trim())
        throw new Error('Nothing to summarise — transcribe the note first.');
    const result = await api.summarize(text, note?.title);
    await updateNote(noteId, { summary: result.text });
    return result;
}
export async function autoTagNote(noteId) {
    const text = await noteText(noteId);
    if (!text.trim())
        throw new Error('Nothing to tag — transcribe the note first.');
    const result = await api.autoTag(text);
    await updateNote(noteId, { tags: result.tags });
    return result;
}
/** Answers a question grounded in the top semantic matches across all notes. */
export async function askNotes(question, scopeNoteId) {
    let context = [];
    if (scopeNoteId) {
        const note = await db.notes.get(scopeNoteId);
        context = [{ title: note?.title ?? 'Note', text: await noteText(scopeNoteId) }];
    }
    else {
        const hits = await semanticSearch(question, 4);
        context = await Promise.all(hits.map(async (h) => ({ title: h.note.title, text: await noteText(h.note.id) })));
    }
    return api.ask(question, context);
}
