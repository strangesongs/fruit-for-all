// The width matrix: the built app in headless Chromium at the four sizes CLAUDE.md
// says to test (240×427 Jelly, 375×667 iPhone SE, 393×852 modern phone, 1280×800
// desktop), against the preview server's fake API (no database, real validation).
//
//   npm run build && npm run test:widths
//   npm run test:widths -- --out shots/   (screenshots of every step land there)
//   npm run test:widths -- --only 240     (one width; set PREVIEW_PORT to run two at once)
//
// Per width, a signed-out, a signed-in and an admin visit, and for each one:
//   - the layout tree that width should render is there (shelf strip / shelf bar /
//     sidebar signed out; FAB / auth bar / signed-in sidebar signed in),
//   - nothing scrolls sideways (documentElement.scrollWidth ≤ the viewport),
//   - no console errors and no uncaught exceptions.
// Plus:
//   - a find opened from its link (/find/<id>): the popup card is inside the
//     viewport and above the bottom bar, no map control sits on it, and its × is
//     the element under a tap,
//   - signed in, "add a find": the form's card is inside the viewport,
//   - location not decided yet: locate-me and "add a find" say why first (card on
//     screen, buttons tappable, the browser not asked until "use my location"), once,
//   - on an iPhone, a find's directions go to Apple Maps, with Google Maps beside them,
//   - the Jelly's panel (signed out and in): on screen, or scrollable to its last row,
//   - phones and the Jelly, the almanac (signed out and in): on screen, turns a month, lists
//     what else to look for, and a kind opens its find,
//   - the fruit filter, signed out and in: the card is on screen, choosing a kind leaves
//     only its finds and says so, and "every kind" can be had back; signed in, with more
//     kinds in view than SEARCH_ABOVE, its search finds a kind by another name,
//   - your own find, "delete": the question's buttons are on the card and tappable,
//   - finds that can't load (no connection, then our server down; signed out and in): the
//     note is on screen, clear of locate-me and the bar, nothing claims the area is
//     empty, and "try again" brings the finds back,
//   - "add to your home screen", signed out and in: in the phone and Jelly menus only, on
//     screen (iPhone: the steps unfold; Android: the browser's own question, once),
//   - finds saved from an earlier visit: shown and marked when finds can't load, a removed
//     one goes once finds load again, and signing out leaves none on the device,
//   - opened from an iPhone's home screen: a solid top edge with the controls below it, and
//     a shelf that asks where you are when nothing can tell,
//   - /admin: every section and no error on desktop, the one-line note on phones.
//
// Needs Chromium for Playwright (CI: `npx playwright install --with-deps chromium`).
// Exits 1 if anything failed, after printing every failure.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const PORT = Number(process.env.PREVIEW_PORT) || 4174;
const BASE = `http://localhost:${PORT}`;
const HOME = { latitude: 34.07, longitude: -118.27 };   // where the sample finds appear

const outIdx = process.argv.indexOf('--out');
const OUT = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const onlyIdx = process.argv.indexOf('--only');
const ONLY = onlyIdx > 0 ? Number(process.argv[onlyIdx + 1]) : null;

export const SIZES = [
  { name: 'jelly', width: 240, height: 427, signedOut: '.shelf-strip', signedIn: '.mobile-fab' },
  { name: 'se', width: 375, height: 667, signedOut: '.guest-bar.shelf', signedIn: '.guest-bar.auth-bar' },
  { name: 'phone', width: 393, height: 852, signedOut: '.guest-bar.shelf', signedIn: '.guest-bar.auth-bar' },
  { name: 'desktop', width: 1280, height: 800, signedOut: '.sidebar', signedIn: '.sidebar.sidebar--authenticated' },
];

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';

// A blank 1×1 PNG for every map tile: no network, nothing to wait for, no load errors.
const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);

const failures = [];
let checks = 0;
function check(where, ok, what) {
  checks++;
  if (!ok) failures.push(`${where}: ${what}`);
}

function startPreview() {
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    console.error('[widths] no dist/index.html: run `npm run build` first.');
    process.exit(1);
  }
  const env = { ...process.env, PREVIEW_PORT: String(PORT) };
  delete env.STADIA_API_KEY;   // tiles are stubbed anyway
  const child = spawn(process.execPath, [path.join(root, 'scripts', 'preview-server.mjs')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('preview server did not start')), 15000);
    child.stdout.on('data', (buf) => {
      if (String(buf).includes(`localhost:${PORT}`)) { clearTimeout(timer); resolve(child); }
    });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`preview server exited (${code})`)); });
  });
}

async function newPage(browser, size, options = {}) {
  const phone = size.width <= 768;
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    geolocation: HOME,
    permissions: ['geolocation'],
    isMobile: phone,
    hasTouch: phone,
    deviceScaleFactor: 1,
    serviceWorkers: 'block',   // the preview server has none (it answers /sw.js with 404)
    ...options,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`uncaught: ${e.message}`));
  await page.route(/\/__tiles\/|\/tiles\/|tile\.openstreetmap\.org|stadiamaps\.com/, (r) =>
    r.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG }));
  // Fonts: no network either; the fallback faces are fine for measuring.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) =>
    r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  return { context, page, errors };
}

