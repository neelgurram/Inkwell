import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import {
  createNote, createNotebook, deleteClassKeepingNotes, deleteNote, duplicateNote,
  moveNote, renameNote, renameNotebook,
} from '../db/repo'
import { useNoteDrag } from '../hooks/useNoteDrag'
import { useUI } from '../state/store'
import { TEMPLATES, paintPaper } from '../templates'
import { composePage } from '../pdf/compose'
import { drawStroke } from '../ink/render'
import { InkwellMark, Wordmark } from '../brand/Logo'
import { Icon } from './Icon'
import { CloudStatus } from './CloudStatus'
import { dueCount } from '../study/scheduler'
import type { ThemeMode } from '../state/theme'
import type { Note, PageBackground, Stroke } from '../types'

const A4_RATIO = 1754 / 1240

/**
 * The way into the daily review queue, and the only reminder it exists.
 *
 * It stays hidden at zero rather than sitting there greyed out: a permanent
 * "0 due" badge trains you to stop looking at it, and then it fails on the day
 * it has something to say.
 */
function ReviewButton() {
  const due = useLiveQuery(() => dueCount(), []) ?? 0
  if (!due) return null
  return (
    <button
      className="review-cue"
      onClick={() => {
        window.location.hash = '#/review'
      }}
      title={`${due} flashcard${due === 1 ? '' : 's'} due for review`}
    >
      <Icon name="cards" size={16} />
      <span>Review</span>
      <span className="review-badge">{due}</span>
    </button>
  )
}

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

/**
 * Live preview of a real note's first page, ink and all.
 *
 * On hover it stops being a picture and rewrites itself: strokes are stored as
 * timestamped points, so the note can be redrawn in the order it was written.
 * That makes the preview a better preview -- you see what is on the page and
 * how it was built -- and it is the one animation here that no other app could
 * copy, because it runs on the app's own data rather than on decoration.
 *
 * Strokes are appended to the canvas frame by frame rather than the whole set
 * being redrawn each time, so the cost is linear in stroke count, not squared.
 */
function NoteThumb({ noteId }: { noteId: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const strokesRef = useRef<Stroke[] | null>(null)
  const rafRef = useRef(0)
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

  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])

  const replay = async () => {
    const canvas = canvasRef.current
    // A PDF page's ink sits on a scan this canvas cannot repaint, so replaying
    // it would float the annotations on blank white. Leave those as stills.
    if (!canvas || !page || page.background === 'pdf') return
    if (!window.matchMedia?.('(hover: hover)').matches) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

    if (!strokesRef.current) {
      const found = await db.strokes.where('pageId').equals(page.id).toArray()
      strokesRef.current = found.sort((a, b) => a.createdAt - b.createdAt)
    }
    const strokes = strokesRef.current
    if (!strokes.length) return

    const scale = canvas.width / page.width
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    paintPaper(ctx, page.background, page.width, page.height)
    canvas.classList.add('on')

    // Always about 900ms, whether the note holds twelve strokes or twelve
    // hundred: the pace is the note's, the duration is the interface's.
    const perFrame = Math.max(1, Math.ceil(strokes.length / 54))
    let i = 0
    const step = () => {
      for (let n = 0; n < perFrame && i < strokes.length; n++, i++) drawStroke(ctx, strokes[i])
      if (i < strokes.length) rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
  }

  const stopReplay = () => {
    cancelAnimationFrame(rafRef.current)
    canvasRef.current?.classList.remove('on')
  }

  // Until the page has been composed, hold its exact shape and shimmer, rather
  // than collapsing the grid or spinning a disc over it.
  if (!url) return <div className="thumb-canvas thumb-empty" />
  return (
    <span className="thumb-live" onPointerEnter={() => void replay()} onPointerLeave={stopReplay}>
      <img className="thumb-canvas" src={url} alt="" />
      <canvas
        ref={canvasRef}
        className="thumb-replay"
        width={300}
        height={Math.round(300 * A4_RATIO)}
        aria-hidden="true"
      />
    </span>
  )
}

