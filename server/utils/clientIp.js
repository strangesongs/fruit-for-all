// The visitor's own address, for rate limits, once-a-day checks and the location guess.
//
// In production a request passes Cloudflare, then Railway's edge, so Express's `req.ip`
// (one trusted hop) is a Cloudflare machine shared by many visitors. Railway's edge sets
// X-Real-IP to the visitor's address and replaces any copy a caller sends, so it's used
// there, and only there: anywhere else a caller could write whatever they like in it.
import net from 'node:net';

export function clientIp(req, env = process.env) {
  if (env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_ENVIRONMENT) {
    const real = String(req.headers?.['x-real-ip'] ?? '').trim();
    if (net.isIP(real)) return real;
  }
  return req.ip ?? '127.0.0.1';
}