// Measured in the page: sideways overflow, and a box for each selector.
async function measure(page, selectors) {
  return page.evaluate((sels) => {
    const box = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height,
        shown: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' };
    };
    const chrome = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bottom-chrome')) || 0;
    const out = { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, innerH: innerHeight, chrome, boxes: {} };
    for (const s of sels) out.boxes[s] = box(s);
    return out;
  }, selectors);
}

async function shot(page, size, step) {
  if (OUT) await page.screenshot({ path: path.join(OUT, `${size.width}x${size.height}-${step}.png`) });
}

function noOverflow(where, m) {
  check(where, m.scrollW <= m.innerW, `scrolls sideways (scrollWidth ${m.scrollW} > ${m.innerW})`);
}

function inside(where, label, b, m, { bottomInset = 0 } = {}) {
  if (!b) return check(where, false, `${label} missing`);
  const tol = 1;
  check(where, b.left >= -tol && b.right <= m.innerW + tol, `${label} off screen sideways (${Math.round(b.left)}…${Math.round(b.right)} of ${m.innerW})`);
  check(where, b.top >= -tol, `${label} top off screen (${Math.round(b.top)})`);
  check(where, b.bottom <= m.innerH - bottomInset + tol, `${label} bottom below ${m.innerH - bottomInset}px (${Math.round(b.bottom)})`);
}

// Map controls that must never sit on an open popup (hidden is fine).
const CONTROLS = ['.locate-me-btn', '.leaflet-control-zoom'];
function overlaps(a, b) {
  return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
}

function noErrors(where, errors) {
  check(where, errors.length === 0, `console errors:\n    ${errors.join('\n    ')}`);
  errors.length = 0;
}

async function firstFindId(page) {
  // The preview server makes its sample finds the first time an area is asked for.
  const d = 0.05;
  const url = `/api/pins/public?minLat=${HOME.latitude - d}&maxLat=${HOME.latitude + d}&minLng=${HOME.longitude - d}&maxLng=${HOME.longitude + d}`;
  const res = await page.evaluate((u) => fetch(u).then((r) => r.json()), url);
  const pins = res.pins || [];
  // The longest note makes the tallest card: the hardest one to fit.
  pins.sort((a, b) => (b.notes || '').length - (a.notes || '').length);
  return pins[0] && pins[0].pinId;
}

// Signs in through the fake API (a name starting with "admin" is an admin) and reloads.
async function signIn(page, userName) {
  await page.evaluate(async (name) => {
    const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userName: name, password: 'preview' }) }).then((x) => x.json());
    localStorage.setItem('ffa_auth_token', r.token);
    localStorage.setItem('ffa_user', JSON.stringify(r.user));
  }, userName);
  await page.reload();
}

// Is the element (or something in it) what a tap on its middle would land on?
async function tappable(page, selector) {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return !!hit && el.contains(hit);
  }, selector);
}

// Clicks, or records that the thing to click wasn't there (the run carries on).
async function tap(page, where, selector) {
  const ok = await page.click(selector, { timeout: 5000 }).then(() => true, () => false);
  check(where, ok, `could not tap ${selector}`);
  await page.waitForTimeout(700);
  return ok;
}

// The Jelly's floating panel: on screen, and its last row reachable by scrolling it.
async function checkPanel(page, size, where, step) {
  const m = await measure(page, ['.mobile-panel']);
  inside(where, 'panel', m.boxes['.mobile-panel'], m);
  noOverflow(where, m);
  await shot(page, size, step);
  const cut = await page.evaluate(() => {
    const panel = document.querySelector('.mobile-panel');
    if (!panel) return null;
    panel.scrollTop = panel.scrollHeight;
    const p = panel.getBoundingClientRect();
    const last = panel.lastElementChild.getBoundingClientRect();
    const out = { below: last.bottom - p.bottom, wide: panel.scrollWidth - panel.clientWidth };
    panel.scrollTop = 0;
    return out;
  });
  if (cut) {
    check(where, cut.below <= 1, `the panel's last row is cut off by ${Math.round(cut.below)}px`);
    check(where, cut.wide <= 1, `the panel's content is ${cut.wide}px too wide`);
  }
}

