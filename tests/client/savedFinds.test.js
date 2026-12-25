import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
global.localStorage = makeStorage();
const {
  dropReplaced, forgetAllFinds, forgetFind, loadSavedFinds, loadSavedView, MAX_AGE_MS, MAX_SAVED,
  rememberFinds, rememberView, savedSince, SAVED_FINDS_KEY, SAVED_VIEW_KEY,
} = await import('../../client/utils/savedFinds.js');

const pin = (pinId, extra = {}) => ({
  pinId, fruitType: 'fig', coordinates: { lat: 34, lng: -118 }, confirmations: [], createdAt: '2026-10-01T00:00:00.000Z', ...extra,
});
const ids = (list) => list.map((p) => p.pinId).sort();
const HERE = { minLat: 33, maxLat: 35, minLng: -119, maxLng: -117 };

describe('saved finds', () => {
  beforeEach(() => { global.localStorage = makeStorage(); });

  test('come back marked with when they were saved', () => {
    rememberFinds([pin('a', { notes: 'by the gate' })], { now: Date.parse('2026-12-01T00:00:00Z') });
    const [a] = loadSavedFinds(null, Date.parse('2026-12-02T00:00:00Z'));
    assert.equal(a.notes, 'by the gate');
    assert.equal(a.savedAt, '2026-12-01T00:00:00.000Z');
  });

  test('keep your own name only, and only for you', () => {
    rememberFinds([pin('a', { submittedBy: 'me' }), pin('b', { submittedBy: 'ana', reports: [1] })], { userName: 'me' });
    const text = localStorage.getItem(SAVED_FINDS_KEY);
    assert.ok(!text.includes('ana') && !text.includes('reports'));
    assert.equal(loadSavedFinds('me').find((p) => p.pinId === 'a').submittedBy, 'me');
    assert.equal(loadSavedFinds(null).find((p) => p.pinId === 'a').submittedBy, undefined);
    assert.equal(loadSavedFinds('ana').find((p) => p.pinId === 'a').submittedBy, undefined);
  });

  test('a find missing from a complete answer for its area is dropped; others stay', () => {
    rememberFinds([pin('a'), pin('b'), pin('far', { coordinates: { lat: 47, lng: -122 } })]);
    rememberFinds([pin('a')], { bounds: HERE, complete: false });
    assert.deepEqual(ids(loadSavedFinds()), ['a', 'b', 'far']);
    rememberFinds([pin('a')], { bounds: HERE, complete: true });
    assert.deepEqual(ids(loadSavedFinds()), ['a', 'far']);
  });

  test('a saved copy is never saved again as if it were new', () => {
    rememberFinds([pin('a', { savedAt: '2026-01-01T00:00:00.000Z' })]);
    assert.deepEqual(loadSavedFinds(), []);
  });

  test('expire, are capped, and can be forgotten', () => {
    const now = Date.now();
    rememberFinds([pin('old')], { now: now - MAX_AGE_MS - 1 });
    assert.deepEqual(loadSavedFinds(null, now), []);
    rememberFinds(Array.from({ length: MAX_SAVED + 5 }, (_, i) => pin(`p${i}`)));
    assert.equal(loadSavedFinds().length, MAX_SAVED);
    forgetFind('p0');
    assert.ok(!ids(loadSavedFinds()).includes('p0'));
    rememberView({ lat: 34.06142, lng: -118.29399, zoom: 15 });
    forgetAllFinds();
    assert.equal(localStorage.getItem(SAVED_FINDS_KEY), null);
    assert.equal(localStorage.getItem(SAVED_VIEW_KEY), null);
  });

  test('unreadable or blocked storage means no saved finds', () => {
    localStorage.setItem(SAVED_FINDS_KEY, '{nope');
    assert.deepEqual(loadSavedFinds(), []);
    global.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
    assert.deepEqual(loadSavedFinds(), []);
    assert.equal(loadSavedView(), null);
    assert.doesNotThrow(() => { rememberFinds([pin('a')]); forgetAllFinds(); });
  });
});

test('dropReplaced only ever drops saved copies', () => {
  const s = '2026-12-01T00:00:00.000Z';
  const current = [pin('live'), pin('a', { savedAt: s }), pin('b', { savedAt: s })];
  assert.deepEqual(ids(dropReplaced(current, [pin('a')])), ['b', 'live']);
  assert.deepEqual(ids(dropReplaced(current, [], { bounds: HERE, complete: true })), ['live']);
});

test('savedSince is the oldest saved copy, or null', () => {
  assert.equal(savedSince([pin('a')]), null);
  assert.equal(savedSince([pin('a', { savedAt: '2026-12-02' }), pin('b', { savedAt: '2026-12-01' }), pin('c')]), '2026-12-01');
});

test('the last view is kept to about 100 m', () => {
  global.localStorage = makeStorage();
  rememberView({ lat: 34.061415, lng: -118.293991, zoom: 15 });
  assert.deepEqual(loadSavedView(), { lat: 34.061, lng: -118.294, zoom: 15 });
  rememberView({ lat: NaN, lng: 1, zoom: 2 });
  assert.equal(loadSavedView().lat, 34.061);
});
