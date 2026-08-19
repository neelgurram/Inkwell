/** Small persisted-settings helper. These are device preferences, not note
 *  data, so they live in localStorage rather than IndexedDB and never sync. */
const KEY = 'inkwell.settings';
const DEFAULTS = { touchMode: 'auto', penSeen: false, autoIndex: true };
export function loadSettings() {
    try {
        return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    }
    catch {
        return { ...DEFAULTS };
    }
}
export function saveSettings(patch) {
    const next = { ...loadSettings(), ...patch };
    try {
        localStorage.setItem(KEY, JSON.stringify(next));
    }
    catch {
        /* private mode; settings just will not persist */
    }
    return next;
}
/** True when a finger touch should put ink on the page. A stylus always draws;
 *  this only decides what fingers and palms do. */
export function fingerDraws(s) {
    if (s.touchMode === 'finger')
        return true;
    if (s.touchMode === 'stylus')
        return false;
    return !s.penSeen;
}
