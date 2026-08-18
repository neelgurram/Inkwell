/**
 * Lecture audio transcription.
 *
 * Separate from the text/vision chain in router.js because the capability is
 * different: we want word-accurate speech with *timestamps*, so the segments
 * can be lined up against the stroke timeline the client already records.
 *
 * Groq runs Whisper large-v3-turbo on its free tier and is the best option by
 * a wide margin — fast, accurate, and it returns segment timings directly.
 * Gemini can also listen to audio and is the fallback; its timings are
 * self-reported by the model rather than produced by a forced aligner, so they
 * drift on long recordings. There is no offline fallback: local speech-to-text
 * would mean shipping a model, which is out of scope.
 */

/** Groq rejects uploads over 25 MB on the free tier. */
const GROQ_MAX_BYTES = 25 * 1024 * 1024
const GEMINI_MAX_BYTES = 18 * 1024 * 1024

const clean = t => String(t ?? '').replace(/\s+/g, ' ').trim()

function normalise(segments) {
  return segments
    .map(s => ({
      start: Math.max(0, Math.round((Number(s.start) || 0) * 1000)),
      end: Math.max(0, Math.round((Number(s.end) || 0) * 1000)),
      text: clean(s.text),
    }))
    .filter(s => s.text)
    .sort((a, b) => a.start - b.start)
}

async function groqWhisper({ buffer, mimeType, filename }) {
  const key = process.env.GROQ_API_KEY?.trim()
  if (!key) throw new Error('no GROQ_API_KEY')
  if (buffer.length > GROQ_MAX_BYTES) {
    throw new Error(
      `recording is ${(buffer.length / 1048576).toFixed(1)} MB; Groq's free tier caps uploads at 25 MB`,
    )
  }
  const form = new FormData()
  form.append('file', new Blob([buffer], { type: mimeType || 'audio/webm' }), filename || 'lecture.webm')
  form.append('model', process.env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo')
  form.append('response_format', 'verbose_json')
  form.append('timestamp_granularities[]', 'segment')
  form.append('temperature', '0')

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
    body: form,
  })
  if (!res.ok) throw new Error(`groq whisper ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const data = await res.json()
  const segments = normalise(data.segments ?? [])
  if (!segments.length && clean(data.text)) {
    return { segments: [{ start: 0, end: 0, text: clean(data.text) }], model: 'whisper-large-v3-turbo' }
  }
  return { segments, model: process.env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo' }
}

async function geminiAudio({ buffer, mimeType }) {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) throw new Error('no GEMINI_API_KEY')
  if (buffer.length > GEMINI_MAX_BYTES) {
    throw new Error(
      `recording is ${(buffer.length / 1048576).toFixed(1)} MB; inline audio to Gemini is capped near 18 MB`,
    )
  }
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text:
                'You transcribe lecture audio. Respond with JSON only: ' +
                '{"segments":[{"start":<seconds>,"end":<seconds>,"text":"..."}]}. ' +
                'Break on natural sentence boundaries, roughly every 5-15 seconds. ' +
                'Transcribe only what is spoken; never summarise or invent.',
            },
          ],
        },
        contents: [
          {
            role: 'user',
            parts: [
              { text: 'Transcribe this recording with timestamps.' },
              { inlineData: { mimeType: mimeType || 'audio/webm', data: buffer.toString('base64') } },
            ],
          },
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 8192, responseMimeType: 'application/json' },
      }),
    },
  )
  if (!res.ok) throw new Error(`gemini audio ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const data = await res.json()
  const text = (data.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('')
  let parsed
  try {
    parsed = JSON.parse(text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim())
  } catch {
    throw new Error('gemini returned unparseable transcript JSON')
  }
  return { segments: normalise(parsed.segments ?? []), model }
}

export async function transcribeAudio(payload) {
  const errors = []
  for (const provider of [groqWhisper, geminiAudio]) {
    try {
      const started = Date.now()
      const result = await provider(payload)
      if (!result.segments.length) throw new Error('empty transcript')
      return { ...result, provider: provider.name, ms: Date.now() - started }
    } catch (err) {
      errors.push(`${provider.name}: ${String(err?.message ?? err).slice(0, 220)}`)
    }
  }
  const error = new Error(
    `speech-to-text unavailable — ${errors.join(' | ')}. Add a free Groq key ` +
      '(https://console.groq.com/keys) to enable lecture transcription.',
  )
  error.status = 502
  throw error
}

export function audioProviderStatus() {
  return [
    { name: 'groq-whisper', available: Boolean(process.env.GROQ_API_KEY?.trim()), maxMB: 25 },
    { name: 'gemini-audio', available: Boolean(process.env.GEMINI_API_KEY?.trim()), maxMB: 18 },
  ]
}
