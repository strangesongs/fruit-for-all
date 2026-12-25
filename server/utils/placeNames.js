// A name for a searched area ("Echo Park"), from a table in the repo: no outside
// service ever hears where someone is looking.
//
// server/data/place-names.csv holds US neighborhoods, towns and cities as centre
// points (OpenStreetMap via Overture Maps, ODbL; regenerate with
// scripts/build-place-names.py). The nearest centre wins, with a head start for the
// names people use: a small quarter or a whole big city has to be clearly closer
// than an ordinary neighborhood or town. Too far from everything → null, and the
// shelf says how far away the area is instead.
import { readFileSync } from 'node:fs';

export const PLACE_NAMES_FILE = new URL('../data/place-names.csv', import.meta.url);

// maxKm: how far away "near <name>" is still true. handicapKm: added to the distance when ranking.
const KINDS = {
  hood: { maxKm: 5, handicapKm: 0 },
  small: { maxKm: 3, handicapKm: 1 },
  town: { maxKm: 15, handicapKm: 0 },
  city: { maxKm: 15, handicapKm: 1.5 },
};

let table = null; // Map: "lat,lng" whole-degree cell → [{ lat, lng, kind, name }]
let loadFailed = false;

/** Parse the CSV (# comments; header lat,lng,kind,name; a name may hold commas). Exported for tests. */
export function parsePlaceNames(text) {
  const cells = new Map();
  for (const line of text.split('\n')) {
    const m = /^(-?[\d.]+),(-?[\d.]+),(\w+),(.+)$/.exec(line);
    if (!m || !KINDS[m[3]]) continue;
    const place = { lat: Number(m[1]), lng: Number(m[2]), kind: m[3], name: m[4].trim() };
    const key = `${Math.floor(place.lat)},${Math.floor(place.lng)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(place);
  }
  return cells;
}

function loadTable() {
  if (table || loadFailed) return table;
  try {
    table = parsePlaceNames(readFileSync(PLACE_NAMES_FILE, 'utf8'));
  } catch (err) {
    loadFailed = true;
    console.warn(`[places] ${PLACE_NAMES_FILE.pathname} unreadable (${err.code || err.message}); searched areas go unnamed`);
  }
  return table;
}

function km(a, b) {
  const toRad = Math.PI / 180;
  const x = (b.lng - a.lng) * toRad * Math.cos(((a.lat + b.lat) / 2) * toRad);
  const y = (b.lat - a.lat) * toRad;
  return Math.sqrt(x * x + y * y) * 6371;
}

/** The place name for a point, as written on the map ("Echo Park"), or null. */
export function placeNameAt(lat, lng, t = loadTable()) {
  if (!t || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const at = { lat, lng };
  let best = null;
  let bestScore = Infinity;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      for (const place of t.get(`${Math.floor(lat) + dy},${Math.floor(lng) + dx}`) || []) {
        const { maxKm, handicapKm } = KINDS[place.kind];
        const d = km(at, place);
        if (d <= maxKm && d + handicapKm < bestScore) { best = place; bestScore = d + handicapKm; }
      }
    }
  }
  return best ? best.name : null;
}
