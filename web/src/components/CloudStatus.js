import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { drainQueue, pendingOps, pullAll, setVaultId, syncEnabled, vaultId } from '../sync/supabase';
import { onIndexerState } from '../ai/indexer';
import { downloadBackup, importBackup, requestPersistence } from '../db/backup';
/** Library-level status: what the background indexer is doing, and the state of
 *  cloud backup — including the vault id, which is the only thing that makes a
 *  restore onto a different device possible. */
export function CloudStatus() {
    const [indexer, setIndexer] = useState({ status: 'idle' });
    const [pending, setPending] = useState(0);
    const [busy, setBusy] = useState(null);
    const [message, setMessage] = useState(null);
    const [showVault, setShowVault] = useState(false);
    const [storage, setStorage] = useState(null);
    const restoreInput = useRef(null);
    useEffect(() => onIndexerState(setIndexer), []);
    // Ask the browser to stop treating these notes as disposable cache.
    useEffect(() => {
        void requestPersistence().then(setStorage);
    }, []);
    useEffect(() => {
        if (!syncEnabled)
            return;
        const tick = () => void pendingOps().then(setPending);
        tick();
        const id = window.setInterval(tick, 5000);
        return () => window.clearInterval(id);
    }, []);
    const restore = async () => {
        if (!confirm('Pull everything from the cloud into this device? Existing notes are kept — nothing is deleted.'))
            return;
        setBusy('Restoring…');
        setMessage(null);
        try {
            const r = await pullAll(step => setBusy(`Restoring ${step}…`));
            setMessage(r.notes || r.strokes || r.pages
                ? `Restored ${r.notes} note(s), ${r.pages} page(s), ${r.strokes} stroke(s).`
                : 'Already up to date.');
        }
        catch (e) {
            setMessage(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(null);
        }
    };
    const adopt = () => {
        const id = window.prompt('Enter the vault id from your other device to restore its notes here.\n' +
            'You can copy it from that device under Cloud backup.', vaultId());
        if (!id)
            return;
        try {
            setVaultId(id);
            void restore();
        }
        catch (e) {
            setMessage(e instanceof Error ? e.message : String(e));
        }
    };
    const mb = (n) => (n === undefined ? null : `${(n / 1048576).toFixed(0)} MB`);
    return (_jsxs("div", { className: "cloud", children: [_jsx("div", { className: "cloud-row", children: _jsx("span", { className: `cloud-label ${storage?.persisted ? 'dim' : 'warn'}`, children: storage === null
                        ? 'Checking storage…'
                        : storage.persisted
                            ? `Storage protected${storage.usage ? ` · ${mb(storage.usage)} used` : ''}`
                            : 'Storage is evictable — add to Home Screen and keep a backup' }) }), _jsxs("div", { className: "cloud-actions", children: [_jsx("button", { disabled: !!busy, onClick: async () => {
                            setBusy('Backing up…');
                            setMessage(null);
                            try {
                                const bytes = await downloadBackup(step => setBusy(`Backing up ${step}…`));
                                setMessage(`Backup saved (${(bytes / 1048576).toFixed(1)} MB).`);
                            }
                            catch (e) {
                                setMessage(e instanceof Error ? e.message : String(e));
                            }
                            finally {
                                setBusy(null);
                            }
                        }, children: "Back up to file" }), _jsx("button", { disabled: !!busy, onClick: () => restoreInput.current?.click(), children: "Restore file" })] }), _jsx("input", { ref: restoreInput, type: "file", accept: "application/json", hidden: true, onChange: async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f)
                        return;
                    setBusy('Restoring…');
                    setMessage(null);
                    try {
                        const r = await importBackup(f);
                        setMessage(`Restored ${r.notes} note(s), ${r.pages} page(s), ${r.strokes} stroke(s).`);
                    }
                    catch (err) {
                        setMessage(err instanceof Error ? err.message : String(err));
                    }
                    finally {
                        setBusy(null);
                    }
                } }), _jsxs("div", { className: "cloud-row", children: [_jsx("span", { className: "cloud-label", children: indexer.status === 'working'
                            ? `${indexer.step === 'transcribing' ? 'Reading' : 'Indexing'} “${indexer.title}”${indexer.detail ? ` · ${indexer.detail}` : ''}`
                            : indexer.status === 'error'
                                ? `Indexing paused: ${indexer.message.slice(0, 60)}`
                                : 'Notes indexed for search' }), indexer.status === 'working' && _jsx("span", { className: "spinner" })] }), !syncEnabled ? (_jsx("div", { className: "cloud-row", children: _jsx("span", { className: "cloud-label dim", children: "Cloud backup off \u2014 set VITE_SUPABASE_URL to enable." }) })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: "cloud-row", children: _jsx("span", { className: "cloud-label dim", children: busy ?? (pending ? `${pending} change(s) waiting to upload` : 'Backed up') }) }), _jsxs("div", { className: "cloud-actions", children: [_jsx("button", { disabled: !!busy, onClick: () => void drainQueue(), children: "Sync now" }), _jsx("button", { disabled: !!busy, onClick: restore, children: "Restore" }), _jsx("button", { disabled: !!busy, onClick: adopt, children: "Link device" })] }), _jsx("button", { className: "linkish", onClick: () => setShowVault(v => !v), children: showVault ? 'hide vault id' : 'show vault id' }), showVault && (_jsx("input", { readOnly: true, className: "vault", value: vaultId(), onFocus: e => e.currentTarget.select(), title: "Enter this on another device under Link device to restore these notes there" }))] })), message && _jsx("div", { className: "cloud-row", children: _jsx("span", { className: "cloud-label dim", children: message }) })] }));
}
