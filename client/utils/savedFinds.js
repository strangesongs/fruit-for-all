// The finds this browser last loaded, kept so the map still has something on a walk with no
// signal (tested). The map shows them only when finds can't load, or are slow to, and marks
// them: a find with `savedAt` came from here, not from the server.
//
// What's kept is what anyone can see, plus your own name on your own finds while you're
// signed in (so "my pins" works). Other people's names are never written, and signing out
// wipes it all. A removed or hidden find goes as soon as its area loads without it, and
// nothing outlives MAX_AGE_MS: nobody should be sent to a tree that was reported long ago.
import { clearAllCaches } from './cache.js';

export const SAVED_FINDS_KEY = 'ffa_saved_finds';
export const SAVED_VIEW_KEY = 'ffa_saved_view';
export const MAX_SAVED = 1000;
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const FIELDS = ['pinId', 'coordinates', 'fruitType', 'fruitTypeDisplay', 'notes', 'zone', 'createdAt', 'confirmations'];

function toSaved(pin, userName, savedAt) {
  const out = { savedAt };
  for (const f of FIELDS) if (pin[f] !== undefined) out[f] = pin[f];
  if (userName && pin.submittedBy === userName) out.submittedBy = userName;
  return out;
}

function inBounds({ coordinates: c }, b) {
  return !!b && c.lat >= b.minLat && c.lat <= b.maxLat && c.lng >= b.minLng && c.lng <= b.maxLng;
}

function write(key, value) {
  const text = JSON.stringify(value);
  try {
    localStorage.setItem(key, text);
  } catch {
    // Most likely full: the short-lived lists matter less than these.
    try {
      clearAllCaches();
      localStorage.setItem(key, text);
    } catch (error) {
      console.warn('Failed to save finds:', error);
    }
  }
}

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

/** The saved finds, each with `savedAt` (ISO). `userName`: who's signed in, or null. */
export function loadSavedFinds(userName = null, now = Date.now()) {
  const list = read(SAVED_FINDS_KEY);
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && p.pinId && p.coordinates && now - Date.parse(p.savedAt) <= MAX_AGE_MS)
    .map((p) => toSaved(p, userName, p.savedAt));
}

/**
 * Keep finds that just loaded.
 *   bounds, complete   the area asked for, and whether the answer held everything in it:
 *                      then a saved find there that's missing from it was removed
 */
export function rememberFinds(pins, { userName = null, bounds = null, complete = false, now = Date.now() } = {}) {
  const savedAt = new Date(now).toISOString();
  const fresh = (pins || []).filter((p) => p && p.pinId && p.coordinates && !p.savedAt)
    .map((p) => toSaved(p, userName, savedAt));
  const list = [...fresh, ...dropReplaced(loadSavedFinds(userName, now), fresh, { bounds, complete })]
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .slice(0, MAX_SAVED);
  write(SAVED_FINDS_KEY, list);
}

/** A find is gone: don't show it again. */
export function forgetFind(pinId, userName = null) {
  const list = loadSavedFinds(userName);
  if (list.some((p) => p.pinId === pinId)) write(SAVED_FINDS_KEY, list.filter((p) => p.pinId !== pinId));
}

/** Signing out: nothing of yours stays on the device. */
export function forgetAllFinds() {
  try {
    localStorage.removeItem(SAVED_FINDS_KEY);
    localStorage.removeItem(SAVED_VIEW_KEY);
  } catch { /* storage blocked: nothing was kept */ }
}

/** Finds on the map without the saved ones a fresh answer replaces, or shows are gone. */
export function dropReplaced(current, incoming, { bounds = null, complete = false } = {}) {
  const ids = new Set(incoming.map((p) => p.pinId));
  return current.filter((p) => !(p.savedAt && (ids.has(p.pinId) || (complete && inBounds(p, bounds)))));
}

/** Where the map was last looking, so it opens there when it can't find out where you are. */
export function rememberView({ lat, lng, zoom }) {
  if (![lat, lng, zoom].every(Number.isFinite)) return;
  // ~100 m is close enough to come back to.
  write(SAVED_VIEW_KEY, { lat: Number(lat.toFixed(3)), lng: Number(lng.toFixed(3)), zoom });
}

export function loadSavedView() {
  const v = read(SAVED_VIEW_KEY);
  return v && [v.lat, v.lng, v.zoom].every(Number.isFinite) ? { lat: v.lat, lng: v.lng, zoom: v.zoom } : null;
}

/** The oldest `savedAt` among these finds, or null when none are saved copies. */
export function savedSince(pins) {
  return pins.reduce((t, p) => (p.savedAt && (!t || p.savedAt < t) ? p.savedAt : t), null);
}
