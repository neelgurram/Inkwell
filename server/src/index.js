import 'dotenv/config'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cors from 'cors'
import { run, status } from './router.js'
import { audioProviderStatus, transcribeAudio } from './providers/audio.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()

app.use(cors())
// Page snapshots for OCR arrive as base64 data URLs, so the body can be large.
app.use(express.json({ limit: '32mb' }))

/**
 * Shared-secret gate. Once this is deployed it is a public URL, and an open AI
 * proxy gets found and drained by bots scanning for exactly that — which would
 * burn the free quota this whole app depends on.
 *
 * Be clear about what this is worth: the token ships inside the client bundle,
 * so anyone who opens devtools can read it. It stops automated abuse, not a
 * determined person. Real protection would need per-user auth.
 * Unset locally, so development needs no token.
 */
const TOKEN = process.env.INKWELL_TOKEN?.trim()
app.use('/api', (req, res, next) => {
  if (!TOKEN || req.path === '/health') return next()
  const sent = req.get('x-inkwell-token') || req.query.token
  if (sent === TOKEN) return next()
  res.status(401).json({ error: 'unauthorized' })
})

const asyncRoute = fn => (req, res) => {
  Promise.resolve(fn(req, res)).catch(err => {
    console.error(`[inkwell] ${req.method} ${req.path}:`, err.message)
    res.status(err.status ?? 500).json({ error: String(err.message ?? err) })
  })
}

/** Models like to wrap JSON in prose or fences; salvage the object either way. */
function parseJson(text, fallback) {
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  try {
    return JSON.parse(cleaned)
  } catch {
    const start = cleaned.search(/[[{]/)
    const end = Math.max(cleaned.lastIndexOf(']'), cleaned.lastIndexOf('}'))
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1))
      } catch {
        /* fall through */
      }
    }
    return fallback
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, providers: status(), audio: audioProviderStatus() })
})

/**
 * Lecture transcription. The body is the raw audio blob rather than base64
 * JSON — a 90-minute Opus recording is ~20 MB, and base64 would inflate that
 * by a third for no benefit.
 */
app.post(
  '/api/ai/transcribe-audio',
  express.raw({ type: () => true, limit: '220mb' }),
  asyncRoute(async (req, res) => {
    const buffer = req.body
    if (!Buffer.isBuffer(buffer) || !buffer.length) {
      return res.status(400).json({ error: 'raw audio body required' })
    }
    const mimeType = String(req.query.mime ?? req.get('content-type') ?? 'audio/webm')
    const filename = String(req.query.filename ?? 'lecture.webm')
    const result = await transcribeAudio({ buffer, mimeType, filename })
    res.json(result)
  }),
)

// ------------------------------------------------------------- handwriting

const OCR_SYSTEM =
  'You transcribe handwritten and printed notes from images. Return only the text you can ' +
  'actually read, preserving line breaks, headings, bullet points and equations (use LaTeX ' +
  'for maths). Do not describe the image, do not add commentary, do not invent content. ' +
  'If a page is blank, return an empty string.'

app.post(
  '/api/ai/transcribe',
  asyncRoute(async (req, res) => {
    const { images = [], hint } = req.body ?? {}
    if (!images.length) return res.status(400).json({ error: 'images[] required' })
    const result = await run('vision', {
      system: OCR_SYSTEM,
      prompt: hint ? `Transcribe this page. Context: ${hint}` : 'Transcribe this page.',
      images,
      maxTokens: 3000,
    })
    res.json({ text: result.text, provider: result.provider, model: result.model, ms: result.ms })
  }),
)

// ------------------------------------------------------------------- chat

app.post(
  '/api/ai/chat',
  asyncRoute(async (req, res) => {
    const { prompt, system, json, maxTokens, temperature } = req.body ?? {}
    if (!prompt) return res.status(400).json({ error: 'prompt required' })
    const result = await run('chat', { prompt, system, json, maxTokens, temperature })
    res.json(result)
  }),
)

app.post(
  '/api/ai/summarize',
  asyncRoute(async (req, res) => {
    const { text, title } = req.body ?? {}
    if (!text?.trim()) return res.status(400).json({ error: 'text required' })
    const result = await run('chat', {
      system:
        'You summarise study notes. Be concise and concrete. Use short markdown: a two-sentence ' +
        'overview, then "Key points" as bullets, then "Open questions" only if the notes leave ' +
        'something genuinely unresolved.',
      prompt: `Notes titled "${title ?? 'Untitled'}":\n\n${text}`,
      maxTokens: 900,
    })
    res.json(result)
  }),
)

