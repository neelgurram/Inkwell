import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { addItem, addPage, renameNote, uid } from '../db/repo'
import { history } from '../ink/history'
import { PageCanvas } from '../ink/PageCanvas'
import { usePinchZoom } from '../ink/usePinchZoom'
import { visiblePageIds } from '../ink/virtualize'
import { exportNoteToPdf } from '../pdf/pdfio'
import {
  IMPORT_ACCEPT, classifyImport, describeImportFailure, importFileIntoNote, unsupportedReason,
} from '../import'
import { useUI } from '../state/store'
import { Toolbar } from './Toolbar'
import { AudioBar } from './AudioBar'
import { formatElapsed, useRecording } from '../audio/useRecording'
import { Icon } from './Icon'
import { Tip } from './Kbd'
import { SedgeMark } from '../brand/Logo'
import type { PageItem } from '../types'

function readImageSize(blob: Blob): Promise<{ w: number; h: number }> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ w: img.naturalWidth, h: img.naturalHeight })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve({ w: 400, h: 300 })
    }
    img.src = url
  })
}

export function NoteEditor({ noteId }: { noteId: string }) {
  const {
    activePageId, setActivePage, setPanel, panel, zoom, setZoom,
    fingerDraws, setTouchMode, isRecording, goHome,
  } = useUI()
  const note = useLiveQuery(() => db.notes.get(noteId), [noteId])
  const pages = useLiveQuery(() => db.pages.where('noteId').equals(noteId).sortBy('index'), [noteId]) ?? []
  const docInput = useRef<HTMLInputElement>(null)
  const imgInput = useRef<HTMLInputElement>(null)
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)
  const [dropping, setDropping] = useState(false)
  const [visible, setVisible] = useState<Set<string>>(new Set())
  const rec = useRecording(noteId)
  const { audioOpen, setAudioOpen } = useUI()
  // Only offer the playback bar when the note actually has audio to play.
  const recordingCount = useLiveQuery(
    () => db.recordings.where('noteId').equals(noteId).count(),
    [noteId],
  ) ?? 0

  usePinchZoom(scrollEl)

  useEffect(() => {
    history.clear()
    setVisible(new Set())
  }, [noteId])

  /**
   * Page virtualization. Every mounted page holds a full-resolution canvas —
   * roughly 35 MB at renderScale 2 — so mounting a whole imported lecture PDF
   * allocated gigabytes and Safari killed the tab. Only pages within about half
   * a screen of the viewport get a canvas; the rest are same-sized skeletons,
   * which keeps scroll height and scroll position exactly right.
   *
   * This is computed arithmetically from scrollTop rather than with an
   * IntersectionObserver. Page geometry is known exactly, and IO only runs
   * during a rendering opportunity — so in a backgrounded or non-compositing
   * tab it never fires and pages would stay blank. Plain maths always answers.
   */
  const recomputeVisible = useCallback(() => {
    if (!scrollEl || !pages.length) return
    const ids = visiblePageIds(pages, zoom, scrollEl.scrollTop, scrollEl.clientHeight, undefined, activePageId)
    setVisible(prev => {
      if (prev.size === ids.length && ids.every(id => prev.has(id))) return prev
      return new Set(ids)
    })
  }, [scrollEl, pages, zoom, activePageId])

  useEffect(() => {
    recomputeVisible()
    if (!scrollEl) return
    scrollEl.addEventListener('scroll', recomputeVisible, { passive: true })
    window.addEventListener('resize', recomputeVisible)
    // A tab that was backgrounded fires no scroll events while hidden, so
    // recompute once it comes back rather than trusting the stale set.
    document.addEventListener('visibilitychange', recomputeVisible)
    return () => {
      scrollEl.removeEventListener('scroll', recomputeVisible)
      window.removeEventListener('resize', recomputeVisible)
      document.removeEventListener('visibilitychange', recomputeVisible)
    }
  }, [scrollEl, recomputeVisible])

  // activePageId can still point at a page of the note we just navigated away
  // from — useLiveQuery swaps in the new note's pages a tick later — so re-point
  // it whenever it is not actually a page of this note.
  useEffect(() => {
    if (!pages.length) return
    if (!activePageId || !pages.some(p => p.id === activePageId)) setActivePage(pages[0].id)
  }, [activePageId, pages, setActivePage])

  /** Always resolved against THIS note's pages, never a bare activePageId. */
  const targetPage = pages.find(p => p.id === activePageId) ?? pages[0]

  const onPickDocument = async (file: File) => {
    const kind = classifyImport(file)
    if (kind === 'image') return onPickImage(file)
    if (kind === 'unsupported') {
      setStatus({ text: unsupportedReason(file), error: true })
      return
    }
    // iOS hands back a zero-byte File when a document has not been pulled down
    // from iCloud yet. Both importers would report that as a damaged file,
    // which sends you looking for a problem with a document that is fine.
    if (file.size === 0) {
      setStatus({
        text: `"${file.name}" is empty. If it lives in iCloud, open it once in Files so it downloads, then import again.`,
        error: true,
      })
      return
    }
    const label = kind === 'docx' ? 'Word document' : 'PDF'
    setStatus({ text: `Importing ${label}…` })
    try {
      const count = await importFileIntoNote(noteId, file, (d, t) =>
        setStatus({ text: `Importing ${label}… ${d}/${t}` }),
      )
      if (note?.title.startsWith('Untitled')) {
        await renameNote(noteId, file.name.replace(/\.(pdf|docx)$/i, ''))
      }
      setStatus({ text: `Imported ${count} page(s).` })
      setTimeout(() => setStatus(null), 3000)
    } catch (e) {
      // Errors stay until dismissed. The old three-second pill meant the one
      // message explaining why an import failed was gone before it was read.
      setStatus({ text: describeImportFailure(e), error: true })
    }
  }

  const onExport = async () => {
    // Composing every page takes a moment on a long note, and until now the
    // button gave no sign it had been pressed at all.
    setStatus({ text: 'Building PDF…' })
    try {
      if (!note) return
      const how = await exportNoteToPdf(note)
      if (how === 'cancelled') setStatus(null)
      else setStatus({ text: how === 'shared' ? 'PDF ready to share.' : 'PDF saved to your downloads.' })
      if (how !== 'cancelled') setTimeout(() => setStatus(null), 3000)
    } catch (e) {
      setStatus({ text: describeImportFailure(e), error: true })
    }
  }

  const onPickImage = async (file: File) => {
    const page = targetPage
    if (!page) {
      setStatus({ text: 'No page to place the image on.', error: true })
      return
    }
    const { w, h } = await readImageSize(file)
    const maxW = page.width * 0.6
    const scale = Math.min(1, maxW / w)
    const item: PageItem = {
      id: uid(),
      pageId: page.id,
      noteId,
      kind: 'image',
      x: page.width * 0.12,
      y: page.height * 0.12,
      w: w * scale,
      h: h * scale,
      blob: file,
      createdAt: Date.now(),
      audioStart: null,
    }
    await addItem(item)
    history.push({ kind: 'items.add', items: [item] })
  }

  if (!note) return <div className="empty-state">Select or create a note.</div>

  return (
    <div className="editor">
      <header className="editor-head">
        <div className="head-lead">
          <button className="ghost-btn mark-btn has-tip" aria-label="All notes" onClick={goHome}>
            <SedgeMark size={22} />
            <Tip label="All notes" align="start" />
          </button>
          <input
            className="title"
            value={note.title}
            onChange={e => void renameNote(noteId, e.target.value)}
            placeholder="Untitled"
            aria-label="Note title"
          />
        </div>
        <div className="head-actions">
          {/* Zoom and touch mode are about looking at the page, not marking it,
              so they sit with the view controls rather than in the tool slab. */}
          <div className="head-group zoom" role="group" aria-label="View">
            <button
              className={`ghost-btn has-tip ${fingerDraws ? '' : 'on'}`}
              aria-label={fingerDraws ? 'Finger draws' : 'Stylus only'}
              onClick={() => setTouchMode(fingerDraws ? 'stylus' : 'finger')}
            >
              <Icon name={fingerDraws ? 'hand' : 'pen'} size={18} />
              <Tip label={fingerDraws ? 'Finger draws. Tap for stylus only' : 'Stylus only. Tap to let a finger draw'} />
            </button>
            <button className="ghost-btn has-tip zoom-step" onClick={() => setZoom(zoom - 0.15)} aria-label="Zoom out">
              <Icon name="minus" size={18} />
              <Tip label="Zoom out" />
            </button>
            <button className="zoom-value has-tip" onClick={() => setZoom(1)} aria-label="Reset zoom to 100%">
              {Math.round(zoom * 100)}%
              <Tip label="Reset to 100%" />
            </button>
            <button className="ghost-btn has-tip zoom-step" onClick={() => setZoom(zoom + 0.15)} aria-label="Zoom in">
              <Icon name="plus" size={18} />
              <Tip label="Zoom in" />
            </button>
          </div>

          <div className="head-group" role="group" aria-label="Document">
            <button
              className="ghost-btn has-tip"
              aria-label="Add page"
              onClick={() => void addPage(noteId, pages.at(-1)?.background ?? 'blank')}
            >
              <Icon name="plus" size={18} />
              <Tip label="Add page" />
            </button>
            <button className="ghost-btn has-tip" aria-label="Import a PDF or Word document" onClick={() => docInput.current?.click()}>
              <Icon name="upload" size={18} />
              <Tip label="Import PDF or Word" />
            </button>
            <button className="ghost-btn has-tip" aria-label="Export PDF" onClick={() => void onExport()}>
              <Icon name="download" size={18} />
              <Tip label="Export PDF" />
            </button>
            <button className={`ghost-btn has-tip ${panel === 'pages' ? 'on' : ''}`} aria-label="Pages" onClick={() => setPanel('pages')}>
              <Icon name="pages" size={18} />
              <Tip label="Pages" />
            </button>
          </div>

          {/* Everything that opens a study panel, as one tray, so the eye reads
              it as a single kind of thing rather than five unrelated icons. */}
          <div className="head-group study" role="group" aria-label="Study">
            <button className={`ghost-btn has-tip ${panel === 'search' ? 'on' : ''}`} aria-label="Search" onClick={() => setPanel('search')}>
              <Icon name="search" size={18} />
              <Tip label="Search notes" />
            </button>
            <button
              className={`ghost-btn has-tip ${panel === 'lecture' ? 'on' : ''}`}
              aria-label="Lecture transcript"
              onClick={() => setPanel('lecture')}
            >
              <Icon name="book" size={18} />
              <Tip label="Lecture transcript" />
            </button>
            <button
              className={`ghost-btn has-tip ${panel === 'flashcards' ? 'on' : ''}`}
              aria-label="Flashcards"
              onClick={() => setPanel('flashcards')}
            >
              <Icon name="cards" size={18} />
              <Tip label="Flashcards" />
            </button>
            <button
              className={`ghost-btn has-tip ${panel === 'explain' ? 'on' : ''}`}
              aria-label="Explainer: a tutor that reads this note and asks you questions instead of answering"
              onClick={() => setPanel('explain')}
            >
              <Icon name="teach" size={18} />
              <Tip label="Explainer tutor" />
            </button>
            <button className={`ghost-btn has-tip ${panel === 'ai' ? 'on' : ''}`} aria-label="AI" onClick={() => setPanel('ai')}>
              <Icon name="sparkle" size={18} />
              <span className="study-label">AI</span>
              <Tip label="Summaries, flashcards and Q&A" align="end" />
            </button>
          </div>

          {recordingCount > 0 && (
            <button
              className={`ghost-btn has-tip ${audioOpen ? 'on' : ''}`}
              aria-label={audioOpen ? 'Hide audio bar' : 'Play recording'}
              onClick={() => setAudioOpen(!audioOpen)}
            >
              <Icon name="play" size={18} />
              <Tip label={audioOpen ? 'Hide player' : 'Play recording'} align="end" />
            </button>
          )}
          {/* The editor's one tactile button. While the mic is live it stops
              being a call to action and becomes the live-state chip instead:
              a pulsing dot and the running time, which is the whole point. */}
          <button
            className={rec.isRecording ? 'rec-btn recording' : 'rec-btn primary-btn'}
            title={rec.isRecording ? 'Stop recording' : 'Record audio with your notes'}
            aria-label={rec.isRecording ? 'Stop recording' : 'Record'}
            onClick={() => void rec.toggle()}
          >
            {rec.isRecording ? <span className="rec-dot" aria-hidden="true" /> : <Icon name="mic" size={17} />}
            <span className="rec-label">
              {rec.isRecording ? formatElapsed(rec.elapsed) : 'Record'}
            </span>
            {rec.isRecording && <Icon name="stop" size={14} />}
          </button>
        </div>
      </header>

      {/* The island and the status pill float over the pages, so they live in
          the same positioned box as the scroller rather than above it. */}
      {/* Dropping a file onto the page is a second way in, and on an iPad it is
          often the easier one: the Files app can be dragged straight onto the
          note in Split View or Slide Over, with no picker involved at all. */}
      <div
        className={`canvas-area ${dropping ? 'is-dropping' : ''}`}
        onDragOver={e => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDropping(true)
        }}
        onDragLeave={e => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
          setDropping(false)
        }}
        onDrop={e => {
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          setDropping(false)
          void onPickDocument(e.dataTransfer.files[0])
        }}
      >
        <Toolbar onInsertImage={() => imgInput.current?.click()} />

        {dropping && <div className="drop-hint">Drop a PDF, a Word document or an image</div>}

        {status && (
          <div className={`status ${status.error ? 'is-error' : ''}`} role="status">
            {!status.error && status.text.includes('…') && <span className="spin" aria-hidden="true" />}
            <span>{status.text}</span>
            {status.error && (
              <button className="status-close" aria-label="Dismiss" onClick={() => setStatus(null)}>
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
        )}

        <div className="scroller" ref={setScrollEl}>
          <div className="pages" style={{ width: (pages[0]?.width ?? 1240) * zoom }}>
            {pages.map(page => {
              const mounted = visible.has(page.id)
              return (
                <div
                  key={page.id}
                  className={`page-slot ${isRecording ? 'is-recording' : ''}`}
                  data-page-id={page.id}
                  style={{ width: page.width * zoom, height: page.height * zoom }}
                >
                  {mounted ? (
                    <PageCanvas
                      page={page}
                      active={activePageId === page.id}
                      onFocus={() => setActivePage(page.id)}
                    />
                  ) : (
                    <div className="page-skeleton">{page.index + 1}</div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <AudioBar noteId={noteId} />

      <input
        ref={docInput}
        type="file"
        accept={IMPORT_ACCEPT}
        className="offscreen-input"
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) void onPickDocument(f)
          e.target.value = ''
        }}
      />
      <input
        ref={imgInput}
        type="file"
        accept="image/*"
        className="offscreen-input"
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) void onPickImage(f)
          e.target.value = ''
        }}
      />
    </div>
  )
}