// The almanac, already opened: the page fills the screen, turns a month, lists what else
// to look for without scrolling sideways, and a kind opens its find on the map.
async function checkAlmanac(page, size, where, step) {
  const m = await measure(page, ['.almanac-page', '.almanac-head']);
  inside(where, 'the page', m.boxes['.almanac-page'], m);
  inside(where, 'its head', m.boxes['.almanac-head'], m);
  noOverflow(where, m);
  const month = () => page.textContent('.almanac-month', { timeout: 5000 }).catch(() => '');
  const first = await month();
  // Not the calendar's month: the sample lemon is in season all year, whatever today is.
  const kinds = await page.$$eval('.almanac-kind__name', (els) => els.map((e) => e.textContent));
  check(where, kinds.includes('lemon'), `lemon should be in season in ${first}, got ${kinds.join() || 'nothing'}`);
  await shot(page, size, step);

  if (await tap(page, where, '.almanac-turn[aria-label^="next"]')) check(where, (await month()) !== first, '› did not turn the month');
  await tap(page, where, '.almanac-turn[aria-label^="back"]');
  check(where, (await month()) === first, '‹ did not turn it back');

  if (await tap(page, where, '.almanac-more')) {
    const wide = await page.$eval('.almanac-body', (el) => el.scrollWidth - el.clientWidth);
    check(where, (await page.$$('.almanac-others__kinds')).length > 0, 'nothing more to look for');
    check(where, wide <= 1, `the page's content is ${wide}px too wide`);
    await shot(page, size, `${step}-more`);
  }
  if (await tap(page, where, '.almanac-kind:has(.almanac-kind__name:text-is("lemon"))')) {
    check(where, !(await page.$('.almanac-page')), 'the almanac stays open after choosing a kind');
    await page.waitForSelector('.pin-entry', { timeout: 8000 }).catch(() => {});
    const card = await page.textContent('.pin-entry', { timeout: 2000 }).catch(() => '');
    check(where, /lemon/.test(card), `choosing lemon should open its find, got "${card.slice(0, 40)}"`);
    await shot(page, size, `${step}-chosen`);
  }
  await page.goto(BASE + '/');
  await page.waitForTimeout(1500);
}

// Opens the fruit filter the way this layout does, picks loquat, then undoes it.
async function checkFilter(page, size, where, { signedIn }) {
  const open = '[data-filter-open]';
  if (size.name === 'jelly') {
    if (!(await tap(page, where, signedIn ? '.mobile-fab' : '.shelf-strip .shelf-head__name'))) return;
  } else if (signedIn && size.width <= 768 && !(await page.$(open))) {
    await tap(page, where, '.auth-bar .bar-handle');
  }
  if (!(await tap(page, where, open))) return;
  const m = await measure(page, ['.kind-filter .add-find-card']);
  inside(where, 'filter card', m.boxes['.kind-filter .add-find-card'], m);
  noOverflow(where, m);
  const step = signedIn ? 'filter-signed-in' : 'filter';
  await shot(page, size, step);

  const pick = '.kind-filter-option:has(.add-find-option__name:text-is("loquat"))';
  if (signedIn) {
    const typed = await page.fill('.kind-filter .add-find-search__input', 'pineapple guava', { timeout: 5000 }).then(() => true, () => false);
    check(where, typed, 'no search box with many kinds in view');
    await page.waitForTimeout(200);
    const names = await page.$$eval('.kind-filter .add-find-option__name', (els) => els.map((e) => e.textContent));
    check(where, names.join() === 'feijoa', `"pineapple guava" should find feijoa, got ${names.join() || 'nothing'}`);
    if (typed) await page.fill('.kind-filter .add-find-search__input', 'loquat');
  }
  if (!(await tap(page, where, pick))) return;
  check(where, !(await page.$('.kind-filter')), 'the filter stays open after choosing');
  const said = signedIn
    ? { jelly: '.filter-chip', desktop: '.filter-open' }[size.name] || '.auth-bar .bar-sub'
    : size.name === 'desktop' ? '.filter-open' : '.shelf-only';
  const text = await page.textContent(said, { timeout: 5000 }).catch(() => '');
  check(where, /only loquat/.test(text), `expected "only loquat" in ${said}, got "${text}"`);
  const f = await measure(page, [said]);
  inside(where, 'the "only loquat" line', f.boxes[said], f);
  noOverflow(where, f);
  if (!signedIn && size.width <= 768) {
    const name = size.name === 'jelly' ? '.shelf-strip__name' : '.shelf-entry__name';
    const shelf = await page.$$eval(name, (els) => els.map((e) => e.textContent));
    check(where, shelf.length > 0 && shelf.every((t) => /loquat/.test(t)), `the shelf should show only loquat, got ${shelf.join() || 'nothing'}`);
  }
  await shot(page, size, `${step}-on`);

  if (signedIn && size.width <= 768 && size.name !== 'jelly') await tap(page, where, '.auth-bar .bar-handle');
  await tap(page, where, !signedIn && size.width <= 768 ? '.shelf-only .shelf-head__link' : '.filter-open__clear');
  const left = await page.evaluate(() => /only loquat/.test(document.body.innerText));
  check(where, !left, '"show every kind" left the filter on');
  if (signedIn && size.width <= 768 && size.name !== 'jelly') await tap(page, where, '.auth-bar .bar-handle');
}

