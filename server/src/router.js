import { gemini } from './providers/gemini.js'
import { groq, ollama, openrouter } from './providers/openai-compatible.js'
import { local } from './providers/local.js'

/** Order matters: highest free daily ceiling first, then the other free tiers,
 *  then unlimited-but-local Ollama, then the never-fails offline stub. */
export const CHAIN = [gemini, groq, openrouter, ollama, local]

/** A provider that just rate-limited us is skipped until this timestamp. */
const cooldown = new Map()

function usable(p, capability) {
  if (!p.available()) return false
  if (capability === 'vision' && !p.supportsVision) return false
  if (capability === 'embed' && !p.embed) return false
  const until = cooldown.get(p.name) ?? 0
  return Date.now() >= until
}

function penalise(name, err) {
  const msg = String(err?.message ?? err)
  // 429 / quota errors earn a long timeout; transient errors a short one.
  const rateLimited = /\b429\b|quota|rate.?limit|resource.?exhausted/i.test(msg)
  cooldown.set(name, Date.now() + (rateLimited ? 10 * 60_000 : 45_000))
}

export async function run(capability, payload) {
  const errors = []
  const candidates = CHAIN.filter(p => usable(p, capability))
  // If everything is cooling down, try anyway rather than failing outright.
  const pool = candidates.length ? candidates : CHAIN.filter(p => p.available() && (capability !== 'vision' || p.supportsVision))

  for (const provider of pool) {
    const fn = provider[capability === 'embed' ? 'embed' : capability === 'vision' ? 'vision' : 'chat']
    if (!fn) continue
    try {
      const started = Date.now()
      const result = await fn.call(provider, payload)
      cooldown.delete(provider.name)
      return { ...result, provider: provider.name, ms: Date.now() - started }
    } catch (err) {
      penalise(provider.name, err)
      errors.push(`${provider.name}: ${String(err?.message ?? err).slice(0, 200)}`)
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
    cooldownMs: Math.max(0, (cooldown.get(p.name) ?? 0) - Date.now()),
  }))
}
