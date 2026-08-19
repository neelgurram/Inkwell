const API = import.meta.env.VITE_API_BASE ?? '/api';
/** Shared secret for the deployed proxy. Present in the bundle by necessity —
 *  it deters bots that scan for open AI endpoints, not a human with devtools. */
const TOKEN = import.meta.env.VITE_INKWELL_TOKEN;
export const apiHeaders = (extra = {}) => ({
    ...(TOKEN ? { 'x-inkwell-token': TOKEN } : {}),
    ...extra,
});
async function post(path, body) {
    const res = await fetch(`${API}${path}`, {
        method: 'POST',
        headers: apiHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify(body),
    });
    if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(detail ? `${res.status}: ${detail.slice(0, 200)}` : `request failed (${res.status})`);
    }
    return res.json();
}
export async function health() {
    const res = await fetch(`${API}/health`, { headers: apiHeaders() });
    if (!res.ok)
        throw new Error('AI backend unreachable');
    return res.json();
}
export const transcribe = (images, hint) => post('/ai/transcribe', { images, hint });
export const summarize = (text, title) => post('/ai/summarize', { text, title });
export const flashcards = (text, count = 10) => post('/ai/flashcards', { text, count });
export const autoTag = (text) => post('/ai/tags', { text });
export const ask = (question, context) => post('/ai/ask', { question, context });
export const explain = (text, mode) => post('/ai/explain', { text, mode });
export const embed = (texts) => post('/ai/embed', { texts });