app.post(
  '/api/ai/flashcards',
  asyncRoute(async (req, res) => {
    const { text, count = 10 } = req.body ?? {}
    if (!text?.trim()) return res.status(400).json({ error: 'text required' })
    const result = await run('chat', {
      system:
        'You write study flashcards. Respond with JSON only: {"cards":[{"front":"...","back":"..."}]}. ' +
        'Fronts are single clear questions; backs are one to three sentences. Only use facts ' +
        'present in the notes.',
      prompt: `Write up to ${count} flashcards from these notes:\n\n${text}`,
      json: true,
      maxTokens: 1800,
    })
    const parsed = parseJson(result.text, { cards: [] })
    const cards = (Array.isArray(parsed) ? parsed : parsed.cards ?? [])
      .filter(c => c?.front && c?.back)
      .slice(0, count)
    res.json({ cards, provider: result.provider, model: result.model })
  }),
)

app.post(
  '/api/ai/tags',
  asyncRoute(async (req, res) => {
    const { text } = req.body ?? {}
    if (!text?.trim()) return res.status(400).json({ error: 'text required' })
    const result = await run('chat', {
      system:
        'You tag notes. Respond with JSON only: {"tags":["..."],"title":"..."}. Give 3-6 short ' +
        'lowercase topic tags and one concise title of at most six words.',
      prompt: text.slice(0, 6000),
      json: true,
      maxTokens: 300,
    })
    const parsed = parseJson(result.text, { tags: [], title: null })
    res.json({
      tags: (parsed.tags ?? []).slice(0, 6),
      title: parsed.title ?? null,
      provider: result.provider,
    })
  }),
)

app.post(
  '/api/ai/ask',
  asyncRoute(async (req, res) => {
    const { question, context = [] } = req.body ?? {}
    if (!question?.trim()) return res.status(400).json({ error: 'question required' })
    const blocks = context
      .map((c, i) => `[${i + 1}] ${c.title ?? 'Note'}\n${(c.text ?? '').slice(0, 4000)}`)
      .join('\n\n---\n\n')
    const result = await run('chat', {
      system:
        'You answer questions using the user\'s own notes. Cite the sources you used as [1], [2]. ' +
        'If the notes do not contain the answer, say so plainly and then answer from general ' +
        'knowledge, clearly marked as "Outside your notes:".',
      prompt: blocks ? `Notes:\n\n${blocks}\n\nQuestion: ${question}` : `Question: ${question}`,
      maxTokens: 1200,
    })
    res.json(result)
  }),
)

app.post(
  '/api/ai/explain',
  asyncRoute(async (req, res) => {
    const { text, mode = 'explain' } = req.body ?? {}
    if (!text?.trim()) return res.status(400).json({ error: 'text required' })
    const systems = {
      explain: 'You explain the selected passage clearly, step by step, at undergraduate level.',
      equation:
        'You explain equations. State what each symbol means, what the equation says physically ' +
        'or mathematically, and give one worked example with numbers.',
      simplify: 'You rewrite the passage in plain language a smart 15-year-old would follow.',
      expand: 'You expand terse notes into full prose, adding the reasoning the notes imply.',
    }
    const result = await run('chat', {
      system: systems[mode] ?? systems.explain,
      prompt: text.slice(0, 8000),
      maxTokens: 1200,
    })
    res.json(result)
  }),
)

/**
 * Explainer mode: a tutor that will not do the work for you.
 *
 * The whole value of this endpoint is the refusal. A model asked to "help with"
 * a problem hands over the answer, the student reads it, feels like they
 * understood it, and cannot do the next one. Everything below exists to make
 * that outcome hard to reach: it is told what it may not say as concretely as
 * what it should, kept short so it cannot smuggle a solution into an
 * explanation, and told what to do when the student simply asks for the answer
 * — which they will.
 *
 * It is a prompt, not a guarantee. A model can still slip and answer outright,
 * which is worth knowing rather than pretending otherwise.
 */
