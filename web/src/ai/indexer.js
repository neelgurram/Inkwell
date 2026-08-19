import { db } from '../db/schema';
import { noteText } from '../db/repo';
import { useUI } from '../state/store';
import { reindexNote, transcribeNote } from './index';
import { health } from './client';
/**
 * Background indexer.
 *
 * Search is only as good as what has been indexed, and asking a student to
 * remember to press "Transcribe" on every note means search silently covers a
 * fraction of their notes. This walks notes that have changed and gone quiet,
 * transcribes the handwriting if a vision provider exists, and refreshes the
 * embedding either way (the offline embedding always works, so search keeps
 * improving even with no API keys).
 */
const TICK_MS = 15_000;
/** Leave a note alone until the user has stopped writing in it. */
const IDLE_MS = 30_000;
let state = { status: 'idle' };
const listeners = new Set();
export function onIndexerState(fn) {
    listeners.add(fn);
    fn(state);
    return () => {
        listeners.delete(fn);
    };
}
function setState(next) {
    state = next;
    listeners.forEach(fn => fn(next));
}
let visionAvailable = null;
async function canSeeImages() {
    if (visionAvailable !== null)
        return visionAvailable;
    try {
        const h = await health();
        visionAvailable = h.providers.some(p => p.available && p.vision);
    }
    catch {
        visionAvailable = false;
    }
    return visionAvailable;
}
/** The oldest note whose content has changed since it was last indexed. */
async function nextCandidate() {
    const now = Date.now();
    const notes = await db.notes.toArray();
    return (notes
        .filter(n => n.updatedAt > (n.indexedAt ?? 0) && now - n.updatedAt > IDLE_MS)
        // Never index the note being worked on right now.
        .filter(n => n.id !== useUI.getState().activeNoteId)
        .sort((a, b) => a.updatedAt - b.updatedAt)[0] ?? null);
}
async function indexOne() {
    const note = await nextCandidate();
    if (!note)
        return false;
    const strokes = await db.strokes.where('noteId').equals(note.id).count();
    const needsTranscript = strokes > 0 && note.updatedAt > (note.transcribedAt ?? 0);
    let trouble = null;
    // Transcription and embedding are independent, and only transcription needs a
    // vision provider. If OCR fails — no key, provider down, rate limited — the
    // note must still get an embedding, or it silently drops out of search
    // entirely. The embedding path has a local fallback, so it effectively
    // always succeeds.
    if (needsTranscript && (await canSeeImages())) {
        setState({ status: 'working', noteId: note.id, title: note.title, step: 'transcribing' });
        try {
            await transcribeNote(note.id, (done, total) => {
                setState({
                    status: 'working',
                    noteId: note.id,
                    title: note.title,
                    step: 'transcribing',
                    detail: `page ${done}/${total}`,
                });
            });
        }
        catch (err) {
            trouble = `handwriting not read: ${err instanceof Error ? err.message : String(err)}`;
            // Stop asking on every note once vision is clearly unavailable.
            visionAvailable = false;
        }
    }
    try {
        if ((await noteText(note.id)).trim()) {
            setState({ status: 'working', noteId: note.id, title: note.title, step: 'embedding' });
            await reindexNote(note.id);
        }
        setState(trouble ? { status: 'error', message: trouble } : { status: 'idle' });
    }
    catch (err) {
        setState({ status: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    finally {
        // Stamp indexedAt directly rather than through updateNote, which would bump
        // updatedAt and make this note look dirty again on the very next tick.
        // Stamped even on failure so one bad note cannot wedge the queue.
        await db.notes.update(note.id, { indexedAt: Date.now() });
    }
    return true;
}
let timer = null;
let running = false;
export function startIndexer() {
    const tick = async () => {
        if (running)
            return;
        if (!useUI.getState().settings.autoIndex)
            return;
        if (!navigator.onLine && visionAvailable)
            return;
        running = true;
        try {
            // One note per tick keeps free-tier request rates sane.
            await indexOne();
        }
        finally {
            running = false;
        }
    };
    timer = window.setInterval(tick, TICK_MS);
    const kick = window.setTimeout(tick, 5_000);
    return () => {
        if (timer !== null)
            window.clearInterval(timer);
        window.clearTimeout(kick);
        timer = null;
    };
}
/** Forces every note to be re-examined on the next ticks. */
export async function reindexEverything() {
    const notes = await db.notes.toArray();
    await Promise.all(notes.map(n => db.notes.update(n.id, { indexedAt: 0 })));
}
