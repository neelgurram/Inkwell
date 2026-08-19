import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { keywordSearch } from '../db/repo';
import { reindexAll, semanticSearch } from '../ai';
import { useUI } from '../state/store';
import { seekBus } from '../audio/recorder';
const fmtTime = (ms) => {
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
export function SearchPanel() {
    const { setActiveNote, setPanel, setPlayhead } = useUI();
    const [query, setQuery] = useState('');
    const [mode, setMode] = useState('keyword');
    const [hits, setHits] = useState([]);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState(null);
    const run = async (q = query, m = mode) => {
        setBusy(true);
        setNote(null);
        try {
            setHits(m === 'semantic' ? await semanticSearch(q) : await keywordSearch(q));
        }
        catch (e) {
            setNote(e instanceof Error ? e.message : 'Search failed');
            setHits([]);
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { className: "panel", children: [_jsxs("div", { className: "panel-head", children: [_jsx("h3", { children: "Search" }), _jsx("button", { onClick: () => setPanel('search'), children: "\u2715" })] }), _jsxs("div", { className: "seg", children: [_jsx("button", { className: mode === 'keyword' ? 'on' : '', onClick: () => { setMode('keyword'); void run(query, 'keyword'); }, children: "Keyword" }), _jsx("button", { className: mode === 'semantic' ? 'on' : '', onClick: () => { setMode('semantic'); void run(query, 'semantic'); }, children: "Semantic" })] }), _jsx("form", { onSubmit: e => {
                    e.preventDefault();
                    void run();
                }, children: _jsx("input", { autoFocus: true, value: query, placeholder: mode === 'semantic' ? 'Describe what you are looking for…' : 'Find text in your notes…', onChange: e => {
                        setQuery(e.target.value);
                        if (mode === 'keyword')
                            void run(e.target.value, 'keyword');
                    } }) }), mode === 'semantic' && (_jsx("button", { className: "ghost", onClick: async () => {
                    setBusy(true);
                    try {
                        const n = await reindexAll();
                        setNote(n ? `Indexed ${n} note(s).` : 'Everything is already indexed.');
                    }
                    catch (e) {
                        setNote(e instanceof Error ? e.message : 'Indexing failed');
                    }
                    finally {
                        setBusy(false);
                    }
                }, children: "Rebuild semantic index" })), busy && _jsx("div", { className: "muted", children: "Searching\u2026" }), note && _jsx("div", { className: "muted", children: note }), _jsxs("div", { className: "hits", children: [hits.map(h => (_jsxs("button", { className: "hit", onClick: () => {
                            setActiveNote(h.note.id);
                            // A transcript hit knows when it was said — land on that moment.
                            if (h.atMs !== undefined) {
                                setPlayhead(h.atMs);
                                setTimeout(() => seekBus.emit(h.atMs), 300);
                            }
                            setPanel('search');
                        }, children: [_jsxs("div", { className: "hit-title", children: [h.note.title, h.kind === 'semantic' && _jsxs("span", { className: "score", children: [(h.score * 100).toFixed(0), "%"] }), h.atMs !== undefined && _jsx("span", { className: "score", children: fmtTime(h.atMs) })] }), _jsx("div", { className: "hit-meta", children: h.notebook?.name ?? 'Notebook' }), _jsx("div", { className: "hit-snippet", children: h.snippet || '—' })] }, h.note.id))), !busy && query && !hits.length && _jsx("div", { className: "muted", children: "No matches." })] }), mode === 'semantic' && (_jsx("p", { className: "fineprint", children: "Semantic search compares meaning, not spelling. It only sees notes that have been transcribed or contain typed text, so run \u201CTranscribe\u201D on handwritten notes first." }))] }));
}
