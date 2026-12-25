import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_KINDS, buildKindShelf, kindShelfText, kindsAmong, kindsFurther, passesFilter, searchOffered,
} from '../../client/utils/kindFilter.js';
import { shelfHeadText } from '../../client/utils/seasonShelf.js';

const HOME = { lat: 34.0, lng: -118.3 };
const OCT = 10;
let n = 0;
const pin = (fruitType, mi = 0.1, extra = {}) => ({
  pinId: `p${n++}`, fruitType, coordinates: { lat: HOME.lat + mi / 69.09, lng: HOME.lng }, zone: 10, ...extra,
});

describe('passesFilter', () => {
  test('every kind passes with no filter; one kind ignores case', () => {
    assert.ok(passesFilter(pin('fig'), ALL_KINDS));
    assert.ok(passesFilter(pin('Fig'), 'fig'));
    assert.ok(!passesFilter(pin('lemon'), 'fig'));
    assert.ok(!passesFilter({}, 'fig'));
  });
});

describe('kindsAmong', () => {
  test('counts each kind once, A–Z, and says which are in season', () => {
    // loquat is spring in zone 10; persimmon is autumn
    const kinds = kindsAmong([pin('persimmon'), pin('loquat'), pin('Persimmon'), pin(null)], OCT);
    assert.deepEqual(kinds.map((k) => [k.fruitType, k.count, k.ripe]), [['loquat', 1, false], ['persimmon', 2, true]]);
    assert.equal(kinds[1].family, 'tree');
  });
  test('nothing in view → no kinds', () => {
    assert.deepEqual(kindsAmong(undefined, OCT), []);
  });
});

describe('kindsFurther', () => {
  test('kinds with none in view, nearest first, each with its closest find', () => {
    const inView = kindsAmong([pin('fig')], OCT);
    const far = kindsFurther([pin('fig', 9), pin('lemon', 3), pin('lemon', 2), pin('loquat', 1)], inView, HOME, OCT);
    assert.deepEqual(far.map((k) => [k.fruitType, k.count, k.distanceMi.toFixed(1)]), [['loquat', 1, '1.0'], ['lemon', 2, '2.0']]);
    assert.ok(Math.abs(far[1].nearest.lat - (HOME.lat + 2 / 69.09)) < 1e-9);
  });
});

describe('searchOffered', () => {
  const kinds = kindsAmong([pin('feijoa'), pin('fig'), pin('old mystery plum')], OCT);
  test('finds a kind by another name, and says which', () => {
    const { found } = searchOffered(kinds, 'pineapple guava');
    assert.deepEqual(found.map((k) => [k.fruitType, k.alias, k.count]), [['feijoa', 'pineapple guava', 1]]);
  });
  test('a kind on the list but not logged here is named, not offered', () => {
    assert.deepEqual(searchOffered(kinds, 'quince'), { found: [], elsewhere: 'quince' });
  });
  test('a saved kind that is not on the list still matches', () => {
    assert.deepEqual(searchOffered(kinds, 'mystery').found.map((k) => k.fruitType), ['old mystery plum']);
  });
  test('nonsense matches nothing', () => {
    assert.deepEqual(searchOffered(kinds, 'zzzz'), { found: [], elsewhere: null });
  });
});

describe('buildKindShelf', () => {
  test('one entry per find of that kind, nearest first, in season or not', () => {
    const s = buildKindShelf([pin('loquat', 2), pin('fig', 0.1), pin('loquat', 0.5)], HOME, OCT, 'loquat');
    assert.equal(s.tier, 'kind');
    assert.deepEqual(s.entries.map((e) => e.distanceMi.toFixed(1)), ['0.5', '2.0']);
    assert.ok(s.entries.every((e) => e.id && e.ripe === false));
    assert.equal(kindShelfText(s), '2 finds, nearest first');
  });
  test('stops at five and says how many there are', () => {
    const s = buildKindShelf(Array.from({ length: 7 }, (_, i) => pin('fig', i + 1)), HOME, OCT, 'fig');
    assert.equal(s.entries.length, 5);
    assert.equal(kindShelfText(s), 'the nearest 5 of 7 finds');
  });
  test('no anchor → nowhere; none of that kind → none', () => {
    assert.equal(buildKindShelf([pin('fig')], null, OCT, 'fig').tier, 'nowhere');
    const s = buildKindShelf([pin('fig')], HOME, OCT, 'lemon');
    assert.equal(s.tier, 'none');
    assert.equal(kindShelfText(s), '');
  });
});

test('the shelf head never claims "in season" while filtered', () => {
  for (const kind of ['precise', 'area', 'approx', 'none']) {
    assert.doesNotMatch(shelfHeadText({ kind }, 'october', { filtered: true }), /in season/);
  }
});
