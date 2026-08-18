import { useEffect, useState } from 'react'
import { history } from '../ink/history'
import { HIGHLIGHT_COLORS, INK_COLORS, PEN_SIZES, useUI } from '../state/store'
import type { ToolKind } from '../types'

const TOOLS: { id: ToolKind; icon: string; label: string; key: string }[] = [
  { id: 'pen', icon: '✒️', label: 'Pen', key: '1' },
  { id: 'highlighter', icon: '🖍️', label: 'Highlighter', key: '2' },
  { id: 'eraser', icon: '🧽', label: 'Eraser', key: '3' },
  { id: 'select', icon: '⬚', label: 'Lasso select', key: '4' },
  { id: 'text', icon: '🇹', label: 'Text box', key: '5' },
  { id: 'rect', icon: '▭', label: 'Rectangle', key: '6' },
  { id: 'ellipse', icon: '◯', label: 'Ellipse', key: '7' },
  { id: 'arrow', icon: '↗', label: 'Arrow', key: '8' },
  { id: 'line', icon: '／', label: 'Line', key: '9' },
  { id: 'hand', icon: '✋', label: 'Pan / scroll', key: '0' },
]

export function Toolbar({ onInsertImage }: { onInsertImage: () => void }) {
  const {
    tool, setTool, penColor, setPenColor, penSize, setPenSize,
    highlightColor, setHighlightColor, eraserSize, setEraserSize, zoom, setZoom,
    fingerDraws, setTouchMode,
  } = useUI()
  const [, force] = useState(0)

  useEffect(() => history.subscribe(() => force(n => n + 1)), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target?.isContentEditable || /input|textarea|select/i.test(target?.tagName ?? '')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        void (e.shiftKey ? history.redo() : history.undo())
        return
      }
      const match = TOOLS.find(t => t.key === e.key)
      if (match) setTool(match.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setTool])

  const colors = tool === 'highlighter' ? HIGHLIGHT_COLORS : INK_COLORS
  const activeColor = tool === 'highlighter' ? highlightColor : penColor
  const setColor = tool === 'highlighter' ? setHighlightColor : setPenColor

  return (
    <div className="toolbar">
      <div className="tools">
        {TOOLS.map(t => (
          <button
            key={t.id}
            className={tool === t.id ? 'tool on' : 'tool'}
            title={`${t.label} (${t.key})`}
            onClick={() => setTool(t.id)}
          >
            {t.icon}
          </button>
        ))}
        <button className="tool" title="Insert image" onClick={onInsertImage}>🖼</button>
      </div>

      <div className="divider" />

      {tool === 'eraser' ? (
        <div className="sizes">
          {[8, 14, 24, 40].map(s => (
            <button
              key={s}
              className={eraserSize === s ? 'size on' : 'size'}
              onClick={() => setEraserSize(s)}
              title={`Eraser ${s}px`}
            >
              <span style={{ width: s / 2 + 4, height: s / 2 + 4, borderRadius: '50%', border: '2px solid currentColor' }} />
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="swatches">
            {colors.map(c => (
              <button
                key={c}
                className={activeColor === c ? 'swatch on' : 'swatch'}
                style={{ background: c }}
                onClick={() => setColor(c)}
                title={c}
              />
            ))}
            <label className="swatch custom" title="Custom colour">
              <input type="color" value={activeColor} onChange={e => setColor(e.target.value)} />
            </label>
          </div>
          <div className="sizes">
            {PEN_SIZES.map(s => (
              <button
                key={s}
                className={penSize === s ? 'size on' : 'size'}
                onClick={() => setPenSize(s)}
                title={`${s}px`}
              >
                <span style={{ width: s + 3, height: s + 3, borderRadius: '50%', background: 'currentColor' }} />
              </button>
            ))}
          </div>
        </>
      )}

      <div className="divider" />

      <div className="undo">
        <button onClick={() => void history.undo()} disabled={!history.canUndo} title="Undo (Ctrl+Z)">↶</button>
        <button onClick={() => void history.redo()} disabled={!history.canRedo} title="Redo (Ctrl+Shift+Z)">↷</button>
      </div>

      <div className="zoom">
        <button onClick={() => setZoom(zoom - 0.15)} title="Zoom out">−</button>
        <span onClick={() => setZoom(1)} title="Reset zoom">{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom(zoom + 0.15)} title="Zoom in">+</button>
      </div>

      <button
        className={`tool ${fingerDraws ? '' : 'on'}`}
        title={
          fingerDraws
            ? 'Finger draws. Tap to switch to stylus-only, so your palm and fingers scroll instead.'
            : 'Stylus only — fingers scroll and pinch, palm is ignored. Tap to let your finger draw.'
        }
        onClick={() => setTouchMode(fingerDraws ? 'stylus' : 'finger')}
      >
        {fingerDraws ? '👆' : '✍️'}
      </button>
    </div>
  )
}
