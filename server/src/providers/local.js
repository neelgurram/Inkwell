/** Zero-dependency fallbacks so the app never hard-fails with no keys and no
 *  Ollama. They are deliberately modest: a hashed bag-of-ngrams embedding and
 *  an extractive summariser. Good enough to keep search and summaries useful
 *  offline; every real provider outranks them in the chain. */

const DIM = 384

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 1)
}

function hash(str, seed = 2166136261) {
  let h = seed
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

const STOP = new Set(
  'the a an and or but if then than that this these those of to in on for with as is are was were be been being it its by at from we you i he she they them not no so such can will would should could may might do does did have has had'.split(
    ' ',
  ),
)

/** Hashed unigram + bigram vector, L2-normalised. Cosine similarity over these
 *  behaves like a fuzzy keyword match — not semantic, but never wrong-headed. */
export function localEmbedOne(text) {
  const vec = new Float64Array(DIM)
  const tokens = tokenize(text).filter(t => !STOP.has(t))
  for (let i = 0; i < tokens.length; i++) {
    vec[hash(tokens[i]) % DIM] += 1
    if (i > 0) vec[hash(`${tokens[i - 1]}_${tokens[i]}`) % DIM] += 0.6
  }
  let norm = 0
  for (const v of vec) norm += v * v
  norm = Math.sqrt(norm) || 1
  return Array.from(vec, v => v / norm)
}

function splitSentences(text) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 20)
}

export const local = {
  name: 'local',
  available: () => true,
  supportsVision: false,

  async chat({ prompt, system }) {
    const source = `${system ?? ''}\n${prompt}`
    const sentences = splitSentences(prompt)
    if (!sentences.length) {
      return {
        text:
          'No AI provider is configured. Add a free Gemini or Groq key to server/.env, ' +
          'or run Ollama locally, to enable summaries and Q&A.',
        model: 'local-extractive',
      }
    }
    // Rank sentences by term frequency of the document's own vocabulary.
    const freq = new Map()
    for (const t of tokenize(source)) if (!STOP.has(t)) freq.set(t, (freq.get(t) ?? 0) + 1)
    const scored = sentences.map(s => {
      const terms = tokenize(s).filter(t => !STOP.has(t))
      const score = terms.reduce((acc, t) => acc + (freq.get(t) ?? 0), 0) / (terms.length || 1)
      return { s, score }
    })
    const top = scored.sort((a, b) => b.score - a.score).slice(0, 5)
    const ordered = sentences.filter(s => top.some(t => t.s === s))
    return {
      text: `${ordered.map(s => `• ${s}`).join('\n')}\n\n(Offline extractive summary — configure a free LLM key for real analysis.)`,
      model: 'local-extractive',
    }
  },

  async vision() {
    throw new Error('local provider cannot read images')
  },

  async embed({ texts }) {
    return { vectors: texts.map(localEmbedOne), model: 'local-hash-384' }
  },
}
