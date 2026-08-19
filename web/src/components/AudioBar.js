import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { recorder, seekBus } from '../audio/recorder';
import { useUI } from '../state/store';
const fmt = (ms) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
};
export function AudioBar({ noteId }) {
    const { isRecording, setRecording, playheadMs, setPlayhead, isPlaying, setPlaying } = useUI();
    const audioRef = useRef(null);
    const [elapsed, setElapsed] = useState(0);
    const [error, setError] = useState(null);
    const [activeId, setActiveId] = useState(null);
    const recordings = useLiveQuery(() => db.recordings.where('noteId').equals(noteId).sortBy('createdAt'), [noteId]) ?? [];
    const active = useMemo(() => recordings.find(r => r.id === activeId) ?? recordings[recordings.length - 1], [recordings, activeId]);
    const url = useMemo(() => (active ? URL.createObjectURL(active.blob) : null), [active]);
    useEffect(() => () => { if (url)
        URL.revokeObjectURL(url); }, [url]);
    // Live timer while recording.
    useEffect(() => {
        if (!isRecording)
            return;
        const id = window.setInterval(() => setElapsed(recorder.currentMs(noteId) ?? 0), 200);
        return () => window.clearInterval(id);
    }, [isRecording, noteId]);
    // The canvas asks us to jump when the user taps a stroke during replay.
    useEffect(() => seekBus.on(ms => {
        const el = audioRef.current;
        if (!el)
            return;
        el.currentTime = Math.max(0, ms / 1000);
        setPlayhead(ms);
        void el.play().then(() => setPlaying(true)).catch(() => undefined);
    }), [setPlayhead, setPlaying]);
    const start = async () => {
        setError(null);
        try {
            await recorder.start(noteId);
            setRecording(true);
            setPlayhead(null);
        }
        catch (e) {
            setError(e instanceof Error && /denied|NotAllowed/i.test(e.message)
                ? 'Microphone permission denied.'
                : 'Could not start recording on this device.');
        }
    };
    const stop = async () => {
        await recorder.stop();
        setRecording(false);
        setElapsed(0);
    };
    const replayOn = playheadMs !== null;
    return (_jsxs("div", { className: "audiobar", children: [isRecording ? (_jsxs(_Fragment, { children: [_jsx("button", { className: "rec on", onClick: stop, title: "Stop recording", children: "\u25A0" }), _jsxs("span", { className: "rec-time", children: [_jsx("span", { className: "blink", children: "\u25CF" }), " ", fmt(elapsed)] }), _jsx("span", { className: "hint", children: "Ink written now is timestamped to this recording." })] })) : (_jsx("button", { className: "rec", onClick: start, title: "Record audio synced to your notes", children: "\u25CF" })), active && url && (_jsxs(_Fragment, { children: [_jsx("audio", { ref: audioRef, src: url, onTimeUpdate: e => setPlayhead((e.currentTarget.currentTime * 1000) | 0), onPlay: () => setPlaying(true), onPause: () => setPlaying(false), onEnded: () => {
                            setPlaying(false);
                            setPlayhead(active.durationMs);
                        } }), _jsx("button", { className: "play", onClick: () => {
                            const el = audioRef.current;
                            if (el.paused)
                                void el.play();
                            else
                                el.pause();
                        }, title: isPlaying ? 'Pause' : 'Play recording', children: isPlaying ? '❚❚' : '▶' }), _jsx("input", { className: "scrub", type: "range", min: 0, max: active.durationMs, value: playheadMs ?? 0, onChange: e => {
                            const ms = Number(e.target.value);
                            setPlayhead(ms);
                            if (audioRef.current)
                                audioRef.current.currentTime = ms / 1000;
                        } }), _jsxs("span", { className: "rec-time", children: [fmt(playheadMs ?? 0), " / ", fmt(active.durationMs)] }), recordings.length > 1 && (_jsx("select", { value: active.id, onChange: e => setActiveId(e.target.value), title: "Recording", children: recordings.map((r, i) => (_jsxs("option", { value: r.id, children: ["Take ", i + 1, " \u00B7 ", fmt(r.durationMs)] }, r.id))) })), _jsx("button", { className: replayOn ? 'replay on' : 'replay', onClick: () => {
                            if (replayOn) {
                                audioRef.current?.pause();
                                setPlayhead(null);
                            }
                            else {
                                setPlayhead(0);
                            }
                        }, title: "Replay mode ghosts ink that had not been written yet; tap any stroke to jump there", children: replayOn ? 'Exit replay' : 'Replay ink' })] })), error && _jsx("span", { className: "err", children: error })] }));
}
