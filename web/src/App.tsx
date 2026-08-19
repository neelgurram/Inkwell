import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db/schema'
import { ensureSeed } from './db/repo'
import { useUI } from './state/store'
import { applyTheme, watchSystemTheme } from './state/theme'
import { Home } from './components/Home'
import { NoteEditor } from './components/NoteEditor'
import { SearchPanel } from './components/SearchPanel'
import { AIPanel, FlashcardsPanel } from './components/AIPanel'
import { PagesPanel } from './components/PagesPanel'
import { LecturePanel } from './components/LecturePanel'
import { startJarvisBridge } from './jarvis/bridge'
import { startSync } from './sync/supabase'
import { startIndexer } from './ai/indexer'
import { startAutoBackup } from './db/backup'

export default function App() {
  const { activeNoteId, panel, view, themeMode } = useUI()
  const note = useLiveQuery(
    () => (activeNoteId ? db.notes.get(activeNoteId) : undefined),
    [activeNoteId],
  )

  useEffect(() => {
    void ensureSeed()
    const stopJarvis = startJarvisBridge()
    const stopSync = startSync()
    const stopIndexer = startIndexer()
    const stopBackup = startAutoBackup()
    return () => {
      stopJarvis()
      stopSync()
      stopIndexer()
      stopBackup()
    }
  }, [])

  // Only relevant while the user has chosen "system"; harmless otherwise.
  useEffect(() => watchSystemTheme(() => applyTheme(themeMode)), [themeMode])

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
          {panel === 'pages' && <PagesPanel noteId={activeNoteId} title={note.title} />}
        </div>
      )}
    </div>
  )
}
