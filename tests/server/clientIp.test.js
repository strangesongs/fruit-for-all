import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp } from '../../server/utils/clientIp.js';
import { cloudflareLocation } from '../../server/utils/ipLocate.js';

const railway = { RAILWAY_ENVIRONMENT_NAME: 'production' };

test('on Railway, X-Real-IP is the visitor; req.ip is a shared Cloudflare address', () => {
  const req = { ip: '172.71.1.1', headers: { 'x-real-ip': '203.0.113.9' } };
  assert.equal(clientIp(req, railway), '203.0.113.9');
  assert.equal(clientIp({ ip: '172.71.1.1', headers: { 'x-real-ip': '2001:db8::1' } }, railway), '2001:db8::1');
});

test('anywhere else X-Real-IP is ignored: a caller could have written it', () => {
  assert.equal(clientIp({ ip: '10.0.0.1', headers: { 'x-real-ip': '203.0.113.9' } }, {}), '10.0.0.1');
});

test("headers a caller can write themselves never pick the address, so they can't dodge limits", () => {
  const headers = {
    'x-real-ip': '203.0.113.9',
    'cf-connecting-ip': '198.51.100.1',
    'true-client-ip': '198.51.100.2',
    'x-forwarded-for': '198.51.100.3',
  };
  assert.equal(clientIp({ ip: '172.71.1.1', headers }, railway), '203.0.113.9');
  delete headers['x-real-ip'];
  assert.equal(clientIp({ ip: '172.71.1.1', headers }, railway), '172.71.1.1');
});

test('a missing or odd X-Real-IP falls back to req.ip', () => {
  assert.equal(clientIp({ ip: '10.0.0.1', headers: {} }, railway), '10.0.0.1');
  assert.equal(clientIp({ ip: '10.0.0.1', headers: { 'x-real-ip': 'nope' } }, railway), '10.0.0.1');
  assert.equal(clientIp({}, railway), '127.0.0.1');
});

test('cloudflareLocation reads the visitor location headers', () => {
  assert.deepEqual(
    cloudflareLocation({ 'cf-iplatitude': '34.05440', 'cf-iplongitude': '-118.24410', 'cf-ipcity': 'Los Angeles' }),
    { lat: 34.0544, lng: -118.2441, city: 'Los Angeles' },
  );
  // Node reads header bytes as latin1; Cloudflare sends UTF-8.
  const city = Buffer.from('San José', 'utf8').toString('latin1');
  assert.equal(cloudflareLocation({ 'cf-iplatitude': '37.3', 'cf-iplongitude': '-121.9', 'cf-ipcity': city }).city, 'San José');
});

test('cloudflareLocation: no headers, half of them or nonsense is no answer', () => {
  assert.equal(cloudflareLocation(undefined), null);
  assert.equal(cloudflareLocation({}), null);
  assert.equal(cloudflareLocation({ 'cf-iplatitude': '34' }), null);
  assert.equal(cloudflareLocation({ 'cf-iplatitude': '', 'cf-iplongitude': '' }), null);
  assert.equal(cloudflareLocation({ 'cf-iplatitude': 'x', 'cf-iplongitude': '1' }), null);
  assert.equal(cloudflareLocation({ 'cf-iplatitude': '134', 'cf-iplongitude': '1' }), null);
});
