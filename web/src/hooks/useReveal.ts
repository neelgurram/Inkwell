import { useEffect, useRef } from 'react'

/**
 * Scroll-entry reveals. One shared IntersectionObserver for the whole app
 * rather than one per card: a library with 200 notes would otherwise allocate
 * 200 observers, and they all want the same thresholds anyway.
 *
 * Elements are unobserved the moment they land, so nothing re-animates when you
 * scroll back up.
 *
 * The timeout is not decoration. IntersectionObserver only reports during a
 * rendering opportunity, so a backgrounded or non-compositing tab never fires
 * it — and because the hidden state is `opacity: 0`, a missed callback does not
 * mean "no animation", it means the note grid is permanently invisible. The
 * same hazard is why page virtualization computes visibility arithmetically
 * rather than observing it. Animation is the enhancement; being on screen is
 * not negotiable, so a fallback always reveals.
 */
const FALLBACK_MS = 1200

let shared: IntersectionObserver | null = null

function observer() {
  shared ??= new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('is-in')
        shared!.unobserve(entry.target)
      }
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.06 },
  )
  return shared
}

export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    // Reduced motion means the element is simply already there.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      el.classList.add('is-in')
      return
    }
    const io = observer()
    io.observe(el)
    const timer = window.setTimeout(() => {
      el.classList.add('is-in')
      io.unobserve(el)
    }, FALLBACK_MS)
    return () => {
      window.clearTimeout(timer)
      io.unobserve(el)
    }
  }, [])
  return ref
}
