import { db } from '../db/schema'
import { addPage } from '../db/repo'
import { A4 } from '../types'

/**
 * Word import.
 *
 * A .docx has no pages in it. Word decides where the page breaks fall when it
 * lays the document out, and that decision is not stored in the file — so
 * unlike a PDF there is nothing to rasterise page by page. The document has to
 * be laid out here first, and only then cut.
 *
 * So: mammoth converts the document to clean semantic HTML, that HTML is laid
 * out on an offscreen sheet exactly one page wide, the real block positions are
 * measured, and the flow is cut at block boundaries rather than at arbitrary
 * pixel rows. Each page is then rasterised to the same kind of bitmap a PDF
 * page produces, so from there on it is an ordinary page: you can write on it,
 * highlight it, and it exports with everything else.
 *
 * Each page keeps the text that landed on it, which makes an imported handout
 * searchable and gives the AI layer something to read — the same treatment
 * imported PDF pages get, except a Word file always has real text to take.
 */

const PAGE_W = A4.width
const PAGE_H = A4.height
/** Roughly a 2 cm print margin at this page width. */
const MARGIN = 96
const CONTENT_W = PAGE_W - MARGIN * 2
const CONTENT_H = PAGE_H - MARGIN * 2

/**
 * How much of the document to rasterise in one go.
 *
 * Two ceilings meet here. Safari on iOS refuses canvases much past ~16 M pixels
 * and simply hands back a blank one, and every browser caps a single dimension
 * around 8 k. Staying well under both is cheap; finding out you crossed one
 * means silently importing a stack of empty pages.
 */
const MAX_CANVAS_AREA = 6_000_000
const MAX_CANVAS_SIDE = 8_000

type Mammoth = typeof import('mammoth')
type Html2Canvas = (typeof import('html2canvas'))['default']

let mammothPromise: Promise<Mammoth> | null = null
let h2cPromise: Promise<Html2Canvas> | null = null

/**
 * Both libraries are only needed the moment someone imports a Word file, and
 * both are large, so they stay out of the app shell until then.
 *
 * A rejected promise is dropped rather than kept. If a chunk fails to load once
 * — the connection went, the tab was suspended mid-fetch — caching that
 * rejection means every later import replays the same stale failure without
 * retrying, and the feature stays broken until the whole app restarts.
 */
function loadMammoth(): Promise<Mammoth> {
  mammothPromise ??= import('mammoth')
  const pending = mammothPromise
  void pending.catch(() => {
    if (mammothPromise === pending) mammothPromise = null
  })
  return pending
}

function loadHtml2Canvas(): Promise<Html2Canvas> {
  h2cPromise ??= import('html2canvas').then(m => m.default)
  const pending = h2cPromise
  void pending.catch(() => {
    if (h2cPromise === pending) h2cPromise = null
  })
  return pending
}

function canvasToBlob(canvas: HTMLCanvasElement, quality = 0.86): Promise<Blob> {
  return new Promise(resolve => canvas.toBlob(b => resolve(b!), 'image/jpeg', quality))
}

/** Off to the side rather than hidden: a `display: none` element has no layout,
 *  so every block would measure zero and every page would come back blank. */
function offscreen(width: number, height?: number) {
  const el = document.createElement('div')
  el.className = 'docx-flow'
  el.setAttribute('aria-hidden', 'true')
  Object.assign(el.style, {
    position: 'fixed',
    left: '-20000px',
    top: '0',
    width: `${width}px`,
    ...(height === undefined ? {} : { height: `${height}px` }),
    overflow: 'hidden',
    // Explicit light colours. An imported page is paper, and it must not come
    // out inverted because the app happens to be in dark mode.
    background: '#ffffff',
    color: '#111418',
    zIndex: '-1',
  })
  return el
}

/** Images arrive from mammoth as data URIs, but they still have to finish
 *  decoding before anything is rasterised or every page loses them. */
async function waitForImages(root: HTMLElement) {
  await Promise.all(
    [...root.querySelectorAll('img')].map(img =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>(resolve => {
            img.addEventListener('load', () => resolve(), { once: true })
            img.addEventListener('error', () => resolve(), { once: true })
          }),
    ),
  )
}

/**
 * What Word's named styles should become.
 *
 * mammoth maps the built-in heading styles and nothing else, so a document's
 * Title came through as an ordinary paragraph — the biggest words on the page
 * arriving the same size as the body text. Its own warnings say so out loud
 * ("Unrecognised paragraph style: 'Title'"), which is what these rules answer.
 *
 * Named styles come first because they beat the alignment rules below: a Title
 * that happens to be centred should still be a title.
 */
