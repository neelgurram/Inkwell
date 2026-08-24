/**
 * Turns an importer's internal failure into something a student can act on.
 *
 * The raw messages are written for whoever is debugging pdf.js or mammoth, not
 * for whoever is trying to get a lecture into their notes. The one behind a
 * missing PDF engine reads `Setting up fake worker failed: "Failed to fetch
 * dynamically imported module"`, which names neither the problem nor the fix.
 */
export function describeImportFailure(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  const m = msg.toLowerCase()

  const has = (...needles: string[]) => needles.some(n => m.includes(n))

  if (has('fake worker', 'dynamically imported module', 'loading chunk', 'importscripts')) {
    return 'The import engine could not load. It ships inside the app, so this almost always means the app updated while it was offline. Reconnect, close and reopen Sedge, then import again.'
  }
  if (has('password', 'encrypted')) {
    return 'That file is password-protected. Remove the password and try again.'
  }
  if (has('quota', 'storage full', 'quotaexceeded')) {
    return 'There is no room left on this device for that file. Free up space, or export and delete an old note.'
  }
  // Word files are zip archives, so a truncated download reads as a bad zip
  // rather than as a bad document.
  if (has('end of central directory', 'zip', 'not a valid document', 'could not find file in options')) {
    return "That Word file could not be opened — it may be damaged, still downloading, or saved as .doc rather than .docx."
  }
  if (has('invalidpdf', 'invalid pdf', 'corrupt', 'structure')) {
    return "That file isn't something the app can read — it may be damaged or still downloading."
  }
  return msg || 'The file could not be imported.'
}
