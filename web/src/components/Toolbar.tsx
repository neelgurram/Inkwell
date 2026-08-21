import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { history } from '../ink/history'
import { HIGHLIGHT_COLORS, INK_COLORS, PEN_SIZES, useUI } from '../state/store'
import { Icon, type IconName } from './Icon'
import type { ToolKind } from '../types'

const TOOLS: { id: ToolKind; icon: IconName; label: string; key: string }[] = [
  { id: 'pen', icon: 'pen', label: 'Pen', key: '1' },
  { id: 'highlighter', icon: 'highlighter', label: 'Highlighter', key: '2' },
  { id: 'eraser', icon: 'eraser', label: 'Eraser', key: '3' },
  { id: 'select', icon: 'lasso', label: 'Lasso select', key: '4' },
  { id: 'text', icon: 'text', label: 'Text box', key: '5' },
  { id: 'rect', icon: 'rect', label: 'Rectangle', key: '6' },
  { id: 'ellipse', icon: 'ellipse', label: 'Ellipse', key: '7' },
  { id: 'arrow', icon: 'arrow', label: 'Arrow', key: '8' },
  { id: 'line', icon: 'line', label: 'Line', key: '9' },
  { id: 'hand', icon: 'hand', label: 'Pan', key: '0' },
]

export function Toolbar({ onInsertImage }: { onInsertImage: () => void }) {
  const {
    tool, setTool, penColor, setPenColor, penSize, setPenSize,
    highlightColor, setHighlightColor, eraserSize, setEraserSize, zoom, setZoom,
    fingerDraws, setTouchMode,
  } = useUI()
  const [, force] = useState(0)
  const toolsRef = useRef<HTMLDivElement>(null)

  useEffect(() => history.subscribe(() => force(n => n + 1)), [])

  /**
   * The selection pill is one element behind the row rather than a background
   * on the active button, so switching tools slides instead of blinking. It is
   * positioned by measuring the active button and writing two custom
   * properties, which keeps the animation to a transform: every tool button is
   * the same width, so the width stops changing after the first measurement.
   */
  useLayoutEffect(() => {
    const row = toolsRef.current
    const active = row?.querySelector<HTMLElement>('.tool.on')
    if (!row || !active) return
    const place = () => {
      row.style.setProperty('--pill-x', `${active.offsetLeft}px`)
      row.style.setProperty('--pill-w', `${active.offsetWidth}px`)
      row.style.setProperty('--pill-o', '1')
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [tool])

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
  const inking = tool === 'pen' || tool === 'highlighter' || tool === 'text' ||
    tool === 'rect' || tool === 'ellipse' || tool === 'arrow' || tool === 'line'

  return (
    <div className="toolbar">
      <div className="tools tools-pill" ref={toolsRef}>
        {TOOLS.map(t => (
          <button
            key={t.id}
            className={tool === t.id ? 'tool on' : 'tool'}
            title={`${t.label}  (${t.key})`}
            aria-label={t.label}
            aria-pressed={tool === t.id}
            onClick={() => setTool(t.id)}
          >
            <Icon name={t.icon} />
          </button>
        ))}
        <button className="tool" title="Insert image" aria-label="Insert image" onClick={onInsertImage}>
          <Icon name="image" />
        </button>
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
              <span style={{ width: s / 2.4 + 5, height: s / 2.4 + 5, background: 'none', border: '1.5px solid currentColor' }} />
            </button>
          ))}
        </div>
      ) : inking ? (
        <>
          <div className="swatches">
            {colors.map(c => (
              <button
                key={c}
                className={activeColor === c ? 'swatch on' : 'swatch'}
                style={{ background: c }}
                onClick={() => setColor(c)}
                title={c}
                aria-label={`Colour ${c}`}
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
                <span style={{ width: s + 3, height: s + 3 }} />
              </button>
            ))}
          </div>
        </>
      ) : null}

      <div className="divider" />

      <div className="tools">
        <button className="tool" onClick={() => void history.undo()} disabled={!history.canUndo} title="Undo  (Ctrl+Z)">
          <Icon name="undo" />
        </button>
        <button className="tool" onClick={() => void history.redo()} disabled={!history.canRedo} title="Redo  (Ctrl+Shift+Z)">
          <Icon name="redo" />
        </button>
      </div>

      <div className="zoom">
        <button
          className={`tool ${fingerDraws ? '' : 'on'}`}
          title={
            fingerDraws
              ? 'Finger draws. Tap for stylus-only, so your palm scrolls instead.'
              : 'Stylus only. Fingers scroll and pinch; tap to let your finger draw.'
          }
          onClick={() => setTouchMode(fingerDraws ? 'stylus' : 'finger')}
        >
          <Icon name={fingerDraws ? 'hand' : 'pen'} size={18} />
        </button>
        <button className="tool" onClick={() => setZoom(zoom - 0.15)} title="Zoom out">
          <Icon name="minus" size={18} />
        </button>
        <button className="zoom-value" onClick={() => setZoom(1)} title="Reset zoom" aria-label="Reset zoom to 100%">
          {Math.round(zoom * 100)}%
        </button>
        <button className="tool" onClick={() => setZoom(zoom + 0.15)} title="Zoom in">
          <Icon name="plus" size={18} />
        </button>
      </div>
    </div>
  )
}