const STYLE_MAP = [
  "p[style-name='Title'] => h1.docx-title:fresh",
  "p[style-name='Subtitle'] => p.docx-subtitle:fresh",
  "p[style-name='Quote'] => blockquote:fresh",
  "p[style-name='Intense Quote'] => blockquote.docx-intense:fresh",
  "p[style-name='Source Code'] => pre:fresh",
  "p[style-name='Code'] => pre:fresh",
  "p[style-name='Caption'] => p.docx-caption:fresh",
  // A style id is matched with a dot, like a class. Writing these as
  // `p[style-id='...']` looks reasonable and is silently rejected: mammoth
  // reports "Did not understand this style mapping, so ignored it" in its
  // messages and carries on, so the rules simply never fire.
  'p.alignCenter => p.docx-center',
  'p.alignRight => p.docx-right',
  'p.alignBoth => p.docx-justify',
]

/**
 * Carries paragraph alignment across, which mammoth otherwise drops entirely.
 *
 * It is written onto the style id rather than the style name because the name
 * is what carries Title, Heading and the rest, and overwriting that would trade
 * one kind of loss for another. Nothing here matches on style id except the
 * three rules above, so it is free to use as a channel.
 */
interface MammothParagraph {
  alignment?: string
  styleId?: string
}
/** `transforms` is real at runtime but missing from mammoth's own typings. */
type MammothTransforms = {
  paragraph: (fn: (p: MammothParagraph) => MammothParagraph) => (doc: unknown) => unknown
}

function withAlignment(mammoth: Mammoth) {
  const transforms = (mammoth as unknown as { transforms: MammothTransforms }).transforms
  return transforms.paragraph(p => {
    // Word calls justified text 'both'.
    if (!p.alignment || p.alignment === 'left') return p
    const id = { center: 'alignCenter', right: 'alignRight', both: 'alignBoth' }[p.alignment]
    return id ? { ...p, styleId: id } : p
  })
}

const HEADINGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'])

export interface FlowBlock {
  top: number
  height: number
  heading: boolean
}

/**
 * Where each page starts, in pixels down the flow.
 *
 * Cutting every CONTENT_H pixels would slice through the middle of a line of
 * text, which is the difference between an imported handout and a photocopy
 * made by someone in a hurry. Blocks are packed instead: one that does not fit
 * moves down whole, and only a block taller than a page — a long table, a
 * full-width image — is cut, because there is nowhere else for it to go.
 */
export function pageBreaks(blocks: FlowBlock[], contentHeight = CONTENT_H): number[] {
  if (!blocks.length) return [0]
  const breaks = [0]
  let top = 0
  let i = 0
  while (i < blocks.length) {
    const b = blocks[i]
    if (b.top + b.height <= top + contentHeight) {
      i++
      continue
    }
    if (b.top > top) {
      // Move the block to the next page, and take an immediately preceding
      // heading with it, so a section title is never stranded alone at the foot
      // of a page with everything it introduces overleaf.
      const prev = blocks[i - 1]
      top = prev && prev.heading && prev.top > breaks[breaks.length - 1] ? prev.top : b.top
    } else {
      // Taller than a whole page on its own: there is no break point to find.
      top += contentHeight
    }
    breaks.push(top)
  }
  return breaks
}

/**
 * Groups pages into runs that can share one rasterisation.
 *
 * html2canvas clones and re-parses the whole document on every call, so calling
 * it per page made the cost of importing page 30 the same as the cost of
 * importing page 1 — the measured rate was about four seconds a page, which is
 * two and a half minutes for a long handout. Rendering several pages at once
 * and slicing the result is the difference between a wait and a walk away.
 */
export function chunkPages(
  breaks: number[],
  contentHeight = CONTENT_H,
  maxHeight = Math.min(MAX_CANVAS_SIDE, Math.floor(MAX_CANVAS_AREA / CONTENT_W)),
): { first: number; count: number; top: number; height: number }[] {
  const chunks: { first: number; count: number; top: number; height: number }[] = []
  let first = 0
  while (first < breaks.length) {
    let count = 1
    // Always take at least one page, even if a single page somehow exceeds the
    // ceiling: a chunk of zero pages would never terminate.
    while (
      first + count < breaks.length &&
      breaks[first + count] + contentHeight - breaks[first] <= maxHeight
    ) {
      count++
    }
    const top = breaks[first]
    chunks.push({ first, count, top, height: breaks[first + count - 1] + contentHeight - top })
    first += count
  }
  return chunks
}

