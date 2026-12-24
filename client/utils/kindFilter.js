// The fruit filter ("only fig"): which kinds it offers, its search, and what the season
// shelf shows while it's on. Pure, no DOM; unit-tested in tests/client/kindFilter.test.js.
import { ripenessOf, distanceMiles, noteSnippet } from './pinSummary.js';
import { familyOf } from './fruitFamilies.js';
import { searchKinds } from './kindSearch.js';
import { SHELF_SIZE } from './seasonShelf.js';

export const ALL_KINDS = 'all';

/** With more kinds than this to offer, the filter gets a search box. */
export const SEARCH_ABOVE = 8;

const lower = (s) => String(s || '').toLowerCase();

/** Does the filter let this find through? */
export function passesFilter(pin, filter) {
  return !filter || filter === ALL_KINDS || lower(pin && pin.fruitType) === lower(filter);
}

/**
 * The kinds among `pins`: [{ fruitType, family, count, ripe }], A–Z.
 * `ripe` = at least one of them is in season where it grows.
 */
export function kindsAmong(pins, month) {
  const byKind = new Map();
  for (const pin of pins || []) {
    if (!pin || !pin.fruitType) continue;
    const fruitType = lower(pin.fruitType);
    let k = byKind.get(fruitType);
    if (!k) {
      k = { fruitType, family: familyOf(fruitType), count: 0, ripe: false };
      byKind.set(fruitType, k);
    }
    k.count += 1;
    if (!k.ripe && ripenessOf(pin, month) === 'ripe') k.ripe = true;
  }
  return [...byKind.values()].sort((a, b) => a.fruitType.localeCompare(b.fruitType));
}

/**
 * Kinds that are loaded but not in view, nearest first: kindsAmong's shape plus
 * `distanceMi` and `nearest` (the closest find to `center`, where picking it goes).
 */
export function kindsFurther(pins, inView, center, month) {
  if (!center) return [];
  const have = new Set((inView || []).map((k) => k.fruitType));
  const away = (pins || []).filter((p) => p && p.fruitType && p.coordinates && !have.has(lower(p.fruitType)));
  const nearest = new Map();
  for (const p of away) {
    const d = distanceMiles(center, p.coordinates);
    const best = nearest.get(lower(p.fruitType));
    if (Number.isFinite(d) && (!best || d < best.distanceMi)) {
      nearest.set(lower(p.fruitType), { distanceMi: d, nearest: { lat: p.coordinates.lat, lng: p.coordinates.lng } });
    }
  }
  return kindsAmong(away, month)
    .filter((k) => nearest.has(k.fruitType))
    .map((k) => ({ ...k, ...nearest.get(k.fruitType) }))
    .sort((a, b) => a.distanceMi - b.distanceMi);
}

/**
 * Search the kinds on offer by name or other name, best first.
 * @returns {{ found: Array, elsewhere: string|null }} `found`: kinds with `alias` set when
 *   another name matched; `elsewhere`: with nothing found, the kind they probably mean,
 *   which is on the list but not logged around here.
 */
export function searchOffered(kinds, query) {
  const byName = new Map((kinds || []).map((k) => [k.fruitType, k]));
  const matches = searchKinds(query, { limit: Infinity });
  const found = matches
    .filter((m) => byName.has(m.kind))
    .map((m) => ({ ...byName.get(m.kind), alias: m.alias }));
  // Kinds saved before they were on the list (or since renamed) still match by name.
  const q = lower(query).trim();
  if (q) {
    const have = new Set(found.map((k) => k.fruitType));
    for (const k of byName.values()) {
      if (!have.has(k.fruitType) && k.fruitType.includes(q)) found.push({ ...k, alias: null });
    }
  }
  return { found, elsewhere: !found.length && matches.length ? matches[0].kind : null };
}

/**
 * The shelf while the filter is on: the nearest finds of that one kind, in season or not
 * (you asked for them). Same shape as buildShelf, but an entry is a find, not a kind:
 * it has an `id` and `ripe`, and the shelf has `kind` and `total`.
 */
export function buildKindShelf(pins, anchor, month, kind, { size = SHELF_SIZE } = {}) {
  const base = { kind: lower(kind), walkCount: 0, total: 0, entries: [] };
  if (!anchor || !Number.isFinite(anchor.lat) || !Number.isFinite(anchor.lng)) return { ...base, tier: 'nowhere' };
  const near = (pins || [])
    .filter((p) => p && !p.cluster && p.fruitType && p.coordinates && passesFilter(p, kind))
    .map((p) => ({ p, d: distanceMiles(anchor, p.coordinates) }))
    .filter((x) => Number.isFinite(x.d))
    .sort((a, b) => a.d - b.d);
  return {
    ...base,
    tier: near.length ? 'kind' : 'none',
    total: near.length,
    entries: near.slice(0, size).map(({ p, d }) => ({
      id: p.pinId,
      fruitType: lower(p.fruitType),
      family: familyOf(p.fruitType),
      count: 1,
      distanceMi: d,
      nearest: { lat: p.coordinates.lat, lng: p.coordinates.lng },
      note: p.notes ? noteSnippet(p.notes) : '',
      noteBy: p.notes ? p.submittedBy || null : null,
      ripe: ripenessOf(p, month) === 'ripe',
    })),
  };
}

/** "4 finds, nearest first", "the nearest 5 of 12 finds", or '' with none. */
export function kindShelfText(shelf) {
  if (!shelf || !shelf.total) return '';
  if (shelf.total > shelf.entries.length) return `the nearest ${shelf.entries.length} of ${shelf.total} finds`;
  return shelf.total === 1 ? '1 find' : `${shelf.total} finds, nearest first`;
}
