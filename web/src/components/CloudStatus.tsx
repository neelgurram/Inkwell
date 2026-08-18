import { useEffect, useState } from 'react'
import { drainQueue, pendingOps, pullAll, setVaultId, syncEnabled, vaultId } from '../sync/supabase'
import { onIndexerState, type IndexerState } from '../ai/indexer'

/** Library-level status: what the background indexer is doing, and the state of
 *  cloud backup — including the vault id, which is the only thing that makes a
 *  restore onto a different device possible. */
export function CloudStatus() {
  const [indexer, setIndexer] = useState<IndexerState>({ status: 'idle' })
  const [pending, setPending] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [showVault, setShowVault] = useState(false)

  useEffect(() => onIndexerState(setIndexer), [])

  useEffect(() => {
    if (!syncEnabled) return
    const tick = () => void pendingOps().then(setPending)
    tick()
    const id = window.setInterval(tick, 5000)
    return () => window.clearInterval(id)
  }, [])

  const restore = async () => {
    if (!confirm('Pull everything from the cloud into this device? Existing notes are kept — nothing is deleted.')) return
    setBusy('Restoring…')
    setMessage(null)
    try {
      const r = await pullAll(step => setBusy(`Restoring ${step}…`))
      setMessage(
        r.notes || r.strokes || r.pages
          ? `Restored ${r.notes} note(s), ${r.pages} page(s), ${r.strokes} stroke(s).`
          : 'Already up to date.',
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const adopt = () => {
    const id = window.prompt(
      'Enter the vault id from your other device to restore its notes here.\n' +
        'You can copy it from that device under Cloud backup.',
      vaultId(),
    )
    if (!id) return
    try {
      setVaultId(id)
      void restore()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="cloud">
      <div className="cloud-row">
        <span className="cloud-label">
          {indexer.status === 'working'
            ? `${indexer.step === 'transcribing' ? 'Reading' : 'Indexing'} “${indexer.title}”${indexer.detail ? ` · ${indexer.detail}` : ''}`
            : indexer.status === 'error'
              ? `Indexing paused: ${indexer.message.slice(0, 60)}`
              : 'Notes indexed for search'}
        </span>
        {indexer.status === 'working' && <span className="spinner" />}
      </div>

      {!syncEnabled ? (
        <div className="cloud-row">
          <span className="cloud-label dim">
            Cloud backup off — set VITE_SUPABASE_URL to enable.
          </span>
        </div>
      ) : (
        <>
          <div className="cloud-row">
            <span className="cloud-label dim">
              {busy ?? (pending ? `${pending} change(s) waiting to upload` : 'Backed up')}
            </span>
          </div>
          <div className="cloud-actions">
            <button disabled={!!busy} onClick={() => void drainQueue()}>Sync now</button>
            <button disabled={!!busy} onClick={restore}>Restore</button>
            <button disabled={!!busy} onClick={adopt}>Link device</button>
          </div>
          <button className="linkish" onClick={() => setShowVault(v => !v)}>
            {showVault ? 'hide vault id' : 'show vault id'}
          </button>
          {showVault && (
            <input
              readOnly
              className="vault"
              value={vaultId()}
              onFocus={e => e.currentTarget.select()}
              title="Enter this on another device under Link device to restore these notes there"
            />
          )}
        </>
      )}

      {message && <div className="cloud-row"><span className="cloud-label dim">{message}</span></div>}
    </div>
  )
}
