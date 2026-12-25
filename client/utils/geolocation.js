// Helpers for the locate-me button. Pure (no DOM access) so they can be unit-tested.

// Options for the locate-me request. A short maximumAge so a tap after walking
// somewhere doesn't return a five-minute-old fix.
export const LOCATE_OPTIONS = { timeout: 10000, maximumAge: 30 * 1000, enableHighAccuracy: false };

// iPhone/iPad (iPadOS reports itself as a Mac with touch).
export function isAppleMobile(userAgent = '', maxTouchPoints = 0) {
    return /iPhone|iPad|iPod/.test(userAgent)
        || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

// Short, lowercase message for a GeolocationPositionError code.
// 1 = permission denied, 2 = position unavailable, 3 = timeout.
export function locateErrorMessage(code, { apple = false, hasFallback = false } = {}) {
    if (code === 1) {
        return apple
            ? 'location is off for this site. on iphone: settings › privacy & security › location services › safari websites → while using the app, then reload.'
            : 'location is blocked for this site. allow it in your browser’s site settings, then reload.';
    }
    const back = hasFallback ? ' showing your last known area.' : '';
    if (code === 3) return `couldn’t find you in time — try again.${back}`;
    return `couldn’t get your location — try again.${back}`;
}

// Last precise location saved this session (by locate-me or add-a-find), if any.
export function parseLastLocation(raw) {
    try {
        const loc = JSON.parse(raw);
        if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) return { lat: loc.lat, lng: loc.lng };
    } catch (e) { /* ignore */ }
    return null;
}

// ── Saying why, before the browser asks ────────────────────────────────────
// The browser's own question gives no reason, so ours comes first, unless the browser
// won't ask (already allowed or blocked) or this person has shared their location here
// before. That last part has to be remembered: Safari's permissions API answers
// "prompt" after every page load, whatever was chosen.
export const LOCATION_SHARED_KEY = 'ffa_location_shared';

export const LOCATION_REASONS = {
    near: 'to show what’s in season near you, we need your location. your browser will ask next. we don’t save it.',
    add: 'finds go where you’re standing, so we need your location to add one. your browser will ask next. only the spot you choose is saved.',
};

export async function shouldExplainLocation(nav, storage) {
    let state = 'prompt';
    try {
        state = (await nav.permissions.query({ name: 'geolocation' })).state;
    } catch (e) { /* no permissions API */ }
    if (state !== 'prompt') return false;
    try { return storage.getItem(LOCATION_SHARED_KEY) !== '1'; } catch (e) { return true; }
}

// Call with true once a location arrives, false when it's refused.
export function rememberLocationShared(storage, shared) {
    try {
        if (shared) storage.setItem(LOCATION_SHARED_KEY, '1');
        else storage.removeItem(LOCATION_SHARED_KEY);
    } catch (e) { /* private mode */ }
}
