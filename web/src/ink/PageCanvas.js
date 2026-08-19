import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { addItem, addStroke, deleteItem, uid, updateItem } from '../db/repo';
import { history } from './history';
import { bboxOf, itemHit, pointInPolygon, strokeHit, strokeInPolygon, translateStroke } from './geom';
import { drawStroke, livePath } from './render';
import { useUI } from '../state/store';
import { recorder, seekBus } from '../audio/recorder';
const bitmapCache = new Map();
function useBlobImage(key, blob) {
    const [img, setImg] = useState(() => bitmapCache.get(key) ?? null);
    useEffect(() => {
        if (!blob)
            return;
        const cached = bitmapCache.get(key);
        if (cached) {
            setImg(cached);
            return;
        }
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => {
            bitmapCache.set(key, image);
            setImg(image);
        };
        image.src = url;
        return () => URL.revokeObjectURL(url);
    }, [key, blob]);
    return img;
}
function paintBackground(ctx, page, bg) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, page.width, page.height);
    if (page.background === 'pdf' && bg) {
        ctx.drawImage(bg, 0, 0, page.width, page.height);
        return;
    }
    ctx.save();
    ctx.strokeStyle = '#dfe6ee';
    ctx.lineWidth = 1;
    if (page.background === 'lined') {
        for (let y = 96; y < page.height; y += 48) {
            ctx.beginPath();
            ctx.moveTo(64, y);
            ctx.lineTo(page.width - 64, y);
            ctx.stroke();
        }
        ctx.strokeStyle = '#f2b8b8';
        ctx.beginPath();
        ctx.moveTo(110, 40);
        ctx.lineTo(110, page.height - 40);
        ctx.stroke();
    }
    else if (page.background === 'grid') {
        for (let x = 0; x < page.width; x += 40) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, page.height);
            ctx.stroke();
        }
        for (let y = 0; y < page.height; y += 40) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(page.width, y);
            ctx.stroke();
        }
    }
    else if (page.background === 'dots') {
        ctx.fillStyle = '#c9d4e0';
        for (let x = 40; x < page.width; x += 40) {
            for (let y = 40; y < page.height; y += 40) {
                ctx.beginPath();
                ctx.arc(x, y, 1.6, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }
    ctx.restore();
}
function drawShape(ctx, item, dim = false) {
    ctx.save();
    ctx.globalAlpha = dim ? 0.25 : 1;
    ctx.strokeStyle = item.color ?? '#111418';
    ctx.fillStyle = item.color ?? '#111418';
    ctx.lineWidth = item.size ?? 3;
    ctx.lineCap = 'round';
    const { x, y, w, h } = item;
    if (item.kind === 'rect') {
        ctx.strokeRect(x, y, w, h);
    }
    else if (item.kind === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
        ctx.stroke();
    }
    else if (item.kind === 'line' || item.kind === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y + h);
        ctx.stroke();
        if (item.kind === 'arrow') {
            const a = Math.atan2(h, w);
            const head = 14 + (item.size ?? 3) * 2;
            const tipX = x + w;
            const tipY = y + h;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - head * Math.cos(a - 0.4), tipY - head * Math.sin(a - 0.4));
            ctx.lineTo(tipX - head * Math.cos(a + 0.4), tipY - head * Math.sin(a + 0.4));
            ctx.closePath();
            ctx.fill();
        }
    }
    ctx.restore();
}
export function PageCanvas({ page, active, onFocus }) {
    const baseRef = useRef(null);
    const liveRef = useRef(null);
    const wrapRef = useRef(null);
    const gesture = useRef({ kind: 'none' });
    const eraseBuffer = useRef([]);
    const moveOrigin = useRef(null);
    const { tool, penColor, penSize, highlightColor, highlightSize, eraserSize, zoom, playheadMs, selection, setSelection, clearSelection, setTool, fingerDraws, markPenSeen, } = useUI();
    // sortBy('createdAt'), not toArray(): Dexie returns rows in primary-key order,
    // and the primary key is a uuid, so plain toArray() gives essentially random
    // z-order — a highlighter could land on top of ink drawn after it, and the
    // editor could disagree with the exported PDF. Draw order is creation order.
    const strokes = useLiveQuery(() => db.strokes.where('pageId').equals(page.id).sortBy('createdAt'), [page.id]) ?? [];
    const items = useLiveQuery(() => db.items.where('pageId').equals(page.id).toArray(), [page.id]) ?? [];
    const bg = useBlobImage(`pdf:${page.id}`, page.pdfBitmap);
    const [editingText, setEditingText] = useState(null);
    const renderScale = useMemo(() => Math.min(2, Math.max(1, zoom * (window.devicePixelRatio || 1))), [zoom]);
    const imageItems = items.filter(i => i.kind === 'image');
    const textItems = items.filter(i => i.kind === 'text');
    const shapeItems = items.filter(i => i.kind !== 'image' && i.kind !== 'text');
    // Keep decoded bitmaps for image items around so redraws stay cheap.
    const [imageMap, setImageMap] = useState({});
    useEffect(() => {
        let cancelled = false;
        const pending = imageItems.filter(i => i.blob && !imageMap[i.id]);
        if (!pending.length)
            return;
        Promise.all(pending.map(i => new Promise(resolve => {
            const url = URL.createObjectURL(i.blob);
            const img = new Image();
            img.onload = () => resolve([i.id, img]);
            img.onerror = () => resolve(null);
            img.src = url;
        }))).then(loaded => {
            if (cancelled)
                return;
            const next = {};
            for (const entry of loaded)
                if (entry)
                    next[entry[0]] = entry[1];
            if (Object.keys(next).length)
                setImageMap(m => ({ ...m, ...next }));
        });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [imageItems.map(i => i.id).join(',')]);
    /** What the base canvas currently shows. If only new strokes have been
     *  appended since, we draw those alone instead of repainting the whole page —
     *  otherwise every pen stroke costs a full redraw of every earlier stroke,
     *  which turns into visible lag by the end of a long lecture. */
    const painted = useRef({ sig: '', ids: [] });
    const redraw = useCallback(() => {
        const canvas = baseRef.current;
        if (!canvas)
            return;
        const ctx = canvas.getContext('2d');
        if (!ctx)
            return;
        const selStrokes = new Set(selection.strokeIds);
        const selItems = new Set(selection.itemIds);
        const strokeIds = strokes.map(s => s.id);
        // Anything outside the stroke list that changes forces a full repaint.
        const sig = JSON.stringify([
            page.id, page.background, page.width, page.height, renderScale, playheadMs,
            Boolean(bg), selection.strokeIds, selection.itemIds,
            shapeItems.map(i => `${i.id}:${i.x}:${i.y}:${i.w}:${i.h}`),
            imageItems.map(i => `${i.id}:${i.x}:${i.y}:${i.w}:${i.h}:${imageMap[i.id] ? 1 : 0}`),
        ]);
        const prev = painted.current;
        const appendOnly = sig === prev.sig &&
            strokeIds.length > prev.ids.length &&
            prev.ids.every((id, i) => strokeIds[i] === id);
        if (appendOnly) {
            ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
            for (let i = prev.ids.length; i < strokes.length; i++) {
                const s = strokes[i];
                const future = playheadMs !== null && s.audioStart !== null && s.audioStart > playheadMs;
                drawStroke(ctx, s, { dim: future, highlight: selStrokes.has(s.id) });
            }
            painted.current = { sig, ids: strokeIds };
            return;
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.scale(renderScale, renderScale);
        paintBackground(ctx, page, bg);
        for (const item of imageItems) {
            const img = imageMap[item.id];
            if (img)
                ctx.drawImage(img, item.x, item.y, item.w, item.h);
        }
        // Shapes before ink, matching compose.ts, so handwriting always sits on top
        // and an append-only repaint can never slide a stroke under a shape.
        for (const item of shapeItems) {
            const future = playheadMs !== null && item.audioStart !== null && item.audioStart > playheadMs;
            drawShape(ctx, item, future);
            if (selItems.has(item.id)) {
                ctx.save();
                ctx.strokeStyle = '#ffb703';
                ctx.setLineDash([6, 4]);
                ctx.strokeRect(item.x - 4, item.y - 4, item.w + 8, item.h + 8);
                ctx.restore();
            }
        }
        for (const s of strokes) {
            // During replay, ink that has not been written yet stays ghosted.
            const future = playheadMs !== null && s.audioStart !== null && s.audioStart > playheadMs;
            drawStroke(ctx, s, { dim: future, highlight: selStrokes.has(s.id) });
        }
        painted.current = { sig, ids: strokeIds };
    }, [page, bg, strokes, shapeItems, imageItems, imageMap, playheadMs, selection, renderScale]);
    useEffect(() => {
        redraw();
    }, [redraw]);
    // ---------------------------------------------------------- coordinates
    const toPage = useCallback((e) => {
        const rect = wrapRef.current.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * page.width,
            y: ((e.clientY - rect.top) / rect.height) * page.height,
        };
    }, [page.width, page.height]);
    /** The live overlay is a second full-page buffer — at renderScale 2 that is
     *  ~35 MB per page. Only one gesture can be in flight at a time, so it is
     *  sized on pointerdown and released on pointerup rather than sitting
     *  allocated on every mounted page. */
    const liveCtx = () => {
        const c = liveRef.current;
        if (!c)
            return null;
        const w = Math.round(page.width * renderScale);
        const h = Math.round(page.height * renderScale);
        if (c.width !== w || c.height !== h) {
            c.width = w;
            c.height = h;
        }
        const ctx = c.getContext('2d');
        if (!ctx)
            return null;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.scale(renderScale, renderScale);
        return ctx;
    };
    const clearLive = () => {
        const c = liveRef.current;
        if (!c)
            return;
        // Setting either dimension to 0 frees the backing store outright.
        c.width = 0;
        c.height = 0;
    };
    // -------------------------------------------------------------- gestures
    const inkColor = tool === 'highlighter' ? highlightColor : penColor;
    const inkSize = tool === 'highlighter' ? highlightSize : penSize;
    const onPointerDown = (e) => {
        if (e.pointerType === 'pen')
            markPenSeen();
        if (e.pointerType === 'mouse' && e.button !== 0)
            return;
        const { x, y } = toPage(e);
        // Replay mode: tapping ink jumps the recording to when it was written.
        if (playheadMs !== null && (tool === 'select' || tool === 'hand')) {
            const hit = [...strokes].reverse().find(s => s.audioStart !== null && strokeHit(s, x, y, 8));
            if (hit) {
                seekBus.emit(hit.audioStart);
                return;
            }
        }
        // Palm rejection. The old version suppressed touch for 1.2 s *after* the
        // stylus landed, which meant a palm resting on the page first still drew,
        // and a finger could never scroll. Now it is deterministic: once this
        // device has seen a stylus, fingers and palms never draw — they scroll and
        // pinch instead — and the stylus always does.
        if (e.pointerType === 'touch' && !fingerDraws)
            return;
        if (tool === 'hand')
            return;
        // Stylus eraser tip / barrel button: erase without changing tools.
        const eraserTip = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0);
        onFocus();
        try {
            // Throws if the pointer is already gone; the gesture must survive that.
            ;
            e.target.setPointerCapture?.(e.pointerId);
        }
        catch {
            /* capture is an optimisation, not a requirement */
        }
        if (eraserTip) {
            gesture.current = { kind: 'erase', ids: new Set(), itemIds: new Set() };
            eraseBuffer.current = [];
            handleErase(x, y);
        }
        else if (tool === 'pen' || tool === 'highlighter') {
            const isPen = e.pointerType === 'pen';
            gesture.current = {
                kind: 'draw',
                points: [x, y, isPen ? e.pressure || 0.5 : 0.5, 0],
                isPen,
                startMs: recorder.currentMs(page.noteId),
            };
        }
        else if (tool === 'eraser') {
            gesture.current = { kind: 'erase', ids: new Set(), itemIds: new Set() };
            eraseBuffer.current = [];
            handleErase(x, y);
        }
        else if (tool === 'rect' || tool === 'ellipse' || tool === 'line' || tool === 'arrow') {
            gesture.current = { kind: 'shape', x0: x, y0: y, x1: x, y1: y };
        }
        else if (tool === 'text') {
            createTextBox(x, y);
        }
        else if (tool === 'select') {
            const insideSelection = selection.strokeIds.some(id => {
                const s = strokes.find(v => v.id === id);
                return s && strokeHit(s, x, y, 10);
            }) ||
                selection.itemIds.some(id => {
                    const i = items.find(v => v.id === id);
                    return i && itemHit(i, x, y, 10);
                });
            if (insideSelection) {
                moveOrigin.current = {
                    strokes: strokes.filter(s => selection.strokeIds.includes(s.id)),
                    items: items.filter(i => selection.itemIds.includes(i.id)),
                };
                gesture.current = { kind: 'move', lastX: x, lastY: y, moved: false };
            }
            else {
                clearSelection();
                gesture.current = { kind: 'lasso', poly: [x, y] };
            }
        }
    };
    const handleErase = (x, y) => {
        const g = gesture.current;
        if (g.kind !== 'erase')
            return;
        for (const s of strokes) {
            if (!g.ids.has(s.id) && strokeHit(s, x, y, eraserSize)) {
                g.ids.add(s.id);
                eraseBuffer.current.push(s);
            }
        }
        for (const i of shapeItems) {
            if (!g.itemIds.has(i.id) && itemHit(i, x, y, eraserSize))
                g.itemIds.add(i.id);
        }
        // Ghost the doomed strokes immediately so erasing feels instant.
        const ctx = liveCtx();
        if (ctx) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.strokeStyle = 'rgba(255,80,80,0.55)';
            ctx.lineWidth = 2;
            for (const id of g.ids) {
                const s = strokes.find(v => v.id === id);
                if (s)
                    ctx.strokeRect(s.bbox[0], s.bbox[1], s.bbox[2] - s.bbox[0], s.bbox[3] - s.bbox[1]);
            }
            ctx.restore();
            ctx.beginPath();
            ctx.arc(x, y, eraserSize, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(0,0,0,0.4)';
            ctx.stroke();
        }
    };
    const onPointerMove = (e) => {
        const g = gesture.current;
        if (g.kind === 'none')
            return;
        const { x, y } = toPage(e);
        if (g.kind === 'draw') {
            const n = g.points.length;
            const dx = x - g.points[n - 4];
            const dy = y - g.points[n - 3];
            if (dx * dx + dy * dy < 1)
                return;
            const pressure = g.isPen ? e.pressure || 0.5 : 0.5;
            const t = g.startMs === null ? 0 : (recorder.currentMs(page.noteId) ?? g.startMs) - g.startMs;
            g.points.push(x, y, pressure, t);
            const ctx = liveCtx();
            if (ctx) {
                ctx.save();
                if (tool === 'highlighter') {
                    ctx.globalCompositeOperation = 'multiply';
                    ctx.globalAlpha = 0.32;
                }
                ctx.fillStyle = inkColor;
                ctx.fill(livePath(g.points, tool === 'highlighter' ? 'highlighter' : 'pen', inkSize, g.isPen));
                ctx.restore();
            }
        }
        else if (g.kind === 'erase') {
            handleErase(x, y);
        }
        else if (g.kind === 'shape') {
            g.x1 = x;
            g.y1 = y;
            const ctx = liveCtx();
            if (ctx) {
                drawShape(ctx, {
                    id: 'preview', pageId: page.id, noteId: page.noteId,
                    kind: tool,
                    x: g.x0, y: g.y0, w: g.x1 - g.x0, h: g.y1 - g.y0,
                    color: penColor, size: penSize, createdAt: 0, audioStart: null,
                });
            }
        }
        else if (g.kind === 'lasso') {
            g.poly.push(x, y);
            const ctx = liveCtx();
            if (ctx) {
                ctx.beginPath();
                ctx.moveTo(g.poly[0], g.poly[1]);
                for (let i = 2; i < g.poly.length; i += 2)
                    ctx.lineTo(g.poly[i], g.poly[i + 1]);
                ctx.closePath();
                ctx.setLineDash([8, 6]);
                ctx.strokeStyle = '#2f6fed';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.fillStyle = 'rgba(47,111,237,0.08)';
                ctx.fill();
            }
        }
        else if (g.kind === 'move') {
            const dx = x - g.lastX;
            const dy = y - g.lastY;
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)
                return;
            g.lastX = x;
            g.lastY = y;
            g.moved = true;
            void (async () => {
                const moved = strokes
                    .filter(s => selection.strokeIds.includes(s.id))
                    .map(s => translateStroke(s, dx, dy));
                if (moved.length)
                    await db.strokes.bulkPut(moved);
                for (const id of selection.itemIds) {
                    const it = items.find(v => v.id === id);
                    if (it)
                        await db.items.update(id, { x: it.x + dx, y: it.y + dy });
                }
            })();
        }
    };
    const onPointerUp = async (e) => {
        const g = gesture.current;
        gesture.current = { kind: 'none' };
        clearLive();
        if (g.kind === 'draw') {
            if (g.points.length < 8) {
                // A tap still deserves a dot.
                g.points.push(g.points[0] + 0.6, g.points[1] + 0.6, g.points[2], g.points[3]);
            }
            const stroke = {
                id: uid(),
                pageId: page.id,
                noteId: page.noteId,
                tool: tool === 'highlighter' ? 'highlighter' : 'pen',
                color: inkColor,
                size: inkSize,
                points: g.points,
                bbox: bboxOf(g.points, inkSize),
                createdAt: Date.now(),
                audioStart: g.startMs,
                audioEnd: g.startMs === null ? null : g.startMs + g.points[g.points.length - 1],
            };
            await addStroke(stroke);
            history.push({ kind: 'strokes.add', strokes: [stroke] });
        }
        else if (g.kind === 'erase') {
            const removedItems = items.filter(i => g.itemIds.has(i.id));
            if (eraseBuffer.current.length) {
                await db.strokes.bulkDelete([...g.ids]);
                history.push({ kind: 'strokes.remove', strokes: eraseBuffer.current });
            }
            if (removedItems.length) {
                await db.items.bulkDelete(removedItems.map(i => i.id));
                history.push({ kind: 'items.remove', items: removedItems });
            }
            eraseBuffer.current = [];
        }
        else if (g.kind === 'shape') {
            const w = g.x1 - g.x0;
            const h = g.y1 - g.y0;
            if (Math.abs(w) > 4 || Math.abs(h) > 4) {
                const item = {
                    id: uid(),
                    pageId: page.id,
                    noteId: page.noteId,
                    kind: tool,
                    x: g.x0, y: g.y0, w, h,
                    color: penColor,
                    size: penSize,
                    createdAt: Date.now(),
                    audioStart: recorder.currentMs(page.noteId),
                };
                await addItem(item);
                history.push({ kind: 'items.add', items: [item] });
            }
        }
        else if (g.kind === 'lasso') {
            if (g.poly.length >= 6) {
                const strokeIds = strokes.filter(s => strokeInPolygon(s, g.poly)).map(s => s.id);
                const itemIds = items
                    .filter(i => pointInPolygon(i.x + i.w / 2, i.y + i.h / 2, g.poly))
                    .map(i => i.id);
                setSelection({ strokeIds, itemIds });
            }
        }
        else if (g.kind === 'move' && g.moved && moveOrigin.current) {
            const after = await db.strokes.bulkGet(moveOrigin.current.strokes.map(s => s.id));
            history.push({
                kind: 'strokes.update',
                before: moveOrigin.current.strokes,
                after: after.filter(Boolean),
            });
            moveOrigin.current = null;
        }
    };
    // ------------------------------------------------------------ text boxes
    const createTextBox = async (x, y) => {
        const item = {
            id: uid(),
            pageId: page.id,
            noteId: page.noteId,
            kind: 'text',
            x: Math.max(0, x - 4),
            y: Math.max(0, y - 16),
            w: 420,
            h: 60,
            text: '',
            fontSize: 28,
            color: penColor,
            createdAt: Date.now(),
            audioStart: recorder.currentMs(page.noteId),
        };
        await addItem(item);
        history.push({ kind: 'items.add', items: [item] });
        setEditingText(item.id);
        setTool('select');
    };
    const cssWidth = page.width * zoom;
    const cssHeight = page.height * zoom;
    return (_jsxs("div", { ref: wrapRef, className: `page ${active ? 'page-active' : ''}`, style: { width: cssWidth, height: cssHeight }, children: [_jsx("canvas", { ref: baseRef, width: Math.round(page.width * renderScale), height: Math.round(page.height * renderScale), style: { width: cssWidth, height: cssHeight } }), _jsx("canvas", { ref: liveRef, className: "live", width: 0, height: 0, style: { width: cssWidth, height: cssHeight } }), _jsx("div", { className: "hit", style: { touchAction: fingerDraws && tool !== 'hand' ? 'none' : 'pan-x pan-y' }, onPointerDown: onPointerDown, onPointerMove: onPointerMove, onPointerUp: onPointerUp, onPointerCancel: onPointerUp }), textItems.map(item => (_jsx(TextBoxView, { item: item, zoom: zoom, editing: editingText === item.id, dim: playheadMs !== null && item.audioStart !== null && item.audioStart > playheadMs, selected: selection.itemIds.includes(item.id), onEdit: () => setEditingText(item.id), onBlur: () => setEditingText(null) }, item.id)))] }));
}
function TextBoxView({ item, zoom, editing, dim, selected, onEdit, onBlur, }) {
    const ref = useRef(null);
    const dragRef = useRef(null);
    useEffect(() => {
        if (editing && ref.current) {
            ref.current.focus();
            const range = document.createRange();
            range.selectNodeContents(ref.current);
            range.collapse(false);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
        }
    }, [editing]);
    const commit = async () => {
        const text = ref.current?.innerText ?? '';
        if (text !== item.text)
            await updateItem(item.id, { text });
        if (!text.trim())
            await deleteItem(item.id);
        onBlur();
    };
    return (_jsxs("div", { className: `textbox ${selected ? 'sel' : ''}`, style: {
            left: item.x * zoom,
            top: item.y * zoom,
            width: item.w * zoom,
            fontSize: (item.fontSize ?? 28) * zoom,
            color: item.color ?? '#111418',
            opacity: dim ? 0.25 : 1,
        }, onDoubleClick: onEdit, children: [_jsx("div", { className: "drag", title: "Drag to move", onPointerDown: e => {
                    e.stopPropagation();
                    e.target.setPointerCapture(e.pointerId);
                    dragRef.current = { x: e.clientX, y: e.clientY };
                }, onPointerMove: e => {
                    if (!dragRef.current)
                        return;
                    const dx = (e.clientX - dragRef.current.x) / zoom;
                    const dy = (e.clientY - dragRef.current.y) / zoom;
                    dragRef.current = { x: e.clientX, y: e.clientY };
                    void updateItem(item.id, { x: item.x + dx, y: item.y + dy });
                }, onPointerUp: () => {
                    dragRef.current = null;
                } }), _jsx("div", { ref: ref, className: "content", contentEditable: editing, suppressContentEditableWarning: true, onBlur: commit, onPointerDown: e => e.stopPropagation(), children: item.text })] }));
}
