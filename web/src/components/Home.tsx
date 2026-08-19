import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import {
  createNote, createNotebook, deleteNote, duplicateNote, renameNote,
} from '../db/repo'
import { useUI } from '../state/store'
import { TEMPLATES, paintPaper } from '../templates'
import { composePage } from '../pdf/compose'
import { Icon } from './Icon'
import { CloudStatus } from './CloudStatus'
import type { Note, PageBackground } from '../types'

const A4_RATIO = 1754 / 1240

function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`
  if (s < 604800) return `${Math.floor(s / 86400)} d ago`
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** Small canvas preview of a paper style, drawn with the same renderer the
 *  editor uses so the template you pick is the paper you get. */
function TemplateThumb({ background }: { background: PageBackground }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const w = 1240
    const h = 1754
    const scale = (c.width = 240) / w
    c.height = Math.round(240 * A4_RATIO)
    const ctx = c.getContext('2d')!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    paintPaper(ctx, background, w, h)
  }, [background])
  return <canvas ref={ref} className="thumb-canvas" />
}

/** Live preview of a real note's first page, ink and all. */
function NoteThumb({ noteId }: { noteId: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const page = useLiveQuery(
    () => db.pages.where('noteId').equals(noteId).sortBy('index').then(p => p[0]),
    [noteId],
  )
  const strokeCount = useLiveQuery(
    () => db.strokes.where('noteId').equals(noteId).count(),
    [noteId],
  )

  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null
    if (!page) return
    void composePage(page, 0.22).then(canvas => {
      if (cancelled) return
      canvas.toBlob(blob => {
        if (cancelled || !blob) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      }, 'image/jpeg', 0.7)
    })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [page?.id, page?.background, strokeCount])

  if (!url) return <div className="thumb-canvas thumb-empty" />
  return <img className="thumb-canvas" src={url} alt="" />
}

export function Home() {
  const { setActiveNote, theme, setTheme } = useUI()
  const [query, setQuery] = useState('')
  const [menuFor, setMenuFor] = useState<string | null>(null)

  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), []) ?? []
  const notebooks = useLiveQuery(() => db.notebooks.toArray(), []) ?? []

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return notes
    return notes.filter(
      n =>
        n.title.toLowerCase().includes(q) ||
        (n.transcript ?? '').toLowerCase().includes(q) ||
        (n.tags ?? []).some(t => t.includes(q)),
    )
  }, [notes, query])

  const start = async (background: PageBackground) => {
    const nb = notebooks[0] ?? (await createNotebook('My Notes'))
    const note = await createNote(nb.id, 'Untitled')
    const first = (await db.pages.where('noteId').equals(note.id).sortBy('index'))[0]
    if (first) await db.pages.update(first.id, { background })
    setActiveNote(note.id)
  }

  const open = (note: Note) => setActiveNote(note.id)

  return (
    <div className="home" onClick={() => setMenuFor(null)}>
      <header className="home-head">
        <div className="wordmark">Inkwell</div>
        <div className="home-search">
          <Icon name="search" size={17} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search your notes"
            aria-label="Search notes"
          />
        </div>
        <button
          className="ghost-btn"
          title={theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
        </button>
      </header>

      <section className="home-section">
        <h2>New note</h2>
        <div className="template-row">
          {TEMPLATES.map(t => (
            <button key={t.id} className="template" onClick={() => void start(t.id)} title={t.hint}>
              <div className="thumb">
                <TemplateThumb background={t.id} />
              </div>
              <div className="template-name">{t.name}</div>
            </button>
          ))}
        </div>
      </section>

      <section className="home-section">
        <h2>
          {query ? `Results (${filtered.length})` : 'Recent'}
        </h2>

        {!filtered.length && (
          <p className="muted">
            {query ? 'Nothing matches that.' : 'No notes yet — pick a paper above to start.'}
          </p>
        )}

        <div className="note-grid">
          {filtered.map(note => (
            <div key={note.id} className="note-card">
              <button className="note-open" onClick={() => open(note)}>
                <div className="thumb">
                  <NoteThumb noteId={note.id} />
                </div>
              </button>
              <div className="note-foot">
                <div className="note-info">
                  <div className="note-name" title={note.title}>{note.title}</div>
                  <div className="note-sub">{timeAgo(note.updatedAt)}</div>
                </div>
                <button
                  className="ghost-btn tiny"
                  title="More"
                  onClick={e => {
                    e.stopPropagation()
                    setMenuFor(menuFor === note.id ? null : note.id)
                  }}
                >
                  <Icon name="more" size={16} />
                </button>
              </div>

              {menuFor === note.id && (
                <div className="menu" onClick={e => e.stopPropagation()}>
                  <button
                    onClick={async () => {
                      const name = window.prompt('Rename note', note.title)
                      if (name?.trim()) await renameNote(note.id, name.trim())
                      setMenuFor(null)
                    }}
                  >
                    Rename
                  </button>
                  <button
                    onClick={async () => {
                      await duplicateNote(note.id)
                      setMenuFor(null)
                    }}
                  >
                    Duplicate
                  </button>
                  <button
                    className="danger"
                    onClick={async () => {
                      if (confirm(`Delete “${note.title}”? This cannot be undone.`)) {
                        await deleteNote(note.id)
                      }
                      setMenuFor(null)
                    }}
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="home-section storage-section">
        <h2>Your notes are backed up</h2>
        <CloudStatus />
      </section>
    </div>
  )
}
