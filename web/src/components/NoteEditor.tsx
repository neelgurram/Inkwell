import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { addItem, addPage, renameNote, uid } from '../db/repo'
import { history } from '../ink/history'
import { PageCanvas } from '../ink/PageCanvas'
import { exportNoteToPdf, importPdfIntoNote } from '../pdf/pdfio'
import { useUI } from '../state/store'
import { Toolbar } from './Toolbar'
import { AudioBar } from './AudioBar'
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
  const { activePageId, setActivePage, setPanel, panel, zoom } = useUI()
  const note = useLiveQuery(() => db.notes.get(noteId), [noteId])
  const pages = useLiveQuery(() => db.pages.where('noteId').equals(noteId).sortBy('index'), [noteId]) ?? []
  const pdfInput = useRef<HTMLInputElement>(null)
  const imgInput = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [visible, setVisible] = useState<Set<string>>(new Set())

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
   */
  const slots = useRef(new Map<string, HTMLElement>())
  const observer = useRef<IntersectionObserver | null>(null)

  const registerSlot = useCallback((id: string, el: HTMLElement | null) => {
    const previous = slots.current.get(id)
    if (previous && previous !== el) observer.current?.unobserve(previous)
    if (el) {
      slots.current.set(id, el)
      observer.current?.observe(el)
    } else {
      slots.current.delete(id)
    }
  }, [])

  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    const io = new IntersectionObserver(
      entries => {
        setVisible(prev => {
          const next = new Set(prev)
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.pageId
            if (!id) continue
            if (entry.isIntersecting) next.add(id)
            else next.delete(id)
          }
          return next
        })
      },
      { root, rootMargin: '60% 0px' },
    )
    observer.current = io
    // Slot refs fire before this effect on first mount, so pick them up here.
    slots.current.forEach(el => io.observe(el))
    return () => {
      io.disconnect()
      observer.current = null
    }
  }, [noteId])

  useEffect(() => {
    if (!activePageId && pages.length) setActivePage(pages[0].id)
  }, [activePageId, pages, setActivePage])

  const targetPageId = activePageId ?? pages[0]?.id

  const onPickPdf = async (file: File) => {
    setStatus('Importing PDF…')
    try {
      const count = await importPdfIntoNote(noteId, file, (d, t) => setStatus(`Importing PDF… ${d}/${t}`))
      if (note?.title.startsWith('Untitled')) {
        await renameNote(noteId, file.name.replace(/\.pdf$/i, ''))
      }
      setStatus(`Imported ${count} page(s).`)
    } catch (e) {
      setStatus(e instanceof Error ? `PDF import failed: ${e.message}` : 'PDF import failed')
    } finally {
      setTimeout(() => setStatus(null), 3000)
    }
  }

  const onPickImage = async (file: File) => {
    if (!targetPageId) return
    const page = pages.find(p => p.id === targetPageId)!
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
        <input
          className="title"
          value={note.title}
          onChange={e => void renameNote(noteId, e.target.value)}
          placeholder="Untitled Note"
        />
        <div className="head-actions">
          <button onClick={() => void addPage(noteId, pages.at(-1)?.background ?? 'blank')}>+ Page</button>
          <button onClick={() => pdfInput.current?.click()}>Import PDF</button>
          <button onClick={() => void exportNoteToPdf(note)}>Export PDF</button>
          <button className={panel === 'pages' ? 'on' : ''} onClick={() => setPanel('pages')}>Pages</button>
          <button className={panel === 'search' ? 'on' : ''} onClick={() => setPanel('search')}>Search</button>
          <button className={panel === 'ai' ? 'on' : ''} onClick={() => setPanel('ai')}>AI</button>
          <button className={panel === 'lecture' ? 'on' : ''} onClick={() => setPanel('lecture')}>Lecture</button>
          <button className={panel === 'flashcards' ? 'on' : ''} onClick={() => setPanel('flashcards')}>Cards</button>
        </div>
      </header>

      <Toolbar onInsertImage={() => imgInput.current?.click()} />

      {status && <div className="status">{status}</div>}

      <div className="scroller" ref={scrollRef}>
        <div className="pages" style={{ width: (pages[0]?.width ?? 1240) * zoom }}>
          {pages.map(page => {
            // Before the observer has reported anything, keep the first two
            // pages up so the note is never briefly blank on open.
            const mounted = visible.has(page.id) || (visible.size === 0 && page.index < 2)
            return (
              <div
                key={page.id}
                className="page-slot"
                data-page-id={page.id}
                ref={el => registerSlot(page.id, el)}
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

      <AudioBar noteId={noteId} />

      <input
        ref={pdfInput}
        type="file"
        accept="application/pdf"
        hidden
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) void onPickPdf(f)
          e.target.value = ''
        }}
      />
      <input
        ref={imgInput}
        type="file"
        accept="image/*"
        hidden
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) void onPickImage(f)
          e.target.value = ''
        }}
      />
    </div>
  )
}