export async function importDocxIntoNote(
  noteId: string,
  file: File | ArrayBuffer,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const [mammoth, html2canvas] = await Promise.all([loadMammoth(), loadHtml2Canvas()])
  const arrayBuffer = file instanceof ArrayBuffer ? file : await file.arrayBuffer()
  const { value: html } = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      styleMap: STYLE_MAP,
      transformDocument: withAlignment(mammoth),
      // mammoth drops empty paragraphs by default. In Word an empty paragraph
      // is a blank line someone put there on purpose, and dropping them closed
      // up every deliberate gap in the document.
      ignoreEmptyParagraphs: false,
    },
  )

  // ---- lay the document out once, and measure it
  const flow = offscreen(CONTENT_W)
  flow.innerHTML = html || '<p></p>'
  document.body.appendChild(flow)

  let blocks: (FlowBlock & { el: HTMLElement; text: string })[]
  try {
    await waitForImages(flow)
    blocks = ([...flow.children] as HTMLElement[]).map(el => ({
      top: el.offsetTop,
      height: el.offsetHeight,
      heading: HEADINGS.has(el.tagName),
      // Read the text now, while there is a layout to read it from. After this
      // the flow leaves the document and innerText would return nothing.
      text: el.innerText || '',
      el,
    }))
    // Freeze each block where it was measured. Absolute positioning ignores the
    // margin collapsing between siblings, so a block rendered on its own later
    // lands exactly where it was measured rather than a few pixels off.
    for (const b of blocks) {
      Object.assign(b.el.style, {
        position: 'absolute',
        left: '0',
        top: `${b.top}px`,
        width: `${CONTENT_W}px`,
        margin: '0',
      })
    }
  } finally {
    // The measured flow must leave the document before anything is rasterised.
    // html2canvas clones the entire page, not just its target, so a hundred
    // pages of Word sitting in the DOM is paid for again on every single call.
    flow.remove()
  }

  const breaks = pageBreaks(blocks)
  const chunks = chunkPages(breaks)

  const existing = await db.pages.where('noteId').equals(noteId).toArray()
  // A fresh note starts with one empty blank page; replace it rather than
  // leaving a stray sheet in front of the document. The deletion waits until
  // page 1 exists, so a failed import never strands the note with no pages.
  const placeholder =
    existing.length === 1 &&
    existing[0].background === 'blank' &&
    (await db.strokes.where('pageId').equals(existing[0].id).count()) === 0 &&
    (await db.items.where('pageId').equals(existing[0].id).count()) === 0
      ? existing[0]
      : null

  let done = 0
  for (const chunk of chunks) {
    const chunkEnd = chunk.top + chunk.height
    const sheet = offscreen(CONTENT_W, chunk.height)
    // Clones rather than the originals: a block tall enough to straddle a chunk
    // boundary has to appear in both, and an element can only be in one place.
    for (const b of blocks) {
      if (b.top >= chunkEnd || b.top + b.height <= chunk.top) continue
      const clone = b.el.cloneNode(true) as HTMLElement
      clone.style.top = `${b.top - chunk.top}px`
      sheet.appendChild(clone)
    }
    document.body.appendChild(sheet)

    try {
      await waitForImages(sheet)
      const rendered = await html2canvas(sheet, {
        width: CONTENT_W,
        height: chunk.height,
        windowWidth: CONTENT_W,
        windowHeight: chunk.height,
        backgroundColor: '#ffffff',
        scale: 1,
        logging: false,
        useCORS: true,
      })

      for (let k = 0; k < chunk.count; k++) {
        const pageTop = breaks[chunk.first + k]
        const canvas = document.createElement('canvas')
        canvas.width = PAGE_W
        canvas.height = PAGE_H
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, PAGE_W, PAGE_H)
        ctx.drawImage(
          rendered,
          0, pageTop - chunk.top, CONTENT_W, CONTENT_H,
          MARGIN, MARGIN, CONTENT_W, CONTENT_H,
        )
        const blob = await canvasToBlob(canvas)

        // The text that actually landed on this page, so a search hit can name
        // the page it is on the way an imported PDF page can.
        const pageEnd = pageTop + CONTENT_H
        const text = blocks
          .filter(b => b.top < pageEnd && b.top + b.height > pageTop)
          .map(b => b.text)
          .join('\n')
          .replace(/\s+/g, ' ')
          .trim()

        const page = await addPage(noteId, 'pdf', undefined, blob, { width: PAGE_W, height: PAGE_H })
        if (text) await db.pages.update(page.id, { text })
        done++
        onProgress?.(done, breaks.length)
      }
    } finally {
      sheet.remove()
    }
  }

  // The placeholder goes only once the import has actually produced
  // something, so a failure never strands the note with no pages at all.
  //
  // It cannot go earlier. addPage derives each index from how many pages the
  // note currently has, so deleting the placeholder mid-loop made the second
  // page claim the index the first one already had. The renormalisation
  // below then broke that tie on primary key — a random uuid — and the
  // first two pages of every import came out in whichever order it picked.
  if (placeholder && done > 0) await db.pages.delete(placeholder.id)

  // That deletion leaves a hole at index 0, and the rest of the app assumes
  // page indices run contiguously from zero.
  const finalPages = await db.pages.where('noteId').equals(noteId).sortBy('index')
  await Promise.all(
    finalPages.map((p, i) => (p.index === i ? undefined : db.pages.update(p.id, { index: i }))),
  )

  return breaks.length
}
