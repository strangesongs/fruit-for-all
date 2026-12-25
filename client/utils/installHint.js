// When to say "this can go on your home screen", and how. Pure (storage and the browser's
// details are passed in), so it can be unit-tested; components/InstallHint.jsx draws it.
//
// Only people coming back see it: someone who opens the site on a second day. Once they've
// answered (added it, read the steps, or "no thanks") it never comes back in that browser.
// Ignoring it works too: once a day at most, and not at all after MAX_DAYS_SHOWN days.
import { isAppleMobile } from './geolocation.js';

export const VISITED_KEY = 'ffa_visited';        // the day of the first visit, then 'back'
export const HINT_DONE_KEY = 'ffa_install_hint'; // '1' once answered, or opened as an app

export const SHOWN_KEY = 'ffa_install_shown';     // '<how many days>:<the last one>'
export const MAX_DAYS_SHOWN = 3;
export const QUIET_MS = 4000;                    // it waits for this long without a touch

const dayOf = (now) => `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;

/**
 * Notes this visit; true if this browser was here on an earlier day. `seenBefore`: a sign of
 * a visit from before days were counted. Storage that forgets (private mode) is never "back".
 */
export function noteVisit(storage, now = new Date(), seenBefore = false) {
    try {
        const first = storage.getItem(VISITED_KEY);
        if (first === 'back') return true;
        const today = dayOf(now);
        const back = first ? first !== today : seenBefore;
        storage.setItem(VISITED_KEY, back ? 'back' : today);
        return back;
    } catch (e) {
        return false;
    }
}

export function isHintDone(storage) {
    try { return storage.getItem(HINT_DONE_KEY) === '1'; } catch (e) { return true; }
}

function readShown(storage) {
    const [days, last] = String(storage.getItem(SHOWN_KEY) || '').split(':');
    return { days: Number(days) || 0, last: last || '' };
}

// Not already shown today, and not already ignored on enough days.
export function mayShowAgain(storage, now = new Date()) {
    try {
        const { days, last } = readShown(storage);
        return days < MAX_DAYS_SHOWN && last !== dayOf(now);
    } catch (e) {
        return false;
    }
}

export function noteShown(storage, now = new Date()) {
    try { storage.setItem(SHOWN_KEY, `${readShown(storage).days + 1}:${dayOf(now)}`); } catch (e) { /* private mode */ }
}

export function markHintDone(storage) {
    try { storage.setItem(HINT_DONE_KEY, '1'); } catch (e) { /* private mode */ }
}

// Already opened from the home screen? (navigator.standalone is Safari's own.)
export function isRunningAsApp(win) {
    if (win.navigator && win.navigator.standalone === true) return true;
    try {
        return ['standalone', 'fullscreen', 'minimal-ui'].some((mode) => win.matchMedia(`(display-mode: ${mode})`).matches);
    } catch (e) {
        return false;
    }
}

/**
 * How this browser puts a site on the home screen:
 *   'prompt'   it can ask by itself (Chrome, Edge and Samsung on Android: beforeinstallprompt)
 *   'iphone'   by hand, from the share menu (Safari, Chrome, Firefox and Edge on iPhone)
 *   'firefox'  by hand, from the menu (Firefox on Android)
 *   null       it can't, or we don't know how (browsers inside other apps, for one), or it's
 *              a browser that would have offered to ask, so it's probably installed already
 */
export function installWay({ userAgent = '', maxTouchPoints = 0, hasPrompt = false } = {}) {
    if (hasPrompt) return 'prompt';
    if (isAppleMobile(userAgent, maxTouchPoints)) {
        if (/CriOS|FxiOS|EdgiOS/.test(userAgent)) return 'iphone';
        const safari = /Version\/[\d.]+ .*Safari\//.test(userAgent)
            && !/GSA\/|Ddg\/|DuckDuckGo|OPT\/|FBA[NV]|Instagram|Line\//.test(userAgent);
        return safari ? 'iphone' : null;
    }
    if (/Android/.test(userAgent) && /Firefox\//.test(userAgent)) return 'firefox';
    return null;
}
