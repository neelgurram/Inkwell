import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { seekBus } from '../audio/recorder';
import { transcribeLecture } from '../ai/lecture';
import { useUI } from '../state/store';
const fmt = (ms) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
};
export function LecturePanel({ noteId }) {
    const { setPanel, playheadMs, setPlayhead } = useUI();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [filter, setFilter] = useState('');
    const activeRef = useRef(null);
    const segments = useLiveQuery(() => db.segments.where('noteId').equals(noteId).sortBy('start'), [noteId]) ?? [];
    const recordings = useLiveQuery(() => db.recordings.where('noteId').equals(noteId).sortBy('createdAt'), [noteId]) ?? [];
    const strokes = useLiveQuery(() => db.strokes.where('noteId').equals(noteId).toArray(), [noteId]) ?? [];
    /** How many strokes were written while each segment was being spoken. */
    const inkPerSegment = useMemo(() => {
        const counts = new Map();
        const timed = strokes.filter(s => s.audioStart !== null);
        for (const seg of segments) {
            counts.set(seg.id, timed.filter(s => s.audioStart >= seg.start - 1500 && s.audioStart <= seg.end + 1500).length);
        }
        return counts;
    }, [segments, strokes]);
    const current = useMemo(() => {
        if (playheadMs === null)
            return null;
        // End is exclusive: consecutive segments share a boundary, so `<= end`
        // would match the segment that just finished rather than the one starting.
        return (segments.find(s => playheadMs >= s.start && playheadMs < s.end) ??
            [...segments].reverse().find(s => s.start <= playheadMs) ??
            null);
    }, [segments, playheadMs]);
    // Follow along while the recording plays.
    useEffect(() => {
        activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [current?.id]);
    const shown = filter.trim()
        ? segments.filter(s => s.text.toLowerCase().includes(filter.trim().toLowerCase()))
        : segments;
    const run = async () => {
        setBusy(true);
        setError(null);
        try {
            await transcribeLecture(noteId);
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { className: "panel", children: [_jsxs("div", { className: "panel-head", children: [_jsx("h3", { children: "Lecture" }), _jsx("button", { onClick: () => setPanel('lecture'), children: "\u2715" })] }), !recordings.length && (_jsx("div", { className: "muted", children: "No recording on this note yet. Hit record while you take notes, and the audio will be transcribed and lined up with your handwriting." })), recordings.length > 0 && (_jsx("button", { disabled: busy, onClick: run, children: busy ? 'Transcribing lecture…' : segments.length ? 'Re-transcribe lecture' : 'Transcribe lecture' })), error && _jsx("div", { className: "err block", children: error }), segments.length > 0 && (_jsxs(_Fragment, { children: [_jsx("input", { value: filter, placeholder: "Search what was said\u2026", onChange: e => setFilter(e.target.value) }), _jsxs("div", { className: "muted", children: [shown.length, " of ", segments.length, " segments", filter.trim() ? ' matching' : ''] }), _jsx("div", { className: "transcript", children: shown.map(seg => {
                            const isCurrent = current?.id === seg.id;
                            const ink = inkPerSegment.get(seg.id) ?? 0;
                            return (_jsxs("button", { ref: isCurrent ? activeRef : undefined, className: `segment ${isCurrent ? 'on' : ''}`, onClick: () => {
                                    setPlayhead(seg.start);
                                    seekBus.emit(seg.start);
                                }, title: "Jump the recording here", children: [_jsx("span", { className: "seg-time", children: fmt(seg.start) }), _jsx("span", { className: "seg-text", children: seg.text }), ink > 0 && (_jsxs("span", { className: "seg-ink", title: `${ink} stroke(s) written here`, children: ["\u270E", ink] }))] }, seg.id));
                        }) }), _jsx("p", { className: "fineprint", children: "Tap a line to jump the recording there. Ink you wrote at that moment is highlighted on the page in replay mode, and the transcript is included in search, summaries and flashcards." })] }))] }));
}
