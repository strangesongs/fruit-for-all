// Roughly where a visitor is, without asking them. Cloudflare says so in headers when its
// "Add visitor location headers" transform is on; otherwise ipapi.co, cached per IP.
// ipapi.co's free tier allows about 1,000 lookups a day, so repeat visits
// from the same address shouldn't spend one each. Failed lookups are cached
// briefly too, so an ipapi outage or rate limit isn't hammered.

import { createTtlCache } from './ttlCache.js';

export const EMPTY_LOCATION = Object.freeze({ lat: null, lng: null, city: null });
const HOUR = 60 * 60 * 1000;

export function normalizeIp(raw) {
  let ip = typeof raw === 'string' ? raw.trim() : '';
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (!ip || ip === '127.0.0.1' || ip === '::1') return null;
  return ip;
}

// Cloudflare's cf-iplatitude / cf-iplongitude / cf-ipcity, or null. Someone reaching the
// server around Cloudflare could make these up, but would only mislead themselves.
export function cloudflareLocation(headers = {}) {
  const num = (name, max) => {
    const raw = String(headers[name] ?? '').trim();
    const n = raw ? Number(raw) : NaN;
    return Math.abs(n) <= max ? n : null;
  };
  const lat = num('cf-iplatitude', 90);
  const lng = num('cf-iplongitude', 180);
  if (lat === null || lng === null) return null;
  // Node reads header bytes as latin1; Cloudflare sends UTF-8 ("San José").
  const city = Buffer.from(String(headers['cf-ipcity'] ?? ''), 'latin1').toString('utf8').trim();
  return { lat, lng, city: city || null };
}

export function createIpLocator({
  fetchImpl = globalThis.fetch,
  cache = createTtlCache({ max: 5000, ttlMs: 24 * HOUR }),
  failureTtlMs = 10 * 60 * 1000,
  timeoutMs = 3000,
  log = console.warn,
} = {}) {
  return async function locate(rawIp) {
    const ip = normalizeIp(rawIp);
    if (!ip) return EMPTY_LOCATION;

    const cached = cache.get(ip);
    if (cached) return cached;

    let result = EMPTY_LOCATION;
    let why = '';
    try {
      const response = await fetchImpl(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) why = `status ${response.status}`;
      else {
        const data = await response.json();
        if (data.error) why = String(data.reason || 'error');
        else if (!data.latitude || !data.longitude) why = 'no coordinates';
        if (!data.error && data.latitude && data.longitude) {
          result = { lat: data.latitude, lng: data.longitude, city: data.city || null };
        }
      }
    } catch (error) {
      why = error?.name || 'error'; // timeout or network error: the empty result stands
    }
    // Never the address itself: these logs shouldn't say who visited.
    if (why) log(`[locate] ipapi.co gave no location: ${why}`);

    cache.set(ip, result, result === EMPTY_LOCATION ? failureTtlMs : undefined);
    return result;
  };
}
