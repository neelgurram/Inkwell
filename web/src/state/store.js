import { create } from 'zustand';
import { fingerDraws, loadSettings, saveSettings } from './settings';
export const INK_COLORS = [
    '#111418',
    '#2f6fed',
    '#e03131',
    '#2f9e44',
    '#f08c00',
    '#9c36b5',
    '#0c8599',
    '#ffffff',
];
export const HIGHLIGHT_COLORS = ['#ffe066', '#8ce99a', '#99e9f2', '#ffc9c9', '#d0bfff'];
export const PEN_SIZES = [2, 3, 5, 8, 14];
export const useUI = create(set => ({
    tool: 'pen',
    penColor: INK_COLORS[0],
    penSize: 3,
    highlightColor: HIGHLIGHT_COLORS[0],
    highlightSize: 22,
    eraserSize: 14,
    eraseWholeStroke: true,
    activeNoteId: null,
    activePageId: null,
    zoom: 1,
    sidebarOpen: true,
    panel: 'none',
    playheadMs: null,
    isRecording: false,
    isPlaying: false,
    selection: { strokeIds: [], itemIds: [] },
    settings: loadSettings(),
    fingerDraws: fingerDraws(loadSettings()),
    setTouchMode: touchMode => set(() => {
        const settings = saveSettings({ touchMode });
        return { settings, fingerDraws: fingerDraws(settings) };
    }),
    // Called the first time a real stylus touches the screen. From then on the
    // 'auto' mode stops letting fingers draw, because a palm resting on the page
    // is far more likely than a deliberate finger stroke.
    markPenSeen: () => set(state => {
        if (state.settings.penSeen)
            return state;
        const settings = saveSettings({ penSeen: true });
        return { settings, fingerDraws: fingerDraws(settings) };
    }),
    setAutoIndex: autoIndex => set(() => ({ settings: saveSettings({ autoIndex }) })),
    setTool: tool => set({ tool, selection: { strokeIds: [], itemIds: [] } }),
    setPenColor: penColor => set({ penColor }),
    setPenSize: penSize => set({ penSize }),
    setHighlightColor: highlightColor => set({ highlightColor }),
    setEraserSize: eraserSize => set({ eraserSize }),
    setActiveNote: activeNoteId => set({ activeNoteId, activePageId: null, playheadMs: null }),
    setActivePage: activePageId => set({ activePageId }),
    setZoom: zoom => set({ zoom: Math.min(4, Math.max(0.25, zoom)) }),
    toggleSidebar: () => set(s => ({ sidebarOpen: !s.sidebarOpen })),
    setPanel: panel => set(s => ({ panel: s.panel === panel ? 'none' : panel })),
    setPlayhead: playheadMs => set({ playheadMs }),
    setRecording: isRecording => set({ isRecording }),
    setPlaying: isPlaying => set({ isPlaying }),
    setSelection: selection => set({ selection }),
    clearSelection: () => set({ selection: { strokeIds: [], itemIds: [] } }),
}));
