import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import {
  addItem, addStroke, deleteItem, deleteItems, deleteStrokes, touchNote, uid, updateItem,
} from '../db/repo'
import { history } from './history'
import { bboxOf, itemHit, pointInPolygon, strokeHit, strokeInPolygon, translateStroke } from './geom'
import { drawStroke, isFlatPressure, livePath, setPressureSupport } from './render'
import { penActive, useUI } from '../state/store'
import { recorder, seekBus } from '../audio/recorder'
import { paintPaper } from '../templates'
import { canDraw, touchDraws } from './inputPolicy'
import { farEnough, penFilter, type PenFilter } from './assist'
import { HOLD_MS, HOLD_SLOP, applyShape, recogniseShape, type Recognised } from './shapes'
import { setUpdateBlocked } from '../updater'
import { Icon } from '../components/Icon'
import {
  HANDLES, type Bounds, type HandleId,
  anchorFor, angleFor, boundsCentre, clampToPage, handlePoint, rotateGripPoint, rotateItem,
  rotateStroke, scaleFor, scaleItem, scaleStroke, selectionBounds, snapAngle, ROTATE_ARM as rotateArm,
  flipItem, flipStroke, type Axis,
} from './transform'
import { clipboardCount, copySelection, pasteInto, subscribeClipboard } from './clipboard'
import type { Page, PageItem, Stroke } from '../types'

const bitmapCache = new Map<string, HTMLImageElement>()

function useBlobImage(key: string, blob?: Blob) {
  const [img, setImg] = useState<HTMLImageElement | null>(() => bitmapCache.get(key) ?? null)
  useEffect(() => {
    if (!blob) return
    const cached = bitmapCache.get(key)
    if (cached) {
      setImg(cached)
      return
    }
    const url = URL.createObjectURL(blob)
    const image = new Image()
    image.onload = () => {
      bitmapCache.set(key, image)
      setImg(image)
    }
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [key, blob])
  return img
}

function paintBackground(ctx: CanvasRenderingContext2D, page: Page, bg: HTMLImageElement | null) {
  if (page.background === 'pdf' && bg) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, page.width, page.height)
    ctx.drawImage(bg, 0, 0, page.width, page.height)
    return
  }
  // One renderer for editor, thumbnails and export, so they cannot drift.
  paintPaper(ctx, page.background, page.width, page.height)
}

/** Applies an item's own rotation to the context, about its centre. Every
 *  painter needs this and they must agree, or a rotated shape moves when the
 *  note is exported. */
function applyRotation(ctx: CanvasRenderingContext2D, item: PageItem) {
  if (!item.rotation) return
  const cx = item.x + item.w / 2
  const cy = item.y + item.h / 2
  ctx.translate(cx, cy)
  ctx.rotate(item.rotation)
  ctx.translate(-cx, -cy)
}

function drawShape(ctx: CanvasRenderingContext2D, item: PageItem, dim = false) {
  ctx.save()
  applyRotation(ctx, item)
  ctx.globalAlpha = dim ? 0.25 : 1
  ctx.strokeStyle = item.color ?? '#111418'
  ctx.fillStyle = item.color ?? '#111418'
  ctx.lineWidth = item.size ?? 3
  ctx.lineCap = 'round'
  const { x, y, w, h } = item
  if (item.kind === 'rect') {
    ctx.strokeRect(x, y, w, h)
  } else if (item.kind === 'ellipse') {
    ctx.beginPath()
    ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2)
    ctx.stroke()
  } else if (item.kind === 'line' || item.kind === 'arrow') {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + w, y + h)
    ctx.stroke()
    if (item.kind === 'arrow') {
      const a = Math.atan2(h, w)
      const head = 14 + (item.size ?? 3) * 2
      const tipX = x + w
      const tipY = y + h
      ctx.beginPath()
      ctx.moveTo(tipX, tipY)
      ctx.lineTo(tipX - head * Math.cos(a - 0.4), tipY - head * Math.sin(a - 0.4))
      ctx.lineTo(tipX - head * Math.cos(a + 0.4), tipY - head * Math.sin(a + 0.4))
      ctx.closePath()
      ctx.fill()
    }
  }
  ctx.restore()
}

/**
 * An Apple Pencil samples around 240 Hz, but the browser fires one pointermove
 * per animation frame and tucks the samples it skipped inside
 * getCoalescedEvents(). Reading only the event itself therefore discards most
 * of the pen data — which is exactly what makes web ink look faceted on fast
 * curves. Falls back to the event itself where the API is unavailable.
 */
function coalescedSamples(e: React.PointerEvent): PointerEvent[] {
  const native = e.nativeEvent
  const coalesced = native.getCoalescedEvents?.()
  return coalesced && coalesced.length ? coalesced : [native]
}

/** Where the browser thinks the pen is heading. Rendering this tail hides a
 *  frame or two of latency so the ink keeps up with the nib. Never persisted. */
function predictedSamples(e: React.PointerEvent): PointerEvent[] {
  return e.nativeEvent.getPredictedEvents?.() ?? []
}

interface Props {
  page: Page
  active: boolean
  onFocus: () => void
}

type Gesture =
  | { kind: 'none' }
  | { kind: 'draw'; points: number[]; isPen: boolean; startMs: number | null; filter: PenFilter; held: Recognised | null }
  | { kind: 'erase'; ids: Set<string>; itemIds: Set<string> }
  | { kind: 'shape'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'lasso'; poly: number[] }
  | { kind: 'move'; lastX: number; lastY: number; moved: boolean }
  | { kind: 'scale'; handle: HandleId; bounds: Bounds; k: number }
  | { kind: 'rotate'; bounds: Bounds; angle: number }
  | { kind: 'pan'; lastX: number; lastY: number; vx: number; vy: number; at: number }

