import { useId } from 'react'

/**
 * The mark is a fountain-pen nib: wide flat shoulders, a breather hole, and a
 * slit running almost the whole way to the point. Drawn as one path with
 * `evenodd` so the hole and slit are real cut-outs rather than shapes painted
 * in the background colour — that way the mark sits on glass, on paper or on a
 * favicon tile unchanged.
 *
 * The proportions are the whole design. A domed top over a short taper reads as
 * a map pin, not a nib; the shoulders have to be wide and the taper long.
 * Geometry is mirrored in public/favicon.svg and in the icon generator.
 */
const NIB =
  'M6.2 8.5C8.5 3.2 23.5 3.2 25.8 8.5 26 13 21.5 23 16 30.4 10.5 23 6 13 6.2 8.5Z' +
  'M16 8.7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z' +
  'M16 14c.47 0 .85.38.85.85v12.7a.85.85 0 0 1-1.7 0V14.85c0-.47.38-.85.85-.85Z'

export function InkwellMark({ size = 28, ink = false }: { size?: number; ink?: boolean }) {
  // Two marks can share a page (header + empty state), so the gradient id has
  // to be unique or the second one silently adopts the first one's stops.
  const id = useId().replace(/:/g, '')
  return (
    <svg
      className="nib"
      width={size}
      height={size}
      viewBox="2.5 3.9 27.1 27.1"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`nib-${id}`} x1="16" y1="4.5" x2="16" y2="30.4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--nib-a)" />
          <stop offset="1" stopColor="var(--nib-b)" />
        </linearGradient>
      </defs>
      <path className="nib-body" d={NIB} fill={`url(#nib-${id})`} fillRule="evenodd" clipRule="evenodd" />
      {/* The slit is a cut-out, so it cannot be drawn on directly. This rides
          inside it and fills downward once, which reads as the nib charging
          with ink. Header only: a load flourish repeated on every mark on the
          page would stop being a flourish. */}
      {ink && <path className="nib-charge" d="M16 14.8V27.4" stroke="var(--nib-b)" strokeWidth="1.5" strokeLinecap="round" />}
      {/* Sits outside the viewBox until it falls; .nib is overflow: visible. */}
      <circle className="nib-drop" cx="16" cy="32.6" r="1.6" fill="var(--nib-b)" />
    </svg>
  )
}

/** Mark plus wordmark. The lockup is one hover target so the nib tilts and
 *  releases a drop when you reach for it. */
export function Wordmark({ onClick }: { onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className="lockup" onClick={onClick} {...(onClick ? { title: 'All notes' } : {})}>
      <InkwellMark size={28} ink />
      <span className="lockup-text">Inkwell</span>
    </Tag>
  )
}
