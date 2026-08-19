/**
 * Vercel serverless entry. The whole AI proxy is one Express app; Vercel calls
 * it as a Node handler, so this just re-exports it. Keeping a single app rather
 * than one function per route means a cold start warms every endpoint at once.
 */
export { default } from '../server/src/index.js'