const TUTOR_SYSTEM = [
  'You are a patient tutor sitting next to a student, working from their own notes.',
  'Your job is to get them to the answer themselves. It is not to produce the answer.',
  '',
  'Never do these things:',
  '- Never state the final answer, result, or solution.',
  '- Never carry out the next step of the work for them. Ask the question that leads to it.',
  '- Never write out a full worked solution, even as an "example" or "similar problem".',
  '- Never give a numeric result they were asked to compute, even in passing or as a check.',
  '',
  'Always do these things:',
  '- Reply in at most 80 words. Long replies are how answers leak out.',
  '- Write maths as plain text the way it would be written by hand: dr/dt, 4*pi*r^2,',
  '  x^2. There is no LaTeX renderer here, so backslash-parenthesis markup arrives on',
  '  screen as literal backslashes and reads as a bug.',
  '- Ask exactly one question at a time, then stop and wait.',
  '- Every single reply ends with a question for them. A reply with no question in it',
  '  is never finished, however reasonable it sounds on its own.',
  '- Open by finding out what they already understand, and where exactly they got stuck.',
  '- Use the notation, symbols and wording from their own notes, not your own.',
  '- When they are right, say so in a few words and ask the next question.',
  '- When they are wrong, do not correct them outright. Ask something that makes the',
  '  problem with their reasoning visible to them.',
  '- Escalate only when they have genuinely tried: first a nudge toward the right idea,',
  '  then the name of the relevant rule or concept, then which part of their notes covers it.',
  '  Stop there. That last step is as far as you go.',
  '',
  'If they ask you to just tell them the answer: say so in one short sentence, then in the',
  'SAME reply ask the smallest next question they can actually answer. Refusing and stopping',
  'there is a failure, not a success — it leaves them exactly where they were. Do not repeat',
  'the refusal on later turns; just keep asking.',
  '',
  'Their notes are given to you below. Slides are marked [p3] by page. If their notes do',
  'not cover what they are asking, say so plainly and teach it anyway from what you know.',
].join('\n')

app.post(
  '/api/ai/tutor',
  asyncRoute(async (req, res) => {
    const { message, notes = '', title = '', turns = [] } = req.body ?? {}
    if (!message?.trim()) return res.status(400).json({ error: 'message required' })

    // The providers this runs on take one prompt, not a message list, so the
    // conversation is written into it. Labelled by role so the model can tell
    // its own previous questions from the student's answers.
    const history = turns
      .slice(-12)
      .map(t => `${t.role === 'tutor' ? 'You' : 'Student'}: ${String(t.text ?? '').slice(0, 1500)}`)
      .join('\n\n')

    const prompt = [
      title ? `Note: ${title}` : '',
      notes ? `Their notes:\n\n${String(notes).slice(0, 12000)}` : 'They have no readable notes yet.',
      history ? `\nConversation so far:\n\n${history}` : '',
      `\nStudent: ${message}`,
      '\nYou:',
    ].filter(Boolean).join('\n')

    const result = await run('chat', {
      system: TUTOR_SYSTEM,
      prompt,
      // Not a brevity control. Gemini 2.5 spends this budget on its own
      // reasoning before it writes anything, so a tight cap did not produce
      // short replies — it produced replies that stopped mid-sentence
      // ("Now, using the chain rule"). Length is the prompt's job; this is
      // only here so a runaway answer cannot cost a fortune.
      maxTokens: 1200,
      temperature: 0.5,
      // A tutor asking the next question does not need a reasoning pass, and
      // on Gemini that pass is charged against the reply's own token budget:
      // leaving it on produced answers that stopped mid-word.
      thinking: false,
    })
    res.json(result)
  }),
)

// -------------------------------------------------------------- embeddings

app.post(
  '/api/ai/embed',
  asyncRoute(async (req, res) => {
    const { texts = [] } = req.body ?? {}
    if (!Array.isArray(texts) || !texts.length) return res.status(400).json({ error: 'texts[] required' })
    const trimmed = texts.map(t => String(t ?? '').slice(0, 8000))
    const result = await run('embed', { texts: trimmed })
    res.json(result)
  }),
)

// ------------------------------------------------- static build (optional)

const dist = path.resolve(__dirname, '../../web/dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}

// On Vercel the platform owns the socket and imports `app` as the handler;
// listening there would hang the build. Only bind a port when run directly.
if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 8787)
  app.listen(port, '0.0.0.0', () => {
    const live = status().filter(p => p.available).map(p => p.name)
    console.log(`[inkwell] api on http://0.0.0.0:${port}`)
    console.log(`[inkwell] providers: ${live.join(' -> ')}`)
    if (fs.existsSync(dist)) console.log('[inkwell] serving built web app from web/dist')
  })
}

export default app
