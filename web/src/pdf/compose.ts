import { db } from '../db/schema'
import { drawStroke } from '../ink/render'
import { paintPaper } from '../templates'
import type { Page, PageItem } from '../types'

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = e => {
      URL.revokeObjectURL(url)
      reject(e)
    }
    img.src = url
  })
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word
      if (ctx.measureText(candidate).width > maxWidth && line) {
        lines.push(line)
        line = word
      } else {
        line = candidate
      }
    }
    lines.push(line)
  }
  return lines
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

function paintShape(ctx: CanvasRenderingContext2D, item: PageItem) {
  ctx.save()
  applyRotation(ctx, item)
  ctx.strokeStyle = item.color ?? '#111418'
  ctx.fillStyle = item.color ?? '#111418'
  ctx.lineWidth = item.size ?? 3
  ctx.lineCap = 'round'
  const { x, y, w, h } = item
  if (item.kind === 'rect') ctx.strokeRect(x, y, w, h)
  else if (item.kind === 'ellipse') {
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
      ctx.beginPath()
      ctx.moveTo(x + w, y + h)
      ctx.lineTo(x + w - head * Math.cos(a - 0.4), y + h - head * Math.sin(a - 0.4))
      ctx.lineTo(x + w - head * Math.cos(a + 0.4), y + h - head * Math.sin(a + 0.4))
      ctx.closePath()
      ctx.fill()
    }
  }
  ctx.restore()
}

/** Flattens one page — paper, PDF background, ink, shapes, images and typed
 *  text — into a canvas. Shared by PDF export, PNG export and OCR snapshots. */
export async function composePage(page: Page, scale = 1): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(page.width * scale)
  canvas.height = Math.round(page.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)

  if (page.background === 'pdf' && page.pdfBitmap) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, page.width, page.height)
    const img = await loadImage(page.pdfBitmap)
    ctx.drawImage(img, 0, 0, page.width, page.height)
  } else {
    paintPaper(ctx, page.background, page.width, page.height)
  }

  const items = await db.items.where('pageId').equals(page.id).toArray()
  for (const item of items.filter(i => i.kind === 'image')) {
    if (!item.blob) continue
    const img = await loadImage(item.blob)
    ctx.save()
    applyRotation(ctx, item)
    ctx.drawImage(img, item.x, item.y, item.w, item.h)
    ctx.restore()
  }

  // Shapes first, then ink on top — must match PageCanvas's draw order or the
  // exported PDF will not look like what was on screen.
  for (const item of items.filter(i => i.kind !== 'image' && i.kind !== 'text')) paintShape(ctx, item)

  const strokes = await db.strokes.where('pageId').equals(page.id).sortBy('createdAt')
  for (const s of strokes) drawStroke(ctx, s)

  for (const item of items.filter(i => i.kind === 'text')) {
    if (!item.text) continue
    const fontSize = item.fontSize ?? 28
    ctx.save()
    applyRotation(ctx, item)
    ctx.fillStyle = item.color ?? '#111418'
    ctx.font = `${fontSize}px -apple-system, "Segoe UI", system-ui, sans-serif`
    ctx.textBaseline = 'top'
    const lines = wrapText(ctx, item.text, item.w)
    lines.forEach((line, i) => ctx.fillText(line, item.x, item.y + i * fontSize * 1.35))
    ctx.restore()
  }

  return canvas
}
