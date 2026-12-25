// The almanac: one month at a time, what's in season within a bike ride of you.
// Pure, no DOM; unit-tested in tests/client/almanac.test.js. The map sends `nearbyFinds`
// (it has the finds and the anchor); components/Almanac.jsx turns the months.
import { FRUIT_SEASONS } from './fruitSeasons.js';
import { FAMILIES, familyOf } from './fruitFamilies.js';
import { distanceMiles, seasonMonthsFor, zoneOf } from './pinSummary.js';
import { detectZoneFallback } from './zoneFallback.js';
import { BIKE_MI } from './seasonShelf.js';

export const nextMonth = (m) => (m === 12 ? 1 : m + 1);
export const prevMonth = (m) => (m === 1 ? 12 : m - 1);

/**
 * The finds within reach of the anchor, nearest first, each with its own months.
 * @param {Array} pins
 * @param {{lat,lng}|null} anchor  the person, a searched area, or the middle of the map
 * @returns {{ zone: number|null, finds: Array<{ fruitType, family, distanceMi, nearest, months }> }}
 *   `months` is null when we don't know the kind's season there. `zone` is the closest
 *   find's, else an estimate for the anchor.
 */
export function nearbyFinds(pins, anchor, { withinMi = BIKE_MI } = {}) {
  if (!anchor || !Number.isFinite(anchor.lat) || !Number.isFinite(anchor.lng)) return { zone: null, finds: [] };
  const finds = [];
  for (const pin of pins || []) {
    if (!pin || pin.cluster || !pin.fruitType || !pin.coordinates) continue;
    const distanceMi = distanceMiles(anchor, pin.coordinates);
    if (!Number.isFinite(distanceMi) || distanceMi > withinMi) continue;
    const fruitType = String(pin.fruitType).toLowerCase();
    const zone = zoneOf(pin);
    finds.push({
      fruitType,
      family: familyOf(fruitType),
      distanceMi,
      nearest: { lat: pin.coordinates.lat, lng: pin.coordinates.lng },
      zone,
      months: seasonMonthsFor(fruitType, zone),
    });
  }
  finds.sort((a, b) => a.distanceMi - b.distanceMi || a.fruitType.localeCompare(b.fruitType));
  return {
    zone: (finds.length && finds[0].zone) || detectZoneFallback(anchor.lat, anchor.lng),
    finds,
  };
}

/**
 * One month's page.
 * @returns {{ last: Array, rest: Array, more: Array<{ label, kinds: string[] }>, moreCount: number }}
 *   `last`: kinds whose season here ends with this month; `rest`: the others in season.
 *   Both are one entry per kind, at its nearest find in season, nearest first.
 *   `more`: kinds in season in this zone with none in season logged nearby, by family.
 */
export function almanacMonth(nearby, month) {
  const { zone = null, finds = [] } = nearby || {};
  const after = nextMonth(month);
  const byKind = new Map();
  for (const f of finds) {   // nearest first, so the first one in season is the one to show
    if (!f.months || !f.months.includes(month)) continue;
    const goesOn = f.months.includes(after);
    const kind = byKind.get(f.fruitType);
    if (!kind) byKind.set(f.fruitType, { fruitType: f.fruitType, family: f.family, distanceMi: f.distanceMi, nearest: f.nearest, goesOn });
    else if (goesOn) kind.goesOn = true;
  }
  const kinds = [...byKind.values()];

  const names = Object.keys(FRUIT_SEASONS)
    .filter((k) => !byKind.has(k) && (seasonMonthsFor(k, zone) || []).includes(month))
    .sort((a, b) => a.localeCompare(b));
  const more = FAMILIES
    .map(({ id, label }) => ({ label, kinds: names.filter((k) => familyOf(k) === id) }))
    .filter((g) => g.kinds.length);

  return {
    last: kinds.filter((k) => !k.goesOn),
    rest: kinds.filter((k) => k.goesOn),
    more,
    moreCount: names.length,
  };
}

/**
 * Where the distances are measured from, when that isn't simply "you": a line under the
 * month. '' at a precise location. Takes the shelf's anchor (see shelfHeadText).
 */
export function almanacPlace(anchor) {
  const kind = anchor && anchor.kind;
  if (kind === 'precise') return '';
  if (kind === 'approx') return anchor.city ? `near ${String(anchor.city).toLowerCase()} (approx.)` : 'near you (approx.)';
  if (kind === 'area') return (anchor.place && `near ${String(anchor.place).toLowerCase()}`) || anchor.fromYou || 'in the area you searched';
  return 'around the middle of the map';
}
