// Names for searched areas (GET /api/place): the lookup, the bundled table, the handler.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePlaceNames, placeNameAt, PLACE_NAMES_FILE } from '../../server/utils/placeNames.js';
import { getPlaceName } from '../../server/controllers/pinsController.js';

const T = parsePlaceNames([
  '# a comment, with commas',
  'lat,lng,kind,name',
  '34.000,-118.000,hood,Big Hood',
  '34.010,-118.000,small,Tiny Corner', // 1.1 km north
  '35.000,-118.000,city,Metropolis',
  '35.010,-118.000,hood,Uptown',
  '36.000,-118.000,town,Farmville, East',
].join('\n'));

describe('placeNameAt', () => {
  test('nearest wins, but a small quarter has to be clearly closer', () => {
    assert.equal(placeNameAt(34.006, -118, T), 'Big Hood'); // 0.7 km vs 0.4 km
    assert.equal(placeNameAt(34.011, -118, T), 'Tiny Corner');
  });

  test('a neighborhood beats the name of the big city it is in', () => {
    assert.equal(placeNameAt(35.002, -118, T), 'Uptown');
  });

  test('a name may hold a comma, and a neighbouring degree cell is searched', () => {
    assert.equal(placeNameAt(35.95, -118.001, T), 'Farmville, East');
  });

  test('too far from everything, or not a place → null', () => {
    assert.equal(placeNameAt(34.06, -118, T), null); // 6.7 km from Big Hood
    assert.equal(placeNameAt(36.1, -118, T), 'Farmville, East'); // a town reaches further
    assert.equal(placeNameAt(30, -140, T), null);
    assert.equal(placeNameAt(NaN, -118, T), null);
  });
});

describe('the bundled table', () => {
  test('knows places people would say', () => {
    assert.equal(placeNameAt(34.073, -118.2606), 'Echo Park');
    assert.equal(placeNameAt(34.111, -118.192), 'Highland Park');
    assert.equal(placeNameAt(34.147, -118.144), 'Pasadena');
    assert.equal(placeNameAt(47.668, -122.384), 'Ballard');
    assert.equal(placeNameAt(51.5, -0.12), null); // US only
  });

  test('keeps its OpenStreetMap credit and licence', () => {
    const head = readFileSync(PLACE_NAMES_FILE, 'utf8').slice(0, 400);
    assert.match(head, /OpenStreetMap contributors/);
    assert.match(head, /ODbL/);
  });
});

describe('GET /api/place', () => {
  const ask = async (query) => {
    const res = {
      statusCode: 200, headers: {}, body: null,
      status(c) { this.statusCode = c; return this; },
      setHeader(k, v) { this.headers[k] = v; },
      json(b) { this.body = b; return this; },
    };
    await getPlaceName({ query }, res);
    return res;
  };

  test('answers with the name, or null', async () => {
    assert.deepEqual((await ask({ lat: '34.073', lng: '-118.261' })).body, { success: true, name: 'Echo Park' });
    assert.deepEqual((await ask({ lat: '30', lng: '-140' })).body, { success: true, name: null });
  });

  test('refuses anything that is not one spot on the map', async () => {
    for (const q of [{}, { lat: '', lng: '' }, { lat: '34', lng: 'x' }, { lat: ['34', '35'], lng: '-118' }, { lat: '91', lng: '0' }]) {
      assert.equal((await ask(q)).statusCode, 400, JSON.stringify(q));
    }
  });
});
