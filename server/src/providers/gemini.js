const BASE = 'https://generativelanguage.googleapis.com/v1beta'

const key = () => process.env.GEMINI_API_KEY?.trim()

// Prefer the floating aliases. Pinned ids go stale — models get retired, and
// some stay listed by /models while returning "no longer available to new
// users" on the first real call, so listing them is not proof they work.
// The -latest aliases track whatever the account can actually use.
const textModel = () => process.env.GEMINI_MODEL || 'gemini-flash-latest'
const embedModel = () => process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001'

/** Embeddings are stored in a pgvector(768) column and compared client-side, so
 *  every vector in the database has to be the same width. gemini-embedding-001
 *  defaults to 3072, hence the explicit request. */
const EMBED_DIM = Number(process.env.GEMINI_EMBED_DIM || 768)

function parseDataUrl(dataUrl) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl)
  if (!m) throw new Error('expected a base64 data URL')
  return { mimeType: m[1], data: m[2] }
}

async function generate(parts, { system, json, maxTokens = 2048, temperature = 0.4, thinking = true } = {}) {
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      /**
       * 2.5 Flash reasons before it writes, and that reasoning is spent out of
       * maxOutputTokens — so a request can burn the whole budget thinking and
       * return a reply that stops mid-word. Callers that want a short, direct
       * answer can turn it off and get the tokens back.
       */
      ...(thinking ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
      ...(json ? { responseMimeType: 'application/json' } : {}),
    },
  }
  if (system) body.systemInstruction = { parts: [{ text: system }] }

  const call = async payload => {
    const r = await fetch(`${BASE}/models/${textModel()}:generateContent?key=${key()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    return { ok: r.ok, status: r.status, text: r.ok ? null : (await r.text()).slice(0, 300), json: r.ok ? await r.json() : null }
  }

  let res = await call(body)
  // `thinkingConfig` only exists on models that can think. Rather than keeping
  // a list of which those are — a list that goes stale every release — ask, and
  // drop the field if the model says it does not know it. Retrying here rather
  // than letting the request fail matters because the router benches a provider
  // that errors, which would take Gemini out for every other feature too.
  if (!res.ok && res.status === 400 && /thinking/i.test(res.text ?? '')) {
    const { thinkingConfig, ...rest } = body.generationConfig
    void thinkingConfig
    res = await call({ ...body, generationConfig: rest })
  }
  if (!res.ok) throw new Error(`gemini ${res.status}: ${res.text}`)
  const data = res.json
  const text = (data.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('').trim()
  if (!text) throw new Error('gemini returned no text')
  return { text, model: textModel() }
}

export const gemini = {
  name: 'gemini',
  available: () => Boolean(key()),
  supportsVision: true,

  chat: ({ prompt, system, json, maxTokens, temperature, thinking }) =>
    generate([{ text: prompt }], { system, json, maxTokens, temperature, thinking }),

  vision: ({ prompt, images, system, json, maxTokens }) => {
    const parts = [{ text: prompt }]
    for (const img of images) parts.push({ inlineData: parseDataUrl(img) })
    return generate(parts, { system, json, maxTokens, temperature: 0.1 })
  },

  async embed({ texts }) {
    const res = await fetch(`${BASE}/models/${embedModel()}:batchEmbedContents?key=${key()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        requests: texts.map(text => ({
          model: `models/${embedModel()}`,
          content: { parts: [{ text }] },
          outputDimensionality: EMBED_DIM,
        })),
      }),
    })
    if (!res.ok) throw new Error(`gemini embed ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const data = await res.json()
    const vectors = (data.embeddings ?? []).map(e => e.values)
    if (vectors.length !== texts.length) throw new Error('gemini embed length mismatch')
    return { vectors, model: embedModel() }
  },
}
