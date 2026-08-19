import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { renameNote } from '../db/repo';
import { api, askNotes, autoTagNote, generateFlashcards, summarizeNote, transcribeNote, } from '../ai';
import { useUI } from '../state/store';
export function AIPanel({ noteId }) {
    const { setPanel } = useUI();
    const note = useLiveQuery(() => db.notes.get(noteId), [noteId]);
    const [busy, setBusy] = useState(null);
    const [progress, setProgress] = useState('');
    const [error, setError] = useState(null);
    const [question, setQuestion] = useState('');
    const [answer, setAnswer] = useState(null);
    const [scopeAll, setScopeAll] = useState(false);
    const [providers, setProviders] = useState('');
    useEffect(() => {
        api
            .health()
            .then(h => {
            const live = h.providers.filter(p => p.available).map(p => p.name);
            setProviders(live.length ? live.join(' → ') : 'offline fallback only');
        })
            .catch(() => setProviders('backend unreachable'));
    }, []);
    const guard = async (kind, fn) => {
        setBusy(kind);
        setError(null);
        try {
            await fn();
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(null);
            setProgress('');
        }
    };
    if (!note)
        return null;
    return (_jsxs("div", { className: "panel", children: [_jsxs("div", { className: "panel-head", children: [_jsx("h3", { children: "AI" }), _jsx("button", { onClick: () => setPanel('ai'), children: "\u2715" })] }), _jsxs("div", { className: "provider", children: ["Providers: ", providers || '…'] }), _jsxs("div", { className: "ai-actions", children: [_jsx("button", { disabled: busy !== null, onClick: () => guard('transcribe', async () => {
                            await transcribeNote(noteId, (d, t) => setProgress(`page ${d}/${t}`));
                        }), children: busy === 'transcribe' ? `Transcribing ${progress}…` : 'Transcribe handwriting' }), _jsx("button", { disabled: busy !== null, onClick: () => guard('summarize', async () => { await summarizeNote(noteId); }), children: busy === 'summarize' ? 'Summarising…' : 'Summarise' }), _jsx("button", { disabled: busy !== null, onClick: () => guard('flashcards', async () => { await generateFlashcards(noteId); }), children: busy === 'flashcards' ? 'Writing cards…' : 'Make flashcards' }), _jsx("button", { disabled: busy !== null, onClick: () => guard('tags', async () => {
                            const r = await autoTagNote(noteId);
                            if (r.title && note.title.startsWith('Untitled'))
                                await renameNote(noteId, r.title);
                        }), children: busy === 'tags' ? 'Tagging…' : 'Auto-tag & title' })] }), error && _jsx("div", { className: "err block", children: error }), note.tags?.length ? (_jsx("div", { className: "tags", children: note.tags.map(t => (_jsx("span", { className: "tag", children: t }, t))) })) : null, note.summary && (_jsxs("section", { children: [_jsx("h4", { children: "Summary" }), _jsx("div", { className: "prose", children: note.summary })] })), _jsxs("section", { children: [_jsx("h4", { children: "Ask your notes" }), _jsxs("form", { onSubmit: e => {
                            e.preventDefault();
                            if (!question.trim())
                                return;
                            void guard('ask', async () => {
                                const r = await askNotes(question, scopeAll ? undefined : noteId);
                                setAnswer({ text: r.text, provider: r.provider });
                            });
                        }, children: [_jsx("input", { value: question, placeholder: "e.g. what did I say about ATP synthase?", onChange: e => setQuestion(e.target.value) }), _jsxs("label", { className: "check", children: [_jsx("input", { type: "checkbox", checked: scopeAll, onChange: e => setScopeAll(e.target.checked) }), "Search every note, not just this one"] }), _jsx("button", { type: "submit", disabled: busy !== null, children: busy === 'ask' ? 'Thinking…' : 'Ask' })] }), answer && (_jsxs("div", { className: "prose", children: [answer.text, _jsxs("div", { className: "fineprint", children: ["via ", answer.provider] })] }))] }), note.transcript && (_jsxs("section", { children: [_jsx("h4", { children: "Transcript" }), _jsx("div", { className: "prose small", children: note.transcript })] }))] }));
}
export function FlashcardsPanel({ noteId }) {
    const { setPanel } = useUI();
    const cards = useLiveQuery(() => db.flashcards.where('noteId').equals(noteId).toArray(), [noteId]) ?? [];
    const [index, setIndex] = useState(0);
    const [revealed, setRevealed] = useState(false);
    const card = cards[index];
    /** SM-2-lite: "Again" resets, "Good" grows the interval by the ease factor. */
    const grade = async (good) => {
        if (!card)
            return;
        const interval = good ? Math.max(1, Math.round((card.interval || 1) * card.ease)) : 0;
        const ease = Math.max(1.3, card.ease + (good ? 0.1 : -0.2));
        await db.flashcards.update(card.id, {
            interval,
            ease,
            due: Date.now() + interval * 86_400_000,
        });
        setRevealed(false);
        setIndex(i => (i + 1) % Math.max(1, cards.length));
    };
    return (_jsxs("div", { className: "panel", children: [_jsxs("div", { className: "panel-head", children: [_jsx("h3", { children: "Flashcards" }), _jsx("button", { onClick: () => setPanel('flashcards'), children: "\u2715" })] }), !cards.length && _jsx("div", { className: "muted", children: "No cards yet. Generate some from the AI panel." }), card && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "card", onClick: () => setRevealed(r => !r), children: [_jsx("div", { className: "card-front", children: card.front }), revealed && _jsx("div", { className: "card-back", children: card.back }), !revealed && _jsx("div", { className: "fineprint", children: "tap to reveal" })] }), _jsxs("div", { className: "card-actions", children: [_jsx("button", { onClick: () => void grade(false), children: "Again" }), _jsx("button", { onClick: () => void grade(true), children: "Good" })] }), _jsxs("div", { className: "fineprint", children: [index + 1, " / ", cards.length, ' · ', _jsx("button", { className: "linkish", onClick: async () => {
                                    if (confirm('Delete all flashcards for this note?')) {
                                        await db.flashcards.where('noteId').equals(noteId).delete();
                                        setIndex(0);
                                    }
                                }, children: "clear deck" })] })] }))] }));
}
