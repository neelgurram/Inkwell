import { useRef, useState } from 'react'
import { useUI } from '../state/store'
import { canDraw, PALM_SIZE } from '../ink/inputPolicy'
import { Icon } from './Icon'

/**
 * Pointer diagnostic.
 *
 * Palm rejection depends entirely on what the hardware reports, and that
 * cannot be reasoned about from a desk — a stylus may arrive as `pen` with real
 * pressure, or as an ordinary `touch` indistinguishable from a fingertip except
 * by contact size. This shows exactly what this device sends so the thresholds
 * can be set from measurements rather than assumptions.
 */

interface Sample {
  id: number
  type: string
  w: number
  h: number
  pressure: number
  tiltX: number
  tiltY: number
  verdict: string
}

export function PointerLab() {
  const { goHome, settings } = useUI()
  const [samples, setSamples] = useState<Sample[]>([])
  const [live, setLive] = useState<Sample | null>(null)
  const [summary, setSummary] = useState<Record<string, { n: number; maxW: number; minW: number }>>({})
  const n = useRef(0)

  const record = (e: React.PointerEvent, commit: boolean) => {
    const w = Math.round((e.width ?? 0) * 10) / 10
    const h = Math.round((e.height ?? 0) * 10) / 10
    const v = canDraw(
      { pointerType: e.pointerType, width: e.width, height: e.height },
      { mode: settings.touchMode, penActive: false },
    )
    const s: Sample = {
      id: n.current++,
      type: e.pointerType,
      w,
      h,
      pressure: Math.round((e.pressure ?? 0) * 100) / 100,
      tiltX: e.tiltX ?? 0,
      tiltY: e.tiltY ?? 0,
      verdict: v.draw ? 'would draw' : `ignored (${v.reason})`,
    }
    setLive(s)
    if (commit) {
      setSamples(prev => [s, ...prev].slice(0, 12))
      setSummary(prev => {
        const cur = prev[e.pointerType] ?? { n: 0, maxW: 0, minW: Infinity }
        return {
          ...prev,
          [e.pointerType]: {
            n: cur.n + 1,
            maxW: Math.max(cur.maxW, Math.max(w, h)),
            minW: Math.min(cur.minW, Math.max(w, h)),
          },
        }
      })
    }
  }

  return (
    <div className="lab">
      <header className="lab-head">
        <button className="ghost-btn" onClick={goHome} title="Back">
          <Icon name="chevronLeft" size={18} />
        </button>
        <h1>Pointer test</h1>
      </header>

      <p className="lab-intro">
        Touch the grey area below with <strong>your stylus</strong>, then again with{' '}
        <strong>a fingertip</strong>, then <strong>rest your palm</strong> on it. Each contact is
        recorded. Send me the table and I can set palm rejection from real numbers instead of
        guesses.
      </p>

      <div
        className="lab-pad"
        onPointerDown={e => record(e, true)}
        onPointerMove={e => {
          if (e.buttons) record(e, false)
        }}
      >
        {live ? (
          <div className="lab-live">
            <span className="lab-type">{live.type}</span>
            <span>
              size {live.w} × {live.h}
            </span>
            <span>pressure {live.pressure}</span>
            <span>
              tilt {live.tiltX}° / {live.tiltY}°
            </span>
            <span className={live.verdict.startsWith('would') ? 'good' : 'warn'}>{live.verdict}</span>
          </div>
        ) : (
          <span className="lab-hint">Touch here</span>
        )}
      </div>

      <div className="lab-summary">
        {Object.entries(summary).map(([type, s]) => (
          <div key={type} className="lab-sum-row">
            <strong>{type}</strong>
            <span>{s.n} contacts</span>
            <span>
              size {s.minW === Infinity ? 0 : s.minW} – {s.maxW}
            </span>
            <span className={s.maxW > PALM_SIZE ? 'warn' : 'good'}>
              {s.maxW > PALM_SIZE ? 'reads as palm' : 'reads as nib/finger'}
            </span>
          </div>
        ))}
        {!Object.keys(summary).length && <span className="muted">No contacts recorded yet.</span>}
      </div>

      <table className="lab-table">
        <thead>
          <tr>
            <th>type</th>
            <th>w</th>
            <th>h</th>
            <th>press</th>
            <th>tilt</th>
            <th>verdict</th>
          </tr>
        </thead>
        <tbody>
          {samples.map(s => (
            <tr key={s.id}>
              <td><strong>{s.type}</strong></td>
              <td>{s.w}</td>
              <td>{s.h}</td>
              <td>{s.pressure}</td>
              <td>{s.tiltX}/{s.tiltY}</td>
              <td className={s.verdict.startsWith('would') ? 'good' : 'warn'}>{s.verdict}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="fineprint">
        Palm threshold is currently {PALM_SIZE} css px. Anything wider than that is treated as a
        hand. If your stylus shows a width above it, that is why writing is refused.
      </p>
    </div>
  )
}