const THEMES: { id: ThemeMode; icon: 'sun' | 'monitor' | 'moon'; label: string }[] = [
  { id: 'light', icon: 'sun', label: 'Light' },
  { id: 'system', icon: 'monitor', label: 'Match the system' },
  { id: 'dark', icon: 'moon', label: 'Dark' },
]

function ThemePicker() {
  const { themeMode, setTheme } = useUI()

  /* Every surface repaints at once, which is harsh as a hard cut. Where the
     browser supports it, hand the swap to a view transition and let it
     cross-fade the document; flushSync is required because the transition
     captures the DOM synchronously inside the callback. */
  const pick = (mode: ThemeMode) => {
    const start = document.startViewTransition?.bind(document)
    if (!start || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setTheme(mode)
      return
    }
    start(() => flushSync(() => setTheme(mode)))
  }
  return (
    <div className="theme-seg" role="group" aria-label="Appearance">
      {THEMES.map(t => (
        <button
          key={t.id}
          className={themeMode === t.id ? 'on' : ''}
          title={t.label}
          aria-label={t.label}
          aria-pressed={themeMode === t.id}
          onClick={() => pick(t.id)}
        >
          <Icon name={t.icon} size={16} />
        </button>
      ))}
    </div>
  )
}

/** A note tile. The only motion here is the thumbnail developing once its
 *  render lands -- driven from CSS by the image appearing, so there is no
 *  observer and no per-card stagger. */
