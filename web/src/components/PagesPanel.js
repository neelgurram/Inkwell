import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { addPage, deletePage, movePage, setPageBackground } from '../db/repo';
import { exportPageToPng } from '../pdf/pdfio';
import { useUI } from '../state/store';
const BACKGROUNDS = ['blank', 'lined', 'grid', 'dots'];
export function PagesPanel({ noteId, title }) {
    const { setPanel, activePageId, setActivePage } = useUI();
    const pages = useLiveQuery(() => db.pages.where('noteId').equals(noteId).sortBy('index'), [noteId]) ?? [];
    return (_jsxs("div", { className: "panel", children: [_jsxs("div", { className: "panel-head", children: [_jsx("h3", { children: "Pages" }), _jsx("button", { onClick: () => setPanel('pages'), children: "\u2715" })] }), _jsx("div", { className: "page-add", children: BACKGROUNDS.map(bg => (_jsxs("button", { onClick: () => void addPage(noteId, bg), children: ["+ ", bg] }, bg))) }), _jsx("div", { className: "page-list", children: pages.map(page => (_jsxs("div", { className: `page-row ${activePageId === page.id ? 'on' : ''}`, children: [_jsxs("button", { className: "page-jump", onClick: () => {
                                setActivePage(page.id);
                                document
                                    .querySelector(`[data-page-id="${page.id}"]`)
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }, children: [_jsx("span", { className: "idx", children: page.index + 1 }), _jsx("span", { className: "bg", children: page.background })] }), _jsxs("div", { className: "row-actions", children: [_jsx("button", { title: "Move up", onClick: () => void movePage(page.id, -1), children: "\u2191" }), _jsx("button", { title: "Move down", onClick: () => void movePage(page.id, 1), children: "\u2193" }), page.background !== 'pdf' && (_jsx("select", { value: page.background, onChange: e => void setPageBackground(page.id, e.target.value), title: "Paper", children: BACKGROUNDS.map(bg => (_jsx("option", { value: bg, children: bg }, bg))) })), _jsx("button", { title: "Export page as PNG", onClick: () => void exportPageToPng(page.id, title, page.index), children: "\u2913" }), _jsx("button", { title: "Delete page", disabled: pages.length <= 1, onClick: () => {
                                        if (confirm(`Delete page ${page.index + 1}?`))
                                            void deletePage(page.id);
                                    }, children: "\uD83D\uDDD1" })] })] }, page.id))) })] }));
}
