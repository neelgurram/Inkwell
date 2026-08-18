const BASE = 'https://generativelanguage.googleapis.com/v1beta'

const key = () => process.env.GEMINI_API_KEY?.trim()
const textModel = () => process.env.GEMINI_MODEL || 'gemini-2.5-flash'
const embedModel = () => process.env.GEMINI_EMBED_MODEL || 'text-embedding-004'

function parseDataUrl(dataUrl) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl)
  if (!m) throw new Error('expected a base64 data URL')
  return { mimeType: m[1], data: m[2] }
}

async function generate(parts, { system, json, maxTokens = 2048, temperature = 0.4 } = {}) {
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      ...(json ? { responseMimeType: 'application/json' } : {}),
    },
  }
  if (system) body.systemInstruction = { parts: [{ text: system }] }

  const res = await fetch(`${BASE}/models/${textModel()}:generateContent?key=${key()}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const data = await res.json()
  const text = (data.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('').trim()
  if (!text) throw new Error('gemini returned no text')
  return { text, model: textModel() }
}

export const gemini = {
  name: 'gemini',
  available: () => Boolean(key()),
  supportsVision: true,

  chat: ({ prompt, system, json, maxTokens, temperature }) =>
    generate([{ text: prompt }], { system, json, maxTokens, temperature }),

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