export function PageCanvas({ page, active, onFocus }: Props) {
  const baseRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture>({ kind: 'none' })
  /**
   * Which pointer owns the gesture in progress.
   *
   * There is one gesture slot and a hand has several contacts. A palm or a
   * second finger landing mid-stroke used to overwrite the slot outright, which
   * orphaned the stroke the pen was in the middle of: the pen kept reporting,
   * the events went to a gesture that was no longer its own, and writing simply
   * stopped working until something reset it. That is the "pen stops
   * registering after a few seconds, tap around and it comes back" bug — it
   * arrives exactly when a resting hand settles onto the glass.
   */
  const owner = useRef<number | null>(null)
  const eraseBuffer = useRef<Stroke[]>([])
  /** Predicted tail for the in-flight stroke: painted, never saved. */
  const predicted = useRef<number[]>([])
  const liveRaf = useRef<number | null>(null)
  const inertiaRaf = useRef<number | null>(null)
  const scrollerRef = useRef<HTMLElement | null>(null)
  // Snapshot of what a move or resize started from. A resize must always be
  // computed from this rather than from the current geometry: scaling the
  // already-scaled data on every pointer move compounds, so a slow drag and a
  // fast one over the same distance would end up different sizes.
  const moveOrigin = useRef<{ strokes: Stroke[]; items: PageItem[] } | null>(null)

  const {
    tool, penColor, penSize, highlightColor, highlightSize, eraserSize, zoom,
    playheadMs, selection, setSelection, clearSelection, setTool,
    fingerDraws, markPenSeen, settings, notifyRejected, setStylusPressure,
  } = useUI()

  // Apply what we already know about this device's stylus before the first
  // stroke of the session is drawn.
  useEffect(() => {
    if (settings.stylusPressure !== 'unknown') setPressureSupport(settings.stylusPressure)
  }, [settings.stylusPressure])

  // sortBy('createdAt'), not toArray(): Dexie returns rows in primary-key order,
  // and the primary key is a uuid, so plain toArray() gives essentially random
  // z-order — a highlighter could land on top of ink drawn after it, and the
  // editor could disagree with the exported PDF. Draw order is creation order.
  const strokes = useLiveQuery(() => db.strokes.where('pageId').equals(page.id).sortBy('createdAt'), [page.id]) ?? []
  const items = useLiveQuery(() => db.items.where('pageId').equals(page.id).toArray(), [page.id]) ?? []
  const bg = useBlobImage(`pdf:${page.id}`, page.pdfBitmap)

  const [editingText, setEditingText] = useState<string | null>(null)

  const renderScale = useMemo(
    () => Math.min(2, Math.max(1, zoom * (window.devicePixelRatio || 1))),
    [zoom],
  )

  const imageItems = items.filter(i => i.kind === 'image')
  const textItems = items.filter(i => i.kind === 'text')
  const shapeItems = items.filter(i => i.kind !== 'image' && i.kind !== 'text')

  // Keep decoded bitmaps for image items around so redraws stay cheap.
  const [imageMap, setImageMap] = useState<Record<string, HTMLImageElement>>({})
  useEffect(() => {
    let cancelled = false
    const pending = imageItems.filter(i => i.blob && !imageMap[i.id])
    if (!pending.length) return
    Promise.all(
      pending.map(
        i =>
          new Promise<[string, HTMLImageElement] | null>(resolve => {
            const url = URL.createObjectURL(i.blob!)
            const img = new Image()
            img.onload = () => resolve([i.id, img])
            img.onerror = () => resolve(null)
            img.src = url
          }),
      ),
    ).then(loaded => {
      if (cancelled) return
      const next: Record<string, HTMLImageElement> = {}
      for (const entry of loaded) if (entry) next[entry[0]] = entry[1]
      if (Object.keys(next).length) setImageMap(m => ({ ...m, ...next }))
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageItems.map(i => i.id).join(',')])

  /** What the base canvas currently shows. If only new strokes have been
   *  appended since, we draw those alone instead of repainting the whole page —
   *  otherwise every pen stroke costs a full redraw of every earlier stroke,
   *  which turns into visible lag by the end of a long lecture. */
  const painted = useRef<{ sig: string; ids: string[] }>({ sig: '', ids: [] })

  const redraw = useCallback(() => {
    const canvas = baseRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const selStrokes = new Set(selection.strokeIds)
    const selItems = new Set(selection.itemIds)
    const strokeIds = strokes.map(s => s.id)

    // Anything outside the stroke list that changes forces a full repaint.
    const sig = JSON.stringify([
      page.id, page.background, page.width, page.height, renderScale, playheadMs,
      Boolean(bg), selection.strokeIds, selection.itemIds,
      shapeItems.map(i => `${i.id}:${i.x}:${i.y}:${i.w}:${i.h}`),
      imageItems.map(i => `${i.id}:${i.x}:${i.y}:${i.w}:${i.h}:${imageMap[i.id] ? 1 : 0}`),
    ])

    const prev = painted.current
    const appendOnly =
      sig === prev.sig &&
      strokeIds.length > prev.ids.length &&
      prev.ids.every((id, i) => strokeIds[i] === id)

    if (appendOnly) {
      ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0)
      for (let i = prev.ids.length; i < strokes.length; i++) {
        const s = strokes[i]
        const future = playheadMs !== null && s.audioStart !== null && s.audioStart > playheadMs
        drawStroke(ctx, s, { dim: future, highlight: selStrokes.has(s.id) })
      }
      painted.current = { sig, ids: strokeIds }
      return
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.scale(renderScale, renderScale)
    paintBackground(ctx, page, bg)

    for (const item of imageItems) {
      const img = imageMap[item.id]
      if (!img) continue
      ctx.save()
      applyRotation(ctx, item)
      ctx.drawImage(img, item.x, item.y, item.w, item.h)
      ctx.restore()
    }

    // Shapes before ink, matching compose.ts, so handwriting always sits on top
    // and an append-only repaint can never slide a stroke under a shape.
    for (const item of shapeItems) {
      const future = playheadMs !== null && item.audioStart !== null && item.audioStart > playheadMs
      drawShape(ctx, item, future)
      if (selItems.has(item.id)) {
        ctx.save()
        ctx.strokeStyle = '#ffb703'
        ctx.setLineDash([6, 4])
        ctx.strokeRect(item.x - 4, item.y - 4, item.w + 8, item.h + 8)
        ctx.restore()
      }
    }

    for (const s of strokes) {
      // During replay, ink that has not been written yet stays ghosted.
      const future = playheadMs !== null && s.audioStart !== null && s.audioStart > playheadMs
      drawStroke(ctx, s, { dim: future, highlight: selStrokes.has(s.id) })
    }

    painted.current = { sig, ids: strokeIds }
  }, [page, bg, strokes, shapeItems, imageItems, imageMap, playheadMs, selection, renderScale])

  useEffect(() => {
    redraw()
  }, [redraw])

  // A pending hold must not fire into a page that has been unmounted.
  useEffect(() => cancelHold, [])

  // ---------------------------------------------------------- coordinates

  const toPage = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const rect = wrapRef.current!.getBoundingClientRect()
      return {
        x: ((e.clientX - rect.left) / rect.width) * page.width,
        y: ((e.clientY - rect.top) / rect.height) * page.height,
      }
    },
    [page.width, page.height],
  )

  /** The live overlay is a second full-page buffer — at renderScale 2 that is
   *  ~35 MB per page. Only one gesture can be in flight at a time, so it is
   *  sized on pointerdown and released on pointerup rather than sitting
   *  allocated on every mounted page. */
  const liveCtx = () => {
    const c = liveRef.current
    if (!c) return null
    const w = Math.round(page.width * renderScale)
    const h = Math.round(page.height * renderScale)
    if (c.width !== w || c.height !== h) {
      c.width = w
      c.height = h
    }
    const ctx = c.getContext('2d')
    if (!ctx) return null
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.scale(renderScale, renderScale)
    return ctx
  }

  /**
   * Live ink is repainted once per animation frame, not once per sample.
   * Capturing every coalesced point multiplies the event rate several times
   * over, and rebuilding the stroke outline on each one would spend the gain
   * straight back. One coalesced batch in, one paint out.
   */
  const scheduleLivePaint = () => {
    if (liveRaf.current !== null) return
    liveRaf.current = requestAnimationFrame(() => {
      liveRaf.current = null
      const g = gesture.current
      if (g.kind !== 'draw') return
      const ctx = liveCtx()
      if (!ctx) return
      ctx.save()
      if (tool === 'highlighter') {
        ctx.globalCompositeOperation = 'multiply'
        ctx.globalAlpha = 0.32
      }
      ctx.fillStyle = inkColor
      // Once a hold has been recognised the preview switches to the clean
      // shape, so the change is visible while the pen is still down and can be
      // rejected by simply moving again.
      const pts = g.held
        ? applyShape(g.points, g.held)
        : predicted.current.length
          ? g.points.concat(predicted.current)
          : g.points
      ctx.fill(livePath(pts, tool === 'highlighter' ? 'highlighter' : 'pen', inkSize, g.isPen))
      ctx.restore()
    })
  }

  /**
   * Hold-to-shape.
   *
   * Keeping the pen still says "I meant a shape"; moving again says "no". The
   * timer is re-armed on every sample, so it only ever fires after a genuine
   * pause, and the recognised result is previewed rather than committed —
   * moving the pen throws it away and the raw ink is what gets saved.
   */
  const holdTimer = useRef<number | null>(null)
  const holdAt = useRef<{ x: number; y: number } | null>(null)

  const cancelHold = () => {
    if (holdTimer.current !== null) {
      window.clearTimeout(holdTimer.current)
      holdTimer.current = null
    }
    holdAt.current = null
  }

  const armHold = (x: number, y: number) => {
    const from = holdAt.current
    // Still within the slop of where the timer was armed: let it run rather
    // than restarting it, or a stylus that trembles could never finish a hold.
    if (from && Math.hypot(x - from.x, y - from.y) <= HOLD_SLOP && holdTimer.current !== null) return
    cancelHold()
    if (!settings.shapeAssist) return
    holdAt.current = { x, y }
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = null
      const g = gesture.current
      if (g.kind !== 'draw' || g.held) return
      const shape = recogniseShape(g.points)
      if (!shape) return
      g.held = shape
      // Straight to the canvas: the pen has not moved, so nothing else is
      // going to schedule a repaint.
      predicted.current = []
      scheduleLivePaint()
    }, HOLD_MS)
  }

  const clearLive = () => {
    if (liveRaf.current !== null) {
      cancelAnimationFrame(liveRaf.current)
      liveRaf.current = null
    }
    predicted.current = []
    const c = liveRef.current
    if (!c) return
    // Setting either dimension to 0 frees the backing store outright.
    c.width = 0
    c.height = 0
  }

  // -------------------------------------------------------------- gestures

  const inkColor = tool === 'highlighter' ? highlightColor : penColor
  const inkSize = tool === 'highlighter' ? highlightSize : penSize

  // A highlighter is a wide flat band; nobody is reading its edge for tremor,
  // and the filter would only cost it lag. The assist is for writing.
  const assistLevel = tool === 'highlighter' ? 'off' : settings.assist

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'pen') markPenSeen()
    if (e.pointerType === 'mouse' && e.button !== 0) return

    // A gesture already in progress keeps the page until it finishes. The one
    // exception is a pen arriving while a finger is panning: the pen is always
    // what the person means, so it takes over.
    if (owner.current !== null && owner.current !== e.pointerId) {
      const stealable = gesture.current.kind === 'pan' && e.pointerType === 'pen'
      if (!stealable) return
      gesture.current = { kind: 'none' }
    }

    const { x, y } = toPage(e)

    // Replay mode: tapping ink jumps the recording to when it was written.
    if (playheadMs !== null && (tool === 'select' || tool === 'hand')) {
      const hit = [...strokes].reverse().find(s => s.audioStart !== null && strokeHit(s, x, y, 8))
      if (hit) {
        seekBus.emit(hit.audioStart!)
        return
      }
    }

    // Palm rejection now asks one pure function, which also knows about
    // contact size — the only signal available when a stylus reports itself as
    // an ordinary touch, as many non-Apple styluses do.
    const verdict = canDraw(
      { pointerType: e.pointerType, width: e.width, height: e.height },
      { mode: settings.touchMode, penActive: penActive() },
    )
    if (!verdict.draw) {
      // A palm does nothing whatsoever: not ink, not scrolling either (which is
      // what made the page creep while a hand rested on it), and not the
      // browser's own idea of what a drag means. Without the preventDefault
      // the contact was merely ignored by us and still handled by iOS, which
      // ran it as a text selection and washed the page blue.
      if (verdict.reason === 'palm') {
        e.preventDefault()
        return
      }
      // A finger that is not drawing is how you scroll, now that the browser
      // is no longer allowed to.
      if (e.pointerType === 'touch') {
        // Capture, or the gesture dies the moment the page scrolls far enough
        // that the finger is no longer over this page element.
        try {
          ;(e.target as Element).setPointerCapture?.(e.pointerId)
        } catch {
          /* capture is an optimisation, not a requirement */
        }
        owner.current = e.pointerId
        gesture.current = { kind: 'pan', lastX: e.clientX, lastY: e.clientY, vx: 0, vy: 0, at: performance.now() }
        return
      }
      if (verdict.reason === 'stylus-only') notifyRejected()
      return
    }
    if (tool === 'hand') return

    // Stylus eraser tip / barrel button: erase without changing tools.
    const eraserTip = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0)

    owner.current = e.pointerId
    scrollerRef.current ??= wrapRef.current?.closest('.scroller') ?? null
    if (inertiaRaf.current !== null) {
      cancelAnimationFrame(inertiaRaf.current)
      inertiaRaf.current = null
    }
    // Hold off any pending app update until the stroke is finished.
    setUpdateBlocked(true)
    onFocus()
    try {
      // Throws if the pointer is already gone; the gesture must survive that.
      ;(e.target as Element).setPointerCapture?.(e.pointerId)
    } catch {
      /* capture is an optimisation, not a requirement */
    }

    if (eraserTip) {
      gesture.current = { kind: 'erase', ids: new Set(), itemIds: new Set() }
      eraseBuffer.current = []
      handleErase(x, y)
    } else if (tool === 'pen' || tool === 'highlighter') {
      const isPen = e.pointerType === 'pen'
      gesture.current = {
        kind: 'draw',
        points: [x, y, isPen ? e.pressure || 0.5 : 0.5, 0],
        isPen,
        startMs: recorder.currentMs(page.noteId),
        // A fresh filter per stroke. Carrying one across a pen lift would drag
        // the start of each letter back towards the end of the last.
        filter: penFilter(assistLevel),
        held: null,
      }
      armHold(x, y)
    } else if (tool === 'eraser') {
      gesture.current = { kind: 'erase', ids: new Set(), itemIds: new Set() }
      eraseBuffer.current = []
      handleErase(x, y)
    } else if (tool === 'rect' || tool === 'ellipse' || tool === 'line' || tool === 'arrow') {
      gesture.current = { kind: 'shape', x0: x, y0: y, x1: x, y1: y }
    } else if (tool === 'text') {
      createTextBox(x, y)
    } else if (tool === 'select') {
      const insideSelection =
        selection.strokeIds.some(id => {
          const s = strokes.find(v => v.id === id)
          return s && strokeHit(s, x, y, 10)
        }) ||
        selection.itemIds.some(id => {
          const i = items.find(v => v.id === id)
          return i && itemHit(i, x, y, 10)
        })
      if (insideSelection) {
        moveOrigin.current = {
          strokes: strokes.filter(s => selection.strokeIds.includes(s.id)),
          items: items.filter(i => selection.itemIds.includes(i.id)),
        }
        gesture.current = { kind: 'move', lastX: x, lastY: y, moved: false }
      } else {
        clearSelection()
        gesture.current = { kind: 'lasso', poly: [x, y] }
      }
    }
  }

  const handleErase = (x: number, y: number) => {
    const g = gesture.current
    if (g.kind !== 'erase') return
    for (const s of strokes) {
      if (!g.ids.has(s.id) && strokeHit(s, x, y, eraserSize)) {
        g.ids.add(s.id)
        eraseBuffer.current.push(s)
      }
    }
    for (const i of shapeItems) {
      if (!g.itemIds.has(i.id) && itemHit(i, x, y, eraserSize)) g.itemIds.add(i.id)
    }
    // Ghost the doomed strokes immediately so erasing feels instant.
    const ctx = liveCtx()
    if (ctx) {
      ctx.save()
      ctx.globalCompositeOperation = 'source-over'
      ctx.strokeStyle = 'rgba(255,80,80,0.55)'
      ctx.lineWidth = 2
      for (const id of g.ids) {
        const s = strokes.find(v => v.id === id)
        if (s) ctx.strokeRect(s.bbox[0], s.bbox[1], s.bbox[2] - s.bbox[0], s.bbox[3] - s.bbox[1])
      }
      ctx.restore()
      ctx.beginPath()
      ctx.arc(x, y, eraserSize, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(0,0,0,0.4)'
      ctx.stroke()
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    // Another contact's movement is not this gesture's movement.
    if (owner.current !== null && owner.current !== e.pointerId) return
    const g = gesture.current
    if (g.kind === 'none') return
    const { x, y } = toPage(e)

    if (g.kind === 'draw') {
      const t = g.startMs === null ? 0 : (recorder.currentMs(page.noteId) ?? g.startMs) - g.startMs

      // Every sample the pen actually produced, not just the one the browser
      // chose to surface this frame.
      for (const sample of coalescedSamples(e)) {
        const raw = toPage(sample)
        // Steadied before it is stored, not after, so what appears under the
        // nib while writing is exactly what gets saved.
        const p = g.filter.step(raw.x, raw.y, sample.timeStamp || performance.now())
        const n = g.points.length
        const dx = p.x - g.points[n - 4]
        const dy = p.y - g.points[n - 3]
        // Sub-pixel dedup only when the assist is off. With it on, a stylus
        // sitting still still reports, and every one of those samples carries
        // its own error — keeping them blots the pause and hands the outline
        // generator a knot of contradictory points to interpolate through.
        const gate = assistLevel === 'off' ? 0.02 : undefined
        if (gate !== undefined ? dx * dx + dy * dy < gate : !farEnough(g.points, p.x, p.y)) continue
        g.points.push(p.x, p.y, g.isPen ? sample.pressure || 0.5 : 0.5, t)
      }

      // Where the pen is about to be. Drawn so the ink appears to keep up with
      // the nib, never stored — predictions are guesses and must not end up in
      // the saved stroke.
      predicted.current = []
      if (assistLevel === 'off') {
        for (const sample of predictedSamples(e)) {
          const p = toPage(sample)
          predicted.current.push(p.x, p.y, g.isPen ? sample.pressure || 0.5 : 0.5, t)
        }
      }
      // With the assist on there is no prediction. A prediction is the raw,
      // unfiltered pen: drawing it on the end of a steadied stroke puts the
      // wobble back at the one place the eye is actually looking.

      scheduleLivePaint()
    } else if (g.kind === 'pan') {
      const el = scrollerRef.current
      const now = performance.now()
      const dx = e.clientX - g.lastX
      const dy = e.clientY - g.lastY
      const dt = Math.max(1, now - g.at)
      if (el) {
        el.scrollLeft -= dx
        el.scrollTop -= dy
      }
      // Exponential smoothing, so a flick reads as intent and a wobble does not.
      g.vx = g.vx * 0.7 + (dx / dt) * 0.3
      g.vy = g.vy * 0.7 + (dy / dt) * 0.3
      g.lastX = e.clientX
      g.lastY = e.clientY
      g.at = now
    } else if (g.kind === 'erase') {
      handleErase(x, y)
    } else if (g.kind === 'shape') {
      g.x1 = x
      g.y1 = y
      const ctx = liveCtx()
      if (ctx) {
        drawShape(ctx, {
          id: 'preview', pageId: page.id, noteId: page.noteId,
          kind: tool as PageItem['kind'],
          x: g.x0, y: g.y0, w: g.x1 - g.x0, h: g.y1 - g.y0,
          color: penColor, size: penSize, createdAt: 0, audioStart: null,
        })
      }
    } else if (g.kind === 'lasso') {
      g.poly.push(x, y)
      const ctx = liveCtx()
      if (ctx) {
        ctx.beginPath()
        ctx.moveTo(g.poly[0], g.poly[1])
        for (let i = 2; i < g.poly.length; i += 2) ctx.lineTo(g.poly[i], g.poly[i + 1])
        ctx.closePath()
        ctx.setLineDash([8, 6])
        ctx.strokeStyle = '#2f6fed'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.fillStyle = 'rgba(47,111,237,0.08)'
        ctx.fill()
      }
    } else if (g.kind === 'move') {
      const dx = x - g.lastX
      const dy = y - g.lastY
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return
      g.lastX = x
      g.lastY = y
      g.moved = true
      void (async () => {
        const moved = strokes
          .filter(s => selection.strokeIds.includes(s.id))
          .map(s => translateStroke(s, dx, dy))
        if (moved.length) await db.strokes.bulkPut(moved)
        for (const id of selection.itemIds) {
          const it = items.find(v => v.id === id)
          if (it) await db.items.update(id, { x: it.x + dx, y: it.y + dy })
        }
      })()
    }
  }

  const onPointerUp = async (e: React.PointerEvent) => {
    // A palm lifting must not end the stroke the pen is still drawing.
    if (owner.current !== null && owner.current !== e.pointerId) return
    owner.current = null
    cancelHold()
    const g = gesture.current
    gesture.current = { kind: 'none' }
    clearLive()
    setUpdateBlocked(false)

    if (g.kind === 'pan') {
      // Native scrolling had momentum; taking it over means providing it.
      const el = scrollerRef.current
      let { vx, vy } = g
      if (el && Math.hypot(vx, vy) > 0.05) {
        const glide = () => {
          vx *= 0.94
          vy *= 0.94
          el.scrollLeft -= vx * 16
          el.scrollTop -= vy * 16
          if (Math.hypot(vx, vy) > 0.02) inertiaRaf.current = requestAnimationFrame(glide)
        }
        inertiaRaf.current = requestAnimationFrame(glide)
      }
      return
    }

    if (g.kind === 'draw') {
      if (g.points.length < 8) {
        // A tap still deserves a dot.
        g.points.push(g.points[0] + 0.6, g.points[1] + 0.6, g.points[2], g.points[3])
      }
      // A hold that was still standing when the pen lifted is what gets saved.
      const points = g.held ? applyShape(g.points, g.held) : g.points
      const stroke: Stroke = {
        id: uid(),
        pageId: page.id,
        noteId: page.noteId,
        tool: tool === 'highlighter' ? 'highlighter' : 'pen',
        color: inkColor,
        size: inkSize,
        points,
        bbox: bboxOf(points, inkSize),
        createdAt: Date.now(),
        audioStart: g.startMs,
        audioEnd: g.startMs === null ? null : g.startMs + points[points.length - 1],
      }
      // Decide once whether this stylus really measures pressure. A device that
      // reports the same value for every sample of a whole stroke is faking it,
      // and trusting it produces a uniformly thin, lifeless line.
      // Deliberately g.points and not the rebuilt shape: applyShape flattens
      // pressure to one value, which would read as a faking stylus every time.
      if (g.isPen && settings.stylusPressure === 'unknown' && g.points.length >= 8 * 4) {
        const verdict = isFlatPressure(g.points) ? 'flat' : 'real'
        setPressureSupport(verdict)
        setStylusPressure(verdict)
      }

      await addStroke(stroke)
      history.push({ kind: 'strokes.add', strokes: [stroke] })
    } else if (g.kind === 'erase') {
      const removedItems = items.filter(i => g.itemIds.has(i.id))
      // Through the repo, not straight at the table: erasing has to record the
      // deletion as well as perform it, or the next sync pull hands the ink
      // back because it cannot tell a deletion from a device that is behind.
      if (eraseBuffer.current.length) {
        await deleteStrokes([...g.ids])
        history.push({ kind: 'strokes.remove', strokes: eraseBuffer.current })
      }
      if (removedItems.length) {
        await deleteItems(removedItems.map(i => i.id))
        history.push({ kind: 'items.remove', items: removedItems })
      }
      eraseBuffer.current = []
    } else if (g.kind === 'shape') {
      const w = g.x1 - g.x0
      const h = g.y1 - g.y0
      if (Math.abs(w) > 4 || Math.abs(h) > 4) {
        const item: PageItem = {
          id: uid(),
          pageId: page.id,
          noteId: page.noteId,
          kind: tool as PageItem['kind'],
          x: g.x0, y: g.y0, w, h,
          color: penColor,
          size: penSize,
          createdAt: Date.now(),
          audioStart: recorder.currentMs(page.noteId),
        }
        await addItem(item)
        history.push({ kind: 'items.add', items: [item] })
      }
    } else if (g.kind === 'lasso') {
      if (g.poly.length >= 6) {
        const strokeIds = strokes.filter(s => strokeInPolygon(s, g.poly)).map(s => s.id)
        const itemIds = items
          .filter(i => pointInPolygon(i.x + i.w / 2, i.y + i.h / 2, g.poly))
          .map(i => i.id)
        setSelection({ strokeIds, itemIds })
      }
    } else if (g.kind === 'move' && g.moved && moveOrigin.current) {
      // Items go through here too now. Dragging a shape or an image used to
      // record nothing at all, so undo skipped straight past it.
      const origin = moveOrigin.current
      moveOrigin.current = null
      await commitSelectionEdit(origin)
    }
  }

  // ------------------------------------------------------------ text boxes

  const createTextBox = async (x: number, y: number) => {
    const item: PageItem = {
      id: uid(),
      pageId: page.id,
      noteId: page.noteId,
      kind: 'text',
      x: Math.max(0, x - 4),
      y: Math.max(0, y - 16),
      w: 420,
      h: 60,
      text: '',
      fontSize: 28,
      color: penColor,
      createdAt: Date.now(),
      audioStart: recorder.currentMs(page.noteId),
    }
    await addItem(item)
    history.push({ kind: 'items.add', items: [item] })
    setEditingText(item.id)
    setTool('select')
  }

  // The box drawn around a selection, and the thing its handles resize. Derived
  // from live data rather than stored, so it follows the ink when the selection
  // is dragged and shrinks with it as it is resized.
  const selBounds = useMemo(
    () =>
      selectionBounds(
        strokes.filter(v => selection.strokeIds.includes(v.id)),
        items.filter(v => selection.itemIds.includes(v.id)),
      ),
    [strokes, items, selection],
  )

  const beginScale = (handle: HandleId) => (e: React.PointerEvent) => {
    if (!selBounds) return
    // The handles sit above the input layer, so this must not also reach the
    // canvas underneath and start a fresh lasso on top of the selection.
    e.stopPropagation()
    e.preventDefault()
    try {
      ;(e.target as Element).setPointerCapture?.(e.pointerId)
    } catch {
      /* capture is an optimisation, not a requirement */
    }
    setUpdateBlocked(true)
    moveOrigin.current = {
      strokes: strokes.filter(v => selection.strokeIds.includes(v.id)),
      items: items.filter(v => selection.itemIds.includes(v.id)),
    }
    owner.current = e.pointerId
    gesture.current = { kind: 'scale', handle, bounds: selBounds, k: 1 }
  }

  const dragScale = (e: React.PointerEvent) => {
    const g = gesture.current
    if (owner.current !== null && owner.current !== e.pointerId) return
    if (g.kind !== 'scale' || !moveOrigin.current) return
    e.stopPropagation()
    const { x, y } = toPage(e)
    const k = clampToPage(
      g.bounds, g.handle, scaleFor(g.bounds, g.handle, x, y), page.width, page.height,
    )
    if (Math.abs(k - g.k) < 0.002) return
    g.k = k
    const a = anchorFor(g.bounds, g.handle)
    const origin = moveOrigin.current
    void (async () => {
      const scaled = origin.strokes.map(v => scaleStroke(v, a.x, a.y, k))
      if (scaled.length) await db.strokes.bulkPut(scaled)
      for (const it of origin.items) {
        const next = scaleItem(it, a.x, a.y, k)
        await db.items.update(it.id, {
          x: next.x, y: next.y, w: next.w, h: next.h,
          fontSize: next.fontSize, size: next.size,
        })
      }
    })()
  }

  const endScale = async (e: React.PointerEvent) => {
    const g = gesture.current
    if (g.kind !== 'scale') return
    e.stopPropagation()
    owner.current = null
    gesture.current = { kind: 'none' }
    setUpdateBlocked(false)
    const origin = moveOrigin.current
    moveOrigin.current = null
    if (!origin || g.k === 1) return
    await commitSelectionEdit(origin)
  }

  // Subscribed rather than read once: the clipboard is filled from whichever
  // page is on screen, and every other page has to notice.
  const [clipCount, setClipCount] = useState(clipboardCount)
  useEffect(() => subscribeClipboard(() => setClipCount(clipboardCount())), [])

  // Ctrl/Cmd+C and Ctrl/Cmd+V, for whoever has a keyboard attached. Bound on
  // the active page only, so two mounted pages cannot both answer one press.
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      const target = e.target as HTMLElement | null
      // Never steal the shortcut from a text box or the search field.
      if (target?.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
      const key = e.key.toLowerCase()
      if (key === 'c' && (selection.strokeIds.length || selection.itemIds.length)) {
        e.preventDefault()
        onCopy()
      } else if (key === 'v' && clipboardCount()) {
        e.preventDefault()
        void onPaste()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const beginRotate = (e: React.PointerEvent) => {
    if (!selBounds) return
    e.stopPropagation()
    e.preventDefault()
    try {
      ;(e.target as Element).setPointerCapture?.(e.pointerId)
    } catch {
      /* capture is an optimisation, not a requirement */
    }
    setUpdateBlocked(true)
    moveOrigin.current = {
      strokes: strokes.filter(v => selection.strokeIds.includes(v.id)),
      items: items.filter(v => selection.itemIds.includes(v.id)),
    }
    owner.current = e.pointerId
    gesture.current = { kind: 'rotate', bounds: selBounds, angle: 0 }
  }

  const dragRotate = (e: React.PointerEvent) => {
    const g = gesture.current
    if (owner.current !== null && owner.current !== e.pointerId) return
    if (g.kind !== 'rotate' || !moveOrigin.current) return
    e.stopPropagation()
    const { x, y } = toPage(e)
    const angle = snapAngle(angleFor(g.bounds, x, y))
    if (Math.abs(angle - g.angle) < 0.004) return
    g.angle = angle
    // Always from the snapshot, never from the already-rotated rows: applying
    // a delta each frame accumulates, so a slow sweep and a fast one over the
    // same arc would not end at the same angle.
    const c = boundsCentre(g.bounds)
    const origin = moveOrigin.current
    void (async () => {
      const turned = origin.strokes.map(v => rotateStroke(v, c.x, c.y, angle))
      if (turned.length) await db.strokes.bulkPut(turned)
      for (const it of origin.items) {
        const next = rotateItem(it, c.x, c.y, angle)
        await db.items.update(it.id, { x: next.x, y: next.y, rotation: next.rotation })
      }
    })()
  }

  const endRotate = async (e: React.PointerEvent) => {
    const g = gesture.current
    if (g.kind !== 'rotate') return
    e.stopPropagation()
    owner.current = null
    gesture.current = { kind: 'none' }
    setUpdateBlocked(false)
    const origin = moveOrigin.current
    moveOrigin.current = null
    if (!origin || g.angle === 0) return
    await commitSelectionEdit(origin)
  }

  const onFlip = async (axis: Axis) => {
    if (!selBounds) return
    const origin = {
      strokes: strokes.filter(v => selection.strokeIds.includes(v.id)),
      items: items.filter(v => selection.itemIds.includes(v.id)),
    }
    if (!origin.strokes.length && !origin.items.length) return
    const flipped = origin.strokes.map(v => flipStroke(v, selBounds, axis))
    if (flipped.length) await db.strokes.bulkPut(flipped)
    for (const it of origin.items) {
      const next = flipItem(it, selBounds, axis)
      await db.items.update(it.id, { x: next.x, y: next.y, rotation: next.rotation })
    }
    await commitSelectionEdit(origin)
  }

  const onCopy = () => {
    copySelection(
      strokes.filter(v => selection.strokeIds.includes(v.id)),
      items.filter(v => selection.itemIds.includes(v.id)),
    )
  }

  const onPaste = async (at?: { x: number; y: number }) => {
    const result = await pasteInto(page.id, page.noteId, at)
    if (!result) return
    history.push({
      kind: 'selection.add',
      strokes: result.strokes.length ? result.strokes : undefined,
      items: result.items.length ? result.items : undefined,
    })
    // Land on the pasted copy, not the original: the next thing anyone does
    // with a paste is move it somewhere.
    setSelection({
      strokeIds: result.strokes.map(v => v.id),
      itemIds: result.items.map(v => v.id),
    })
    await touchNote(page.noteId)
  }

  /** Records a move or resize as ONE undo step, however many things it moved. */
  const commitSelectionEdit = async (origin: { strokes: Stroke[]; items: PageItem[] }) => {
    const strokesAfter = origin.strokes.length
      ? ((await db.strokes.bulkGet(origin.strokes.map(v => v.id))).filter(Boolean) as Stroke[])
      : []
    const itemsAfter = origin.items.length
      ? ((await db.items.bulkGet(origin.items.map(v => v.id))).filter(Boolean) as PageItem[])
      : []
    if (!strokesAfter.length && !itemsAfter.length) return
    history.push({
      kind: 'selection.update',
      strokes: strokesAfter.length ? { before: origin.strokes, after: strokesAfter } : undefined,
      items: itemsAfter.length ? { before: origin.items, after: itemsAfter } : undefined,
    })
  }

  const cssWidth = page.width * zoom
  const cssHeight = page.height * zoom

  return (
    <div
      ref={wrapRef}
      className={`page ${active ? 'page-active' : ''}`}
      style={{ width: cssWidth, height: cssHeight }}
    >
      <canvas
        ref={baseRef}
        width={Math.round(page.width * renderScale)}
        height={Math.round(page.height * renderScale)}
        style={{ width: cssWidth, height: cssHeight }}
      />
      <canvas
        ref={liveRef}
        className="live"
        width={0}
        height={0}
        style={{ width: cssWidth, height: cssHeight }}
      />
      <div
        className="page-input"
        style={{
          // 'none' whenever a drawing tool is active, because touch-action
          // cannot tell a pen from a finger: allowing pan here let the browser
          // claim the pen's drag as a scroll, so writing worked exactly once
          // and every stroke after it scrolled the page instead. Fingers get
          // their scrolling back through the pan gesture below, and a resting
          // palm now moves nothing at all.
          touchAction: tool === 'hand' ? 'pan-x pan-y' : 'none',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      {/* Paste with nothing selected. Without this the only way back to the
          clipboard was to lasso something first, which is a strange thing to
          have to do to paste onto an empty page. */}
      {tool === 'select' && !selBounds && active && clipCount > 0 && (
        <div className="sel-actions page-paste" style={{ top: 12 }}>
          <button onClick={() => void onPaste()} title="Paste onto this page">
            Paste {clipCount} item{clipCount === 1 ? '' : 's'}
          </button>
        </div>
      )}
      {tool === 'select' && selBounds && (
        <div
          className="sel-box"
          style={{
            left: selBounds.x * zoom,
            top: selBounds.y * zoom,
            width: selBounds.w * zoom,
            height: selBounds.h * zoom,
          }}
        >
          {HANDLES.map(h => {
            const p = handlePoint(selBounds, h)
            return (
              <div
                key={h}
                className={`sel-handle sel-${h}`}
                style={{ left: (p.x - selBounds.x) * zoom, top: (p.y - selBounds.y) * zoom }}
                onPointerDown={beginScale(h)}
                onPointerMove={dragScale}
                onPointerUp={endScale}
                onPointerCancel={endScale}
              />
            )
          })}
          {/* On an arm above the box, the way every app that rotates anything
              does it: far enough from the corners that a fingertip cannot take
              the wrong one, and clearly not part of the outline. */}
          <div
            className="sel-arm"
            style={{
              left: (selBounds.w / 2) * zoom,
              top: -rotateArm * zoom,
              height: rotateArm * zoom,
            }}
          />
          <div
            className="sel-handle sel-rotate"
            style={{
              left: (rotateGripPoint(selBounds).x - selBounds.x) * zoom,
              top: (rotateGripPoint(selBounds).y - selBounds.y) * zoom,
            }}
            title="Drag to rotate"
            onPointerDown={beginRotate}
            onPointerMove={dragRotate}
            onPointerUp={endRotate}
            onPointerCancel={endRotate}
          >
            <Icon name="rotate" size={13} />
          </div>
          <div className="sel-actions" style={{ top: (selBounds.h + 10) * zoom }}>
            <button onClick={() => void onFlip('x')} title="Flip left to right" aria-label="Flip horizontally">
              <Icon name="flipH" size={16} />
            </button>
            <button onClick={() => void onFlip('y')} title="Flip top to bottom" aria-label="Flip vertically">
              <Icon name="flipV" size={16} />
            </button>
            <div className="divider" />
            <button onClick={onCopy} title="Copy the selection">Copy</button>
            {clipCount > 0 && (
              <button onClick={() => void onPaste()} title="Paste a copy onto this page">
                Paste
              </button>
            )}
          </div>
        </div>
      )}
      {textItems.map(item => (
        <TextBoxView
          key={item.id}
          item={item}
          zoom={zoom}
          editing={editingText === item.id}
          dim={playheadMs !== null && item.audioStart !== null && item.audioStart > playheadMs}
          selected={selection.itemIds.includes(item.id)}
          onEdit={() => setEditingText(item.id)}
          onBlur={() => setEditingText(null)}
        />
      ))}
    </div>
  )
}

function TextBoxView({
  item, zoom, editing, dim, selected, onEdit, onBlur,
}: {
  item: PageItem
  zoom: number
  editing: boolean
  dim: boolean
  selected: boolean
  onEdit: () => void
  onBlur: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus()
      const range = document.createRange()
      range.selectNodeContents(ref.current)
      range.collapse(false)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    }
  }, [editing])

  const commit = async () => {
    const text = ref.current?.innerText ?? ''
    if (text !== item.text) await updateItem(item.id, { text })
    if (!text.trim()) await deleteItem(item.id)
    onBlur()
  }

  return (
    <div
      className={`textbox ${selected ? 'sel' : ''}`}
      style={{
        left: item.x * zoom,
        top: item.y * zoom,
        width: item.w * zoom,
        fontSize: (item.fontSize ?? 28) * zoom,
        color: item.color ?? '#111418',
        opacity: dim ? 0.25 : 1,
        // Around the middle of the box, matching how the canvas painters and
        // the exporter rotate everything else. A different origin here would
        // put typed text somewhere else in the PDF than it sits on screen.
        transform: item.rotation ? `rotate(${item.rotation}rad)` : undefined,
        transformOrigin: `${(item.w / 2) * zoom}px ${(item.h / 2) * zoom}px`,
      }}
      onDoubleClick={onEdit}
    >
      <div
        className="drag"
        title="Drag to move"
        onPointerDown={e => {
          e.stopPropagation()
          ;(e.target as Element).setPointerCapture(e.pointerId)
          dragRef.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={e => {
          if (!dragRef.current) return
          const dx = (e.clientX - dragRef.current.x) / zoom
          const dy = (e.clientY - dragRef.current.y) / zoom
          dragRef.current = { x: e.clientX, y: e.clientY }
          void updateItem(item.id, { x: item.x + dx, y: item.y + dy })
        }}
        onPointerUp={() => {
          dragRef.current = null
        }}
      />
      <div
        ref={ref}
        className="content"
        contentEditable={editing}
        suppressContentEditableWarning
        onBlur={commit}
        onPointerDown={e => e.stopPropagation()}
      >
        {item.text}
      </div>
    </div>
  )
}
