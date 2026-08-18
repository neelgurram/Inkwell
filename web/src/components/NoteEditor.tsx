import { useEffect, useRef, useState } from 'react'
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

  useEffect(() => {
    history.clear()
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
          <button className={panel === 'flashcards' ? 'on' : ''} onClick={() => setPanel('flashcards')}>Cards</button>
        </div>
      </header>

      <Toolbar onInsertImage={() => imgInput.current?.click()} />

      {status && <div className="status">{status}</div>}

      <div className="scroller" ref={scrollRef}>
        <div className="pages" style={{ width: (pages[0]?.width ?? 1240) * zoom }}>
          {pages.map(page => (
            <PageCanvas
              key={page.id}
              page={page}
              active={activePageId === page.id}
              onFocus={() => setActivePage(page.id)}
            />
          ))}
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
