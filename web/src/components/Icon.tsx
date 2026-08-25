/** Line icons drawn on a 24-grid, inheriting currentColor. Emoji were doing
 *  this job before, which rendered differently on every platform and made the
 *  toolbar look like a chat window rather than a tool. */

const paths: Record<string, JSX.Element> = {
  pen: (
    <>
      <path d="M4 20l4-1 9.5-9.5a2.1 2.1 0 0 0-3-3L5 16z" />
      <path d="M14.5 6.5l3 3" />
    </>
  ),
  highlighter: (
    <>
      <path d="M4 19h16" />
      <path d="M9 15l-1.5.5.5-1.5 7-7a1.8 1.8 0 0 1 2.5 2.5z" />
    </>
  ),
  eraser: (
    <>
      <path d="M8 18H5.5L4 16.5a1.6 1.6 0 0 1 0-2.3l8-8a1.6 1.6 0 0 1 2.3 0l4.2 4.2a1.6 1.6 0 0 1 0 2.3L12 19" />
      <path d="M9.5 9.5l5 5" />
    </>
  ),
  lasso: <path d="M12 5c4.4 0 8 2.2 8 5s-3.6 5-8 5c-1 0-2-.1-2.9-.3M9 14.7C6.6 14 5 12.6 5 11M8 17.5a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z" />,
  text: (
    <>
      <path d="M5 7V5h14v2" />
      <path d="M12 5v14" />
      <path d="M9.5 19h5" />
    </>
  ),
  rect: <rect x="4.5" y="6.5" width="15" height="11" rx="1.5" />,
  ellipse: <ellipse cx="12" cy="12" rx="7.5" ry="5.5" />,
  arrow: (
    <>
      <path d="M5 19L19 5" />
      <path d="M12 5h7v7" />
    </>
  ),
  line: <path d="M5 19L19 5" />,
  hand: <path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12V4.5a1.5 1.5 0 0 1 3 0V12V6.5a1.5 1.5 0 0 1 3 0V15a5 5 0 0 1-5 5h-.7a4 4 0 0 1-3-1.4L5.5 15a1.5 1.5 0 0 1 2.2-2z" />,
  image: (
    <>
      <rect x="4" y="5.5" width="16" height="13" rx="2" />
      <path d="M4 15.5l4.5-4 3.5 3 3-2.5L20 16" />
      <circle cx="9" cy="10" r="1.2" />
    </>
  ),
  undo: <path d="M9 8H5V4M5.5 8a7 7 0 1 1-1.2 5" />,
  redo: <path d="M15 8h4V4M18.5 8a7 7 0 1 0 1.2 5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M15.5 15.5L20 20" />
    </>
  ),
  sparkle: <path d="M12 4l1.8 4.7L18.5 10l-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.3z" />,
  cards: (
    <>
      <rect x="3.5" y="7.5" width="12" height="12" rx="2" />
      <path d="M7.5 4.5h11a2 2 0 0 1 2 2v11" />
    </>
  ),
  mic: (
    <>
      <rect x="9.5" y="3.5" width="5" height="10" rx="2.5" />
      <path d="M6 11.5a6 6 0 0 0 12 0M12 17.5V21" />
    </>
  ),
  pages: (
    <>
      <rect x="5" y="3.5" width="14" height="17" rx="2" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  book: <path d="M4 5.5A2 2 0 0 1 6 4h5v16H6a2 2 0 0 0-2 1.5zM11 4h7a2 2 0 0 1 2 2v13a2 2 0 0 0-2 1H11z" />,
  folder: <path d="M4 7a2 2 0 0 1 2-2h3.2l1.8 2H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />,
  home: <path d="M4 11l8-6.5 8 6.5M6.5 9.7V19h11V9.7" />,
  trash: (
    <>
      <path d="M4.5 6.5h15M9 6.5V4.5h6v2M6.5 6.5l1 13h9l1-13" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  teach: (
    <>
      <path d="M3 8l9-4 9 4-9 4z" />
      <path d="M7 10.2V15c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5v-4.8" />
      <path d="M21 8v5.5" />
    </>
  ),
  flipH: (
    <>
      <path d="M12 3v18" />
      <path d="M9 7L4 12l5 5z" />
      <path d="M15 7l5 5-5 5z" />
    </>
  ),
  flipV: (
    <>
      <path d="M3 12h18" />
      <path d="M7 9l5-5 5 5z" />
      <path d="M7 15l5 5 5-5z" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <path d="M20 4v4.5h-4.5" />
    </>
  ),
  download: <path d="M12 4v10m0 0l-4-4m4 4l4-4M5 19h14" />,
  upload: <path d="M12 20V10m0 0l-4 4m4-4l4 4M5 5h14" />,
  cloud: <path d="M7 18a3.5 3.5 0 0 1-.4-7A5 5 0 0 1 16.4 9 3.5 3.5 0 0 1 17 18z" />,
  chevronLeft: <path d="M14.5 6l-6 6 6 6" />,
  chevronRight: <path d="M9.5 6l6 6-6 6" />,
  chevronDown: <path d="M6 9.5l6 6 6-6" />,
  chevronUp: <path d="M6 14.5l6-6 6 6" />,
  arrowRight: <path d="M4.5 12h14m0 0l-5-5m5 5l-5 5" />,
  monitor: (
    <>
      <rect x="3.5" y="5" width="17" height="11.5" rx="2" />
      <path d="M9 20h6M12 16.5V20" />
    </>
  ),
  record: <circle cx="12" cy="12" r="5.5" fill="currentColor" stroke="none" />,
  play: <path d="M8 5.5l10 6.5-10 6.5z" />,
  pause: <path d="M9 5v14M15 5v14" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />,
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="18.5" cy="12" r="1.3" />
    </>
  ),
}

export type IconName = keyof typeof paths

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}
