import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connectionNote, emptyViewLine, failureKind, isOnline, LoadError } from '../../client/utils/connection.js';

test('isOnline trusts only a definite "offline"', () => {
  assert.equal(isOnline({ onLine: false }), false);
  assert.equal(isOnline({ onLine: true }), true);
  assert.equal(isOnline({}), true);
  assert.equal(isOnline(null), true);
});

test('failureKind tells our trouble from theirs', () => {
  assert.equal(failureKind(new LoadError(503)), 'server');
  assert.equal(failureKind(new SyntaxError('not json')), 'server');
  assert.equal(failureKind(Object.assign(new Error('x'), { name: 'AbortError' })), 'timeout');
  assert.equal(failureKind(new TypeError('Failed to fetch')), 'unreachable');
});

test('connectionNote says nothing when all is well', () => {
  assert.equal(connectionNote(), null);
  assert.equal(connectionNote({ hasFinds: true }), null);
});

test('connectionNote: offline wins, then a failure, then slow', () => {
  const all = { online: false, failure: 'server', slow: true };
  assert.match(connectionNote(all).title, /offline/);
  assert.match(connectionNote({ ...all, online: true }).body, /our end/);
  const slow = connectionNote({ slow: true });
  assert.match(slow.title, /slow/);
  assert.equal(slow.retry, false); // it's already loading
});

test('connectionNote keeps quiet about finds that are already there', () => {
  assert.match(connectionNote({ online: false, hasFinds: true }).body, /still here/);
  assert.match(connectionNote({ failure: 'timeout', hasFinds: true }).title, /more finds/);
  assert.match(connectionNote({ failure: 'unreachable' }).body, /your connection/);
});

test('emptyViewLine never says "nothing logged" when finds could not load', () => {
  assert.equal(emptyViewLine({ trouble: true, loading: true }), 'finds haven’t loaded');
  assert.equal(emptyViewLine({ loading: true }), 'loading finds…');
  assert.equal(emptyViewLine(), 'nothing logged in view yet');
});

test('sw.js keeps the marker the build fills with its file names', () => {
  const sw = fs.readFileSync(new URL('../../client/sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes('[/* build-files */]'));
});

test('connectionNote says when the finds in view are saved copies, with the reason', () => {
  const savedAgo = '3 days ago';
  for (const state of [{ online: false }, { failure: 'server' }, { failure: 'timeout' }, { failure: 'unreachable' }, { slow: true }]) {
    assert.match(connectionNote({ ...state, savedAgo, hasFinds: true }).body, /showing finds saved 3 days ago/);
  }
  assert.match(connectionNote({ failure: 'server', savedAgo }).body, /our end/);
  assert.equal(connectionNote({ savedAgo }), null);
});
