# Sedge

> Papyrus is a sedge: *Cyperus papyrus*, the riverside plant the first paper
> was made from. The app was called Inkwell until the name turned out to be
> well used elsewhere.
>
> The rename is brand-only. Every identifier that addresses stored data still
> reads `inkwell` on purpose — the IndexedDB database name, the `inkwell.*`
> localStorage keys, the `app` tag inside backup files, the Supabase bucket,
> and the `inkwell.*` Jarvis bus topics. Those are storage and wire contracts,
> not branding: renaming them would not migrate anything, it would silently
> point the app at an empty database and drop every existing note, backup and
> integration on the floor.

A Notability-style handwriting app that runs in the browser, installs to the iPad Home
Screen as a PWA, and has an AI layer that reads your handwriting back to you.

Built to run at **zero ongoing cost**: open-source ink and PDF engines, local-first
storage, and an AI backend that falls through free tiers before landing on a fully
offline fallback.

```
web/      React + TypeScript PWA — ink engine, PDF, audio, UI
server/   Node AI proxy — Gemini → Groq → OpenRouter → Ollama → offline
supabase/ Optional cloud mirror (schema.sql)
```

## Quick start

```bash
cd server && npm install && cp .env.example .env && npm start
```

```bash
cd web && npm install && npm run dev
```

Open http://localhost:3001. The app works immediately with **no API keys** — the AI
backend falls back to an offline extractive summariser and a hashed-ngram embedding, so
nothing hard-fails. Add a free Gemini key to `server/.env` to turn on real handwriting
OCR, summaries and semantic search.

## What works

**Ink** — pressure-sensitive strokes via `perfect-freehand`, reading `PointerEvent.pressure`
so an Apple Pencil gives real line weight. Once the app has seen a stylus, fingers and
palms never draw — they scroll and pinch — and the stylus always does; a toolbar toggle
overrides it either way for finger-only devices. A stylus eraser tip erases without
changing tools. Pinch to zoom and two-finger drag to pan, anchored so the point under
your fingers stays put; one finger keeps native momentum scrolling. Highlighter,
whole-stroke eraser, lasso select and move, rectangles, ellipses, lines, arrows, typed
text boxes, image insert, and 120-step undo/redo.

**Notes** — Folders → Notebooks → Notes → Pages. Rename anything, duplicate notes,
reorder and delete pages, four paper styles (blank, lined, grid, dots).

**PDF** — import any PDF as annotatable page backgrounds via `pdf.js`, draw on top,
export the flattened result back out as PDF, or a single page as PNG.

**Audio-synced notes** — the Notability signature. Recording stamps every stroke with its
offset into the audio. In replay mode, ink that had not been written yet is ghosted, and
tapping any stroke jumps the recording to the moment you wrote it.

**Lecture transcription** — the part Notability does not do. The recording is sent to
Whisper (free on Groq) and comes back as timestamped segments on the *same millisecond
timeline the strokes are stamped against*. The Lecture panel follows along as the audio
plays, each line shows how much ink you wrote while it was being said, and tapping a line
jumps the recording there. Searching for a phrase nobody wrote down but the lecturer said
finds it and takes you to the second it was spoken. The transcript also feeds summaries,
flashcards and Q&A, so the AI works from what was *said* as well as what you managed to
write.

**AI** — transcribe handwriting page by page with a vision model, summarise, auto-tag and
title, generate flashcards with SM-2-lite scheduling, and ask questions grounded in your
own notes with citations. Semantic search embeds each note and ranks by cosine similarity.

**Everything is indexed automatically.** A background worker picks up notes that have
changed and gone quiet, transcribes the handwriting and refreshes the embedding, so search
covers all your notes rather than only the ones you remembered to process. If OCR is
unavailable the embedding still runs, so a note never silently drops out of search — the
sidebar says plainly when handwriting could not be read.

## Storage model

IndexedDB (Dexie) is the source of truth — the app is fully usable offline and never
requires an account. Strokes store points as a flat `[x, y, pressure, t, …]` array, which
keeps a dense page of handwriting to a few hundred KB rather than a few MB of objects.

Supabase sync is **opt-in** and mirrors local data; it is not required. Set
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `web/.env` and run
`supabase/schema.sql`. Binary data (PDF rasters, audio, images) goes to Storage rather
than Postgres rows, so the 500 MB free database is spent on text and geometry.

