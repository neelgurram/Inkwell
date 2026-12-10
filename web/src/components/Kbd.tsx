/** Keycaps and hover tips. Purely presentational: they only ever describe
 *  shortcuts that already exist, never invent new ones. */

/** The platform's command key, as the keycap should read. */
export const MOD =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? '⌘' : 'Ctrl'

export function Kbd({ keys }: { keys: string[] }) {
  return (
    <span className="kbds">
      {keys.map(k => (
        <kbd key={k} className="kbd">{k}</kbd>
      ))}
    </span>
  )
}

/**
 * A label (and optional keycaps) that appears under its button on hover.
 * The button must carry `has-tip` and its own aria-label; the tip is hidden
 * from assistive tech so the name is not read twice.
 */
export function Tip({ label, keys, align }: { label: string; keys?: string[]; align?: 'start' | 'end' }) {
  return (
    <span className={`tip${align ? ` at-${align}` : ''}`} aria-hidden="true">
      {label}
      {keys?.length ? <Kbd keys={keys} /> : null}
    </span>
  )
}
