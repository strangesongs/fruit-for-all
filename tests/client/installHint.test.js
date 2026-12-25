import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installWay, isHintDone, isRunningAsApp, markHintDone, mayShowAgain, noteShown, noteVisit } from '../../client/utils/installHint.js';

function fakeStorage() {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const SAFARI = `${IOS} Version/26.1 Mobile/15E148 Safari/604.1`;
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';

test('noteVisit: the same day is still the first visit, a later day is a return', () => {
    const s = fakeStorage();
    assert.equal(noteVisit(s, new Date(2026, 11, 24, 9)), false);
    assert.equal(noteVisit(s, new Date(2026, 11, 24, 20), true), false); // the first load's own marks don't count
    assert.equal(noteVisit(s, new Date(2026, 11, 25, 9)), true);
    assert.equal(noteVisit(s, new Date(2026, 11, 25, 10)), true);
});

test('noteVisit: people from before days were counted are already returning', () => {
    assert.equal(noteVisit(fakeStorage(), new Date(), true), true);
});

test('storage that fails never shows the hint', () => {
    for (const s of [broken, null]) {
        assert.equal(noteVisit(s, new Date(), true), false);
        assert.equal(isHintDone(s), true);
        assert.doesNotThrow(() => markHintDone(s));
    }
});

test('an answered hint stays answered', () => {
    const s = fakeStorage();
    assert.equal(isHintDone(s), false);
    markHintDone(s);
    assert.equal(isHintDone(s), true);
});

test('ignored: once a day, and gone after three days', () => {
    const s = fakeStorage();
    for (const d of [1, 2, 9]) {
        assert.equal(mayShowAgain(s, new Date(2026, 11, d, 9)), true);
        noteShown(s, new Date(2026, 11, d, 9));
        assert.equal(mayShowAgain(s, new Date(2026, 11, d, 20)), false);
    }
    assert.equal(mayShowAgain(s, new Date(2026, 11, 20)), false);
    assert.equal(mayShowAgain(broken), false);
    assert.doesNotThrow(() => noteShown(broken));
});

test('isRunningAsApp: Safari’s flag, or the display mode', () => {
    const win = (mode, standalone) => ({ navigator: { standalone }, matchMedia: (q) => ({ matches: q === `(display-mode: ${mode})` }) });
    assert.equal(isRunningAsApp(win('browser', false)), false);
    assert.equal(isRunningAsApp(win('browser', true)), true);
    assert.equal(isRunningAsApp(win('standalone')), true);
});

test('installWay: the browser’s own question wins', () => {
    assert.equal(installWay({ userAgent: CHROME_ANDROID, hasPrompt: true }), 'prompt');
    assert.equal(installWay({ userAgent: CHROME_ANDROID }), null);
});

test('installWay: iPhone browsers use the share menu', () => {
    assert.equal(installWay({ userAgent: SAFARI, maxTouchPoints: 5 }), 'iphone');
    assert.equal(installWay({ userAgent: `${IOS} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1` }), 'iphone');
    assert.equal(installWay({ userAgent: `${IOS} FxiOS/140.0 Mobile/15E148 Safari/605.1.15` }), 'iphone');
});

test('installWay: browsers inside other apps have no such menu', () => {
    assert.equal(installWay({ userAgent: `${IOS} Mobile/15E148 Instagram 400.0.0.0` }), null);
    assert.equal(installWay({ userAgent: `${IOS} GSA/390.0 Mobile/15E148 Safari/604.1` }), null);
    assert.equal(installWay({ userAgent: `${IOS} Version/18.6 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15` }), null);
});

test('installWay: Firefox on Android has a menu entry; computers get nothing', () => {
    assert.equal(installWay({ userAgent: 'Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0' }), 'firefox');
    assert.equal(installWay({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.1 Safari/605.1.15' }), null);
});