Sync runs both ways. Changes upload in the background, and the app pulls on startup so a
reinstalled browser or a second device fills itself back in. Rows are owned by a **vault
id** rather than a per-device id — copy it from the sidebar on one device, paste it under
"Link device" on another, and both see the same notes. Conflicts resolve last-write-wins
on notes; pages, ink, and recordings are only ever added, never removed by a pull, so a
stale device can never delete work off another one. The cost of that choice: deletions do
not propagate between devices.

## AI provider chain

`server/src/router.js` tries providers in order and remembers failures — a 429 puts a
provider on a 10-minute cooldown, other errors 45 seconds.

| Order | Provider | Free tier |
|---|---|---|
| 1 | Gemini 2.5 Flash | ~1,500 req/day, no card — **the only free source of vision (handwriting OCR)** |
| 2 | Groq | 14,400 req/day, no card — text + Whisper, no vision model |
| 3 | OpenRouter | pooled free models |
| 4 | Ollama | unlimited, fully offline, no key |
| 5 | built-in fallback | extractive summary + hashed embedding |

Only step 5 is guaranteed present, which is why the app never hard-fails without keys.

Speech-to-text runs on its own short chain — Groq Whisper large-v3-turbo, then Gemini
audio — because it needs real timestamps, not just text. There is no offline fallback for
speech; without one of those two keys the Lecture panel says so plainly instead of
pretending.

**Model ids go stale, and listing them is not proof they work.** Both providers bit us
here: Groq retires ids outright, and Gemini kept `gemini-2.5-flash` in `/models` while
returning *"no longer available to new users"* on the first real call. Defaults therefore
prefer floating aliases (`gemini-flash-latest`) over pinned versions, and everything is
overridable by env rather than requiring a source edit. To see what an account really has:

```bash
curl https://api.groq.com/openai/v1/models -H "authorization: Bearer $GROQ_API_KEY"
curl "https://generativelanguage.googleapis.com/v1beta/models?key=$GEMINI_API_KEY"
```

Groq ships no vision model on the free tier, so it declares itself text-only and the router
skips it for OCR rather than failing. **Handwriting OCR needs a Gemini key.** A Groq key
alone gives lecture transcription, summaries, flashcards and Q&A — but not handwriting, and
embeddings fall back to the offline hash since Groq has no embeddings endpoint.

Transient failures get one retry before the chain moves on: Gemini answers 503 "high
demand" under load, and dropping to a weaker provider for something that succeeds a second
later is the wrong trade.

Embedding width is pinned to 768 (`GEMINI_EMBED_DIM`) because `gemini-embedding-001`
defaults to 3072 and every vector in the database has to be the same width as the
`vector(768)` column in `supabase/schema.sql`.

## Getting it on your iPad

**Recording requires HTTPS.** `getUserMedia` only runs in a secure context. Safari exempts
`localhost` but not a LAN IP, so over `http://192.168.x.x` the microphone is refused
outright and lecture recording cannot work at all. Testing ink and PDFs over the LAN is
fine; testing audio is not.

**During development** — the dev server already binds `0.0.0.0`. Find your machine's LAN
IP and open `http://<ip>:3001` in Safari on the iPad, with both devices on the same Wi-Fi.

**For daily use** — build and serve it over HTTPS, then in Safari (it must be Safari) tap
Share → Add to Home Screen. iOS requires HTTPS plus a valid manifest and service worker
for installability; both are configured. The built app is served by the API process:

```bash
cd web && npm run build
cd ../server && npm start
```

iPad notes: iOS caps PWA offline storage near 50 MB, which is why PDF rasters and audio
are kept out of the precache. If an update does not appear, force-quit the app and reopen
it — Safari sometimes holds the old service worker.

## Performance

Pages are virtualized: only those within about half a screen of the viewport hold a
canvas, and the live drawing buffer is allocated on pointer-down and released on
pointer-up. Without this a 50-page imported PDF allocated roughly 3.2 GB of canvas backing
store on an iPad and Safari killed the tab; the same 5-page document now sits at 16.6 MB
instead of 83 MB. Committing a stroke repaints only the new ink rather than the whole
page, so commit-to-pixels stays around 20-30 ms with 400+ strokes on a page instead of
growing with every stroke written.

Which pages are mounted is computed arithmetically from the scroll position rather than
with an IntersectionObserver, because IO, scroll events and `requestAnimationFrame` all
run only during a rendering opportunity — in a backgrounded tab they never fire and pages
would sit blank. The geometry is unit-tested (`npm test` in `web/`), including that
scrolling a 50-page document never mounts more than four pages.

