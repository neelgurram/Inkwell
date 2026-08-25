import { create } from 'zustand'
import { fingerDraws, loadSettings, saveSettings, type Settings } from './settings'
import type { AssistLevel } from '../ink/assist'
import { applyTheme, loadTheme, saveTheme, type ThemeMode } from './theme'
import type { ToolKind } from '../types'

/**
 * Whether a real stylus is in play *right now*.
 *
 * Deliberately not persisted. The old rule remembered "a pen was seen once" for
 * ever, so a device that had met an Apple Pencil months ago would refuse every
 * touch contact — and a stylus that reports itself as an ordinary touch, as
 * most non-Apple ones do, could then never write at all with no way out.
 * Session-scoped means the worst case is one lost stroke, not a dead app.
 */
let penActiveThisSession = false
export const penActive = () => penActiveThisSession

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
  panel: 'none' | 'search' | 'ai' | 'flashcards' | 'pages' | 'lecture' | 'explain'

  /** Playback head, in ms into the note's recording; null when idle. */
  playheadMs: number | null
  isRecording: boolean
  isPlaying: boolean
  /** The audio bar is playback UI, so it is shown on demand rather than
   *  occupying the bottom of every note whether or not there is any audio. */
  audioOpen: boolean
  setAudioOpen: (v: boolean) => void

  selection: { strokeIds: string[]; itemIds: string[] }

  settings: Settings
  /** Whether a finger touch currently puts ink on the page. */
  fingerDraws: boolean
  /** Resolved appearance actually in effect. */
  theme: 'light' | 'dark'
  themeMode: ThemeMode
  setTheme: (m: ThemeMode) => void
  /** null = the home screen; otherwise the note being edited. */
  view: 'home' | 'editor'
  goHome: () => void
  setTouchMode: (m: Settings['touchMode']) => void
  markPenSeen: () => void
  /** Set when a contact was refused, so the UI can explain itself. */
  inputRejectedAt: number | null
  notifyRejected: () => void
  clearRejected: () => void
  setAutoIndex: (v: boolean) => void
  setAssist: (v: AssistLevel) => void
  setShapeAssist: (v: boolean) => void
  setStylusPressure: (v: Settings['stylusPressure']) => void

  setTool: (t: ToolKind) => void
  setPenColor: (c: string) => void
  setPenSize: (n: number) => void
  setHighlightColor: (c: string) => void
  setEraserSize: (n: number) => void
  setActiveNote: (id: string | null) => void
  setActivePage: (id: string | null) => void
  setZoom: (z: number) => void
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
  panel: 'none',

  playheadMs: null,
  isRecording: false,
  isPlaying: false,
  audioOpen: false,

  selection: { strokeIds: [], itemIds: [] },

  settings: loadSettings(),
  fingerDraws: fingerDraws(loadSettings()),
  theme: applyTheme(loadTheme()),
  themeMode: loadTheme(),
  view: 'home',

  setTheme: mode => set({ theme: saveTheme(mode), themeMode: mode }),
  goHome: () => set({ view: 'home', activeNoteId: null, activePageId: null, playheadMs: null }),

  setTouchMode: touchMode =>
    set(() => {
      const settings = saveSettings({ touchMode })
      return { settings, fingerDraws: fingerDraws(settings) }
    }),

  inputRejectedAt: null,
  notifyRejected: () => set({ inputRejectedAt: Date.now() }),
  clearRejected: () => set({ inputRejectedAt: null }),

  // Called whenever a real stylus touches the screen: for this session, touch
  // then stops drawing, because a resting palm is far more likely than a
  // deliberate finger stroke while a pen is in hand.
  markPenSeen: () =>
    set(state => {
      penActiveThisSession = true
      if (state.settings.penSeen) return state
      const settings = saveSettings({ penSeen: true })
      return { settings, fingerDraws: fingerDraws(settings) }
    }),

  setAutoIndex: autoIndex => set(() => ({ settings: saveSettings({ autoIndex }) })),
  setAssist: assist => set(() => ({ settings: saveSettings({ assist }) })),
  setShapeAssist: shapeAssist => set(() => ({ settings: saveSettings({ shapeAssist }) })),
  setStylusPressure: stylusPressure =>
    set(() => ({ settings: saveSettings({ stylusPressure }) })),

  setTool: tool => set({ tool, selection: { strokeIds: [], itemIds: [] } }),
  setPenColor: penColor => set({ penColor }),
  setPenSize: penSize => set({ penSize }),
  setHighlightColor: highlightColor => set({ highlightColor }),
  setEraserSize: eraserSize => set({ eraserSize }),
  setActiveNote: activeNoteId =>
    set({
      activeNoteId,
      activePageId: null,
      playheadMs: null,
      audioOpen: false,
      view: activeNoteId ? 'editor' : 'home',
    }),
  setActivePage: activePageId => set({ activePageId }),
  setZoom: zoom => set({ zoom: Math.min(4, Math.max(0.25, zoom)) }),
  setPanel: panel => set(s => ({ panel: s.panel === panel ? 'none' : panel })),
  setPlayhead: playheadMs => set({ playheadMs }),
  setRecording: isRecording => set({ isRecording }),
  setPlaying: isPlaying => set({ isPlaying }),
  setAudioOpen: audioOpen => set({ audioOpen }),
  setSelection: selection => set({ selection }),
  clearSelection: () => set({ selection: { strokeIds: [], itemIds: [] } }),
}))
