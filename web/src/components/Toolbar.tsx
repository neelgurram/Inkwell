import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { history } from '../ink/history'
import { HIGHLIGHT_COLORS, INK_COLORS, PEN_SIZES, useUI } from '../state/store'
import { Icon, type IconName } from './Icon'
import { MOD, Tip } from './Kbd'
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

/**
 * The tool slab. Two deliberate rows: what you draw with, then the properties
 * of whatever is selected. Two rows is what keeps the slab narrow enough to
 * read as an object resting on the desk rather than a bar stretched across the
 * window. View controls (zoom, touch mode) live in the header instead, because
 * they are about looking at the page rather than marking it.
 */
/**
 * Three settings rather than a switch, because "steadier" is a trade and the
 * right amount of it depends on the pen. Strong visibly rounds tight corners;
 * off is right for a pen with a real digitiser.
 */
const ASSIST_LEVELS = [
  ['off', 'Raw', 'No steadying: exactly what the stylus reports'],
  ['light', 'Steady', 'Takes the wobble out of a shaky stylus (recommended)'],
  ['strong', 'Extra', 'For a very noisy pen or an unsteady hand'],
] as const

export function Toolbar({ onInsertImage }: { onInsertImage: () => void }) {
  const {
    tool, setTool, penColor, setPenColor, penSize, setPenSize, settings, setAssist, setShapeAssist,
    highlightColor, setHighlightColor, eraserSize, setEraserSize,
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

  /* The wash has to grow from where the pointer landed, so the origin is
     measured per press and written onto the button as a percentage. */
  const inkFrom = (e: ReactPointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--ox', `${((e.clientX - r.left) / r.width) * 100}%`)
    e.currentTarget.style.setProperty('--oy', `${((e.clientY - r.top) / r.height) * 100}%`)
  }

  const colors = tool === 'highlighter' ? HIGHLIGHT_COLORS : INK_COLORS
  const activeColor = tool === 'highlighter' ? highlightColor : penColor
  const setColor = tool === 'highlighter' ? setHighlightColor : setPenColor
  const inking = tool === 'pen' || tool === 'highlighter' || tool === 'text' ||
    tool === 'rect' || tool === 'ellipse' || tool === 'arrow' || tool === 'line'

  return (
    <div className="toolbar">
      <div className="toolbar-row">
        <div className="tools tools-pill" ref={toolsRef}>
          {TOOLS.map(t => (
            <button
              key={t.id}
              className={tool === t.id ? 'tool has-tip on' : 'tool has-tip'}
              aria-label={t.label}
              aria-pressed={tool === t.id}
              onClick={() => setTool(t.id)}
            >
              <Icon name={t.icon} />
              <Tip label={t.label} keys={[t.key]} />
            </button>
          ))}
          <button className="tool has-tip" aria-label="Insert image" onClick={onInsertImage}>
            <Icon name="image" />
            <Tip label="Insert image" />
          </button>
        </div>

        <div className="divider" />

        <div className="tools">
          <button className="tool has-tip" onClick={() => void history.undo()} disabled={!history.canUndo} aria-label="Undo">
            <Icon name="undo" />
            <Tip label="Undo" keys={[MOD, 'Z']} />
          </button>
          <button className="tool has-tip" onClick={() => void history.redo()} disabled={!history.canRedo} aria-label="Redo">
            <Icon name="redo" />
            <Tip label="Redo" keys={[MOD, '⇧', 'Z']} align="end" />
          </button>
        </div>
      </div>

      <div className="toolbar-row toolbar-props">
        {tool === 'eraser' ? (
          <div className="sizes">
            {[8, 14, 24, 40].map(s => (
              <button
                key={s}
                className={eraserSize === s ? 'size on' : 'size'}
                onPointerDown={inkFrom}
                onClick={() => setEraserSize(s)}
                title={`Eraser ${s}px`}
              >
                <span
                  style={{
                    width: s / 2.4 + 5,
                    height: s / 2.4 + 5,
                    background: 'none',
                    border: '1.5px solid currentColor',
                  }}
                />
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
                  onPointerDown={inkFrom}
                  onClick={() => setPenSize(s)}
                  title={`${s}px`}
                >
                  <span style={{ width: s + 3, height: s + 3 }} />
                </button>
              ))}
            </div>
            {tool === 'pen' && (
              <>
                <div className="divider" />
                {/* Sits with the pen, because it is a property of the pen. A
                    stylus that wobbles is the reason handwriting looks shaky,
                    and this is where you are already looking when it does. */}
                <div className="assist" role="group" aria-label="Handwriting assist">
                  {ASSIST_LEVELS.map(([level, label, hint]) => (
                    <button
                      key={level}
                      className={settings.assist === level ? 'assist-btn on' : 'assist-btn'}
                      onClick={() => setAssist(level)}
                      title={hint}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    className={settings.shapeAssist ? 'assist-btn on' : 'assist-btn'}
                    onClick={() => setShapeAssist(!settings.shapeAssist)}
                    title="Hold the pen still at the end of a stroke to snap it to a clean shape"
                  >
                    Shapes
                  </button>
                </div>
              </>
            )}
          </>
        ) : null}
      </div>
    </div>
  )
}
