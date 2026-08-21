import { useEffect, useRef, useState } from 'react'
import { drainQueue, pendingOps, pullAll, setVaultId, syncEnabled, vaultId } from '../sync/supabase'
import { onIndexerState, type IndexerState } from '../ai/indexer'
import {
  downloadBackup, importBackup, lastAutoBackupAt, readAutoBackup,
  requestPersistence, writeAutoBackup, type StorageState,
} from '../db/backup'
import { InkwellMark } from '../brand/Logo'

/** Library-level status: what the background indexer is doing, and the state of
 *  cloud backup — including the vault id, which is the only thing that makes a
 *  restore onto a different device possible. */
export function CloudStatus() {
  const [indexer, setIndexer] = useState<IndexerState>({ status: 'idle' })
  const [pending, setPending] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [showVault, setShowVault] = useState(false)
  const [storage, setStorage] = useState<StorageState | null>(null)
  const restoreInput = useRef<HTMLInputElement>(null)
  const [autoAt, setAutoAt] = useState(lastAutoBackupAt())

  useEffect(() => onIndexerState(setIndexer), [])

  // Ask the browser to stop treating these notes as disposable cache.
  useEffect(() => {
    void requestPersistence().then(setStorage)
    const id = window.setInterval(() => setAutoAt(lastAutoBackupAt()), 15_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (!syncEnabled) return
    const tick = () => void pendingOps().then(setPending)
    tick()
    const id = window.setInterval(tick, 5000)
    return () => window.clearInterval(id)
  }, [])

  const restore = async () => {
    if (!confirm('Pull everything from the cloud into this device? Existing notes are kept; nothing is deleted.')) return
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

  const mb = (n?: number) => (n === undefined ? null : `${(n / 1048576).toFixed(0)} MB`)

  return (
    <div className="cloud">
      <div className="cloud-row">
        <span className={`cloud-label ${storage?.persisted ? 'good' : 'warn'}`}>
          {storage === null
            ? 'Checking storage…'
            : storage.persisted
              ? `Storage protected${storage.usage ? ` · ${mb(storage.usage)} used` : ''}`
              : 'Storage evictable. Install to Home Screen to protect it.'}
        </span>
      </div>
      <div className="cloud-row">
        <span className="cloud-label dim">
          {autoAt ? `Auto-backup ${new Date(autoAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Auto-backup pending'}
        </span>
      </div>

      <div className="cloud-actions">
        <button
          disabled={!!busy}
          onClick={async () => {
            setBusy('Backing up…')
            setMessage(null)
            try {
              const bytes = await downloadBackup(step => setBusy(`Backing up ${step}…`))
              await writeAutoBackup()
              setAutoAt(lastAutoBackupAt())
              setMessage(`Backup saved (${(bytes / 1048576).toFixed(1)} MB).`)
            } catch (e) {
              setMessage(e instanceof Error ? e.message : String(e))
            } finally {
              setBusy(null)
            }
          }}
        >
          Back up to file
        </button>
        <button disabled={!!busy} onClick={() => restoreInput.current?.click()}>
          Restore file
        </button>
        <button
          disabled={!!busy}
          title="Recover from the app's own most recent automatic snapshot"
          onClick={async () => {
            const snap = await readAutoBackup('latest')
            if (!snap) { setMessage('No automatic snapshot yet.'); return }
            if (!confirm(`Restore the snapshot from ${new Date(snap.meta.at).toLocaleString()}? Existing notes are kept.`)) return
            setBusy('Restoring snapshot…')
            try {
              const r = await importBackup(snap.blob)
              setMessage(`Recovered ${r.notes} note(s), ${r.strokes} stroke(s).`)
            } catch (e) {
              setMessage(e instanceof Error ? e.message : String(e))
            } finally { setBusy(null) }
          }}
        >
          Recover
        </button>
      </div>
      <input
        ref={restoreInput}
        type="file"
        accept="application/json"
        hidden
        onChange={async e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setBusy('Restoring…')
          setMessage(null)
          try {
            const r = await importBackup(f)
            setMessage(`Restored ${r.notes} note(s), ${r.pages} page(s), ${r.strokes} stroke(s).`)
          } catch (err) {
            setMessage(err instanceof Error ? err.message : String(err))
          } finally {
            setBusy(null)
          }
        }}
      />

      <div className="cloud-row">
        <span className="cloud-label">
          {indexer.status === 'working'
            ? `${indexer.step === 'transcribing' ? 'Reading' : 'Indexing'} “${indexer.title}”${indexer.detail ? ` · ${indexer.detail}` : ''}`
            : indexer.status === 'error'
              ? `Indexing paused: ${indexer.message.slice(0, 60)}`
              : 'Notes indexed for search'}
        </span>
        {indexer.status === 'working' && (
          <span className="nib-busy"><InkwellMark size={14} /></span>
        )}
      </div>

      {!syncEnabled ? (
        <div className="cloud-row">
          <span className="cloud-label dim">
            Cloud backup off. Set VITE_SUPABASE_URL to enable.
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
