import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appleDirectionsUrl, directionsLinks, iosVersion } from '../../client/utils/directions.js';

const at = { lat: 34.07, lng: -118.27 };
const NEW = 'https://maps.apple.com/directions?destination=34.07,-118.27';
const OLD = 'https://maps.apple.com/?daddr=34.07,-118.27';
const iphone = (os, version) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 ${version ? `Version/${version} ` : ''}Mobile/15E148`;

test('iosVersion prefers Safari’s own version over the frozen OS one', () => {
    assert.deepEqual(iosVersion(iphone('18_6', '26.1')), [26, 1]);
    assert.deepEqual(iosVersion(iphone('17_5')), [17, 5]);
    assert.equal(iosVersion('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), null);
});

test('Apple Maps link: the current form from iOS 18.4, the older one before', () => {
    assert.equal(appleDirectionsUrl(at, iphone('18_4', '18.4')), NEW);
    assert.equal(appleDirectionsUrl(at, iphone('18_6', '26.1')), NEW);
    assert.equal(appleDirectionsUrl(at, iphone('18_3', '18.3')), OLD);
    assert.equal(appleDirectionsUrl(at, iphone('16_7')), OLD);
    assert.equal(appleDirectionsUrl(at, ''), NEW);
});

test('iPhone and iPad get Apple Maps first with Google beside it; everyone else gets Google', () => {
    const phone = directionsLinks(at, { userAgent: iphone('18_6', '26.1'), maxTouchPoints: 5 });
    assert.equal(phone.main, NEW);
    assert.match(phone.google, /google\.com\/maps\/dir\/\?api=1&destination=34\.07,-118\.27/);
    const ipad = directionsLinks(at, { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.5', maxTouchPoints: 5 });
    assert.equal(ipad.main, NEW);
    for (const nav of [{ userAgent: 'Mozilla/5.0 (Linux; Android 15)', maxTouchPoints: 5 }, { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }]) {
        const links = directionsLinks(at, nav);
        assert.match(links.main, /google\.com/);
        assert.equal(links.google, null);
    }
});
