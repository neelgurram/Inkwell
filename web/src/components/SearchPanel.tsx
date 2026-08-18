import { useState } from 'react'
import { keywordSearch, type SearchHit } from '../db/repo'
import { reindexAll, semanticSearch } from '../ai'
import { useUI } from '../state/store'

export function SearchPanel() {
  const { setActiveNote, setPanel } = useUI()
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
        <button onClick={() => setPanel('search')}>✕</button>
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
        <input
          autoFocus
          value={query}
          placeholder={mode === 'semantic' ? 'Describe what you are looking for…' : 'Find text in your notes…'}
          onChange={e => {
            setQuery(e.target.value)
            if (mode === 'keyword') void run(e.target.value, 'keyword')
          }}
        />
      </form>

      {mode === 'semantic' && (
        <button
          className="ghost"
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

      {busy && <div className="muted">Searching…</div>}
      {note && <div className="muted">{note}</div>}

      <div className="hits">
        {hits.map(h => (
          <button
            key={h.note.id}
            className="hit"
            onClick={() => {
              setActiveNote(h.note.id)
              setPanel('search')
            }}
          >
            <div className="hit-title">
              {h.note.title}
              {h.kind === 'semantic' && <span className="score">{(h.score * 100).toFixed(0)}%</span>}
            </div>
            <div className="hit-meta">{h.notebook?.name ?? 'Notebook'}</div>
            <div className="hit-snippet">{h.snippet || '—'}</div>
          </button>
        ))}
        {!busy && query && !hits.length && <div className="muted">No matches.</div>}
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
