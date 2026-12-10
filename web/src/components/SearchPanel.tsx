import { useState } from 'react'
import { keywordSearch, type SearchHit } from '../db/repo'
import { reindexAll, semanticSearch } from '../ai'
import { useUI } from '../state/store'
import { seekBus } from '../audio/recorder'
import { Icon } from './Icon'
import { Kbd } from './Kbd'

const fmtTime = (ms: number) => {
  const total = Math.floor(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export function SearchPanel() {
  const { setActiveNote, setActivePage, setPanel, setPlayhead } = useUI()
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'keyword' | 'semantic'>('keyword')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const run = async (q = query, m = mode) => {
    setBusy(true)
    setNote(null)
    try {
      setHits(m === 'semantic' ? await semanticSearch(q) : await keywordSearch(q))
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Search failed')
      setHits([])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Search</h3>
        <button
          className="ghost-btn tiny"
          title="Close"
          aria-label="Close panel"
          onClick={() => setPanel('search')}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="seg">
        <button className={mode === 'keyword' ? 'on' : ''} onClick={() => { setMode('keyword'); void run(query, 'keyword') }}>
          Keyword
        </button>
        <button className={mode === 'semantic' ? 'on' : ''} onClick={() => { setMode('semantic'); void run(query, 'semantic') }}>
          Semantic
        </button>
      </div>

      <form
        onSubmit={e => {
          e.preventDefault()
          void run()
        }}
      >
        <div className="field field-lg">
          <Icon name="search" size={17} />
          <input
            autoFocus
            value={query}
            placeholder={mode === 'semantic' ? 'Describe what you are looking for…' : 'Find text in your notes…'}
            aria-label="Search your notes"
            onChange={e => {
              setQuery(e.target.value)
              if (mode === 'keyword') void run(e.target.value, 'keyword')
            }}
          />
          {busy ? <span className="spin" aria-hidden="true" /> : <Kbd keys={['↵']} />}
        </div>
      </form>

      {mode === 'semantic' && (
        <button
          className="ghost lecture-run"
          onClick={async () => {
            setBusy(true)
            try {
              const n = await reindexAll()
              setNote(n ? `Indexed ${n} note(s).` : 'Everything is already indexed.')
            } catch (e) {
              setNote(e instanceof Error ? e.message : 'Indexing failed')
            } finally {
              setBusy(false)
            }
          }}
        >
          Rebuild semantic index
        </button>
      )}

      {(note || (query && !busy)) && (
        <div className="chips panel-sub">
          {query && !busy && (
            <span className="chip">
              {hits.length} {hits.length === 1 ? 'result' : 'results'}
            </span>
          )}
          {query && !busy && <span className="chip">{mode === 'semantic' ? 'By meaning' : 'Exact words'}</span>}
          {note && <span className="chip">{note}</span>}
        </div>
      )}

      <div className="hits">
        {hits.map(h => (
          <button
            key={h.note.id}
            className="search-hit"
            onClick={() => {
              setActiveNote(h.note.id)
              // A slide hit knows which page the words are printed on. Page
              // slots stay in the DOM even when virtualized, so the element is
              // there to scroll to as soon as the editor has mounted.
              //
              // The jump is instant rather than smooth on purpose: a result on
              // page 40 is thousands of pixels away, and animating that is a
              // long ride past pages you did not ask for. Smooth scrolling also
              // needs a rendering opportunity, so it silently does nothing at
              // all if the app is not compositing when the click lands.
              if (h.pageId) {
                const id = h.pageId
                setActivePage(id)
                setTimeout(() => {
                  document.querySelector(`[data-page-id="${id}"]`)?.scrollIntoView({ block: 'start' })
                }, 120)
              }
              // A transcript hit knows when it was said — land on that moment.
              if (h.atMs !== undefined) {
                setPlayhead(h.atMs)
                setTimeout(() => seekBus.emit(h.atMs!), 300)
              }
              setPanel('search')
            }}
          >
            <div className="hit-title">
              <span>{h.note.title}</span>
              {h.kind === 'semantic' && <span className="chip score">{(h.score * 100).toFixed(0)}% match</span>}
              {h.atMs !== undefined && <span className="chip score"><Icon name="mic" size={11} />{fmtTime(h.atMs)}</span>}
              {h.pageIndex !== undefined && <span className="chip score">Page {h.pageIndex + 1}</span>}
            </div>
            <div className="hit-meta">{h.notebook?.name ?? 'Notebook'}</div>
            <div className="hit-snippet">{h.snippet || 'No preview yet'}</div>
          </button>
        ))}
        {!busy && query && !hits.length && <div className="muted empty-hits">Nothing matches “{query}”.</div>}
      </div>

      {mode === 'semantic' && (
        <p className="fineprint">
          Semantic search compares meaning, not spelling. It only sees notes that have been
          transcribed or contain typed text, so run “Transcribe” on handwritten notes first.
        </p>
      )}
    </div>
  )
}
