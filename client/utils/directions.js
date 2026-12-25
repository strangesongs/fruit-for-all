// Links for a find's "directions". Pure (no DOM access) so they can be unit-tested.
import { isAppleMobile } from './geolocation.js';

// The iOS version as [major, minor], or null when the browser doesn't say.
// Safari's "Version/" comes first: newer Safaris freeze the "iPhone OS" part, and
// iPadOS calls itself a Mac.
export function iosVersion(userAgent = '') {
    const m = /Version\/(\d+)(?:\.(\d+))?/.exec(userAgent) || /(?:iPhone )?OS (\d+)_(\d+) like Mac/.exec(userAgent);
    return m ? [Number(m[1]), Number(m[2] || 0)] : null;
}

export function googleDirectionsUrl({ lat, lng }) {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

// iOS 18.4 brought new Maps links (/directions?destination=); older versions only
// know ?daddr=. A browser that hides its version gets the current form.
export function appleDirectionsUrl({ lat, lng }, userAgent = '') {
    const v = iosVersion(userAgent);
    const old = v && (v[0] < 18 || (v[0] === 18 && v[1] < 4));
    return old
        ? `https://maps.apple.com/?daddr=${lat},${lng}`
        : `https://maps.apple.com/directions?destination=${lat},${lng}`;
}

// What the popup offers: Apple Maps first on iPhone and iPad (with Google Maps as the
// other choice), Google Maps everywhere else.
export function directionsLinks(coordinates, { userAgent = '', maxTouchPoints = 0 } = {}) {
    const google = googleDirectionsUrl(coordinates);
    return isAppleMobile(userAgent, maxTouchPoints)
        ? { apple: true, main: appleDirectionsUrl(coordinates, userAgent), google }
        : { apple: false, main: google, google: null };
}
