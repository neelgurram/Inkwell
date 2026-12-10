# Sedge design system: "Paper & Graphite"

The page and the pen are the product. Everything else is graphite chrome that
steps back. Tokens live at the top of `src/styles.css`; this file is the why.

## Audit that led here (Dec 2026)

What the previous pass ("Ink & Slate") got right and kept: white paper that is
never themed, one elevation cue per surface, two named motion curves, the
in-flow tool slab that never covers paper, palm-rejection CSS.

What it got wrong, measured against the principles:

| Problem | Principle broken |
|---|---|
| Teal on 6 to 8 things per editor screen: active tool, assist toggles, size, swatch ring, panel toggles, scrubber, replay pill, current transcript line, ink counts, student chat bubbles | One accent, spent once |
| The editor header was 15 equal-weight unlabelled icons; Record was a bordered ghost button like the rest | Value hierarchy, one hero surface |
| No primary action anywhere in the AI panel: four identical bordered buttons plus a full-width "Ask" that looked the same | Tactile primary, hierarchy |
| Status as sentences: "Providers: gemini → groq → …", "6 of 6 segments" | Inline chips |
| Shortcuts (1–0 for tools, Ctrl+Z) existed but were hidden in native `title` tooltips | Keyboard-first, keycaps |
| Side panels were full-height slabs with a hard border; transcript was a box inside a box; uppercase tracked labels | Soft geometry, glass only for floating tools |
| The audio player and recording strip were full-width chrome bars | Chrome quieter, floating where it floats |
| Black ink swatch was invisible on dark chrome | Readability |

## Rules

1. **One hero surface.** The white sheet is the brightest object on screen. The
   desk runs edge to edge behind the header and around the side panel; the
   header has no bar and no border.
2. **Value hierarchy.** Three text tones: `--fg`, `--fg-2` (~62%), `--fg-3`
   (~44%, still 4.6:1 on white). Headings 560–600, tracking `-0.03em`
   (`--track-tight`). Section labels are sentence case, never tracked caps.
3. **One accent per screen, for the primary action.** Library: *New note*.
   Editor: *Record*. Review: *Good*. Every other selected or "on" state is
   neutral graphite (`--tint`, `--tint-strong`, or a raised white segment).
   Red (`--danger`) appears only for a live microphone and destructive actions.
4. **Three button weights.**
   - `.primary-btn`: tactile accent. Two radial gradients (`--btn-accent`),
     a 1px inner highlight and a coloured glow (`--btn-glow`). It sinks 1px
     when pressed instead of scaling. One per screen.
   - `.solid-btn`: ink. Solid `--fg` on `--bg`, no glow. For the strong action
     inside a panel (Ask, Transcribe lecture).
   - `.ghost-btn` / tint pills: everything else.
5. **Glass only for things over content.** Menus, the tooltip, the audio
   capsule and the status chip use `--glass` + `--glass-blur`. Panels and the
   tool dock sit on the desk, so they are solid `--surface` with `--float`.
6. **Live, not decorative.** Loops exist only for real state: the recording
   dot (`live-dot`), the transcript "Following" bars (`.eq`, only while audio
   plays), spinners while work runs (`.spin`). All stop under reduced motion.
7. **Keyboard-first.** Every shortcut that exists is shown as a keycap
   (`.kbd`, `<Kbd>` / `<Tip>` in `components/Kbd.tsx`): tools 1–0, undo/redo,
   ↵ to ask or search, ⇧↵ for a new line in the Explainer. Never invent a
   keycap for a shortcut that does not exist.
8. **Soft geometry.** Radii 7 / 10 / 16 / 24 / pill. Hairline rings are baked
   into `--float` so floating surfaces never need a separate border.
9. **Inline chips.** Status and entities are `.chip`s with an icon or dot:
   providers, "1 recording · 2:55", "64 strokes synced", "3 results",
   "92% match", "Page 4", the live recording timer.
10. **Touch.** `--hit` is 40px on a fine pointer and 44px on a coarse one
    (iPad). Header buttons, tools, class chips, card actions and the play
    button all use it. Swatches keep a 22px mark with a larger invisible hit
    area (`.swatch::before`). Tooltips only appear on hover-capable pointers.

## Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#ffffff` | `#ffffff` | The sheet. Never themed. |
| `--desk` | `#dfe3e8` | `#07090c` | Behind pages, header and panels |
| `--bg` | `#eef0f3` | `#0c0f13` | Library background |
| `--surface` | `#ffffff` | `#13171d` | Panels, dock, cards |
| `--surface-2` | `#f4f5f7` | `#191e25` | Inputs, recessed trays |
| `--tint` / `--tint-strong` | fg at 6.5% / 11% | white at 7% / 12% | Neutral hover and selected |
| `--fg` / `--fg-2` / `--fg-3` | `#11161c` / `#4b545d` / `#6c747d` | `#e8ecf0` / `#a8b2bd` / `#7d8894` | Text tones |
| `--accent` (hi / lo) | `#0d7a64` (`#1fa486` / `#0a5d4c`) | `#3cc7a6` (`#74e2c6` / `#1c9a7f`) | Primary action only |
| `--danger` | `#c2392b` | `#ff7a68` | Live mic, destructive |
| `--float` | ring + 40px soft shadow | ring + 48px shadow | Surfaces resting on the desk |
| `--glass` / `--glass-strong` | white 74% / 86% | graphite 72% / 86% | Over-content tools |
| `--r-xs/sm/md/lg/pill` | 7 / 10 / 16 / 24 / 999 | | Radius scale |
| `--hit` | 40px, 44px on coarse pointers | | Touch target |
| `--contact` / `--spread` | 90ms / 460ms | | Touch / arrival curves |

Fonts are unchanged: Bricolage Grotesque Variable for display,
Plus Jakarta Sans Variable for text, the platform monospace for times and
keycaps (`--font-mono`).

## Do not

- Put the accent on a selected state, a progress bar or a chat bubble.
- Add a second gradient or glow to a screen.
- Float anything over the writing surface that the user cannot scroll clear
  of. The tool dock stays in the flow on purpose.
- Rename storage identifiers (`inkwell` database, `inkwell.*` keys) as part of
  a visual change.
