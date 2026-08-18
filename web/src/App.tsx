import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db/schema'
import { createNote, createNotebook, ensureSeed } from './db/repo'
import { useUI } from './state/store'
import { Sidebar } from './components/Sidebar'
import { NoteEditor } from './components/NoteEditor'
import { SearchPanel } from './components/SearchPanel'
import { AIPanel, FlashcardsPanel } from './components/AIPanel'
import { PagesPanel } from './components/PagesPanel'
import { LecturePanel } from './components/LecturePanel'
import { startJarvisBridge } from './jarvis/bridge'
import { startSync } from './sync/supabase'
import { startIndexer } from './ai/indexer'

export default function App() {
  const { activeNoteId, setActiveNote, sidebarOpen, toggleSidebar, panel } = useUI()
  const note = useLiveQuery(() => (activeNoteId ? db.notes.get(activeNoteId) : undefined), [activeNoteId])
  const noteCount = useLiveQuery(() => db.notes.count(), []) ?? 0

  useEffect(() => {
    void (async () => {
      await ensureSeed()
      if (!useUI.getState().activeNoteId) {
        const latest = await db.notes.orderBy('updatedAt').reverse().first()
        if (latest) setActiveNote(latest.id)
      }
    })()
    const stopJarvis = startJarvisBridge()
    const stopSync = startSync()
    const stopIndexer = startIndexer()
    return () => {
      stopJarvis()
      stopSync()
      stopIndexer()
    }
  }, [setActiveNote])

  return (
    <div className={`app ${sidebarOpen ? '' : 'collapsed'}`}>
      <Sidebar />

      <main>
        <button className="rail-toggle" onClick={toggleSidebar} title="Toggle library">
          {sidebarOpen ? '❮' : '❯'}
        </button>

        {activeNoteId && note ? (
          <NoteEditor noteId={activeNoteId} />
        ) : (
          <div className="empty-state">
            <h1>Inkwell</h1>
            <p>
              Handwritten notes with pressure-sensitive ink, PDF annotation, audio recording synced
              to every stroke, and AI that reads your handwriting back to you.
            </p>
            <button
              onClick={async () => {
                const nb =
                  (await db.notebooks.orderBy('createdAt').first()) ?? (await createNotebook('Quick Notes'))
                setActiveNote((await createNote(nb.id)).id)
              }}
            >
              {noteCount ? 'New note' : 'Create your first note'}
            </button>
          </div>
        )}
      </main>

      {activeNoteId && panel !== 'none' && (
        <div className="rightbar">
          {panel === 'search' && <SearchPanel />}
          {panel === 'ai' && <AIPanel noteId={activeNoteId} />}
          {panel === 'flashcards' && <FlashcardsPanel noteId={activeNoteId} />}
          {panel === 'lecture' && <LecturePanel noteId={activeNoteId} />}
          {panel === 'pages' && note && <PagesPanel noteId={activeNoteId} title={note.title} />}
        </div>
      )}
    </div>
  )
}
