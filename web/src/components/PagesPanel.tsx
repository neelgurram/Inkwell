import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { addPage, deletePage, movePage, setPageBackground } from '../db/repo'
import { exportPageToPng } from '../pdf/pdfio'
import { useUI } from '../state/store'
import type { PageBackground } from '../types'

const BACKGROUNDS: PageBackground[] = ['blank', 'lined', 'grid', 'dots']

export function PagesPanel({ noteId, title }: { noteId: string; title: string }) {
  const { setPanel, activePageId, setActivePage } = useUI()
  const pages = useLiveQuery(() => db.pages.where('noteId').equals(noteId).sortBy('index'), [noteId]) ?? []

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Pages</h3>
        <button onClick={() => setPanel('pages')}>✕</button>
      </div>

      <div className="page-add">
        {BACKGROUNDS.map(bg => (
          <button key={bg} onClick={() => void addPage(noteId, bg)}>
            + {bg}
          </button>
        ))}
      </div>

      <div className="page-list">
        {pages.map(page => (
          <div key={page.id} className={`page-row ${activePageId === page.id ? 'on' : ''}`}>
            <button
              className="page-jump"
              onClick={() => {
                setActivePage(page.id)
                document
                  .querySelector(`[data-page-id="${page.id}"]`)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
            >
              <span className="idx">{page.index + 1}</span>
              <span className="bg">{page.background}</span>
            </button>
            <div className="row-actions">
              <button title="Move up" onClick={() => void movePage(page.id, -1)}>↑</button>
              <button title="Move down" onClick={() => void movePage(page.id, 1)}>↓</button>
              {page.background !== 'pdf' && (
                <select
                  value={page.background}
                  onChange={e => void setPageBackground(page.id, e.target.value as PageBackground)}
                  title="Paper"
                >
                  {BACKGROUNDS.map(bg => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              )}
              <button title="Export page as PNG" onClick={() => void exportPageToPng(page.id, title, page.index)}>
                ⤓
              </button>
              <button
                title="Delete page"
                disabled={pages.length <= 1}
                onClick={() => {
                  if (confirm(`Delete page ${page.index + 1}?`)) void deletePage(page.id)
                }}
              >
                🗑
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
