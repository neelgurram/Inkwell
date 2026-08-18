import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import {
  createFolder, createNote, createNotebook, deleteFolder, deleteNote, deleteNotebook,
  duplicateNote, renameFolder, renameNote, renameNotebook, setNotebookFolder,
} from '../db/repo'
import { useUI } from '../state/store'
import { CloudStatus } from './CloudStatus'

function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`
  return new Date(ts).toLocaleDateString()
}

export function Sidebar() {
  const { activeNoteId, setActiveNote, sidebarOpen } = useUI()
  const [openBooks, setOpenBooks] = useState<Record<string, boolean>>({})
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({})

  const folders = useLiveQuery(() => db.folders.toArray(), []) ?? []
  const notebooks = useLiveQuery(() => db.notebooks.toArray(), []) ?? []
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), []) ?? []

  if (!sidebarOpen) return null

  const notesFor = (nbId: string) => notes.filter(n => n.notebookId === nbId)

  const renameFlow = async (current: string, apply: (v: string) => Promise<void>) => {
    const value = window.prompt('Name', current)
    if (value && value.trim() && value !== current) await apply(value.trim())
  }

  const NotebookRow = ({ nbId }: { nbId: string }) => {
    const nb = notebooks.find(n => n.id === nbId)!
    const list = notesFor(nbId)
    const open = openBooks[nbId] ?? true
    return (
      <div className="nb" key={nbId}>
        <div className="row nb-row">
          <button className="twisty" onClick={() => setOpenBooks(s => ({ ...s, [nbId]: !open }))}>
            {open ? '▾' : '▸'}
          </button>
          <span className="dot" style={{ background: nb.color }} />
          <span className="label" onDoubleClick={() => renameFlow(nb.name, v => renameNotebook(nbId, v))}>
            {nb.name}
          </span>
          <span className="count">{list.length}</span>
          <div className="row-actions">
            <button title="New note" onClick={async () => setActiveNote((await createNote(nbId)).id)}>+</button>
            <button title="Rename" onClick={() => renameFlow(nb.name, v => renameNotebook(nbId, v))}>✎</button>
            <button
              title="Delete notebook"
              onClick={() => {
                if (confirm(`Delete "${nb.name}" and its ${list.length} note(s)?`)) void deleteNotebook(nbId)
              }}
            >
              🗑
            </button>
          </div>
        </div>
        {open && (
          <div className="notes">
            {list.map(note => (
              <div
                key={note.id}
                className={`row note-row ${activeNoteId === note.id ? 'active' : ''}`}
                onClick={() => setActiveNote(note.id)}
              >
                <div className="note-main">
                  <div className="note-title" onDoubleClick={() => renameFlow(note.title, v => renameNote(note.id, v))}>
                    {note.title}
                  </div>
                  <div className="note-meta">
                    {timeAgo(note.updatedAt)}
                    {note.tags?.length ? ` · ${note.tags.slice(0, 2).join(', ')}` : ''}
                  </div>
                </div>
                <div className="row-actions">
                  <button title="Duplicate" onClick={e => { e.stopPropagation(); void duplicateNote(note.id) }}>⧉</button>
                  <button
                    title="Delete note"
                    onClick={e => {
                      e.stopPropagation()
                      if (confirm(`Delete "${note.title}"?`)) {
                        void deleteNote(note.id)
                        if (activeNoteId === note.id) setActiveNote(null)
                      }
                    }}
                  >
                    🗑
                  </button>
                </div>
              </div>
            ))}
            {!list.length && <div className="empty">No notes yet</div>}
          </div>
        )}
      </div>
    )
  }

  const loose = notebooks.filter(nb => !nb.folderId)

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <div className="brand">Inkwell</div>
        <div className="row-actions">
          <button title="New notebook" onClick={() => void createNotebook()}>＋ Notebook</button>
          <button title="New folder" onClick={() => void createFolder()}>📁</button>
        </div>
      </div>

      <div className="tree">
        {folders.map(folder => {
          const books = notebooks.filter(nb => nb.folderId === folder.id)
          const open = openFolders[folder.id] ?? true
          return (
            <div className="folder" key={folder.id}>
              <div className="row folder-row">
                <button className="twisty" onClick={() => setOpenFolders(s => ({ ...s, [folder.id]: !open }))}>
                  {open ? '▾' : '▸'}
                </button>
                <span className="label" onDoubleClick={() => renameFlow(folder.name, v => renameFolder(folder.id, v))}>
                  📁 {folder.name}
                </span>
                <div className="row-actions">
                  <button
                    title="New notebook here"
                    onClick={() => void createNotebook('New Notebook', folder.id)}
                  >
                    +
                  </button>
                  <button
                    title="Delete folder"
                    onClick={() => {
                      if (confirm(`Delete folder "${folder.name}" and everything in it?`)) {
                        void deleteFolder(folder.id)
                      }
                    }}
                  >
                    🗑
                  </button>
                </div>
              </div>
              {open && (
                <div className="folder-body">
                  {books.map(nb => <NotebookRow key={nb.id} nbId={nb.id} />)}
                  {!books.length && <div className="empty">Empty folder</div>}
                </div>
              )}
            </div>
          )
        })}

        {loose.map(nb => <NotebookRow key={nb.id} nbId={nb.id} />)}
      </div>

      <div className="sidebar-foot">
        <CloudStatus />
      </div>

      {folders.length > 0 && notebooks.length > 0 && (
        <div className="sidebar-foot">
          <select
            defaultValue=""
            onChange={async e => {
              const [nbId, folderId] = e.target.value.split('|')
              if (nbId) await setNotebookFolder(nbId, folderId || null)
              e.target.value = ''
            }}
          >
            <option value="">Move a notebook…</option>
            {notebooks.map(nb =>
              [{ id: '', name: '(no folder)' }, ...folders].map(f => (
                <option key={`${nb.id}|${f.id}`} value={`${nb.id}|${f.id}`}>
                  {nb.name} → {f.name}
                </option>
              )),
            )}
          </select>
        </div>
      )}
    </aside>
  )
}
