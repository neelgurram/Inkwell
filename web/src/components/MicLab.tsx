import { useEffect, useRef, useState } from 'react'
import { useUI } from '../state/store'
import { Icon } from './Icon'

/**
 * Microphone diagnostic.
 *
 * Recording is the one part of this app that cannot be exercised from a
 * development machine — there is no microphone, and iOS is where the awkward
 * cases live. Rather than guess at "recording does not work", this reports
 * every fact that decides whether it can: the security context, whether the
 * app is running from the Home Screen (where iOS has historically been
 * fussiest), which container formats Safari admits to supporting, the exact
 * error name getUserMedia raises, and whether a real recording produces bytes
 * that play back.
 */

interface Line {
  label: string
  value: string
  good?: boolean
  bad?: boolean
}

const MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/aac',
  'audio/wav',
]

export function MicLab() {
  const { goHome } = useUI()
  const [env, setEnv] = useState<Line[]>([])
  const [log, setLog] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [clipUrl, setClipUrl] = useState<string | null>(null)
  const chunks = useRef<Blob[]>([])

  const say = (s: string) => setLog(l => [...l, s])

  useEffect(() => {
    const lines: Line[] = []
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true

    lines.push({ label: 'Secure context (HTTPS)', value: String(window.isSecureContext), good: window.isSecureContext, bad: !window.isSecureContext })
    lines.push({ label: 'Running from Home Screen', value: standalone ? 'yes (standalone)' : 'no (in Safari)' })
    lines.push({
      label: 'navigator.mediaDevices',
      value: navigator.mediaDevices ? 'present' : 'MISSING',
      good: !!navigator.mediaDevices,
      bad: !navigator.mediaDevices,
    })
    // TypeScript models getUserMedia as always present; on an insecure origin
    // or an old WebView it genuinely is not, which is exactly what this page
    // exists to detect — so ask the runtime rather than the type.
    const hasGUM =
      typeof (navigator.mediaDevices as unknown as Record<string, unknown> | undefined)
        ?.getUserMedia === 'function'
    lines.push({
      label: 'getUserMedia',
      value: hasGUM ? 'present' : 'MISSING',
      good: hasGUM,
      bad: !hasGUM,
    })
    const hasMR = typeof MediaRecorder !== 'undefined'
    lines.push({ label: 'MediaRecorder', value: hasMR ? 'present' : 'MISSING', good: hasMR, bad: !hasMR })
    if (hasMR) {
      const ok = MIMES.filter(m => MediaRecorder.isTypeSupported?.(m))
      lines.push({
        label: 'Supported formats',
        value: ok.length ? ok.join(', ') : 'NONE REPORTED',
        good: ok.length > 0,
        bad: ok.length === 0,
      })
    }
    setEnv(lines)

    // Permission state, where the browser will say.
    const perms = (navigator as unknown as { permissions?: { query: (d: unknown) => Promise<{ state: string }> } }).permissions
    // Replace rather than append: the effect runs twice under StrictMode, and
    // appending listed the row twice.
    const setPerm = (value: string) =>
      setEnv(l => [...l.filter(x => x.label !== 'Microphone permission'), {
        label: 'Microphone permission',
        value,
        bad: value === 'denied',
        good: value === 'granted',
      }])
    perms
      ?.query({ name: 'microphone' })
      .then(r => setPerm(r.state))
      .catch(() => setPerm('not reportable on this browser'))
  }, [])

  const run = async () => {
    setBusy(true)
    setLog([])
    setClipUrl(null)
    chunks.current = []
    let stream: MediaStream | null = null
    try {
      say('requesting microphone…')
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      say(`granted — ${stream.getAudioTracks().length} audio track(s)`)
      const track = stream.getAudioTracks()[0]
      say(`track: ${track?.label || '(no label)'} · enabled=${track?.enabled} · state=${track?.readyState}`)

      const mime = MIMES.find(m => MediaRecorder.isTypeSupported?.(m)) ?? ''
      say(`using format: ${mime || '(browser default)'}`)

      const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
      mr.ondataavailable = e => {
        if (e.data.size) chunks.current.push(e.data)
        say(`chunk: ${e.data.size} bytes`)
      }
      mr.onerror = ev => say(`RECORDER ERROR: ${String((ev as unknown as { error?: Error }).error?.name ?? ev.type)}`)

      const done = new Promise<void>(res => { mr.onstop = () => res() })
      mr.start(500)
      say(`recording… state=${mr.state}`)
      await new Promise(r => setTimeout(r, 3000))
      mr.stop()
      await done

      const blob = new Blob(chunks.current, { type: mr.mimeType || mime || 'audio/webm' })
      say(`stopped — ${chunks.current.length} chunk(s), ${blob.size} bytes, type "${blob.type}"`)
      if (!blob.size) {
        say('NO AUDIO CAPTURED — the recorder produced zero bytes.')
      } else {
        setClipUrl(URL.createObjectURL(blob))
        say('playable clip created below.')
      }
    } catch (err) {
      const e = err as Error
      say(`FAILED: ${e.name || 'Error'} — ${e.message || String(err)}`)
      if (e.name === 'NotAllowedError') say('The permission was refused, or iOS blocked it for this context.')
      if (e.name === 'NotFoundError') say('No microphone was offered to the browser at all.')
    } finally {
      stream?.getTracks().forEach(t => t.stop())
      setBusy(false)
    }
  }

  return (
    <div className="lab">
      <header className="lab-head">
        <button className="ghost-btn" onClick={goHome} title="Back">
          <Icon name="chevronLeft" size={18} />
        </button>
        <h1>Microphone test</h1>
      </header>

      <p className="lab-intro">
        Tap <strong>Record 3 seconds</strong> and say something. This reports exactly where recording
        fails, which is the one thing I cannot test from a machine with no microphone.
      </p>

      <button className="solid-btn" disabled={busy} onClick={run}>
        {busy ? 'Recording…' : 'Record 3 seconds'}
      </button>

      {clipUrl && (
        <div className="lab-clip">
          <audio src={clipUrl} controls />
          <span className="fineprint">If this plays back your voice, recording works.</span>
        </div>
      )}

      {!!log.length && (
        <pre className="lab-log">{log.join('\n')}</pre>
      )}

      <div className="lab-summary">
        {env.map(l => (
          <div key={l.label} className="lab-sum-row">
            <strong>{l.label}</strong>
            <span className={l.bad ? 'warn' : l.good ? 'good' : ''}>{l.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
