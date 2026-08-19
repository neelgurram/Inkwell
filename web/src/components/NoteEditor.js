import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { addItem, addPage, renameNote, uid } from '../db/repo';
import { history } from '../ink/history';
import { PageCanvas } from '../ink/PageCanvas';
import { usePinchZoom } from '../ink/usePinchZoom';
import { visiblePageIds } from '../ink/virtualize';
import { exportNoteToPdf, importPdfIntoNote } from '../pdf/pdfio';
import { useUI } from '../state/store';
import { Toolbar } from './Toolbar';
import { AudioBar } from './AudioBar';
function readImageSize(blob) {
    return new Promise(resolve => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve({ w: img.naturalWidth, h: img.naturalHeight });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve({ w: 400, h: 300 });
        };
        img.src = url;
    });
}
export function NoteEditor({ noteId }) {
    const { activePageId, setActivePage, setPanel, panel, zoom } = useUI();
    const note = useLiveQuery(() => db.notes.get(noteId), [noteId]);
    const pages = useLiveQuery(() => db.pages.where('noteId').equals(noteId).sortBy('index'), [noteId]) ?? [];
    const pdfInput = useRef(null);
    const imgInput = useRef(null);
    const [scrollEl, setScrollEl] = useState(null);
    const [status, setStatus] = useState(null);
    const [visible, setVisible] = useState(new Set());
    usePinchZoom(scrollEl);
    useEffect(() => {
        history.clear();
        setVisible(new Set());
    }, [noteId]);
    /**
     * Page virtualization. Every mounted page holds a full-resolution canvas —
     * roughly 35 MB at renderScale 2 — so mounting a whole imported lecture PDF
     * allocated gigabytes and Safari killed the tab. Only pages within about half
     * a screen of the viewport get a canvas; the rest are same-sized skeletons,
     * which keeps scroll height and scroll position exactly right.
     *
     * This is computed arithmetically from scrollTop rather than with an
     * IntersectionObserver. Page geometry is known exactly, and IO only runs
     * during a rendering opportunity — so in a backgrounded or non-compositing
     * tab it never fires and pages would stay blank. Plain maths always answers.
     */
    const recomputeVisible = useCallback(() => {
        if (!scrollEl || !pages.length)
            return;
        const ids = visiblePageIds(pages, zoom, scrollEl.scrollTop, scrollEl.clientHeight);
        setVisible(prev => {
            if (prev.size === ids.length && ids.every(id => prev.has(id)))
                return prev;
            return new Set(ids);
        });
    }, [scrollEl, pages, zoom]);
    useEffect(() => {
        recomputeVisible();
        if (!scrollEl)
            return;
        scrollEl.addEventListener('scroll', recomputeVisible, { passive: true });
        window.addEventListener('resize', recomputeVisible);
        // A tab that was backgrounded fires no scroll events while hidden, so
        // recompute once it comes back rather than trusting the stale set.
        document.addEventListener('visibilitychange', recomputeVisible);
        return () => {
            scrollEl.removeEventListener('scroll', recomputeVisible);
            window.removeEventListener('resize', recomputeVisible);
            document.removeEventListener('visibilitychange', recomputeVisible);
        };
    }, [scrollEl, recomputeVisible]);
    // activePageId can still point at a page of the note we just navigated away
    // from — useLiveQuery swaps in the new note's pages a tick later — so re-point
    // it whenever it is not actually a page of this note.
    useEffect(() => {
        if (!pages.length)
            return;
        if (!activePageId || !pages.some(p => p.id === activePageId))
            setActivePage(pages[0].id);
    }, [activePageId, pages, setActivePage]);
    /** Always resolved against THIS note's pages, never a bare activePageId. */
    const targetPage = pages.find(p => p.id === activePageId) ?? pages[0];
    const onPickPdf = async (file) => {
        setStatus('Importing PDF…');
        try {
            const count = await importPdfIntoNote(noteId, file, (d, t) => setStatus(`Importing PDF… ${d}/${t}`));
            if (note?.title.startsWith('Untitled')) {
                await renameNote(noteId, file.name.replace(/\.pdf$/i, ''));
            }
            setStatus(`Imported ${count} page(s).`);
        }
        catch (e) {
            setStatus(e instanceof Error ? `PDF import failed: ${e.message}` : 'PDF import failed');
        }
        finally {
            setTimeout(() => setStatus(null), 3000);
        }
    };
    const onPickImage = async (file) => {
        const page = targetPage;
        if (!page) {
            setStatus('No page to place the image on.');
            setTimeout(() => setStatus(null), 3000);
            return;
        }
        const { w, h } = await readImageSize(file);
        const maxW = page.width * 0.6;
        const scale = Math.min(1, maxW / w);
        const item = {
            id: uid(),
            pageId: page.id,
            noteId,
            kind: 'image',
            x: page.width * 0.12,
            y: page.height * 0.12,
            w: w * scale,
            h: h * scale,
            blob: file,
            createdAt: Date.now(),
            audioStart: null,
        };
        await addItem(item);
        history.push({ kind: 'items.add', items: [item] });
    };
    if (!note)
        return _jsx("div", { className: "empty-state", children: "Select or create a note." });
    return (_jsxs("div", { className: "editor", children: [_jsxs("header", { className: "editor-head", children: [_jsx("input", { className: "title", value: note.title, onChange: e => void renameNote(noteId, e.target.value), placeholder: "Untitled Note" }), _jsxs("div", { className: "head-actions", children: [_jsx("button", { onClick: () => void addPage(noteId, pages.at(-1)?.background ?? 'blank'), children: "+ Page" }), _jsx("button", { onClick: () => pdfInput.current?.click(), children: "Import PDF" }), _jsx("button", { onClick: () => void exportNoteToPdf(note), children: "Export PDF" }), _jsx("button", { className: panel === 'pages' ? 'on' : '', onClick: () => setPanel('pages'), children: "Pages" }), _jsx("button", { className: panel === 'search' ? 'on' : '', onClick: () => setPanel('search'), children: "Search" }), _jsx("button", { className: panel === 'ai' ? 'on' : '', onClick: () => setPanel('ai'), children: "AI" }), _jsx("button", { className: panel === 'lecture' ? 'on' : '', onClick: () => setPanel('lecture'), children: "Lecture" }), _jsx("button", { className: panel === 'flashcards' ? 'on' : '', onClick: () => setPanel('flashcards'), children: "Cards" })] })] }), _jsx(Toolbar, { onInsertImage: () => imgInput.current?.click() }), status && _jsx("div", { className: "status", children: status }), _jsx("div", { className: "scroller", ref: setScrollEl, children: _jsx("div", { className: "pages", style: { width: (pages[0]?.width ?? 1240) * zoom }, children: pages.map(page => {
                        const mounted = visible.has(page.id);
                        return (_jsx("div", { className: "page-slot", "data-page-id": page.id, style: { width: page.width * zoom, height: page.height * zoom }, children: mounted ? (_jsx(PageCanvas, { page: page, active: activePageId === page.id, onFocus: () => setActivePage(page.id) })) : (_jsx("div", { className: "page-skeleton", children: page.index + 1 })) }, page.id));
                    }) }) }), _jsx(AudioBar, { noteId: noteId }), _jsx("input", { ref: pdfInput, type: "file", accept: "application/pdf", hidden: true, onChange: e => {
                    const f = e.target.files?.[0];
                    if (f)
                        void onPickPdf(f);
                    e.target.value = '';
                } }), _jsx("input", { ref: imgInput, type: "file", accept: "image/*", hidden: true, onChange: e => {
                    const f = e.target.files?.[0];
                    if (f)
                        void onPickImage(f);
                    e.target.value = '';
                } })] }));
}
