#!/usr/bin/env node
// Which nightly backups to delete: names on stdin, one per line; the ones to
// delete on stdout. Anything that isn't one of our backup names is left alone.
import { pathToFileURL } from 'node:url';

export const KEEP_DAYS = 30;
// Never fewer than this many, however old, so a long gap can't empty the bucket.
export const KEEP_AT_LEAST = 7;

const NAME = /^ffa-(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})Z\.dump\.age$/;

/** When a backup was made (ms), from its name; null if it isn't a backup. */
export function backupTime(name) {
  const m = NAME.exec(name);
  if (!m) return null;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
  return Number.isNaN(t) ? null : t;
}

export function backupsToDelete(names, now = Date.now()) {
  const cutoff = now - KEEP_DAYS * 24 * 60 * 60 * 1000;
  return names
    .filter((n) => backupTime(n) !== null)
    .sort((a, b) => backupTime(b) - backupTime(a))
    .slice(KEEP_AT_LEAST)
    .filter((n) => backupTime(n) < cutoff);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  for (const name of backupsToDelete(input.split(/\s+/).filter(Boolean))) console.log(name);
}
