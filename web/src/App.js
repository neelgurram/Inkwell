import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db/schema';
import { createNote, createNotebook, ensureSeed } from './db/repo';
import { useUI } from './state/store';
import { Sidebar } from './components/Sidebar';
import { NoteEditor } from './components/NoteEditor';
import { SearchPanel } from './components/SearchPanel';
import { AIPanel, FlashcardsPanel } from './components/AIPanel';
import { PagesPanel } from './components/PagesPanel';
import { LecturePanel } from './components/LecturePanel';
import { startJarvisBridge } from './jarvis/bridge';
import { startSync } from './sync/supabase';
import { startIndexer } from './ai/indexer';
export default function App() {
    const { activeNoteId, setActiveNote, sidebarOpen, toggleSidebar, panel } = useUI();
    const note = useLiveQuery(() => (activeNoteId ? db.notes.get(activeNoteId) : undefined), [activeNoteId]);
    const noteCount = useLiveQuery(() => db.notes.count(), []) ?? 0;
    useEffect(() => {
        void (async () => {
            await ensureSeed();
            if (!useUI.getState().activeNoteId) {
                const latest = await db.notes.orderBy('updatedAt').reverse().first();
                if (latest)
                    setActiveNote(latest.id);
            }
        })();
        const stopJarvis = startJarvisBridge();
        const stopSync = startSync();
        const stopIndexer = startIndexer();
        return () => {
            stopJarvis();
            stopSync();
            stopIndexer();
        };
    }, [setActiveNote]);
    return (_jsxs("div", { className: `app ${sidebarOpen ? '' : 'collapsed'}`, children: [_jsx(Sidebar, {}), _jsxs("main", { children: [_jsx("button", { className: "rail-toggle", onClick: toggleSidebar, title: "Toggle library", children: sidebarOpen ? '❮' : '❯' }), activeNoteId && note ? (_jsx(NoteEditor, { noteId: activeNoteId })) : (_jsxs("div", { className: "empty-state", children: [_jsx("h1", { children: "Inkwell" }), _jsx("p", { children: "Handwritten notes with pressure-sensitive ink, PDF annotation, audio recording synced to every stroke, and AI that reads your handwriting back to you." }), _jsx("button", { onClick: async () => {
                                    const nb = (await db.notebooks.orderBy('createdAt').first()) ?? (await createNotebook('Quick Notes'));
                                    setActiveNote((await createNote(nb.id)).id);
                                }, children: noteCount ? 'New note' : 'Create your first note' })] }))] }), activeNoteId && panel !== 'none' && (_jsxs("div", { className: "rightbar", children: [panel === 'search' && _jsx(SearchPanel, {}), panel === 'ai' && _jsx(AIPanel, { noteId: activeNoteId }), panel === 'flashcards' && _jsx(FlashcardsPanel, { noteId: activeNoteId }), panel === 'lecture' && _jsx(LecturePanel, { noteId: activeNoteId }), panel === 'pages' && note && _jsx(PagesPanel, { noteId: activeNoteId, title: note.title })] }))] }));
}