function NoteCard({
  note, menuOpen, onMenu, onOpen, onDragStart, isDragging, classes, onMoveTo,
}: {
  note: Note
  menuOpen: boolean
  onMenu: (id: string | null) => void
  onOpen: (note: Note) => void
  onDragStart: (e: React.PointerEvent, id: string, label: string) => void
  isDragging: boolean
  classes: { id: string; name: string }[]
  onMoveTo: (noteId: string, classId: string) => void
}) {
  return (
    <div className={`note-card ${isDragging ? 'is-dragging' : ''}`}>
      <button
        className="note-open"
        onPointerDown={e => onDragStart(e, note.id, note.title)}
        onClick={() => onOpen(note)}
      >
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
          {classes.filter(c => c.id !== note.notebookId).length > 0 && (
            <>
              <div className="menu-label">Move to class</div>
              {classes
                .filter(c => c.id !== note.notebookId)
                .map(c => (
                  <button
                    key={c.id}
                    onClick={() => {
                      onMoveTo(note.id, c.id)
                      onMenu(null)
                    }}
                  >
                    {c.name}
                  </button>
                ))}
              <div className="menu-sep" />
            </>
          )}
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

  // The menu closes on an outside click, which leaves keyboard users with no
  // way out of it. Escape is that way out.
  useEffect(() => {
    if (!menuFor) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuFor(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuFor])

  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), []) ?? []
  const notebooks = useLiveQuery(() => db.notebooks.toArray(), []) ?? []
  const [classId, setClassId] = useState<string | null>(null)

  // A class that has just been deleted must not keep filtering the grid.
  useEffect(() => {
    if (classId && !notebooks.some(n => n.id === classId)) setClassId(null)
  }, [classId, notebooks])

  const countFor = useMemo(() => {
    const m = new Map<string, number>()
    for (const n of notes) m.set(n.notebookId, (m.get(n.notebookId) ?? 0) + 1)
    return m
  }, [notes])

  const { drag, startDrag } = useNoteDrag({
    onDrop: (noteId, targetClassId) => void moveNote(noteId, targetClassId),
  })

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    // Searching looks everywhere; a class filter only narrows the browse view.
    const scoped = q || !classId ? notes : notes.filter(n => n.notebookId === classId)
    if (!q) return scoped
    return scoped.filter(
      n =>
        n.title.toLowerCase().includes(q) ||
        (n.transcript ?? '').toLowerCase().includes(q) ||
        (n.tags ?? []).some(t => t.includes(q)),
    )
  }, [notes, query, classId])

  const start = async (background: PageBackground) => {
    const nb =
      notebooks.find(n => n.id === classId) ?? notebooks[0] ?? (await createNotebook('My Notes'))
    const note = await createNote(nb.id, 'Untitled')
    const first = (await db.pages.where('noteId').equals(note.id).sortBy('index'))[0]
    if (first) await db.pages.update(first.id, { background })
    setActiveNote(note.id)
  }

  const open = (note: Note) => setActiveNote(note.id)

  // The big tile writes on blank paper; the sheets beside it cover the rest, so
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
        <ReviewButton />
        <ThemePicker />
      </header>

      <main className="home-body">
        <section className="home-section">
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
          <section className="home-section">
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
            <h2>Classes</h2>
            <span className="section-note">
              {drag ? 'Drop it on a class' : 'Hold a note, then drag it onto a class'}
            </span>
          </div>

          <div className={`class-row ${drag ? 'is-dropping' : ''}`}>
            <button
              className={`class-card all ${classId === null ? 'on' : ''}`}
              onClick={() => setClassId(null)}
            >
              <span className="class-name">All notes</span>
              <span className="class-count">{notes.length}</span>
            </button>

            {notebooks.map(nb => (
              <button
                key={nb.id}
                data-drop-id={nb.id}
                className={`class-card ${classId === nb.id ? 'on' : ''} ${drag?.overId === nb.id ? 'over' : ''}`}
                style={{ '--class-hue': nb.color } as React.CSSProperties}
                onClick={() => setClassId(classId === nb.id ? null : nb.id)}
                onDoubleClick={async () => {
                  const name = window.prompt('Class name', nb.name)
                  if (name?.trim()) await renameNotebook(nb.id, name.trim())
                }}
              >
                <span className="class-dot" />
                <span className="class-name">{nb.name}</span>
                <span className="class-count">{countFor.get(nb.id) ?? 0}</span>
                <span
                  className="class-more"
                  role="button"
                  tabIndex={0}
                  title="Rename or delete"
                  onClick={async e => {
                    e.stopPropagation()
                    const action = window.prompt(
                      `“${nb.name}” — type rename or delete`, 'rename')?.trim().toLowerCase()
                    if (action === 'rename') {
                      const name = window.prompt('Class name', nb.name)
                      if (name?.trim()) await renameNotebook(nb.id, name.trim())
                    } else if (action === 'delete') {
                      const n = countFor.get(nb.id) ?? 0
                      if (confirm(`Delete “${nb.name}”? Its ${n} note(s) move to another class — nothing is lost.`)) {
                        await deleteClassKeepingNotes(nb.id)
                      }
                    }
                  }}
                >
                  <Icon name="more" size={15} />
                </span>
              </button>
            ))}

            <button
              className="class-card new"
              onClick={async () => {
                const name = window.prompt('New class name', '')
                if (name?.trim()) setClassId((await createNotebook(name.trim())).id)
              }}
            >
              <Icon name="plus" size={16} />
              <span className="class-name">New class</span>
            </button>
          </div>
        </section>

        <section className="home-section">
          <div className="section-head">
            <h2>
              {query
                ? 'Results'
                : classId
                  ? notebooks.find(n => n.id === classId)?.name ?? 'Notes'
                  : 'All notes'}
            </h2>
            {!!filtered.length && (
              <span className="section-note">
                {filtered.length} {filtered.length === 1 ? 'note' : 'notes'}
              </span>
            )}
          </div>

          {filtered.length ? (
            <div className="note-grid">
              {filtered.map(note => (
                <NoteCard
                  key={note.id}
                  note={note}
                  menuOpen={menuFor === note.id}
                  onMenu={setMenuFor}
                  onOpen={open}
                  onDragStart={startDrag}
                  isDragging={drag?.id === note.id}
                  classes={notebooks}
                  onMoveTo={(nId, cId) => void moveNote(nId, cId)}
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
              <svg className="flourish" width="180" height="26" viewBox="0 0 180 26" fill="none" aria-hidden="true">
                <path
                  d="M5 16c20 6 40 4 60-1s40-9 58-3 32 8 52 3"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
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

        <section className="home-section storage-section">
          <div className="section-head">
            <h2>Backup</h2>
          </div>
          <CloudStatus />
        </section>
      </main>

      {drag && (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <Icon name="pages" size={15} />
          <span>{drag.label || 'Untitled'}</span>
        </div>
      )}
    </div>
  )
}
