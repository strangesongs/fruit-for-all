// The pin queries can't run here without a database, so these check the source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pinsSource = readFileSync(new URL('../../server/schemas/pg/pins.js', import.meta.url), 'utf8');
const mapSource = readFileSync(new URL('../../client/map.jsx', import.meta.url), 'utf8');

test('the map query returns newest first', () => {
  assert.match(pinsSource, /order by p\.created_at desc, p\.pin_id desc/);
});

test('the map never asks for pins without a bounding box', () => {
  assert.doesNotMatch(mapSource, /this\.fetchPins\(\s*\)/);
  assert.doesNotMatch(mapSource, /this\.fetchPins\(\s*(true|false)\s*\)/);
});
