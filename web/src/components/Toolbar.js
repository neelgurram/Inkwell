import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { history } from '../ink/history';
import { HIGHLIGHT_COLORS, INK_COLORS, PEN_SIZES, useUI } from '../state/store';
const TOOLS = [
    { id: 'pen', icon: '✒️', label: 'Pen', key: '1' },
    { id: 'highlighter', icon: '🖍️', label: 'Highlighter', key: '2' },
    { id: 'eraser', icon: '🧽', label: 'Eraser', key: '3' },
    { id: 'select', icon: '⬚', label: 'Lasso select', key: '4' },
    { id: 'text', icon: '🇹', label: 'Text box', key: '5' },
    { id: 'rect', icon: '▭', label: 'Rectangle', key: '6' },
    { id: 'ellipse', icon: '◯', label: 'Ellipse', key: '7' },
    { id: 'arrow', icon: '↗', label: 'Arrow', key: '8' },
    { id: 'line', icon: '／', label: 'Line', key: '9' },
    { id: 'hand', icon: '✋', label: 'Pan / scroll', key: '0' },
];
export function Toolbar({ onInsertImage }) {
    const { tool, setTool, penColor, setPenColor, penSize, setPenSize, highlightColor, setHighlightColor, eraserSize, setEraserSize, zoom, setZoom, fingerDraws, setTouchMode, } = useUI();
    const [, force] = useState(0);
    useEffect(() => history.subscribe(() => force(n => n + 1)), []);
    useEffect(() => {
        const onKey = (e) => {
            const target = e.target;
            if (target?.isContentEditable || /input|textarea|select/i.test(target?.tagName ?? ''))
                return;
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                void (e.shiftKey ? history.redo() : history.undo());
                return;
            }
            const match = TOOLS.find(t => t.key === e.key);
            if (match)
                setTool(match.id);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [setTool]);
    const colors = tool === 'highlighter' ? HIGHLIGHT_COLORS : INK_COLORS;
    const activeColor = tool === 'highlighter' ? highlightColor : penColor;
    const setColor = tool === 'highlighter' ? setHighlightColor : setPenColor;
    return (_jsxs("div", { className: "toolbar", children: [_jsxs("div", { className: "tools", children: [TOOLS.map(t => (_jsx("button", { className: tool === t.id ? 'tool on' : 'tool', title: `${t.label} (${t.key})`, onClick: () => setTool(t.id), children: t.icon }, t.id))), _jsx("button", { className: "tool", title: "Insert image", onClick: onInsertImage, children: "\uD83D\uDDBC" })] }), _jsx("div", { className: "divider" }), tool === 'eraser' ? (_jsx("div", { className: "sizes", children: [8, 14, 24, 40].map(s => (_jsx("button", { className: eraserSize === s ? 'size on' : 'size', onClick: () => setEraserSize(s), title: `Eraser ${s}px`, children: _jsx("span", { style: { width: s / 2 + 4, height: s / 2 + 4, borderRadius: '50%', border: '2px solid currentColor' } }) }, s))) })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "swatches", children: [colors.map(c => (_jsx("button", { className: activeColor === c ? 'swatch on' : 'swatch', style: { background: c }, onClick: () => setColor(c), title: c }, c))), _jsx("label", { className: "swatch custom", title: "Custom colour", children: _jsx("input", { type: "color", value: activeColor, onChange: e => setColor(e.target.value) }) })] }), _jsx("div", { className: "sizes", children: PEN_SIZES.map(s => (_jsx("button", { className: penSize === s ? 'size on' : 'size', onClick: () => setPenSize(s), title: `${s}px`, children: _jsx("span", { style: { width: s + 3, height: s + 3, borderRadius: '50%', background: 'currentColor' } }) }, s))) })] })), _jsx("div", { className: "divider" }), _jsxs("div", { className: "undo", children: [_jsx("button", { onClick: () => void history.undo(), disabled: !history.canUndo, title: "Undo (Ctrl+Z)", children: "\u21B6" }), _jsx("button", { onClick: () => void history.redo(), disabled: !history.canRedo, title: "Redo (Ctrl+Shift+Z)", children: "\u21B7" })] }), _jsxs("div", { className: "zoom", children: [_jsx("button", { onClick: () => setZoom(zoom - 0.15), title: "Zoom out", children: "\u2212" }), _jsxs("span", { onClick: () => setZoom(1), title: "Reset zoom", children: [Math.round(zoom * 100), "%"] }), _jsx("button", { onClick: () => setZoom(zoom + 0.15), title: "Zoom in", children: "+" })] }), _jsx("button", { className: `tool ${fingerDraws ? '' : 'on'}`, title: fingerDraws
                    ? 'Finger draws. Tap to switch to stylus-only, so your palm and fingers scroll instead.'
                    : 'Stylus only — fingers scroll and pinch, palm is ignored. Tap to let your finger draw.', onClick: () => setTouchMode(fingerDraws ? 'stylus' : 'finger'), children: fingerDraws ? '👆' : '✍️' })] }));
}
