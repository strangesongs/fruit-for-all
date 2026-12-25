// The app has four text sizes (--size-* in sidebar.css). A new number creeping into a
// stylesheet is how there came to be more than twenty; marks and map print say why.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dir = new URL('../../client/stylesheets/', import.meta.url);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.css'));
const read = (f) => fs.readFileSync(new URL(f, dir), 'utf8');

test('every font-size is one of the four sizes, or says it is not text', () => {
  const allowed = /^(var\(--size-(small|text|name|title)\)|inherit)(\s*!important)?$/;
  const wrong = [];
  for (const f of files) {
    read(f).split('\n').forEach((line, i) => {
      for (const [, value] of line.matchAll(/font-size:\s*([^;}]+)/g)) {
        if (!allowed.test(value.trim()) && !/not text/.test(line)) wrong.push(`${f}:${i + 1} ${value.trim()}`);
      }
      const short = line.match(/(?:^|[\s;{])font:\s*([^;}]+)/);
      if (short && short[1].trim() !== 'inherit') wrong.push(`${f}:${i + 1} font: ${short[1].trim()}`);
    });
  }
  assert.deepEqual(wrong, []);
});

test('fields are typed at 16px, so iPhones do not zoom', () => {
  assert.match(read('sidebar.css'), /--size-text:\s*1rem;/);
});