## Deploying

Vercel Hobby refuses to build a commit unless every author attributed to it is
a member of the account, and Hobby plans allow no collaborators. Two things
trigger *"the commit author does not have contributing access"*:

- an author email that is not the one on the Vercel account, and
- a `Co-Authored-By:` trailer naming anyone else, including an AI.

So commits here are authored by the Vercel account email and carry no co-author
trailer. Check with `git log -1 --pretty='%an <%ae>'` before wondering why a
deploy was refused.


The repo is deployment-ready: `vercel.json` builds `web/` and serves the Express API from
`api/index.js` as a single function. Client build config lives in `web/.env.production`
and is intentionally committed — the Supabase anon key and API token are shipped to every
browser anyway, and row-level security is what actually protects the notes.

Two server-side secrets must be set as environment variables on the host, never committed:

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | handwriting OCR, embeddings, text |
| `GROQ_API_KEY` | Whisper lecture transcription, fast text |
| `INKWELL_TOKEN` | must equal `VITE_INKWELL_TOKEN` in `web/.env.production` |

Without them the deployment still runs — the app is local-first, so ink, PDFs, backup and
sync all work; only the AI features fall back to the offline stubs.

## Not losing your notes

Three independent layers, because one is not enough for a semester of work:

1. **Persistent storage** — the app asks the browser to stop treating the database as
   evictable cache. Chrome grants it on engagement, Safari once the app is on the Home
   Screen. If it is refused the sidebar says so instead of staying quiet.
2. **Cloud sync** — every stroke enqueues an upload; the app pulls on startup, so a
   reinstalled browser or a second device fills itself back in from the vault.
3. **Backup file** — one self-contained JSON with every note, page, stroke, image, audio
   recording and transcript. Restore merges and never overwrites newer work, and
   re-importing the same file twice changes nothing.

Verified by wiping the database to zero and recovering it both ways: from the file
(2 notes, 2 pages, 1 stroke, 1 recording, audio back as a real Blob with its stroke
timings intact) and from the cloud.

## Known limitations

- **Audio recording is untested end-to-end.** The code path is complete (MediaRecorder
  with a Safari-compatible `audio/mp4` fallback, stroke timestamping, replay seek), but
  the automated browser here has no microphone, so recording and playback have only been
  verified by inspection — not by running them. Test this first on real hardware.
- Handwriting OCR needs a Gemini key — Groq has no free vision model (see above). With a
  Groq key alone, notes are still embedded and searchable, but handwriting is not read.
- Sync deletions still do not propagate between devices, by design (see Storage model).
- Groq caps free uploads at 25 MB, which is roughly a 90-minute Opus recording. Longer
  lectures need chunking, which would mean re-encoding; today the app reports the limit
  rather than silently truncating.
- Handwriting OCR quality depends entirely on the provider. The offline fallback cannot
  read images at all, so transcription needs a real key or Ollama with a vision model.
- Sync does not propagate deletions, by design (see Storage model). A note deleted on the
  iPad still exists on the laptop until deleted there too.
- The offline embedding is a hashed bag-of-ngrams, so with no keys "semantic" search
  behaves like fuzzy keyword matching rather than true semantic retrieval.

## Jarvis integration

`web/src/jarvis/bridge.ts` is the seam, and it is dormant unless `VITE_JARVIS_URL` is set.
Jarvis runs a FastAPI host on `:8020` whose modules share one WebSocket event bus carrying
`{"topic", "data"}` frames; Sedge joins that bus as another client.

```bash
# web/.env
VITE_JARVIS_URL=ws://localhost:8020/ws
```

Commands Jarvis can send, each replying on `<topic>.result`:

| Topic | Effect |
|---|---|
| `inkwell.note.create` | new note in a named notebook, optional starting text |
| `inkwell.note.append` | drop dictated text onto the open note |
| `inkwell.note.read` | hand the note's full text to the assistant |
| `inkwell.search` | keyword or semantic search, returns top hits |
| `inkwell.note.transcribe` | OCR the note and return the text |
| `inkwell.note.summarize` | summarise and return |
| `inkwell.note.open` | bring a note to the foreground |

The handler list is a closed allowlist and every command is local-only — nothing leaves
the device except replies on the same socket. The Jarvis side is not built yet; this is
the contract it will speak to.
