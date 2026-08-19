import type { PageBackground } from './types'

/**
 * Paper templates offered on the home screen. Each one is just a page
 * background plus the metadata needed to draw a thumbnail, so adding a paper
 * type means adding an entry here and a case in `paintPaper`.
 */
export interface Template {
  id: PageBackground
  name: string
  hint: string
}

export const TEMPLATES: Template[] = [
  { id: 'blank', name: 'Blank', hint: 'Plain white paper' },
  { id: 'lined', name: 'Ruled', hint: 'Classic notebook lines' },
  { id: 'grid', name: 'Grid', hint: 'Squared, for diagrams' },
  { id: 'dots', name: 'Dot grid', hint: 'Bullet-journal style' },
  { id: 'graph', name: 'Graph', hint: 'Fine graph paper' },
  { id: 'cornell', name: 'Cornell', hint: 'Cue column and summary' },
  { id: 'music', name: 'Manuscript', hint: 'Music staves' },
  { id: 'planner', name: 'Planner', hint: 'Day plan with time slots' },
]

/**
 * Every template renders through this one function, so the editor canvas, the
 * home-screen thumbnails and the exported PDF can never drift apart. Drawn in
 * page coordinates; callers scale the context.
 */
export function paintPaper(
  ctx: CanvasRenderingContext2D,
  background: PageBackground,
  width: number,
  height: number,
) {
  ctx.save()
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  const line = '#dbe3ec'
  const accent = '#f0c2c2'

  switch (background) {
    case 'lined': {
      ctx.strokeStyle = line
      ctx.lineWidth = 1
      for (let y = 120; y < height - 40; y += 48) {
        ctx.beginPath()
        ctx.moveTo(72, y)
        ctx.lineTo(width - 72, y)
        ctx.stroke()
      }
      ctx.strokeStyle = accent
      ctx.beginPath()
      ctx.moveTo(120, 48)
      ctx.lineTo(120, height - 48)
      ctx.stroke()
      break
    }
    case 'grid': {
      ctx.strokeStyle = line
      ctx.lineWidth = 1
      for (let x = 40; x < width; x += 40) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
        ctx.stroke()
      }
      for (let y = 40; y < height; y += 40) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
      break
    }
    case 'dots': {
      ctx.fillStyle = '#c2cedc'
      for (let x = 40; x < width; x += 40) {
        for (let y = 40; y < height; y += 40) {
          ctx.beginPath()
          ctx.arc(x, y, 1.7, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      break
    }
    case 'graph': {
      // Fine 20px squares with a heavier line every 5, like real graph paper.
      for (let x = 0; x < width; x += 20) {
        ctx.strokeStyle = x % 100 === 0 ? '#c6d3e0' : '#e6edf4'
        ctx.lineWidth = x % 100 === 0 ? 1.2 : 1
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
        ctx.stroke()
      }
      for (let y = 0; y < height; y += 20) {
        ctx.strokeStyle = y % 100 === 0 ? '#c6d3e0' : '#e6edf4'
        ctx.lineWidth = y % 100 === 0 ? 1.2 : 1
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
      break
    }
    case 'cornell': {
      const cue = width * 0.28
      const summaryTop = height - 220
      ctx.strokeStyle = line
      ctx.lineWidth = 1
      for (let y = 150; y < summaryTop - 20; y += 44) {
        ctx.beginPath()
        ctx.moveTo(cue + 24, y)
        ctx.lineTo(width - 64, y)
        ctx.stroke()
      }
      ctx.strokeStyle = '#b9c6d4'
      ctx.lineWidth = 1.6
      // cue column
      ctx.beginPath()
      ctx.moveTo(cue, 96)
      ctx.lineTo(cue, summaryTop)
      ctx.stroke()
      // header rule
      ctx.beginPath()
      ctx.moveTo(64, 96)
      ctx.lineTo(width - 64, 96)
      ctx.stroke()
      // summary band
      ctx.beginPath()
      ctx.moveTo(64, summaryTop)
      ctx.lineTo(width - 64, summaryTop)
      ctx.stroke()
      break
    }
    case 'music': {
      ctx.strokeStyle = '#9aa7b4'
      ctx.lineWidth = 1
      const staffGap = 12
      for (let block = 0; block < 10; block++) {
        const top = 130 + block * 150
        if (top + staffGap * 4 > height - 60) break
        for (let i = 0; i < 5; i++) {
          const y = top + i * staffGap
          ctx.beginPath()
          ctx.moveTo(72, y)
          ctx.lineTo(width - 72, y)
          ctx.stroke()
        }
      }
      break
    }
    case 'planner': {
      ctx.strokeStyle = line
      ctx.lineWidth = 1
      ctx.fillStyle = '#9aa7b4'
      ctx.font = '22px -apple-system, "Segoe UI", system-ui, sans-serif'
      ctx.textBaseline = 'middle'
      const startY = 180
      const rowH = 74
      for (let i = 0; i < 16; i++) {
        const y = startY + i * rowH
        if (y > height - 60) break
        ctx.beginPath()
        ctx.moveTo(180, y)
        ctx.lineTo(width - 72, y)
        ctx.stroke()
        const hour = 7 + i
        const label = `${((hour + 11) % 12) + 1}${hour < 12 ? ' am' : ' pm'}`
        ctx.fillText(label, 90, y - rowH / 2)
      }
      ctx.strokeStyle = '#b9c6d4'
      ctx.beginPath()
      ctx.moveTo(180, startY - rowH)
      ctx.lineTo(180, Math.min(height - 60, startY + 16 * rowH))
      ctx.stroke()
      break
    }
    case 'blank':
    case 'pdf':
    default:
      break
  }
  ctx.restore()
}
