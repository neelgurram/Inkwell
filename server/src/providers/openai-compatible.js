/** Groq, OpenRouter and Ollama all speak the OpenAI chat-completions shape, so
 *  one adapter covers all three; only base URL, auth and model names differ. */
export function openAICompatible(config) {
  const {
    name,
    baseUrl,
    apiKeyEnv,
    textModelEnv,
    visionModelEnv,
    defaultTextModel,
    defaultVisionModel,
    embedModelEnv,
    defaultEmbedModel,
    extraHeaders = {},
    requiresKey = true,
  } = config

  const key = () => (apiKeyEnv ? process.env[apiKeyEnv]?.trim() : undefined)
  const base = () => (process.env[`${name.toUpperCase()}_URL`] || baseUrl).replace(/\/$/, '')
  const textModel = () => process.env[textModelEnv] || defaultTextModel
  const visionModel = () => process.env[visionModelEnv] || defaultVisionModel

  async function post(path, body) {
    const res = await fetch(`${base()}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(key() ? { authorization: `Bearer ${key()}` } : {}),
        ...extraHeaders,
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`${name} ${res.status}: ${(await res.text()).slice(0, 300)}`)
    return res.json()
  }

  async function complete(messages, model, { json, maxTokens = 2048, temperature = 0.4 } = {}) {
    const data = await post('/chat/completions', {
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    })
    const text = data.choices?.[0]?.message?.content?.trim()
    if (!text) throw new Error(`${name} returned no text`)
    return { text, model }
  }

  return {
    name,
    available: () => (requiresKey ? Boolean(key()) : true),
    supportsVision: Boolean(defaultVisionModel),

    chat({ prompt, system, json, maxTokens, temperature }) {
      const messages = []
      if (system) messages.push({ role: 'system', content: system })
      messages.push({ role: 'user', content: prompt })
      return complete(messages, textModel(), { json, maxTokens, temperature })
    },

    vision({ prompt, images, system, json, maxTokens }) {
      const content = [{ type: 'text', text: prompt }]
      for (const url of images) content.push({ type: 'image_url', image_url: { url } })
      const messages = []
      if (system) messages.push({ role: 'system', content: system })
      messages.push({ role: 'user', content })
      return complete(messages, visionModel(), { json, maxTokens, temperature: 0.1 })
    },

    // Only expose embed() when the provider actually has an embedding model.
    // Groq and OpenRouter (as configured) do not, and a stub that always threw
    // meant the router "tried" them, failed, and put them on cooldown — which
    // took them out of the CHAT chain too.
    ...(defaultEmbedModel
      ? {
          async embed({ texts }) {
            const model = process.env[embedModelEnv] || defaultEmbedModel
            const data = await post('/embeddings', { model, input: texts })
            const vectors = (data.data ?? []).map(d => d.embedding)
            if (vectors.length !== texts.length) throw new Error(`${name} embed length mismatch`)
            return { vectors, model }
          },
        }
      : {}),
  }
}

// Groq's catalogue turns over often, and a model id that no longer exists 404s
// on every call. Verify with:
//   curl https://api.groq.com/openai/v1/models -H "authorization: Bearer $GROQ_API_KEY"
// and override GROQ_MODEL / GROQ_VISION_MODEL rather than editing this file.
export const groq = openAICompatible({
  name: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  apiKeyEnv: 'GROQ_API_KEY',
  textModelEnv: 'GROQ_MODEL',
  defaultTextModel: 'openai/gpt-oss-120b',
  visionModelEnv: 'GROQ_VISION_MODEL',
  // No vision model ships on the current free catalogue, so Groq declares
  // itself text-only and the router skips it for OCR instead of 404ing. Set
  // GROQ_VISION_MODEL if one becomes available on your account.
  defaultVisionModel: undefined,
})

export const openrouter = openAICompatible({
  name: 'openrouter',
  baseUrl: 'https://openrouter.ai/api/v1',
  apiKeyEnv: 'OPENROUTER_API_KEY',
  textModelEnv: 'OPENROUTER_MODEL',
  defaultTextModel: 'deepseek/deepseek-chat-v3.1:free',
  visionModelEnv: 'OPENROUTER_VISION_MODEL',
  defaultVisionModel: 'meta-llama/llama-3.2-11b-vision-instruct:free',
  extraHeaders: {
    'HTTP-Referer': 'http://localhost:3000',
    'X-Title': 'Inkwell',
  },
})

/** Ollama needs no key — it is the unlimited, fully offline last resort. */
export const ollama = openAICompatible({
  name: 'ollama',
  baseUrl: 'http://127.0.0.1:11434/v1',
  apiKeyEnv: null,
  textModelEnv: 'OLLAMA_MODEL',
  defaultTextModel: 'llama3.2',
  visionModelEnv: 'OLLAMA_VISION_MODEL',
  defaultVisionModel: 'llama3.2-vision',
  embedModelEnv: 'OLLAMA_EMBED_MODEL',
  defaultEmbedModel: 'nomic-embed-text',
  requiresKey: false,
})
