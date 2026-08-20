import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import {
  createNote, createNotebook, deleteNote, duplicateNote, renameNote,
} from '../db/repo'
import { useUI } from '../state/store'
import { TEMPLATES, paintPaper } from '../templates'
import { composePage } from '../pdf/compose'
import { useReveal } from '../hooks/useReveal'
import { InkwellMark, Wordmark } from '../brand/Logo'
import { Icon } from './Icon'
import { CloudStatus } from './CloudStatus'
import type { ThemeMode } from '../state/theme'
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

  // Until the page has been composed, hold its exact shape and shimmer, rather
  // than collapsing the grid or spinning a disc over it.
  if (!url) return <div className="thumb-canvas thumb-empty" />
  return <img className="thumb-canvas" src={url} alt="" />
}

const THEMES: { id: ThemeMode; icon: 'sun' | 'monitor' | 'moon'; label: string }[] = [
  { id: 'light', icon: 'sun', label: 'Light' },
  { id: 'system', icon: 'monitor', label: 'Match the system' },
  { id: 'dark', icon: 'moon', label: 'Dark' },
]

function ThemePicker() {
  const { themeMode, setTheme } = useUI()
  return (
    <div className="theme-seg" role="group" aria-label="Appearance">
      {THEMES.map(t => (
        <button
          key={t.id}
          className={themeMode === t.id ? 'on' : ''}
          title={t.label}
          aria-label={t.label}
          aria-pressed={themeMode === t.id}
          onClick={() => setTheme(t.id)}
        >
          <Icon name={t.icon} size={16} />
        </button>
      ))}
    </div>
  )
}

/** A note tile. Each one reveals itself as it scrolls into view; `index` walks
 *  the stagger so a grid cascades rather than snapping in as a block. */
function NoteCard({
  note, index, menuOpen, onMenu, onOpen,
}: {
  note: Note
  index: number
  menuOpen: boolean
  onMenu: (id: string | null) => void
  onOpen: (note: Note) => void
}) {
  const ref = useReveal<HTMLDivElement>()
  return (
    <div
      ref={ref}
      className="note-card"
      data-reveal
      style={{ '--i': Math.min(index, 12) } as React.CSSProperties}
    >
      <button className="note-open" onClick={() => onOpen(note)}>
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
          aria-label={`Actions for ${note.title}`}
          onClick={e => {
            e.stopPropagation()
            onMenu(menuOpen ? null : note.id)
          }}
        >
          <Icon name="more" size={16} />
        </button>
      </div>

      {menuOpen && (
        <div className="menu" onClick={e => e.stopPropagation()}>
          <button
            onClick={async () => {
              const name = window.prompt('Rename note', note.title)
              if (name?.trim()) await renameNote(note.id, name.trim())
              onMenu(null)
            }}
          >
            Rename
          </button>
          <button
            onClick={async () => {
              await duplicateNote(note.id)
              onMenu(null)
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
              onMenu(null)
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  )
}

export function Home() {
  const { setActiveNote } = useUI()
  const [query, setQuery] = useState('')
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const startRef = useReveal<HTMLElement>()
  const resumeRef = useReveal<HTMLElement>()
  const vaultRef = useReveal<HTMLElement>()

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

  // The big tile writes on blank paper; the tray beside it holds the rest, so
  // the common case is one click and the eight-way choice never blocks it.
  const [blank, ...papers] = TEMPLATES
  const latest = !query ? notes[0] : undefined

  return (
    <div className="home" onClick={() => setMenuFor(null)}>
      <header className="home-head">
        <Wordmark />
        <div className="home-search">
          <Icon name="search" size={17} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search your notes"
            aria-label="Search notes"
          />
        </div>
        <ThemePicker />
      </header>

      <main className="home-body">
        <section className="home-section" ref={startRef} data-reveal>
          <div className="section-head">
            <h2>Start writing</h2>
            <span className="section-note">Pick the paper, or just start</span>
          </div>
          <div className="start">
            <button className="start-primary" onClick={() => void start(blank.id)}>
              <InkwellMark size={30} />
              <span className="start-title">New note</span>
              <span className="start-sub">
                A blank sheet, your pen, and audio that lines up with what you wrote.
              </span>
            </button>
            <div className="papers">
              {papers.map(t => (
                <button key={t.id} className="paper" onClick={() => void start(t.id)} title={t.hint}>
                  <div className="thumb">
                    <TemplateThumb background={t.id} />
                  </div>
                  <span className="paper-name">{t.name}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {latest && (
          <section className="home-section" ref={resumeRef} data-reveal>
            <div className="section-head">
              <h2>Pick up where you left off</h2>
            </div>
            <button className="resume" onClick={() => open(latest)}>
              <div className="thumb">
                <NoteThumb noteId={latest.id} />
              </div>
              <span className="resume-info">
                <span className="resume-title">{latest.title}</span>
                <span className="resume-sub">Edited {timeAgo(latest.updatedAt)}</span>
              </span>
              <span className="resume-go">
                Open
                <i><Icon name="arrowRight" size={16} /></i>
              </span>
            </button>
          </section>
        )}

        <section className="home-section">
          <div className="section-head">
            <h2>{query ? 'Results' : 'All notes'}</h2>
            {!!filtered.length && (
              <span className="section-note">
                {filtered.length} {filtered.length === 1 ? 'note' : 'notes'}
              </span>
            )}
          </div>

          {filtered.length ? (
            <div className="note-grid">
              {filtered.map((note, i) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  index={i}
                  menuOpen={menuFor === note.id}
                  onMenu={setMenuFor}
                  onOpen={open}
                />
              ))}
            </div>
          ) : query ? (
            <div className="blank-slate">
              <InkwellMark size={34} />
              <h3>Nothing matches “{query}”</h3>
              <p>
                Search covers titles, tags and anything transcribed. Handwriting has to be read
                once before it can be found.
              </p>
            </div>
          ) : (
            <div className="blank-slate">
              <InkwellMark size={34} />
              <h3>Your desk is clear</h3>
              <p>
                Notes live on this device first and sync afterwards, so you can write on a plane
                and still have it all later.
              </p>
              <button className="solid-btn" onClick={() => void start('blank')}>
                Write your first note
              </button>
            </div>
          )}
        </section>

        <section className="home-section storage-section" ref={vaultRef} data-reveal>
          <div className="section-head">
            <h2>Backup</h2>
          </div>
          <div className="vault-card">
            <CloudStatus />
          </div>
        </section>
      </main>
    </div>
  )
}
