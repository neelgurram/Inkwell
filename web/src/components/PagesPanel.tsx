import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { addPage, deletePage, movePage, setPageBackground } from '../db/repo'
import { exportPageToPng } from '../pdf/pdfio'
import { useUI } from '../state/store'
import { Icon } from './Icon'
import type { PageBackground } from '../types'

const BACKGROUNDS: PageBackground[] = ['blank', 'lined', 'grid', 'dots']

export function PagesPanel({ noteId, title }: { noteId: string; title: string }) {
  const { setPanel, activePageId, setActivePage } = useUI()
  const pages = useLiveQuery(() => db.pages.where('noteId').equals(noteId).sortBy('index'), [noteId]) ?? []

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Pages</h3>
        <button
          className="ghost-btn tiny"
          title="Close"
          aria-label="Close panel"
          onClick={() => setPanel('pages')}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="page-add">
        {BACKGROUNDS.map(bg => (
          <button key={bg} onClick={() => void addPage(noteId, bg)}>
            <Icon name="plus" size={14} />
            {bg}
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
              <button title="Move up" aria-label="Move page up" onClick={() => void movePage(page.id, -1)}>
                <Icon name="chevronUp" size={15} />
              </button>
              <button title="Move down" aria-label="Move page down" onClick={() => void movePage(page.id, 1)}>
                <Icon name="chevronDown" size={15} />
              </button>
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
              <button
                title="Export page as PNG"
                aria-label="Export page as PNG"
                onClick={() => void exportPageToPng(page.id, title, page.index)}
              >
                <Icon name="download" size={15} />
              </button>
              <button
                title="Delete page"
                aria-label="Delete page"
                disabled={pages.length <= 1}
                onClick={() => {
                  if (confirm(`Delete page ${page.index + 1}?`)) void deletePage(page.id)
                }}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
