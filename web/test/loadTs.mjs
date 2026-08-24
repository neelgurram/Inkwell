/**
 * Loads a TypeScript module for testing in plain Node.
 *
 * Earlier tests stripped types with regexes, which silently mangled things like
 * `points: number[]` into `points[]` and failed at parse time. esbuild is
 * already present as a Vite dependency, so use the real transpiler: the tests
 * then exercise exactly what ships.
 */
import { transformSync } from 'esbuild'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'

export async function loadTs(url, { strip = [], replace = [] } = {}) {
  let src = readFileSync(url, 'utf8')
  // Optionally drop imports the test cannot resolve (canvas libs, React, ...).
  for (const re of strip) src = src.replace(re, '')
  // Or swap one in for a stand-in, for the case where a module reads a constant
  // from an import at load time and simply deleting the line breaks the module.
  for (const [re, text] of replace) src = src.replace(re, text)
  const { code } = transformSync(src, { loader: 'ts', format: 'esm', target: 'node20' })
  const dir = mkdtempSync(join(tmpdir(), 'inkwell-'))
  const file = join(dir, basename(String(url)).replace(/\.tsx?$/, '.mjs'))
  writeFileSync(file, code)
  return import(`file://${file}`)
}
