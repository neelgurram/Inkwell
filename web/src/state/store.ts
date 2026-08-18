import { create } from 'zustand'
import type { ToolKind } from '../types'

export const INK_COLORS = [
  '#111418',
  '#2f6fed',
  '#e03131',
  '#2f9e44',
  '#f08c00',
  '#9c36b5',
  '#0c8599',
  '#ffffff',
]

export const HIGHLIGHT_COLORS = ['#ffe066', '#8ce99a', '#99e9f2', '#ffc9c9', '#d0bfff']

export const PEN_SIZES = [2, 3, 5, 8, 14]

interface UIState {
  tool: ToolKind
  penColor: string
  penSize: number
  highlightColor: string
  highlightSize: number
  eraserSize: number
  /** Eraser removes whole strokes rather than pixels — matches Notability. */
  eraseWholeStroke: boolean

  activeNoteId: string | null
  activePageId: string | null
  zoom: number
  sidebarOpen: boolean
  panel: 'none' | 'search' | 'ai' | 'flashcards' | 'pages' | 'lecture'

  /** Playback head, in ms into the note's recording; null when idle. */
  playheadMs: number | null
  isRecording: boolean
  isPlaying: boolean

  selection: { strokeIds: string[]; itemIds: string[] }

  setTool: (t: ToolKind) => void
  setPenColor: (c: string) => void
  setPenSize: (n: number) => void
  setHighlightColor: (c: string) => void
  setEraserSize: (n: number) => void
  setActiveNote: (id: string | null) => void
  setActivePage: (id: string | null) => void
  setZoom: (z: number) => void
  toggleSidebar: () => void
  setPanel: (p: UIState['panel']) => void
  setPlayhead: (ms: number | null) => void
  setRecording: (b: boolean) => void
  setPlaying: (b: boolean) => void
  setSelection: (s: UIState['selection']) => void
  clearSelection: () => void
}

export const useUI = create<UIState>(set => ({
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
}))
