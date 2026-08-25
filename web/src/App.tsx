import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db/schema'
import { ensureSeed } from './db/repo'
import { useUI } from './state/store'
import { applyTheme, watchSystemTheme } from './state/theme'
import { isMicLab, isPointerLab, isReview, onRouteChange, routeNoteId, syncUrl } from './state/router'
import { Home } from './components/Home'
import { PointerLab } from './components/PointerLab'
import { MicLab } from './components/MicLab'
import { Review } from './components/Review'
import { NoteEditor } from './components/NoteEditor'
import { SearchPanel } from './components/SearchPanel'
import { AIPanel, FlashcardsPanel } from './components/AIPanel'
import { PagesPanel } from './components/PagesPanel'
import { LecturePanel } from './components/LecturePanel'
import { ExplainerPanel } from './components/ExplainerPanel'
import { startJarvisBridge } from './jarvis/bridge'
import { startSync } from './sync/supabase'
import { startIndexer } from './ai/indexer'
import { startUpdater } from './updater'
import { startAutoBackup } from './db/backup'

export default function App() {
  const { activeNoteId, panel, view, themeMode } = useUI()
  const note = useLiveQuery(
    () => (activeNoteId ? db.notes.get(activeNoteId) : undefined),
    [activeNoteId],
  )

  /**
   * URL <-> state. Two one-way effects rather than one bidirectional one:
   * each only acts when the two disagree, so they cannot ping-pong.
   */

  // The diagnostic routes are read straight from the hash, so React has to be
  // told the hash moved — otherwise navigating to one from inside the app
  // changes the URL and re-renders nothing, and only a fresh page load works.
  const [, setHash] = useState(window.location.hash)
  useEffect(() => onRouteChange(() => setHash(window.location.hash)), [])

  // URL -> state, including the initial load and every back/forward.
  useEffect(() => {
    const apply = async () => {
      if (isPointerLab() || isMicLab() || isReview()) return
      const id = routeNoteId()
      // A stale or deleted id must not strand the app on a blank editor. Clear
      // the URL too, or reloading keeps retrying a note that no longer exists.
      if (id && (await db.notes.get(id))) {
        useUI.getState().setActiveNote(id)
      } else {
        if (id) syncUrl(null, 'replace')
        useUI.getState().goHome()
      }
    }
    void apply()
    return onRouteChange(() => void apply())
  }, [])

  // state -> URL. Replace on the very first paint so opening the app does not
  // bury a phantom entry that back would land on.
  const firstSync = useRef(true)
  useEffect(() => {
    if (isPointerLab() || isMicLab() || isReview()) return
    const target = view === 'editor' ? activeNoteId : null
    syncUrl(target, firstSync.current ? 'replace' : 'push')
    firstSync.current = false
  }, [view, activeNoteId])

  useEffect(() => {
    void ensureSeed()
    const stopJarvis = startJarvisBridge()
    const stopSync = startSync()
    const stopIndexer = startIndexer()
    const stopBackup = startAutoBackup()
    const stopUpdater = startUpdater()
    return () => {
      stopUpdater()
      stopJarvis()
      stopSync()
      stopIndexer()
      stopBackup()
    }
  }, [])

  // Only relevant while the user has chosen "system"; harmless otherwise.
  useEffect(() => watchSystemTheme(() => applyTheme(themeMode)), [themeMode])

  // Diagnostic route, reachable without being able to draw — which is the
  // situation it exists to investigate.
  if (isReview()) return <Review />
  if (isPointerLab()) return <PointerLab />
  if (isMicLab()) return <MicLab />

  if (view === 'home' || !activeNoteId || !note) return <Home />

  return (
    <div className="app">
      <main>
        <NoteEditor noteId={activeNoteId} />
      </main>

      {panel !== 'none' && (
        <div className="rightbar">
          {panel === 'search' && <SearchPanel />}
          {panel === 'ai' && <AIPanel noteId={activeNoteId} />}
          {panel === 'flashcards' && <FlashcardsPanel noteId={activeNoteId} />}
          {panel === 'lecture' && <LecturePanel noteId={activeNoteId} />}
          {panel === 'explain' && <ExplainerPanel noteId={activeNoteId} />}
          {panel === 'pages' && <PagesPanel noteId={activeNoteId} title={note.title} />}
        </div>
      )}
    </div>
  )
}
