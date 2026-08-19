import { gemini } from './providers/gemini.js'
import { groq, ollama, openrouter } from './providers/openai-compatible.js'
import { local } from './providers/local.js'

/** Order matters: highest free daily ceiling first, then the other free tiers,
 *  then unlimited-but-local Ollama, then the never-fails offline stub. */
export const CHAIN = [gemini, groq, openrouter, ollama, local]

/** Skip-until timestamps, keyed per provider AND capability: a provider failing
 *  at vision says nothing about whether it can still answer chat, and benching
 *  it everywhere was throwing away working capacity. */
const cooldown = new Map()
const key = (name, capability) => `${name}:${capability}`

function usable(p, capability) {
  if (!p.available()) return false
  if (capability === 'vision' && !p.supportsVision) return false
  if (capability === 'embed' && !p.embed) return false
  const until = cooldown.get(key(p.name, capability)) ?? 0
  return Date.now() >= until
}

function penalise(name, capability, err) {
  const msg = String(err?.message ?? err)
  // 429 / quota errors earn a long timeout; transient errors a short one.
  const rateLimited = /\b429\b|quota|rate.?limit|resource.?exhausted/i.test(msg)
  cooldown.set(key(name, capability), Date.now() + (rateLimited ? 10 * 60_000 : 45_000))
}

export async function run(capability, payload) {
  const errors = []
  const candidates = CHAIN.filter(p => usable(p, capability))
  // If everything is cooling down, try anyway rather than failing outright.
  const pool = candidates.length ? candidates : CHAIN.filter(p => p.available() && (capability !== 'vision' || p.supportsVision))

  /** 5xx and connection blips are the provider being briefly busy, not the
   *  request being wrong — Gemini in particular answers 503 "high demand" under
   *  load. Falling straight through to a weaker provider (or to none at all)
   *  for something that would succeed a second later is the wrong trade. */
  const transient = err => {
    const msg = String(err?.message ?? err)
    return /\b5\d\d\b/.test(msg) || /high demand|overload|unavailable|ECONNRESET|fetch failed|timeout/i.test(msg)
  }

  for (const provider of pool) {
    const fn = provider[capability === 'embed' ? 'embed' : capability === 'vision' ? 'vision' : 'chat']
    if (!fn) continue
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const started = Date.now()
        const result = await fn.call(provider, payload)
        cooldown.delete(key(provider.name, capability))
        return { ...result, provider: provider.name, ms: Date.now() - started }
      } catch (err) {
        if (attempt === 0 && transient(err)) {
          await new Promise(r => setTimeout(r, 1200))
          continue
        }
        penalise(provider.name, capability, err)
        errors.push(`${provider.name}: ${String(err?.message ?? err).slice(0, 200)}`)
        break
      }
    }
  }
  const error = new Error(`all providers failed -> ${errors.join(' | ')}`)
  error.status = 502
  throw error
}

export function status() {
  return CHAIN.map(p => ({
    name: p.name,
    available: p.available(),
    vision: Boolean(p.supportsVision),
    embed: Boolean(p.embed),
    cooldownMs: Math.max(
      0,
      Math.max(...['chat', 'vision', 'embed'].map(c => cooldown.get(key(p.name, c)) ?? 0)) - Date.now(),
    ),
  }))
}
