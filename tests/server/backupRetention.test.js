import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupTime, backupsToDelete, KEEP_AT_LEAST } from '../../scripts/backup-retention.mjs';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const nameFor = (daysAgo) =>
  `ffa-${new Date(NOW - daysAgo * DAY).toISOString().slice(0, 19).replace(/(\d\d):(\d\d):(\d\d)$/, '$1$2$3')}Z.dump.age`;

test('backupTime reads our names and nothing else', () => {
  assert.equal(backupTime('ffa-2026-12-24T120000Z.dump.age'), NOW);
  for (const other of ['', 'notes.txt', 'ffa-2026-12-24.dump.age', 'ffa-2026-99-24T120000Z.dump.age', 'x/ffa-2026-12-24T120000Z.dump.age']) {
    assert.equal(backupTime(other), null, other);
  }
});

test('nightly backups: the last 30 days stay, older ones go', () => {
  const names = Array.from({ length: 40 }, (_, i) => nameFor(i));
  assert.deepEqual(backupsToDelete(names, NOW), names.slice(31));
});

test('after a long gap the newest few stay, however old', () => {
  const names = Array.from({ length: 12 }, (_, i) => nameFor(200 + i));
  assert.deepEqual(backupsToDelete(names, NOW), names.slice(KEEP_AT_LEAST));
  assert.deepEqual(backupsToDelete(names.slice(0, 3), NOW), []);
});

test("files that aren't backups are never deleted", () => {
  const names = [...Array.from({ length: 10 }, (_, i) => nameFor(100 + i)), 'keep-me.dump.age', 'readme'];
  const gone = backupsToDelete(names, NOW);
  assert.equal(gone.length, 3);
  assert.ok(gone.every((n) => backupTime(n) !== null));
});
