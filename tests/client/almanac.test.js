import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { almanacMonth, almanacPlace, nearbyFinds, nextMonth, prevMonth } from '../../client/utils/almanac.js';

const HOME = { lat: 34.0, lng: -118.3 };
const pin = (fruitType, mi = 0.1, extra = {}) => ({
  fruitType, coordinates: { lat: HOME.lat + mi / 69.09, lng: HOME.lng }, zone: 10, ...extra,
});
const page = (pins, month) => almanacMonth(nearbyFinds(pins, HOME), month);
const names = (kinds) => kinds.map((k) => k.fruitType);

describe('nearbyFinds', () => {
  test('keeps finds within 3 miles of the anchor, nearest first', () => {
    const { finds } = nearbyFinds([pin('lemon', 2.9), pin('Fig', 1), pin('persimmon', 3.2), { cluster: true }, null], HOME);
    assert.deepEqual(names(finds), ['fig', 'lemon']);
  });
  test('no anchor: nothing, and no zone', () => {
    assert.deepEqual(nearbyFinds([pin('lemon')], null), { zone: null, finds: [] });
  });
  test('with no finds the zone is an estimate for the anchor', () => {
    assert.equal(nearbyFinds([], HOME).zone, 10);
  });
});

describe('almanacMonth', () => {
  // zone 10: persimmon oct–dec, grapefruit dec–jun, lemon all year, orange jan–oct, loquat mar–jun
  const pins = [pin('persimmon', 0.9), pin('grapefruit', 1.8), pin('lemon', 0.3), pin('lemon', 0.2), pin('orange', 0.6), pin('loquat', 0.4), pin('rosemary')];

  test('december sets apart what is gone by january', () => {
    const p = page(pins, 12);
    assert.deepEqual(names(p.last), ['persimmon']);
    assert.deepEqual(names(p.rest), ['lemon', 'grapefruit']);
    assert.ok(Math.abs(p.rest[0].distanceMi - 0.2) < 0.01); // one entry per kind, its nearest find
  });
  test('june, and a season that ends with it', () => {
    const p = page(pins, 6);
    assert.deepEqual(names(p.last), ['loquat', 'grapefruit']);
    assert.deepEqual(names(p.rest), ['lemon', 'orange']);
  });
  test('a kind still going at another nearby find is not in its last weeks', () => {
    // loquat: zone 10 ends in june, zone 9 in july
    const p = page([pin('loquat', 0.1), pin('loquat', 0.5, { zone: 9 })], 6);
    assert.deepEqual([names(p.last), names(p.rest)], [[], ['loquat']]);
  });
  test('the entry is the nearest find that is in season, not a nearer one that is not', () => {
    // march: loquat is in season in zone 10 only
    const p = page([pin('loquat', 0.1, { zone: 9 }), pin('loquat', 0.5)], 3);
    assert.ok(Math.abs(p.rest[0].distanceMi - 0.5) < 0.01);
  });
  test('more to look for: in season in this zone, not already listed, by family', () => {
    const p = page(pins, 12);
    const all = p.more.flatMap((g) => g.kinds);
    assert.equal(all.length, p.moreCount);
    assert.ok(all.includes('feijoa') && all.includes('clementine'));
    assert.ok(!all.includes('lemon') && !all.includes('fig'));
  });
  test('nothing nearby and no zone is an empty page, not an error', () => {
    assert.deepEqual(almanacMonth(null, 1), { last: [], rest: [], more: [], moreCount: 0 });
  });
});

test('months turn over the year', () => {
  assert.deepEqual([nextMonth(12), nextMonth(1), prevMonth(1), prevMonth(12)], [1, 2, 12, 11]);
});

test('says where from, unless it is you', () => {
  assert.equal(almanacPlace({ kind: 'precise' }), '');
  assert.equal(almanacPlace({ kind: 'approx', city: 'Los Angeles' }), 'near los angeles (approx.)');
  assert.equal(almanacPlace({ kind: 'area', place: 'Echo Park' }), 'near echo park');
  assert.equal(almanacPlace({ kind: 'area', fromYou: '4 mi east of you' }), '4 mi east of you');
  assert.equal(almanacPlace({ kind: 'none' }), 'around the middle of the map');
});
