import { useId } from 'react'

/**
 * The mark is a sedge blade.
 *
 * Papyrus is a sedge — Cyperus papyrus, the riverside plant the first paper was
 * ever made from. So the name is arbitrary in the notes category, which is the
 * strongest place a trademark can sit, while still being about paper once you
 * know. "Sedges have edges" is the botanical mnemonic: their stems are sharply
 * triangular where a rush is round, so the blade is drawn hard and tapering
 * rather than soft, and it stays close kin to the pen nib it replaces.
 *
 * Drawn as one path with `evenodd` so the midrib is a real cut-out rather than
 * a line painted in the background colour — that way the mark sits on glass, on
 * paper or on a favicon tile unchanged.
 *
 * Geometry is mirrored in public/favicon.svg and in scripts/make-icons.py.
 */
const BLADE =
  'M13 29.5C12.6 20.5 15.4 10 21.5 3.2 22.6 12.5 19.5 23 13 29.5Z' +
  'M13.6 28.3C15 21.5 18.8 12 21 4.5 19.9 12.4 16.6 22 13.6 28.3Z'

/** The spine, for the one-shot draw-on. Follows the midrib's centre. */
const SPINE = 'M13.6 28.3C14.5 21.7 17.7 12.2 21 4.5'

export function SedgeMark({ size = 28, draw = false }: { size?: number; draw?: boolean }) {
  // Two marks can share a page (header + empty state), so the gradient id has
  // to be unique or the second one silently adopts the first one's stops.
  const id = useId().replace(/:/g, '')
  return (
    <svg
      className="mark"
      width={size}
      height={size}
      viewBox="3.6 2.6 27.5 27.5"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`sedge-${id}`} x1="17" y1="3.2" x2="17" y2="29.5" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--mark-a)" />
          <stop offset="1" stopColor="var(--mark-b)" />
        </linearGradient>
      </defs>
      <path
        className="mark-blade"
        d={BLADE}
        fill={`url(#sedge-${id})`}
        fillRule="evenodd"
        clipRule="evenodd"
      />
      {/* The midrib is a cut-out, so it cannot be drawn on directly. This rides
          inside it and fills from base to tip once, like sap rising. Header
          only: a load flourish repeated on every mark stops being a flourish. */}
      {draw && (
        <path className="mark-rib" d={SPINE} stroke="var(--mark-b)" strokeWidth="1.1" strokeLinecap="round" />
      )}
      {/* Dew, sitting outside the viewBox until it falls; .mark is overflow: visible. */}
      <circle className="mark-drop" cx="12.6" cy="32" r="1.5" fill="var(--mark-b)" />
    </svg>
  )
}

/** Mark plus wordmark. The lockup is one hover target so the blade leans and
 *  sheds a drop of dew when you reach for it. */
export function Wordmark({ onClick }: { onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className="lockup" onClick={onClick} {...(onClick ? { title: 'All notes' } : {})}>
      <SedgeMark size={28} draw />
      <span className="lockup-text">Sedge</span>
    </Tag>
  )
}
