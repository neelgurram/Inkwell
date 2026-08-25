const API = import.meta.env.VITE_API_BASE ?? '/api'

/** Shared secret for the deployed proxy. Present in the bundle by necessity —
 *  it deters bots that scan for open AI endpoints, not a human with devtools. */
const TOKEN = import.meta.env.VITE_INKWELL_TOKEN as string | undefined

export const apiHeaders = (extra: Record<string, string> = {}) => ({
  ...(TOKEN ? { 'x-inkwell-token': TOKEN } : {}),
  ...extra,
})

export interface AIResult {
  text: string
  provider: string
  model: string
  ms?: number
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: apiHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(detail ? `${res.status}: ${detail.slice(0, 200)}` : `request failed (${res.status})`)
  }
  return res.json() as Promise<T>
}

export interface ProviderStatus {
  name: string
  available: boolean
  vision: boolean
  embed: boolean
  cooldownMs: number
}

export async function health(): Promise<{ ok: boolean; providers: ProviderStatus[] }> {
  const res = await fetch(`${API}/health`, { headers: apiHeaders() })
  if (!res.ok) throw new Error('AI backend unreachable')
  return res.json()
}

export const transcribe = (images: string[], hint?: string) =>
  post<AIResult>('/ai/transcribe', { images, hint })

export const summarize = (text: string, title?: string) =>
  post<AIResult>('/ai/summarize', { text, title })

export const flashcards = (text: string, count = 10) =>
  post<{ cards: { front: string; back: string }[]; provider: string }>('/ai/flashcards', { text, count })

export const autoTag = (text: string) =>
  post<{ tags: string[]; title: string | null; provider: string }>('/ai/tags', { text })

export const ask = (question: string, context: { title: string; text: string }[]) =>
  post<AIResult>('/ai/ask', { question, context })

export const explain = (text: string, mode: 'explain' | 'equation' | 'simplify' | 'expand') =>
  post<AIResult>('/ai/explain', { text, mode })

export interface TutorTurn {
  role: 'student' | 'tutor'
  text: string
}

export const tutor = (
  message: string,
  ctx: { notes: string; title: string; turns: TutorTurn[] },
) => post<AIResult>('/ai/tutor', { message, ...ctx })

export const embed = (texts: string[]) =>
  post<{ vectors: number[][]; model: string; provider: string }>('/ai/embed', { texts })
