process.env.GROQ_API_KEY = 'test-key'
const { transcribeAudio } = await import('file:///C:/Users/gurra/Inkwell/server/src/providers/audio.js')

let captured = null
globalThis.fetch = async (url, opts) => {
  captured = { url, form: opts.body }
  return {
    ok: true,
    json: async () => ({
      text: 'full text',
      segments: [
        { start: 12.48, end: 17.02, text: '  Nash   equilibrium is a\nstable state. ' },
        { start: 0.0,   end: 4.31,  text: 'Good morning everyone.' },
        { start: 4.31,  end: 12.48, text: 'Today we cover game theory.' },
        { start: 17.02, end: 19.0,  text: '   ' },
      ],
    }),
  }
}

const out = await transcribeAudio({
  buffer: Buffer.alloc(1024), mimeType: 'audio/webm', filename: 'lecture.webm',
})

const checks = []
const eq = (name, got, want) => checks.push({ name, ok: JSON.stringify(got) === JSON.stringify(want), got })

eq('provider', out.provider, 'groqWhisper')
eq('segment count (blank dropped)', out.segments.length, 3)
eq('sorted by start', out.segments.map(s => s.start), [0, 4310, 12480])
eq('seconds converted to ms', out.segments[2].start, 12480)
eq('whitespace collapsed', out.segments[2].text, 'Nash equilibrium is a stable state.')
eq('endpoint', new URL(captured.url).pathname, '/openai/v1/audio/transcriptions')
eq('sends multipart FormData', captured.form instanceof FormData, true)
eq('requests segment timestamps', captured.form.get('timestamp_granularities[]'), 'segment')
eq('verbose_json', captured.form.get('response_format'), 'verbose_json')

// oversize guard falls through to gemini, which has no key -> 502
try {
  await transcribeAudio({ buffer: Buffer.alloc(26 * 1024 * 1024), mimeType: 'audio/webm' })
  checks.push({ name: '26MB rejected', ok: false, got: 'no throw' })
} catch (e) {
  checks.push({ name: '26MB rejected with size message', ok: /25 MB/.test(e.message), got: e.message.slice(0, 90) })
}

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `  -> ${JSON.stringify(c.got)}`}`)
console.log(checks.every(c => c.ok) ? '\nALL PASS' : '\nFAILURES PRESENT')
