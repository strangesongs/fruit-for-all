import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasInstallOffer, installWay, isRunningAsApp, onInstallOffer, takeInstallOffer, watchInstallOffer } from '../../client/utils/install.js';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const SAFARI = `${IOS} Version/26.1 Mobile/15E148 Safari/604.1`;
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';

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

test('the browser’s offer is held for the link on phones, used once, and left alone on computers', () => {
    const win = new EventTarget();
    let phone = false;
    win.matchMedia = () => ({ matches: phone });
    watchInstallOffer(win);
    let heard = 0;
    const stop = onInstallOffer(() => { heard += 1; });
    let asked = 0;
    const fire = () => {
        const e = new Event('beforeinstallprompt', { cancelable: true });
        e.prompt = () => { asked += 1; return Promise.reject(new Error('no')); };
        win.dispatchEvent(e);
        return e.defaultPrevented;
    };
    assert.equal(fire(), false);
    assert.equal(hasInstallOffer(), false);
    phone = true;
    assert.equal(fire(), true);
    assert.equal(hasInstallOffer(), true);
    takeInstallOffer();
    takeInstallOffer();
    assert.equal(asked, 1);
    assert.equal(hasInstallOffer(), false);
    fire();
    win.dispatchEvent(new Event('appinstalled'));
    assert.equal(hasInstallOffer(), false);
    assert.ok(heard >= 4);
    stop();
});
