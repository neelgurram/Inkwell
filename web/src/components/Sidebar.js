import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { createFolder, createNote, createNotebook, deleteFolder, deleteNote, deleteNotebook, duplicateNote, renameFolder, renameNote, renameNotebook, setNotebookFolder, } from '../db/repo';
import { useUI } from '../state/store';
import { CloudStatus } from './CloudStatus';
function timeAgo(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60)
        return 'just now';
    if (s < 3600)
        return `${Math.floor(s / 60)}m ago`;
    if (s < 86400)
        return `${Math.floor(s / 3600)}h ago`;
    if (s < 604800)
        return `${Math.floor(s / 86400)}d ago`;
    return new Date(ts).toLocaleDateString();
}
export function Sidebar() {
    const { activeNoteId, setActiveNote, sidebarOpen } = useUI();
    const [openBooks, setOpenBooks] = useState({});
    const [openFolders, setOpenFolders] = useState({});
    const folders = useLiveQuery(() => db.folders.toArray(), []) ?? [];
    const notebooks = useLiveQuery(() => db.notebooks.toArray(), []) ?? [];
    const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), []) ?? [];
    if (!sidebarOpen)
        return null;
    const notesFor = (nbId) => notes.filter(n => n.notebookId === nbId);
    const renameFlow = async (current, apply) => {
        const value = window.prompt('Name', current);
        if (value && value.trim() && value !== current)
            await apply(value.trim());
    };
    const NotebookRow = ({ nbId }) => {
        const nb = notebooks.find(n => n.id === nbId);
        const list = notesFor(nbId);
        const open = openBooks[nbId] ?? true;
        return (_jsxs("div", { className: "nb", children: [_jsxs("div", { className: "row nb-row", children: [_jsx("button", { className: "twisty", onClick: () => setOpenBooks(s => ({ ...s, [nbId]: !open })), children: open ? '▾' : '▸' }), _jsx("span", { className: "dot", style: { background: nb.color } }), _jsx("span", { className: "label", onDoubleClick: () => renameFlow(nb.name, v => renameNotebook(nbId, v)), children: nb.name }), _jsx("span", { className: "count", children: list.length }), _jsxs("div", { className: "row-actions", children: [_jsx("button", { title: "New note", onClick: async () => setActiveNote((await createNote(nbId)).id), children: "+" }), _jsx("button", { title: "Rename", onClick: () => renameFlow(nb.name, v => renameNotebook(nbId, v)), children: "\u270E" }), _jsx("button", { title: "Delete notebook", onClick: () => {
                                        if (confirm(`Delete "${nb.name}" and its ${list.length} note(s)?`))
                                            void deleteNotebook(nbId);
                                    }, children: "\uD83D\uDDD1" })] })] }), open && (_jsxs("div", { className: "notes", children: [list.map(note => (_jsxs("div", { className: `row note-row ${activeNoteId === note.id ? 'active' : ''}`, onClick: () => setActiveNote(note.id), children: [_jsxs("div", { className: "note-main", children: [_jsx("div", { className: "note-title", onDoubleClick: () => renameFlow(note.title, v => renameNote(note.id, v)), children: note.title }), _jsxs("div", { className: "note-meta", children: [timeAgo(note.updatedAt), note.tags?.length ? ` · ${note.tags.slice(0, 2).join(', ')}` : ''] })] }), _jsxs("div", { className: "row-actions", children: [_jsx("button", { title: "Duplicate", onClick: e => { e.stopPropagation(); void duplicateNote(note.id); }, children: "\u29C9" }), _jsx("button", { title: "Delete note", onClick: e => {
                                                e.stopPropagation();
                                                if (confirm(`Delete "${note.title}"?`)) {
                                                    void deleteNote(note.id);
                                                    if (activeNoteId === note.id)
                                                        setActiveNote(null);
                                                }
                                            }, children: "\uD83D\uDDD1" })] })] }, note.id))), !list.length && _jsx("div", { className: "empty", children: "No notes yet" })] }))] }, nbId));
    };
    const loose = notebooks.filter(nb => !nb.folderId);
    return (_jsxs("aside", { className: "sidebar", children: [_jsxs("div", { className: "sidebar-head", children: [_jsx("div", { className: "brand", children: "Inkwell" }), _jsxs("div", { className: "row-actions", children: [_jsx("button", { title: "New notebook", onClick: () => void createNotebook(), children: "\uFF0B Notebook" }), _jsx("button", { title: "New folder", onClick: () => void createFolder(), children: "\uD83D\uDCC1" })] })] }), _jsxs("div", { className: "tree", children: [folders.map(folder => {
                        const books = notebooks.filter(nb => nb.folderId === folder.id);
                        const open = openFolders[folder.id] ?? true;
                        return (_jsxs("div", { className: "folder", children: [_jsxs("div", { className: "row folder-row", children: [_jsx("button", { className: "twisty", onClick: () => setOpenFolders(s => ({ ...s, [folder.id]: !open })), children: open ? '▾' : '▸' }), _jsxs("span", { className: "label", onDoubleClick: () => renameFlow(folder.name, v => renameFolder(folder.id, v)), children: ["\uD83D\uDCC1 ", folder.name] }), _jsxs("div", { className: "row-actions", children: [_jsx("button", { title: "New notebook here", onClick: () => void createNotebook('New Notebook', folder.id), children: "+" }), _jsx("button", { title: "Delete folder", onClick: () => {
                                                        if (confirm(`Delete folder "${folder.name}" and everything in it?`)) {
                                                            void deleteFolder(folder.id);
                                                        }
                                                    }, children: "\uD83D\uDDD1" })] })] }), open && (_jsxs("div", { className: "folder-body", children: [books.map(nb => _jsx(NotebookRow, { nbId: nb.id }, nb.id)), !books.length && _jsx("div", { className: "empty", children: "Empty folder" })] }))] }, folder.id));
                    }), loose.map(nb => _jsx(NotebookRow, { nbId: nb.id }, nb.id))] }), _jsx("div", { className: "sidebar-foot", children: _jsx(CloudStatus, {}) }), folders.length > 0 && notebooks.length > 0 && (_jsx("div", { className: "sidebar-foot", children: _jsxs("select", { defaultValue: "", onChange: async (e) => {
                        const [nbId, folderId] = e.target.value.split('|');
                        if (nbId)
                            await setNotebookFolder(nbId, folderId || null);
                        e.target.value = '';
                    }, children: [_jsx("option", { value: "", children: "Move a notebook\u2026" }), notebooks.map(nb => [{ id: '', name: '(no folder)' }, ...folders].map(f => (_jsxs("option", { value: `${nb.id}|${f.id}`, children: [nb.name, " \u2192 ", f.name] }, `${nb.id}|${f.id}`))))] }) }))] }));
}
