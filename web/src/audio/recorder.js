import { db } from '../db/schema';
import { uid } from '../db/repo';
/** Tiny pub/sub so the canvas can ask the audio bar to seek without either
 *  side importing the other's React tree. */
function emitter() {
    const listeners = new Set();
    return {
        on(fn) {
            listeners.add(fn);
            return () => {
                listeners.delete(fn);
            };
        },
        emit(v) {
            listeners.forEach(fn => fn(v));
        },
    };
}
export const seekBus = emitter();
class Recorder {
    mr = null;
    stream = null;
    chunks = [];
    startedAt = 0;
    noteId = null;
    get active() {
        return this.mr?.state === 'recording';
    }
    /** ms since this recording began, or null when nothing is being recorded.
     *  Strokes stamp themselves with this so playback can replay the writing. */
    currentMs(noteId) {
        if (!this.active)
            return null;
        if (noteId && this.noteId !== noteId)
            return null;
        return Date.now() - this.startedAt;
    }
    pickMime() {
        const candidates = [
            'audio/webm;codecs=opus',
            'audio/webm',
            'audio/mp4;codecs=mp4a.40.2', // Safari / iPadOS
            'audio/mp4',
        ];
        for (const m of candidates) {
            if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m))
                return m;
        }
        return '';
    }
    async start(noteId) {
        if (this.active)
            return;
        this.stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
        });
        const mimeType = this.pickMime();
        this.mr = mimeType ? new MediaRecorder(this.stream, { mimeType }) : new MediaRecorder(this.stream);
        this.chunks = [];
        this.mr.ondataavailable = e => {
            if (e.data.size)
                this.chunks.push(e.data);
        };
        this.noteId = noteId;
        this.startedAt = Date.now();
        this.mr.start(1000);
    }
    async stop() {
        const mr = this.mr;
        const noteId = this.noteId;
        if (!mr || !noteId)
            return null;
        const durationMs = Date.now() - this.startedAt;
        const stopped = new Promise(resolve => {
            mr.onstop = () => resolve();
        });
        mr.stop();
        await stopped;
        this.stream?.getTracks().forEach(t => t.stop());
        const mimeType = mr.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: mimeType });
        this.mr = null;
        this.stream = null;
        this.chunks = [];
        this.noteId = null;
        if (!blob.size)
            return null;
        const rec = { id: uid(), noteId, blob, mimeType, durationMs, createdAt: Date.now() };
        await db.recordings.add(rec);
        return rec;
    }
}
export const recorder = new Recorder();