// Finds that can't load: say so, never "nothing here", and recover on "try again".
async function checkTrouble(browser, size, user) {
  const { context, page, errors } = await newPage(browser, size);
  const where = `${size.width}×${size.height} finds can't load, ${user ? 'signed in' : 'signed out'}`;
  await page.goto(BASE + '/');
  if (user) await signIn(page, user);
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ffa_cache_')).forEach((k) => localStorage.removeItem(k)));
  const pinsUrl = /\/api\/(pins|locate)/;
  const fail = user
    ? (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false}' })
    : (r) => r.abort('internetdisconnected');
  await page.route(pinsUrl, fail);
  await page.reload();
  const note = '.connection-note';
  await page.waitForSelector(`${note} button:not([disabled])`, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  const m = await measure(page, [note, ...CONTROLS]);
  inside(where, 'the note', m.boxes[note], m, { bottomInset: size.width <= 360 ? 0 : m.chrome });
  for (const c of CONTROLS) {
    const b = m.boxes[c];
    if (m.boxes[note] && b && b.shown) check(where, !overlaps(m.boxes[note], b), `the note sits on ${c}`);
  }
  noOverflow(where, m);
  const text = await page.evaluate(() => document.body.innerText);
  check(where, !/nothing (in season )?logged|no pins yet/.test(text), 'claims there is nothing here');
  check(where, (user ? /our end/ : /your connection/).test(text), 'the note gives the wrong reason');
  await shot(page, size, user ? 'server-down' : 'no-connection');

  await page.unroute(pinsUrl, fail);
  check(where, await tappable(page, `${note} button`), '"try again" is covered');
  if (await tap(page, where, `${note} button`)) {
    await page.waitForSelector(note, { state: 'detached', timeout: 8000 }).catch(() => {});
    check(where, !(await page.$(note)), 'the note stays after the finds load');
    const pins = await page.$$eval('.leaflet-marker-icon', (els) => els.length);
    check(where, pins > 0, 'no finds after "try again"');
  }
  errors.length = 0;   // the browser logs every failed request here, as it should
  await context.close();
}

// Opened from an iPhone's home screen, with nothing to say where the person is: a solid
// edge under the clock (iOS blurs the map without one), the controls below it, and a shelf
// that asks instead of looking for ever, with its words on the screen.
async function checkIosApp(browser, size) {
  if (size.width > 768) return;
  const { context, page, errors } = await newPage(browser, size, { userAgent: IPHONE_UA });
  const where = `${size.width}×${size.height} iphone app`;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: 'prompt' }) } });
  });
  await page.route(/\/api\/locate/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"lat":null,"lng":null,"city":null}' }));
  await page.goto(BASE + '/');
  await page.waitForTimeout(2500);
  const m = await measure(page, ['.top-edge', '.locate-me-btn', '.shelf-empty']);
  const edge = m.boxes['.top-edge'];
  const locate = m.boxes['.locate-me-btn'];
  check(where, !!edge && edge.shown && edge.top === 0 && edge.w === m.innerW && edge.h >= 12, 'no solid edge at the top');
  check(where, !!edge && !!locate && locate.top >= edge.bottom, 'locate-me is under the top edge');
  inside(where, 'the shelf\'s message', m.boxes['.shelf-empty'], m);
  noOverflow(where, m);
  const said = await page.textContent('.shelf-empty', { timeout: 3000 }).catch(() => '');
  check(where, /can't tell where you are/.test(said), `the shelf keeps looking ("${said}")`);
  await shot(page, size, 'iphone-app');
  await tap(page, where, '.shelf-empty >> text=search this area');
  const entry = size.name === 'jelly' ? '.shelf-strip__name' : '.shelf-entry__name';
  check(where, (await page.$$(entry)).length > 0, '"search this area" found nothing');

  await page.goto(`${BASE}/find/${await firstFindId(page)}`);
  const card = '.leaflet-popup-content-wrapper';
  await page.waitForSelector(card, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const p = await measure(page, [card, '.top-edge']);
  inside(where, 'popup card', p.boxes[card], p, { bottomInset: size.width <= 360 ? 0 : p.chrome });
  if (p.boxes[card]) check(where, p.boxes[card].top >= p.boxes['.top-edge'].bottom - 1, 'a find\'s card is under the top edge');
  await shot(page, size, 'iphone-app-find');
  noErrors(where, errors);
  await context.close();
}

// "add to your home screen": on an iPhone the steps unfold; elsewhere the browser asks
// (faked here, headless Chromium never offers). Never on the map, nor on desktop.
async function checkInstallLink(browser, size, { iphone, user }) {
  const phone = size.width <= 768;
  const { context, page, errors } = await newPage(browser, size, phone && iphone ? { userAgent: IPHONE_UA } : {});
  const where = `${size.width}×${size.height} home screen link, ${iphone ? 'iphone' : 'android'}, ${user ? 'signed in' : 'signed out'}`;
  const link = '.install-link';
  await page.goto(BASE + '/');
  if (user) await signIn(page, user);
  await page.waitForTimeout(1500);
  if (!iphone) {
    const held = await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = async () => { window.__prompted = (window.__prompted || 0) + 1; };
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
    check(where, held === phone, phone ? 'the browser\'s banner is not held back' : 'takes over the browser\'s own offer on desktop');
  }
  check(where, !(await page.$(link)), 'shows before a menu is opened');
  if (phone) {
    if (size.name === 'jelly') {
      await tap(page, where, user ? '.mobile-fab' : '.shelf-strip .shelf-head__name');
      if (!user) await tap(page, where, '.mobile-panel >> text=what is fruit for all?');
    } else await tap(page, where, user ? '.auth-bar .bar-handle' : '.shelf-foot >> text=what is this?');
    await page.locator(link).scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    check(where, await tappable(page, link), 'the link is missing or covered');
    const step = `home-screen-${iphone ? 'iphone' : 'android'}${user ? '-signed-in' : ''}`;
    await shot(page, size, step);
    if (await tap(page, where, link)) {
      if (iphone) {
        const m = await measure(page, ['.install-steps']);
        inside(where, 'the steps', m.boxes['.install-steps'], m);
        noOverflow(where, m);
        await shot(page, size, `${step}-steps`);
      } else {
        check(where, await page.evaluate(() => window.__prompted) === 1, 'the link should ask the browser once');
        check(where, !(await page.$(link)), 'the link stays with nothing left to ask');
      }
    }
  }
  noErrors(where, errors);
  await context.close();
}

// Calls the preview API from here, not the page (whose requests may be failing on purpose).
async function api(method, url, { token, body } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

// The finds from the last visit, when nothing loads: on the map, marked as saved, and gone
// once finds load again without them. Signing out leaves nothing behind.
async function checkSaved(browser, size) {
  const { context, page, errors } = await newPage(browser, size, { permissions: [] });
  const where = `${size.width}×${size.height} saved finds`;
  await page.goto(BASE + '/');
  await firstFindId(page);   // makes sure the sample finds exist
  const other = await api('POST', '/api/auth/login', { body: { userName: 'neighbor', password: 'preview' } });
  const spot = { lat: HOME.latitude + 0.003, lng: HOME.longitude };
  const { pin } = await api('POST', '/api/pins', { token: other.token, body: { coordinates: spot, fruitType: 'quince', notes: 'sample find: removed while you were away' } });
  await signIn(page, 'widths');
  await page.waitForFunction((id) => (localStorage.getItem('ffa_saved_finds') || '').includes(id), pin.pinId, { timeout: 10000 }).catch(() => {});
  const kept = await page.evaluate(() => localStorage.getItem('ffa_saved_finds') || '');
  check(where, kept.includes(pin.pinId), 'the finds were not saved');
  check(where, !/neighbor|"ana"|"ben"/.test(kept), 'other people\'s names were saved');

  // The last place looked at, then no connection: the app opens there, on its link too.
  await page.evaluate(({ lat, lng }) => {
    localStorage.setItem('ffa_saved_view', JSON.stringify({ lat, lng, zoom: 16 }));
    Object.keys(localStorage).filter((k) => k.startsWith('ffa_cache_')).forEach((k) => localStorage.removeItem(k));
  }, spot);
  const fail = (r) => r.abort('internetdisconnected');
  await page.route(/\/api\//, fail);
  await page.reload();
  const note = '.connection-note';
  await page.waitForSelector(`${note} button:not([disabled])`, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  const m = await measure(page, [note, ...CONTROLS]);
  inside(where, 'the note', m.boxes[note], m, { bottomInset: size.width <= 360 ? 0 : m.chrome });
  for (const c of CONTROLS) {
    const b = m.boxes[c];
    if (m.boxes[note] && b && b.shown) check(where, !overlaps(m.boxes[note], b), `the note sits on ${c}`);
  }
  noOverflow(where, m);
  const noteText = await page.$eval(note, (el) => el.innerText).catch(() => '');
  check(where, /showing finds saved/.test(noteText), `the note doesn't say the finds are saved ("${noteText}")`);
  check(where, await page.$$eval('.leaflet-marker-icon', (els) => els.length) > 0, 'no saved finds on the map');
  await shot(page, size, 'saved-finds');

  await page.goto(`${BASE}/find/${pin.pinId}`);
  await page.waitForSelector('.pin-entry', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const facts = await page.$eval('.entry-facts', (el) => el.innerText).catch(() => '');
  check(where, /may have changed/.test(facts), 'a saved find\'s card doesn\'t say it is saved');
  const card = '.leaflet-popup-content-wrapper';
  const pm = await measure(page, [card]);
  inside(where, 'a saved find\'s card', pm.boxes[card], pm, { bottomInset: size.width <= 360 ? 0 : pm.chrome });
  await shot(page, size, 'saved-find');

  // It was removed meanwhile: the next load that works takes it off the map and the device.
  await api('DELETE', `/api/pins/${pin.pinId}`, { token: other.token });
  await page.unroute(/\/api\//, fail);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForSelector(note, { state: 'detached', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(800);
  const gone = await page.evaluate((id) => ({
    kept: (localStorage.getItem('ffa_saved_finds') || '').includes(id),
    card: !!document.querySelector('.pin-entry'),
    markers: document.querySelectorAll('.leaflet-marker-icon').length,
  }), pin.pinId);
  check(where, !gone.kept && !gone.card, 'a removed find is still shown or saved');
  check(where, gone.markers > 0, 'no finds once they load again');

  // Signing out with no connection: nothing stays on the device.
  await page.route(/\/api\//, fail);
  if (size.name === 'jelly') await tap(page, where, '.mobile-fab');
  else if (size.width <= 768) await tap(page, where, '.auth-bar .bar-handle');
  const out = page.getByRole('button', { name: /^(sign out|log ?out)$/i }).first();
  check(where, await out.click({ timeout: 5000 }).then(() => true, () => false), 'could not sign out');
  await page.waitForTimeout(500);
  check(where, await page.evaluate(() => !localStorage.getItem('ffa_saved_finds')), 'finds stay on the device after signing out');
  errors.length = 0;   // the browser logs every failed request here, as it should
  await context.close();
}

async function runSize(browser, size) {
  const tag = `${size.width}×${size.height}`;

  // 1. Signed out, first visit.
  {
    const { context, page, errors } = await newPage(browser, size);
    const where = `${tag} signed out`;
    await page.goto(BASE + '/');
    await page.waitForSelector(size.signedOut, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const m = await measure(page, [size.signedOut]);
    check(where, m.boxes[size.signedOut] && m.boxes[size.signedOut].shown, `expected ${size.signedOut}`);
    noOverflow(where, m);
    await shot(page, size, 'landing');

    if (size.name !== 'jelly' && size.width <= 768) {
      const foot = await page.evaluate(() => {
        const f = document.querySelector('.shelf-foot');
        return f && { wide: f.scrollWidth - f.clientWidth, h: f.getBoundingClientRect().height };
      });
      check(where, !!foot && foot.wide <= 1 && foot.h < 44, `the shelf's links don't fit on one line (${JSON.stringify(foot)})`);
    }

    if (size.name === 'jelly') {
      const w = `${tag} panel, signed out`;
      if (await tap(page, w, '.shelf-strip .shelf-head__name')) {
        await checkPanel(page, size, w, 'panel');
        const wa = `${tag} almanac, signed out`;
        if (await tap(page, wa, '[data-almanac-open]')) await checkAlmanac(page, size, wa, 'almanac');
      }
    } else if (size.width <= 768) {
      const w = `${tag} almanac on the shelf`;
      if (await tap(page, w, '.shelf-foot .shelf-head__link >> text=the almanac')) await checkAlmanac(page, size, w, 'almanac');
    }

    await page.goto(BASE + '/');
    await page.waitForTimeout(1500);
    await checkFilter(page, size, `${tag} filter, signed out`, { signedIn: false });

    // 2. A find opened from its link.
    const id = await firstFindId(page);
    const w2 = `${tag} /find/<id>`;
    check(w2, !!id, 'no sample find to open');
    if (id) {
      await page.goto(`${BASE}/find/${id}`);
      await page.waitForSelector('.leaflet-popup-content-wrapper', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(2000);   // PanToPin's fit + its 500 ms re-check
      const sel = ['.leaflet-popup-content-wrapper', '.leaflet-popup-close-button', ...CONTROLS];
      const pm = await measure(page, sel);
      const card = pm.boxes[sel[0]];
      inside(w2, 'popup card', card, pm, { bottomInset: size.width <= 360 ? 0 : pm.chrome });
      const x = pm.boxes[sel[1]];
      if (x) {
        const hit = await page.evaluate(([cx, cy]) => {
          const el = document.elementFromPoint(cx, cy);
          return !!(el && el.closest('.leaflet-popup-close-button'));
        }, [(x.left + x.right) / 2, (x.top + x.bottom) / 2]);
        check(w2, hit, 'the popup × is covered by something else');
      } else check(w2, false, 'popup × missing');
      for (const c of CONTROLS) {
        const b = pm.boxes[c];
        if (card && b && b.shown) check(w2, !overlaps(card, b), `a map control (${c}) sits on the popup card`);
      }
      noOverflow(w2, pm);
      await shot(page, size, 'find-link');
    }
    noErrors(where, errors);
    await context.close();
  }

  // 3. Signed in, then "add a find".
  {
    const { context, page, errors } = await newPage(browser, size);
    const where = `${tag} signed in`;
    await page.goto(BASE + '/');
    await signIn(page, 'widths');
    await page.waitForSelector(size.signedIn, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const m = await measure(page, [size.signedIn]);
    check(where, m.boxes[size.signedIn] && m.boxes[size.signedIn].shown, `expected ${size.signedIn}`);
    noOverflow(where, m);
    await shot(page, size, 'signed-in');

    if (size.name === 'jelly') {
      const w = `${tag} panel, signed in`;
      if (await tap(page, w, '.mobile-fab')) {
        await checkPanel(page, size, w, 'panel-signed-in');
        const wa = `${tag} almanac, signed in`;
        if (await tap(page, wa, '[data-almanac-open]')) await checkAlmanac(page, size, wa, 'almanac-signed-in');
      }
    } else if (size.width <= 768) {
      const w = `${tag} almanac, signed in`;
      if (!(await page.$('[data-almanac-open]'))) await tap(page, w, '.auth-bar .bar-handle');
      if (await tap(page, w, '[data-almanac-open]')) await checkAlmanac(page, size, w, 'almanac-signed-in');
    }

    // Account settings: opened the way this layout offers it, each form on screen.
    const wa = `${tag} account settings`;
    if (size.name === 'jelly') await tap(page, wa, '.mobile-fab');
    else if (size.width <= 768 && !(await page.$('.guest-bar-links-row'))) await tap(page, wa, '.auth-bar .bar-handle');
    if (await tap(page, wa, size.width > 360 && size.width <= 768 ? '.guest-bar-links-row >> text=account' : '.account-entry button')) {
      for (const view of ['menu', 'change password', 'change email', 'delete your account']) {
        if (view !== 'menu') await tap(page, wa, `.account-row >> text=${view}`);
        const last = view === 'menu' ? '.add-find-actions .add-find-outline' : '.account-form button[type="submit"]';
        const cm = await measure(page, ['.account-card', last]);
        inside(`${wa}, ${view}`, 'card', cm.boxes['.account-card'], cm);
        inside(`${wa}, ${view}`, 'last button', cm.boxes[last], cm);
        check(`${wa}, ${view}`, await tappable(page, last), 'the last button is cut off or covered');
        noOverflow(`${wa}, ${view}`, cm);
        await shot(page, size, `account-${view.split(' ')[0]}${view.endsWith('email') ? '-email' : ''}`);
        if (view !== 'menu') await tap(page, wa, '.account-form .add-find-outline');
      }
      await tap(page, wa, '.account-card .add-find-actions .add-find-outline');
      check(wa, !(await page.$('.account-card')), 'close left it open');
    }

    // Enough kinds in view for the filter's search box.
    await page.evaluate(async (home) => {
      const kinds = ['feijoa', 'pomegranate', 'orange', 'avocado', 'walnut', 'mint'];
      for (const [i, fruitType] of kinds.entries()) {
        await fetch('/api/pins', { method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('ffa_auth_token')}` },
          body: JSON.stringify({ coordinates: { lat: home.latitude + 0.0004 * (i - 2), lng: home.longitude - 0.0006 }, fruitType, notes: '' }) });
      }
      for (const k of Object.keys(localStorage)) if (k.startsWith('ffa_cache_')) localStorage.removeItem(k);
    }, HOME);
    await page.reload();
    await page.waitForTimeout(1500);
    await checkFilter(page, size, `${tag} filter, signed in`, { signedIn: true });

    const w2 = `${tag} add a find`;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('ffa:add-find')));
    await page.waitForSelector('.add-find-card', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const am = await measure(page, ['.add-find-card']);
    inside(w2, 'add-a-find card', am.boxes['.add-find-card'], am);
    noOverflow(w2, am);
    await shot(page, size, 'add-find');

    // 4. Your own find: "delete" asks inside the popup, on screen (never confirmed here).
    const w3 = `${tag} delete question`;
    const mine = await page.evaluate(async (at) => {
      const r = await fetch('/api/pins', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('ffa_auth_token')}` },
        body: JSON.stringify({ coordinates: at, fruitType: 'pomegranate',
          notes: 'two trees on the parkway by the blue house. the lower branches reach over the pavement, so there is plenty without a ladder.' }) });
      return (await r.json()).pin;
    }, { lat: HOME.latitude - 0.002, lng: HOME.longitude + 0.003 });
    check(w3, !!mine, 'could not add a find to delete');
    if (mine) {
      await page.goto(`${BASE}/find/${mine.pinId}`);
      await page.waitForSelector('.pin-actions .delete-pin-btn', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(2000);
      if (await tap(page, w3, '.pin-actions .delete-pin-btn')) {
        const yes = '.pin-actions--confirm .delete-pin-btn--confirm';
        const no = '.pin-actions--confirm .delete-pin-btn:not(.delete-pin-btn--confirm)';
        const dm = await measure(page, ['.leaflet-popup-content-wrapper', yes, no]);
        const bottomInset = size.width <= 360 ? 0 : dm.chrome;
        inside(w3, 'popup card', dm.boxes['.leaflet-popup-content-wrapper'], dm, { bottomInset });
        for (const [label, sel] of [['"delete" button', yes], ['"keep" button', no]]) {
          inside(w3, label, dm.boxes[sel], dm, { bottomInset });
          check(w3, await tappable(page, sel), `${label} is cut off or covered`);
        }
        noOverflow(w3, dm);
        await shot(page, size, 'delete-question');
      }
    }
    noErrors(where, errors);
    await context.close();
  }

  // 5. Before the browser asks for location: why we want it. Permission is granted
  // underneath, but reported as "prompt", which is what Safari says on every load.
  // An iPhone's user agent, for the directions links.
  {
    const phone = size.width <= 768;
    const { context, page, errors } = await newPage(browser, size, phone ? { userAgent: IPHONE_UA } : {});
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: 'prompt' }) } });
      window.__asked = 0;
      const real = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition = (...a) => { window.__asked++; real(...a); };
    });
    const asked = () => page.evaluate(() => window.__asked);
    const why = async (w, card, yes, no, step) => {
      await page.waitForSelector(yes, { timeout: 5000 }).catch(() => {});
      const m = await measure(page, [card]);
      inside(w, 'the "why" card', m.boxes[card], m);
      noOverflow(w, m);
      check(w, await asked() === 0, 'the browser was asked before the reason was answered');
      for (const b of [yes, no]) check(w, await tappable(page, b), `${b} is cut off or covered`);
      await shot(page, size, step);
    };

    const w1 = `${tag} location reason`;
    await page.goto(BASE + '/');
    await signIn(page, 'widths');
    await page.waitForSelector(size.signedIn, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('ffa:add-find')));
    await why(`${w1}, add a find`, '.add-find-card', '.add-find-primary', '.add-find-outline', 'why-add-find');
    await tap(page, w1, '.add-find-outline');
    await tap(page, w1, '.locate-me-btn');
    await why(`${w1}, locate-me`, '.locate-me-why', '.locate-me-why__yes', '.locate-me-why__no', 'why-locate');
    await tap(page, w1, '.locate-me-why__no');
    check(w1, !(await page.$('.locate-me-why')) && await asked() === 0, '"not now" should close the card and ask nothing');
    await tap(page, w1, '.locate-me-btn');
    await tap(page, w1, '.locate-me-why__yes');
    check(w1, !(await page.$('.locate-me-why')) && await asked() === 1, '"use my location" should ask the browser once');
    await page.waitForTimeout(1500);
    await tap(page, w1, '.locate-me-btn');
    check(w1, !(await page.$('.locate-me-why')) && await asked() === 2, 'the reason should not show again once location was shared');

    const w3 = `${tag} directions`;
    await page.goto(`${BASE}/find/${await firstFindId(page)}`);
    await page.waitForSelector('.entry-directions', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(2000);
    const links = await page.evaluate(() => [...document.querySelectorAll('a.entry-directions, a.entry-link')].map((a) => a.hostname));
    const want = phone ? 'maps.apple.com,www.google.com' : 'www.google.com';
    check(w3, links.join() === want, `expected ${want}, got ${links.join() || 'none'}`);
    const dm = await measure(page, ['.leaflet-popup-content-wrapper']);
    inside(w3, 'popup card', dm.boxes['.leaflet-popup-content-wrapper'], dm, { bottomInset: size.width <= 360 ? 0 : dm.chrome });
    noOverflow(w3, dm);
    await shot(page, size, 'directions');
    noErrors(w1, errors);
    await context.close();
  }

  // 6. No connection, then our server down.
  await checkTrouble(browser, size, null);
  await checkTrouble(browser, size, 'widths');
  await checkSaved(browser, size);

  // 7. The home screen link.
  for (const user of [null, 'widths']) {
    await checkInstallLink(browser, size, { iphone: true, user });
    await checkInstallLink(browser, size, { iphone: false, user });
  }

  await checkIosApp(browser, size);

  // 8. The command center.
  {
    const { context, page, errors } = await newPage(browser, size);
    const where = `${tag} /admin`;
    await page.goto(BASE + '/');
    await signIn(page, 'admin-widths');
    await page.waitForTimeout(1000);
    await firstFindId(page);   // makes sure the sample finds and reports exist
    await page.goto(BASE + '/admin');
    const root = size.width >= 768 ? '.admin-page' : '.admin-narrow';
    await page.waitForSelector(root, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const m = await measure(page, [root]);
    check(where, m.boxes[root] && m.boxes[root].shown, `expected ${root}`);
    noOverflow(where, m);
    const a = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el && {
        wide: el.scrollWidth - el.clientWidth,
        text: el.innerText,
        sections: [...el.querySelectorAll('.admin-section')].map((x) => x.getAttribute('aria-labelledby')),
        reports: el.querySelectorAll('.admin-report').length,
        alerts: [...el.querySelectorAll('[role="alert"]')].map((x) => x.innerText),
      };
    }, root);
    if (a) {
      check(where, a.wide <= 1, `the page's content is ${a.wide}px too wide`);
      check(where, a.alerts.length === 0, `shows an error: ${a.alerts.join(' / ')}`);
      if (size.width >= 768) {
        const want = ['reports', 'activity', 'review', 'seasons'];
        check(where, want.every((s) => a.sections.includes(s)), `sections: expected ${want.join(', ')}, got ${a.sections.join(', ')}`);
        check(where, a.reports > 0, 'the sample reports are missing');
      } else {
        check(where, /for a computer/.test(a.text) && a.sections.length === 0, 'expected only the "for a computer" note');
      }
    }
    await shot(page, size, 'admin');
    noErrors(where, errors);
    await context.close();
  }
}

async function main() {
  const sizes = SIZES.filter((s) => !ONLY || s.width === ONLY);
  if (!sizes.length) {
    console.error(`[widths] --only takes one of ${SIZES.map((s) => s.width).join(', ')}`);
    process.exit(1);
  }
  const server = await startPreview();
  const browser = await chromium.launch();
  try {
    for (const size of sizes) {
      await runSize(browser, size);
      console.log(`[widths] ${size.width}×${size.height} done`);
    }
  } finally {
    await browser.close();
    server.kill();
  }
  if (failures.length) {
    console.error(`\n[widths] ${failures.length} of ${checks} checks failed:`);
    for (const f of failures) console.error(`  ✗ ${f}`);
    if (process.env.GITHUB_ACTIONS) {
      for (const f of failures) console.log(`::error title=width matrix::${f.replace(/\n/g, '%0A')}`);
    }
    process.exit(1);
  }
  console.log(`[widths] all ${checks} checks passed${OUT ? ` (screenshots in ${path.relative(root, OUT)})` : ''}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
