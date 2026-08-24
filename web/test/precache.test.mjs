// The service worker must precache every asset the app can ask for at runtime.
//
// This exists because it silently did not. `globPatterns` listed `js` but not
// `mjs`, and Vite emits pdf.js's 1.4 MB worker as `pdf.worker.min-<hash>.mjs`
// with only a 68-byte `.js` stub holding its URL. The stub was cached and the
// engine was not, so the app installed, looked complete, and then refused to
// import a single PDF the moment it could not reach the network — or the
// moment a redeploy rotated the hash the cached shell was still asking for.
//
// A build output is the only place that mismatch is visible, so this test reads
// the build rather than the config.
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const checks = []
const t = (name, ok, detail) => checks.push({ name, ok, detail })

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const dist = join(root, 'dist')
const sw = join(dist, 'sw.js')

if (!existsSync(sw)) {
  // The config is still worth asserting when there is nothing built to read.
  const config = readFileSync(join(root, 'vite.config.ts'), 'utf8')
  const patterns = config.slice(config.indexOf('globPatterns'), config.indexOf('globPatterns') + 120)
  t('globPatterns includes mjs (no build to check against)', patterns.includes('mjs'), patterns)
} else {
  const manifest = readFileSync(sw, 'utf8')
  const assets = readdirSync(join(dist, 'assets'))

  // Anything the browser fetches as code or a font has to be in the cache. Bare
  // media is excluded on purpose: it is not needed for the app to function.
  const runtime = assets.filter(f => ['.js', '.mjs', '.css', '.woff2'].some(ext => f.endsWith(ext)))
  const missing = runtime.filter(f => !manifest.includes(f))

  t('the build produced runtime assets to check', runtime.length > 5, runtime.length)
  t('every runtime asset is precached', missing.length === 0, missing)

  const worker = assets.find(f => f.startsWith('pdf.worker') && f.endsWith('.mjs'))
  t('the pdf.js worker is emitted as a real file', !!worker, assets.filter(f => f.startsWith('pdf.worker')))
  t('the pdf.js worker itself is precached, not just its URL stub', !!worker && manifest.includes(worker), worker)
}

for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  -> ' + JSON.stringify(c.detail)}`)
const failed = checks.filter(c => !c.ok)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
