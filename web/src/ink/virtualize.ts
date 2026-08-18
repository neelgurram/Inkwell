/** Pure page-visibility maths, kept separate from React so it can be tested
 *  without a browser. Deliberately arithmetic rather than IntersectionObserver:
 *  IO (and scroll events, and requestAnimationFrame) only run during a
 *  rendering opportunity, so in a backgrounded or non-compositing tab they
 *  never fire and every page would sit blank. Geometry always answers. */

export const SCROLLER_PAD = 20
export const PAGE_GAP = 22

export interface PageBox {
  id: string
  height: number
}

export interface Span {
  top: number
  bottom: number
}

/** Vertical extent of each page inside the scroller's content box. */
export function pageSpans(pages: PageBox[], zoom: number): Span[] {
  let y = SCROLLER_PAD
  return pages.map(p => {
    const top = y
    const bottom = top + p.height * zoom
    y = bottom + PAGE_GAP
    return { top, bottom }
  })
}

/**
 * Ids of pages that should hold a canvas: those intersecting the viewport,
 * expanded by `overscan` screens either side so scrolling does not reveal a
 * blank sheet. Never returns empty while pages exist — a viewport of zero
 * height (mid-layout, or before first paint) still mounts the nearest page.
 */
export function visiblePageIds(
  pages: PageBox[],
  zoom: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = 0.6,
): string[] {
  if (!pages.length) return []
  const spans = pageSpans(pages, zoom)
  const margin = viewportHeight * overscan
  const top = scrollTop - margin
  const bottom = scrollTop + viewportHeight + margin

  const ids = pages.filter((_, i) => spans[i].bottom >= top && spans[i].top <= bottom).map(p => p.id)
  if (ids.length) return ids

  // Nothing intersected — fall back to whichever page is nearest the scroll
  // position rather than showing nothing at all.
  let nearest = 0
  let best = Infinity
  spans.forEach((s, i) => {
    const d = Math.abs((s.top + s.bottom) / 2 - (scrollTop + viewportHeight / 2))
    if (d < best) {
      best = d
      nearest = i
    }
  })
  return [pages[nearest].id]
}
