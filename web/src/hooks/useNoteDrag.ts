import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Pointer-based drag for note tiles.
 *
 * Deliberately not HTML5 drag-and-drop: `dragstart` never fires in Safari on
 * iOS, so a dragndrop implementation would work on the laptop and be dead on
 * the iPad — which is the device this is for.
 *
 * Touch has to share the gesture with scrolling, so a tile is picked up by
 * press-and-hold; a finger that moves first is scrolling and the press is
 * abandoned. A mouse has no such conflict and picks up as soon as it moves.
 * While a drag is live, touchmove is cancelled on a non-passive listener,
 * which is the only way to stop the page scrolling underneath the tile.
 */

const HOLD_MS = 220
/** Movement before the hold completes means the user meant to scroll. */
const SCROLL_SLOP = 10
/** Mouse travel before a press counts as a drag rather than a click. */
const MOUSE_SLOP = 5

export interface DragState {
  id: string
  label: string
  x: number
  y: number
  /** Drop target currently under the pointer. */
  overId: string | null
}

interface Options {
  /** Elements carrying this attribute are drop targets; the value is the id. */
  targetAttr?: string
  onDrop: (id: string, targetId: string) => void
}

export function useNoteDrag({ targetAttr = 'data-drop-id', onDrop }: Options) {
  const [drag, setDrag] = useState<DragState | null>(null)
  const pending = useRef<{ id: string; label: string; x: number; y: number; pointerId: number; touch: boolean } | null>(null)
  const holdTimer = useRef<number | null>(null)
  const active = useRef(false)

  const cancelPending = useCallback(() => {
    if (holdTimer.current !== null) {
      window.clearTimeout(holdTimer.current)
      holdTimer.current = null
    }
    pending.current = null
  }, [])

  /**
   * Drop targets are measured once at pickup and hit-tested arithmetically,
   * rather than asking document.elementFromPoint on every move.
   *
   * elementFromPoint needs a composited frame — in a backgrounded or otherwise
   * non-rendering tab it simply returns null, which silently kills every drop.
   * Rectangles are also cheaper than a hit test per pointermove, and they are
   * stable here because page scrolling is blocked for the duration of a drag.
   */
  const rects = useRef<{ id: string; r: DOMRect }[]>([])

  const measureTargets = useCallback(() => {
    rects.current = [...document.querySelectorAll(`[${targetAttr}]`)].map(el => ({
      id: el.getAttribute(targetAttr)!,
      r: el.getBoundingClientRect(),
    }))
  }, [targetAttr])

  const targetAt = useCallback((x: number, y: number) => {
    // Last match wins, so a target stacked above another still takes the drop.
    let hit: string | null = null
    for (const { id, r } of rects.current) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) hit = id
    }
    return hit
  }, [])

  const begin = useCallback(
    (x: number, y: number) => {
      const p = pending.current
      if (!p) return
      measureTargets()
      active.current = true
      setDrag({ id: p.id, label: p.label, x, y, overId: targetAt(x, y) })
      // A pickup should be felt, not just seen.
      navigator.vibrate?.(8)
    },
    [targetAt, measureTargets],
  )

  /** Attach on a tile's onPointerDown. */
  const startDrag = useCallback(
    (e: React.PointerEvent, id: string, label: string) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const touch = e.pointerType !== 'mouse'
      pending.current = { id, label, x: e.clientX, y: e.clientY, pointerId: e.pointerId, touch }
      if (touch) {
        holdTimer.current = window.setTimeout(() => {
          holdTimer.current = null
          const p = pending.current
          if (p) begin(p.x, p.y)
        }, HOLD_MS)
      }
    },
    [begin],
  )

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const p = pending.current
      if (!active.current && p) {
        const dx = e.clientX - p.x
        const dy = e.clientY - p.y
        const dist = Math.hypot(dx, dy)
        // Finger moved before the hold landed: that was a scroll, not a pickup.
        if (p.touch && dist > SCROLL_SLOP) return cancelPending()
        if (!p.touch && dist > MOUSE_SLOP) begin(e.clientX, e.clientY)
        if (!active.current) return
      }
      if (!active.current) return
      setDrag(d => (d ? { ...d, x: e.clientX, y: e.clientY, overId: targetAt(e.clientX, e.clientY) } : d))
    }

    const finish = (e: PointerEvent) => {
      const wasActive = active.current
      const target = wasActive ? targetAt(e.clientX, e.clientY) : null
      const id = pending.current?.id ?? null
      cancelPending()
      active.current = false
      setDrag(current => {
        const dropId = current?.id ?? id
        if (target && dropId) onDrop(dropId, target)
        return null
      })
    }

    const onCancel = () => {
      cancelPending()
      active.current = false
      setDrag(null)
    }

    // Non-passive: without preventDefault the page scrolls out from under the
    // tile the moment a finger moves.
    const blockScroll = (e: TouchEvent) => {
      if (active.current) e.preventDefault()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('touchmove', blockScroll, { passive: false })
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('touchmove', blockScroll)
    }
  }, [begin, cancelPending, onDrop, targetAt])

  return { drag, startDrag, dragging: drag !== null }
}
