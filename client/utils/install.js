// Putting the site on the home screen: which way this browser does it, and the browser's own
// question when it has one. components/InstallLink.jsx draws the link.
import { isAppleMobile } from './geolocation.js';
import { MOBILE_QUERY } from './breakpoints.js';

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

// The browser offers its question once, early, long before anyone opens a menu: index.js
// starts the watch, and the offer waits here for the link.
let offer = null;
const listeners = new Set();
function setOffer(event) {
    offer = event;
    listeners.forEach((fn) => fn());
}

export function watchInstallOffer(win) {
    win.addEventListener('beforeinstallprompt', (event) => {
        // Computers have no link of ours, so the browser keeps its own offer there. On phones
        // this also stops the browser's banner from covering the map.
        if (!win.matchMedia(MOBILE_QUERY).matches) return;
        event.preventDefault();
        setOffer(event);
    });
    win.addEventListener('appinstalled', () => setOffer(null));
}

export const hasInstallOffer = () => !!offer;

export function onInstallOffer(fn) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}

// An offer can be used once; the browser makes a new one if it was turned down.
export function takeInstallOffer() {
    const event = offer;
    setOffer(null);
    if (event) Promise.resolve(event.prompt()).catch(() => { /* the browser changed its mind */ });
}
