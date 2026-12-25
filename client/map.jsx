import React, { Component } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap, useMapEvents, ZoomControl } from 'react-leaflet';
import { getAuthHeader, isAuthenticated, getUser, isAdmin, handleUnauthorized } from './utils/auth.js';
import { getCache, setCache, clearCache, clearCachesByPrefix, buildPinsCacheKey } from './utils/cache.js';
import { clusterPins } from './utils/clustering.js';
import { API_BASE } from './utils/config.js';
import { fetchWithRetry } from './utils/network.js';
import { connectionNote, failureKind, isOnline, LoadError, SLOW_AFTER_MS } from './utils/connection.js';
import {
    dropReplaced, forgetAllFinds, forgetFind, loadSavedFinds, loadSavedView, rememberFinds, rememberView, savedSince,
} from './utils/savedFinds.js';
import ConnectionNote from './components/ConnectionNote.jsx';
import { isOlderThanMonths, timeAgo } from './utils/timeAgo.js';
import { TINY_MAX, MOBILE_MAX, getBottomChromePx } from './utils/breakpoints.js';
import { familyOf, markSvg } from './utils/fruitFamilies.js';
import { ripenessOf, buildViewSummary, lookForHints, MONTH_NAMES, distanceMiles } from './utils/pinSummary.js';
import { areaFromYou, buildShelf, SEARCH_AREA_MI } from './utils/seasonShelf.js';
import { nearbyFinds } from './utils/almanac.js';
import { ALL_KINDS, buildKindShelf, kindsAmong, kindsFurther, passesFilter } from './utils/kindFilter.js';
import { detectZoneFallback } from './utils/zoneFallback.js';
import { popupPanDelta } from './utils/popupFit.js';
import {
    LOCATE_OPTIONS, LOCATION_REASONS, isAppleMobile, locateErrorMessage, parseLastLocation,
    rememberLocationShared, shouldExplainLocation,
} from './utils/geolocation.js';
import { clampToRange, distanceMeters } from './utils/findPlacement.js';
import { pinIdFromPath, findPath, findSummary } from './utils/findLinks.js';
import L from 'leaflet';

import './stylesheets/map.css';
import 'leaflet/dist/leaflet.css';

// Marker icons — one hand-cut mark per kind of find (utils/fruitFamilies.js), printed
// block-print style. In season: paper disk, leaf ring, and the mark's colour block under
// the ink. Yours: a solid fig disk with paper linework (a fill, not just a ring colour,
// so it reads without colour vision). Not in season: small, faded, no colour block.
// Icons are cached so Leaflet doesn't rebuild DOM on every render.
const _pinIconCache = new globalThis.Map();
function pinIcon(family, state, stale) {
    const key = `${family}|${state}|${stale ? 1 : 0}`;
    let icon = _pinIconCache.get(key);
    if (!icon) {
        const quiet = state === 'quiet';
        const mine = state === 'mine';
        const ink = mine ? 'var(--paper)' : (quiet ? 'var(--text-muted)' : 'var(--text)');
        const mark = markSvg(family, { size: quiet ? 18 : 22, color: ink, block: state === 'ripe' });
        icon = new L.DivIcon({
            className: '',
            html: `<div class="ffa-pin ffa-pin--${state}${stale ? ' ffa-pin--stale' : ''}">`
                + `<span class="ffa-pin__disk">${mark}</span>`
                + `<span class="ffa-pin__tail"></span></div>`,
            iconSize: [38, 46],
            iconAnchor: [19, 46],
            popupAnchor: [0, -46],
        });
        _pinIconCache.set(key, icon);
    }
    return icon;
}

// Clusters are an ink stamp with the count.
const _clusterIconCache = new globalThis.Map();
function clusterIcon(count) {
    const label = count > 99 ? '99+' : String(count || '+');
    let icon = _clusterIconCache.get(label);
    if (!icon) {
        icon = new L.DivIcon({
            className: '',
            html: `<div class="ffa-cluster">${label}</div>`,
            iconSize: [38, 38],
            iconAnchor: [19, 19],
            popupAnchor: [0, -20],
        });
        _clusterIconCache.set(label, icon);
    }
    return icon;
}

// The season shelf's current entry: a fig number stamped on its pin (only that one).
// Drawn as its own non-interactive marker on top of the pin, same anchor.
const SHELF_MARK_ICON = new L.DivIcon({
    className: '',
    html: '<div class="ffa-shelf-mark" aria-hidden="true"><span>1</span></div>',
    iconSize: [38, 46],
    iconAnchor: [19, 46],
});

// Add a find: the pin being placed (fixed in the middle of the map) and the chosen spot.
// A solid fig disk like your own finds, with the kind's mark once it's chosen.
function newFindPinHtml(family) {
    return `<div class="ffa-pin ffa-pin--mine ffa-pin--new">`
        + `<span class="ffa-pin__disk">${markSvg(family || 'seed', { size: 22, color: 'var(--paper)' })}</span>`
        + `<span class="ffa-pin__tail"></span></div>`;
}
const _newFindIconCache = new globalThis.Map();
function newFindIcon(family) {
    let icon = _newFindIconCache.get(family);
    if (!icon) {
        icon = new L.DivIcon({ className: 'place-keep', html: newFindPinHtml(family), iconSize: [38, 46], iconAnchor: [19, 46] });
        _newFindIconCache.set(family, icon);
    }
    return icon;
}
// Where you're standing (adding) or where the find was (editing): a small ink dot.
const PLACE_YOU_ICON = new L.DivIcon({
    className: 'place-keep',
    html: '<div class="place-you" aria-hidden="true"><span>you</span></div>',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
});
const PLACE_WAS_ICON = new L.DivIcon({
    className: 'place-keep',
    html: '<div class="place-you place-you--was" aria-hidden="true"><span>was here</span></div>',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
});
// While placing, finds within this distance of the pin go to AddFind (same-tree check).
const PLACE_NEARBY_M = 30;

// Reports the map centre while a find is being placed: on every move (light) and
// when a move ends (pulls the pin back inside its range).
function PlacementEvents({ onMove }) {
    const frame = React.useRef(0);
    useMapEvents({
        move: () => {
            if (frame.current) return;
            frame.current = requestAnimationFrame(() => { frame.current = 0; onMove(false); });
        },
        moveend: () => onMove(true),
    });
    React.useEffect(() => () => cancelAnimationFrame(frame.current), []);
    return null;
}

// "search this area": a stamp on the map that re-anchors the season shelf. Taps
// must not reach the map underneath (same as the locate button).
function SearchAreaStamp({ onClick }) {
    const ref = React.useRef(null);
    React.useEffect(() => {
        if (ref.current) {
            L.DomEvent.disableClickPropagation(ref.current);
            L.DomEvent.disableScrollPropagation(ref.current);
        }
    }, []);
    return (
        <button ref={ref} type="button" className="search-area-stamp" onClick={onClick}>
            search this area
        </button>
    );
}

// Merge two pin arrays by pinId, keeping existing pins and adding new ones
function mergePins(existing, incoming) {
    const seen = new Set(existing.map(p => p.pinId));
    const added = incoming.filter(p => !seen.has(p.pinId));
    return added.length ? [...existing, ...added] : existing;
}

// Who's signed in, for the names on saved finds (null for guests).
function signedInName() {
    return isAuthenticated() ? (getUser() || {}).userName || null : null;
}

// Captures the Leaflet map instance into a mutable ref on the parent class
function MapRefCapture({ onMap }) {
    const map = useMap();
    React.useEffect(() => { onMap(map); }, [map]);
    return null;
}

// After a pan/fly completes, opens the popup on the marker at `target` coords
function OpenPopupOnPin({ target, seq }) {
    const map = useMap();
    const lastSeq = React.useRef(-1);
    React.useEffect(() => {
        if (!target || seq === lastSeq.current) return;
        lastSeq.current = seq;
        // The pin can still be inside a cluster when the move ends (the zoom reaches
        // React a render later), so look again for a moment before giving up.
        let tries = 0;
        let timer = null;
        const openPopup = () => {
            let found = false;
            map.eachLayer(layer => {
                if (found || !(layer instanceof L.Marker) || !layer.getPopup()) return;
                const ll = layer.getLatLng();
                if (Math.abs(ll.lat - target.lat) < 0.000001 &&
                    Math.abs(ll.lng - target.lng) < 0.000001) {
                    found = true;
                    layer.openPopup();
                }
            });
            if (!found && tries++ < 15) timer = setTimeout(openPopup, 100);
        };
        map.once('moveend', openPopup);
        return () => { map.off('moveend', openPopup); clearTimeout(timer); };
    }, [seq]);
    return null;
}

// Component to fly the map to a new location (e.g. after geolocation resolves)
// While `hold` is set (a shared link is showing its find) a new target is noted, not flown to.
function MapFlyTo({ target, hold }) {
    const map = useMap();
    const prevTarget = React.useRef(null);
    React.useEffect(() => {
        if (target && target !== prevTarget.current) {
            prevTarget.current = target;
            if (!hold) map.flyTo([target.lat, target.lng], 13, { duration: 1.2 });
        }
    }, [target, hold]);
    return null;
}

// Re-center button — asks for the precise location and flies there. If that fails it
// says why (it used to fail silently, which on iPhone looked like a dead button) and
// falls back to the last known location. The first time, a small card says why before
// the browser asks.
function LocateMeButton({ onLocate, onPreciseLocation, fallbackLocation }) {
    const map = useMap();
    const ref = React.useRef(null);
    const [asking, setAsking] = React.useState(false);
    const whyRef = React.useRef(null);
    const yesRef = React.useRef(null);
    const [finding, setFinding] = React.useState(false);
    const [message, setMessage] = React.useState('');
    const msgTimer = React.useRef(null);

    // Like Leaflet's own controls: keep taps on the button from reaching the map
    // (drag start, popup close, tap-hold) underneath.
    React.useEffect(() => {
        if (ref.current) {
            L.DomEvent.disableClickPropagation(ref.current);
            L.DomEvent.disableScrollPropagation(ref.current);
        }
        return () => clearTimeout(msgTimer.current);
    }, []);

    // The "why" card: taps stay off the map, focus goes to its button, and opening a
    // find puts it away (on phones the popup needs the room).
    React.useEffect(() => {
        if (!asking) return undefined;
        if (whyRef.current) {
            L.DomEvent.disableClickPropagation(whyRef.current);
            L.DomEvent.disableScrollPropagation(whyRef.current);
        }
        if (yesRef.current) yesRef.current.focus({ preventScroll: true });
        const close = () => setAsking(false);
        map.on('popupopen', close);
        return () => { map.off('popupopen', close); };
    }, [asking]);

    // The season shelf's "use my location" link asks this button to locate.
    const locateRef = React.useRef(null);
    React.useEffect(() => {
        const onRequest = () => locateRef.current && locateRef.current();
        window.addEventListener('ffa:locate-me', onRequest);
        return () => window.removeEventListener('ffa:locate-me', onRequest);
    }, []);

    if (typeof navigator === 'undefined' || !navigator.geolocation) return null;

    const showMessage = (text) => {
        clearTimeout(msgTimer.current);
        setMessage(text);
        if (text) msgTimer.current = setTimeout(() => setMessage(''), 9000);
    };

    const requestLocate = async () => {
        if (finding) return;
        if (asking) { setAsking(false); return; }
        if (await shouldExplainLocation(navigator, window.localStorage)) {
            showMessage('');
            map.closePopup();
            setAsking(true);
        } else {
            locate();
        }
    };

    const dismissWhy = () => {
        setAsking(false);
        if (ref.current) ref.current.focus({ preventScroll: true });
    };

    const locate = () => {
        if (finding) return;
        setAsking(false);
        if (onLocate) onLocate();
        setFinding(true);
        showMessage('');
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                setFinding(false);
                rememberLocationShared(window.localStorage, true);
                const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                try { sessionStorage.setItem('ffa_last_location', JSON.stringify(loc)); } catch (e) {}
                if (onPreciseLocation) onPreciseLocation(loc, true);
            },
            (err) => {
                setFinding(false);
                if (err && err.code === 1) rememberLocationShared(window.localStorage, false);
                let last = null;
                try { last = parseLastLocation(sessionStorage.getItem('ffa_last_location')); } catch (e) {}
                const fallback = last || fallbackLocation || null;
                // A fresh object so MapFlyTo flies even if it's the same place.
                if (fallback && onPreciseLocation) onPreciseLocation({ lat: fallback.lat, lng: fallback.lng }, false);
                showMessage(locateErrorMessage(err && err.code, {
                    apple: isAppleMobile(navigator.userAgent, navigator.maxTouchPoints || 0),
                    hasFallback: !!fallback,
                }));
            },
            LOCATE_OPTIONS
        );
    };
    locateRef.current = requestLocate;

    return (
        <>
        <div ref={ref} className={`locate-me-btn${finding ? ' locate-me-btn--finding' : ''}`}
            title="go to my location" aria-label="go to my location"
            role="button" tabIndex={0} aria-busy={finding}
            onClick={requestLocate}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); requestLocate(); } }}
        >
            {message && (
                <div className="locate-me-msg" role="status"
                    onClick={(e) => { e.stopPropagation(); showMessage(''); }}>
                    {message}
                </div>
            )}
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3"/>
                <path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>
                <circle cx="12" cy="12" r="8" strokeOpacity="0.3"/>
            </svg>
        </div>
        {asking && (
            <div ref={whyRef} className="locate-me-why" role="dialog" aria-label="use your location"
                aria-describedby="locate-me-why-text"
                onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); dismissWhy(); } }}>
                <p id="locate-me-why-text">{LOCATION_REASONS.near}</p>
                <div className="locate-me-why__actions">
                    <button type="button" className="btn locate-me-why__yes" ref={yesRef} onClick={locate}>use my location</button>
                    <button type="button" className="locate-me-why__no" onClick={dismissWhy}>not now</button>
                </div>
            </div>
        )}
        </>
    );
}

// Pan needed to fit an open popup above the bottom bar (standard phones). Reads the
// popup's real position; the arithmetic lives in utils/popupFit.js (tested).
// The open popup's card. When you tap from one find to another, Leaflet fades the old
// card out for 200 ms and it is still first in the DOM, so measuring "the first card"
// read the old, already-fitted one and the new card was never brought on screen.
// Skip faded cards and take the newest.
function openPopupCard(map) {
    const all = map.getContainer().querySelectorAll('.leaflet-popup');
    for (let i = all.length - 1; i >= 0; i--) {
        if (all[i].style.opacity !== '0') return all[i].querySelector('.leaflet-popup-content-wrapper');
    }
    return null;
}

// Run `fn` once the map isn't mid-animation. Starting an animated pan stops the one in
// progress where it is and drops the rest of its move (a sideways fit cut short left
// the card half off-screen), so wait for the move to end and measure again then.
function whenMapStill(map, fn) {
    // (Not _flyToFrame: Leaflet never clears it after a flyTo, so it reads as always busy.)
    const busy = (map._panAnim && map._panAnim._inProgress) || map._animatingZoom;
    if (busy) map.once('moveend', () => setTimeout(() => whenMapStill(map, fn), 0));
    else fn();
}

function popupFitBox(map, target, mapSize, bottomChrome) {
    const visibleH = Math.max(mapSize.y - bottomChrome, mapSize.y * 0.4);
    const pin = map.latLngToContainerPoint([target.lat, target.lng]);
    const wrap = openPopupCard(map);
    const r = wrap ? wrap.getBoundingClientRect() : null;
    if (!r || !r.height) {
        // Popup not open yet (e.g. a bar entry flying to a find): bring the pin itself
        // into place; the later check fits the card once it exists.
        return { dx: Math.round(pin.x - mapSize.x / 2), dy: Math.round(pin.y - visibleH * 0.8) };
    }
    const cont = map.getContainer().getBoundingClientRect();
    return popupPanDelta({
        pinY: pin.y,
        popupTop: r.top - cont.top,
        popupLeft: r.left - cont.left,
        popupRight: r.right - cont.left,
        mapW: mapSize.x,
        visibleH,
    });
}

// Pans to a pin when its popup is opened
function PanToPin({ target, seq }) {
    const map = useMap();
    const lastSeq = React.useRef(-1);
    React.useEffect(() => {
        if (!target || seq === lastSeq.current) return;
        lastSeq.current = seq;
        // Offset the center downward (northward in lat) so the popup,
        // which renders above the pin, stays fully visible on small screens.
        // On narrow phones (≤360px) the map is 100vh but browser chrome eats
        // ~55px off the top, so we need a larger offset to keep the popup clear.
        const mapSize = map.getSize();
        const zoom = map.getZoom();
        const pinPoint = map.project([target.lat, target.lng], zoom);
        let offsetPx;
        const bottomChrome = mapSize.x <= TINY_MAX ? 0 : getBottomChromePx();
        if (bottomChrome > 0) {
            // Standard phones: a fixed bar covers the bottom of the map. The popup's
            // height isn't known yet when it opens (react-leaflet fills and lays out its
            // content after this effect runs; measuring now often read 0 and left the top
            // of a tall card off-screen). So wait for layout, measure the card where it
            // actually is, and pan by exactly what's needed to fit it.
            let cancelled = false;
            const fit = () => whenMapStill(map, () => {
                if (cancelled) return;
                const box = popupFitBox(map, target, map.getSize(), getBottomChromePx());
                if (box && (box.dx || box.dy)) map.panBy([box.dx, box.dy], { animate: true, duration: 0.4 });
            });
            // Two frames: one for React's commit, one for Leaflet's popup layout.
            requestAnimationFrame(() => requestAnimationFrame(fit));
            // Fonts or the content settling can still change the height; check once more.
            const late = setTimeout(fit, 500);
            return () => { cancelled = true; clearTimeout(late); };
        } else {
            offsetPx = mapSize.y * (mapSize.x <= TINY_MAX ? 0.40 : 0.25);
        }
        const centreLatLng = map.unproject(pinPoint.subtract([0, offsetPx]), zoom);
        map.panTo(centreLatLng, { animate: true, duration: 0.5 });
    }, [seq]); // primitive comparison — fires reliably on every new pin click
    return null;
}

// Closes all open Leaflet popups when the signal value changes
function ClosePopupsOnCommand({ signal }) {
    const map = useMap();
    React.useEffect(() => {
        if (signal > 0) map.closePopup();
    }, [signal]);
    return null;
}



// Import extracted components
import PinPopup from './components/PinPopup.jsx';
import MapControls from './components/MapControls.jsx';

// Where the map opens before any location is known (central LA).
const DEFAULT_CENTER = [34.061415, -118.293991];

// Component to handle map events
function MapEvents({ onViewportChange, onZoomChange }) {
    const map = useMapEvents({
        moveend: () => {
            const bounds = map.getBounds();
            const viewportBounds = {
                minLat: bounds.getSouth(),
                maxLat: bounds.getNorth(),
                minLng: bounds.getWest(),
                maxLng: bounds.getEast()
            };
            const zoom = map.getZoom();
            onViewportChange(viewportBounds);
            onZoomChange(zoom); // Update zoom on every move
        },
        zoomend: () => {
            const bounds = map.getBounds();
            const viewportBounds = {
                minLat: bounds.getSouth(),
                maxLat: bounds.getNorth(),
                minLng: bounds.getWest(),
                maxLng: bounds.getEast()
            };
            const zoom = map.getZoom();
            onViewportChange(viewportBounds);
            onZoomChange(zoom);
        }
    });
    return null;
}

class Map extends Component {
    constructor(props) {
        super(props);
        this.state = {
            pins: [], // Pins from database
            loading: true,
            failure: null,       // why the last load of finds failed (utils/connection.js), or null
            online: isOnline(),
            slow: false,         // a load has been running for a while
            retrying: false,     // "try again" was pressed and hasn't ended yet
            showMyPinsOnly: false,
            etag: null, // Store ETag for conditional requests
            zoom: 13, // Current zoom level
            fruitFilter: ALL_KINDS, // Filter for fruit types
            userLocation: null, // User's geolocation once resolved
            closePopupsSignal: 0, // Increment to close all open popups
            pinFlyTarget: null,  // Set to {lat, lng} to pan map to that pin
            pinFlySeq: 0,        // Increments on each pin click to reliably trigger pan
            spotlightPin: null,  // Coords of pin whose popup should open after pan
            spotlightSeq: 0,     // Increments to trigger OpenPopupOnPin
            // Season shelf (signed-out phones and Jelly): where it's measured from.
            // { lat, lng, kind: 'approx' | 'precise' | 'area', city }
            shelfAnchor: null,
            showSearchArea: false,
            shelfMark: null,     // {lat, lng} of the shelf's current entry
            // Add / edit a find (components/AddFind.jsx drives these with ffa:place-* events)
            placing: null,       // { origin, limitM, family, from, pinId }: the pin is fixed mid-map
            newSpot: null,       // { lat, lng, family, pinId }: the spot chosen, shown while the form is open
        };
        this._personAnchor = null; // the person's own anchor, for "back to near me"
        this.mapRef = null; // Reference to map instance
        this._leafletMap = null; // Live Leaflet map instance (set by MapRefCapture)
        this._betVisited = new Set(); // Pins already shown in the current nearest-bet cycle
        this.debounceTimer = null; // Timer for debouncing viewport changes
        this._blockViewportFetchUntil = 0; // ms timestamp; viewport fetches are ignored before this
        this._requestControllers = {
            ipLocate: null,
            initialPins: null,
            viewportPins: null,
        };
        this._etagByCacheKey = new globalThis.Map();
        // After a pin changes, skip the browser's HTTP cache for a while: pin lists are
        // served with max-age, so a revisited view could otherwise show the old list.
        this._skipHttpCacheUntil = 0;
        this._slowTimer = null;
        // What to load again when the connection is back: the area around you, and the view.
        this._retryArea = false;
        this._retryView = false;
        this._viewBounds = null; // last viewport bounds, for the "in this view" summary
        // A link to one find (/find/<id>): 'pending' while it loads, 'found', 'gone', 'failed'
        // (no connection: "try again" opens it), or null.
        // While pending or found, the map stays on the find instead of flying to you.
        this._linkId = typeof window !== 'undefined' ? pinIdFromPath(window.location.pathname) : null;
        this._linkState = this._linkId ? 'pending' : null;
        this._linkedPin = null;
        this._linkTarget = null; // where that find is, to load around it again
        // Where the map was last visit (read before this one overwrites it), and whether
        // it was opened there because there was no way to know where you are.
        this._savedView = loadSavedView();
        this._viewRestored = false;
        this._ipDone = false;
        this._onMapReady = null;
    }

    linkHoldsView = () => this._linkState === 'pending' || this._linkState === 'found';

    // ── A link to one find ────────────────────────────────────────────────────

    // Load the find named in the address bar, then open it. The area around it loads
    // as usual, so the map isn't empty except for it.
    openLinkedFind = async (pinId) => {
        let pin = null;
        let gone = false;
        try {
            const response = await fetchWithRetry(`${API_BASE}/api/pins/${encodeURIComponent(pinId)}`, {}, {
                timeoutMs: 9000,
                retries: 2,
            });
            if (response.status === 404) gone = true;
            else if (response.ok) {
                const data = await response.json();
                if (data && data.success && data.pin && data.pin.coordinates) pin = data.pin;
            }
        } catch (e) { /* network trouble: treat as not found below, without saying it's gone */ }
        if (gone) forgetFind(pinId, signedInName());
        else if (pin) rememberFinds([pin], { userName: signedInName() });
        else pin = loadSavedFinds(signedInName()).find(p => p.pinId === pinId.toLowerCase()) || null;
        if (!pin) {
            this._linkState = gone ? 'gone' : 'failed';
            if (gone) this.syncFindUrl(null); // otherwise the address stays, to try again
            window.dispatchEvent(new CustomEvent('ffa:notice', {
                detail: { text: gone ? 'that find was removed.' : 'couldn’t open that find.' },
            }));
            // Carry on as a normal visit: go to where you are and load that area.
            const loc = this.state.userLocation;
            if (loc) {
                if (this._leafletMap) this._leafletMap.flyTo([loc.lat, loc.lng], 13, { duration: 1.2 });
                this.fetchPins(false, this.getLocationBounds(loc.lat, loc.lng));
            } else if (this._ipDone) {
                this.fetchPins(false, this.getFallbackBounds());
            }
            return;
        }
        this._linkState = 'found';
        // A saved copy isn't held on to: if the find is gone, the next load says so.
        this._linkedPin = pin.savedAt ? null : pin;
        const target = { lat: pin.coordinates.lat, lng: pin.coordinates.lng };
        this._linkTarget = target;
        this.updatePinsState(mergePins(this.state.pins, [pin]), {
            spotlightPin: target,
            spotlightSeq: this.state.spotlightSeq + 1,
        });
        this.whenMapReady((map) => {
            this._blockViewportFetchUntil = Date.now() + 4000;
            this.fetchPins(false, this.getLocationBounds(target.lat, target.lng));
            // After OpenPopupOnPin has registered for the move's end.
            setTimeout(() => map.setView([target.lat, target.lng], 17, { animate: false }), 60);
        });
    };

    whenMapReady = (fn) => {
        if (this._leafletMap) fn(this._leafletMap);
        else this._onMapReady = fn;
    };

    // The address bar follows the open find, so it can be copied or reloaded.
    // Closing it goes back to "/" (keeping any query string).
    syncFindUrl = (pin) => {
        if (typeof window === 'undefined' || !window.history || !window.history.replaceState) return;
        const path = pin ? findPath(pin.pinId) : '/';
        if (window.location.pathname !== path) {
            try {
                window.history.replaceState(window.history.state, '', `${path}${window.location.search}${window.location.hash}`);
            } catch (e) { /* some embedded browsers refuse */ }
        }
        document.title = pin ? findSummary(pin, new Date().getMonth() + 1).title : 'fruit for all';
    };

    handlePopupClosed = (pin) => {
        if (pinIdFromPath(window.location.pathname) === pin.pinId) this.syncFindUrl(null);
    };

    closePopups = () => {
        this.setState(prev => ({ closePopupsSignal: prev.closePopupsSignal + 1 }));
    };

    componentDidMount() {
        if (this._linkId) this.openLinkedFind(this._linkId);
        this.requestIpLocation();
        window.addEventListener('ffa:nearest-good-bet', this.handleNearestGoodBet);
        window.addEventListener('ffa:fly-to', this.handleFlyTo);
        window.addEventListener('ffa:place-start', this.handlePlaceStart);
        window.addEventListener('ffa:place-spot', this.handlePlaceSpot);
        window.addEventListener('ffa:place-end', this.handlePlaceEnd);
        window.addEventListener('ffa:find-saved', this.handleFindSaved);
        window.addEventListener('ffa:popup-resize', this.keepPopupOnScreen);
        window.addEventListener('ffa:shelf-select', this.handleShelfSelect);
        window.addEventListener('ffa:show-spot', this.handleShowSpot);
        window.addEventListener('ffa:shelf-search-area', this.searchThisArea);
        window.addEventListener('ffa:shelf-near-me', this.backToNearMe);
        window.addEventListener('ffa:shelf-search-area', this.searchThisArea);
        window.addEventListener('online', this.handleOnline);
        window.addEventListener('offline', this.handleOffline);
        this.publishLoadState();
        if (!this.state.online) this.showSavedFinds();
        this.locateIfAlreadyAllowed();
    }

    componentDidUpdate(prevProps, prevState) {
        if (prevState.loading !== this.state.loading || prevState.failure !== this.state.failure
            || prevState.online !== this.state.online) this.publishLoadState();
        if (prevState.fruitFilter !== this.state.fruitFilter || prevState.showMyPinsOnly !== this.state.showMyPinsOnly) {
            this.publishPinSummary(this.state.pins);
        }
        // The shelf starts over with another kind (or none): so does its mark on the map.
        if (prevState.fruitFilter !== this.state.fruitFilter && this.state.shelfMark) this.setState({ shelfMark: null });
    }

    // Tapping a cluster zooms in to its finds (keeping them clear of the phone bar).
    zoomToCluster = (cluster) => {
        const map = this._leafletMap;
        if (!map || !cluster.pins || cluster.pins.length === 0) return;
        const bounds = L.latLngBounds(cluster.pins.map(p => [p.coordinates.lat, p.coordinates.lng]));
        const bottom = map.getSize().x <= TINY_MAX ? 70 : getBottomChromePx() + 40;
        map.flyToBounds(bounds, {
            paddingTopLeft: [40, 70],
            paddingBottomRight: [70, bottom],
            maxZoom: 17,
            duration: 0.6,
        });
    };

    componentWillUnmount() {
        if (this._placeRequest) this._placeRequest.abort();
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.cancelRequest('ipLocate');
        this.cancelRequest('initialPins');
        this.cancelRequest('viewportPins');
        clearTimeout(this._slowTimer);
        window.removeEventListener('online', this.handleOnline);
        window.removeEventListener('offline', this.handleOffline);
        window.removeEventListener('ffa:nearest-good-bet', this.handleNearestGoodBet);
        window.removeEventListener('ffa:fly-to', this.handleFlyTo);
        window.removeEventListener('ffa:place-start', this.handlePlaceStart);
        window.removeEventListener('ffa:place-spot', this.handlePlaceSpot);
        window.removeEventListener('ffa:place-end', this.handlePlaceEnd);
        window.removeEventListener('ffa:find-saved', this.handleFindSaved);
        window.removeEventListener('ffa:popup-resize', this.keepPopupOnScreen);
        clearTimeout(this._popupFitTimer);
        window.removeEventListener('ffa:shelf-select', this.handleShelfSelect);
        window.removeEventListener('ffa:show-spot', this.handleShowSpot);
        window.removeEventListener('ffa:shelf-search-area', this.searchThisArea);
        window.removeEventListener('ffa:shelf-near-me', this.backToNearMe);
        window.removeEventListener('ffa:shelf-search-area', this.searchThisArea);
    }

    // An open popup grew (PinPopup's ResizeObserver), or one just opened and PanToPin's
    // fixed offset (Jelly, desktop) wasn't enough for a tall card: if its top is above the map,
    // pan just enough to bring it back, with a small margin. It grows upwards from the
    // pin, so the bottom (and the phone bar under it) doesn't move.
    keepPopupOnScreen = () => {
        const map = this._leafletMap;
        if (!map) return;
        whenMapStill(map, () => {
            const wrap = openPopupCard(map);
            if (!wrap) return;
            const size = map.getSize();
            const bottomChrome = size.x <= TINY_MAX ? 0 : getBottomChromePx();
            const target = this.state.pinFlyTarget;
            if (bottomChrome > 0 && target) {
                // Standard phones: the whole fit (sideways too), so this never undoes one.
                const box = popupFitBox(map, target, size, bottomChrome);
                if (box && (box.dx || box.dy)) map.panBy([box.dx, box.dy], { animate: true, duration: 0.3 });
                return;
            }
            const r = wrap.getBoundingClientRect();
            const cont = map.getContainer().getBoundingClientRect();
            const over = (cont.top + 12) - r.top;
            if (over > 1) map.panBy([0, -Math.round(over)], { animate: true, duration: 0.3 });
        });
    };

    // ── Add / edit a find ─────────────────────────────────────────────────────

    handlePlaceStart = (e) => {
        const d = (e && e.detail) || {};
        const map = this._leafletMap;
        this.closePopups();
        const placing = {
            origin: d.origin || null,
            limitM: d.origin ? (d.limitM || null) : null,
            family: d.family || 'seed',
            from: d.from || 'you',
            pinId: d.pinId || null,
        };
        this.setState({ placing, newSpot: null }, () => {
            if (!map) return;
            const start = d.start || map.getCenter();
            // Close enough to see the tree, with the whole range in view on a phone
            // (100 m is ~100 px at z17). Pinch in for more.
            const zoom = Math.max(map.getZoom(), map.getSize().x <= MOBILE_MAX ? 17 : 18);
            map.setView([start.lat, start.lng], zoom, { animate: true });
            this.reportPlacement(false);
        });
    };

    // Where the pin is now. On a move's end, a pin outside its range is pulled back in.
    reportPlacement = (final) => {
        const map = this._leafletMap;
        const p = this.state.placing;
        if (!map || !p) return;
        const c = map.getCenter();
        let pt = { lat: c.lat, lng: c.lng };
        let atLimit = false;
        if (p.origin && p.limitM) {
            const d = distanceMeters(p.origin, pt);
            if (d > p.limitM + 0.5) {
                const cl = clampToRange(p.origin, pt, p.limitM);
                pt = { lat: cl.lat, lng: cl.lng };
                atLimit = true;
                if (final) map.panTo([cl.lat, cl.lng], { animate: true, duration: 0.25 });
            } else if (d > p.limitM - 1) {
                atLimit = true;
            }
        }
        const nearby = [];
        for (const pin of this.state.pins) {
            if (!pin.coordinates || pin.pinId === p.pinId) continue;
            const dist = distanceMeters(pt, pin.coordinates);
            if (dist !== null && dist <= PLACE_NEARBY_M) {
                nearby.push({ pinId: pin.pinId, fruitType: pin.fruitType, coordinates: pin.coordinates });
            }
        }
        window.dispatchEvent(new CustomEvent('ffa:place-move', {
            detail: { lat: pt.lat, lng: pt.lng, distanceM: p.origin ? distanceMeters(p.origin, pt) : null, atLimit, nearby },
        }));
    };

    // The spot is chosen: show it, clear of the sheet that now covers the bottom.
    handlePlaceSpot = (e) => {
        const d = (e && e.detail) || {};
        if (!Number.isFinite(d.lat) || !Number.isFinite(d.lng)) return;
        this.closePopups();
        this.setState({ placing: null, newSpot: { lat: d.lat, lng: d.lng, family: d.family || 'seed', pinId: d.pinId || null } });
        const map = this._leafletMap;
        if (!map || d.pan === false) return;
        const size = map.getSize();
        const zoom = Math.max(map.getZoom(), 16);
        const sheet = Math.min(Math.max(d.sheetPx || 0, 0), size.y - 90);
        // Put the pin's tip in the middle of what's left above the sheet (its body is above the tip).
        const tipY = Math.max(70, (size.y - sheet) / 2 + 23);
        const pt = map.project([d.lat, d.lng], zoom);
        map.setView(map.unproject(pt.add([0, size.y / 2 - tipY]), zoom), zoom, { animate: true });
    };

    handlePlaceEnd = () => {
        if (this.state.placing || this.state.newSpot) this.setState({ placing: null, newSpot: null });
    };

    // A find was added or edited: put it on the map (no reload), go there, open it.
    handleFindSaved = (e) => {
        const pin = e && e.detail && e.detail.pin;
        if (!pin || !pin.pinId || !pin.coordinates) return;
        if (this._linkedPin && this._linkedPin.pinId === pin.pinId) this._linkedPin = { ...this._linkedPin, ...pin };
        this.invalidatePinCaches();
        rememberFinds([pin], { userName: signedInName() });
        const exists = this.state.pins.some(p => p.pinId === pin.pinId);
        const nextPins = exists
            ? this.state.pins.map(p => (p.pinId === pin.pinId ? { ...p, ...pin, savedAt: undefined } : p))
            : [...this.state.pins, pin];
        const target = { lat: pin.coordinates.lat, lng: pin.coordinates.lng };
        this.updatePinsState(nextPins, {
            placing: null,
            newSpot: null,
            spotlightPin: target,
            spotlightSeq: this.state.spotlightSeq + 1,
        });
        // After OpenPopupOnPin has registered for the move's end.
        setTimeout(() => {
            const map = this._leafletMap;
            if (map) map.setView([target.lat, target.lng], Math.max(map.getZoom(), 17), { animate: true });
        }, 60);
    };

    // ── Season shelf ──────────────────────────────────────────────────────────

    // Where the person is: a precise location replaces the network guess, never the reverse.
    setPersonAnchor = (anchor) => {
        if (!anchor) return;
        if (anchor.kind !== 'precise' && this._personAnchor && this._personAnchor.kind === 'precise') return;
        this._personAnchor = anchor;
        // An area you chose stays; the one from your last visit gives way to where you really are.
        this.setState(prev => (prev.shelfAnchor && prev.shelfAnchor.kind === 'area'
            && !(prev.shelfAnchor.restored && anchor.kind === 'precise') ? null : { shelfAnchor: anchor }),
            () => this.publishPinSummary(this.state.pins));
    };

    // If the browser already has permission, use the precise location without a prompt.
    locateIfAlreadyAllowed = () => {
        try {
            if (!navigator.permissions || !navigator.geolocation) return;
            navigator.permissions.query({ name: 'geolocation' }).then((status) => {
                if (status.state !== 'granted') return;
                navigator.geolocation.getCurrentPosition((pos) => {
                    const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                    try { sessionStorage.setItem('ffa_last_location', JSON.stringify(loc)); } catch (e) {}
                    this._blockViewportFetchUntil = Date.now() + 4000;
                    this.setState({ userLocation: loc });
                    // A shared link loads around its own find; this would cancel that.
                    if (!this.linkHoldsView()) this.fetchPins(false, this.getLocationBounds(loc.lat, loc.lng));
                    this.setPersonAnchor({ ...loc, kind: 'precise', city: null });
                }, () => {}, LOCATE_OPTIONS);
            }).catch(() => {});
        } catch (e) { /* no permissions API */ }
    };

    searchThisArea = () => {
        const map = this._leafletMap;
        if (!map) return;
        const c = map.getCenter();
        this.setState({ shelfAnchor: { lat: c.lat, lng: c.lng, kind: 'area', city: null }, showSearchArea: false, shelfMark: null },
            () => { this.publishPinSummary(this.state.pins); this.nameSearchedArea(c); });
    };

    // "near echo park" for the searched area. Until it answers (or if it can't), the shelf
    // says how far away the area is.
    nameSearchedArea = async (c) => {
        // Not createRequestController: a slow name mustn't bring up the "finds are slow" note.
        if (this._placeRequest) this._placeRequest.abort();
        const controller = new AbortController();
        this._placeRequest = controller;
        try {
            // 3 decimals (~100 m) is plenty for a neighborhood.
            const params = new URLSearchParams({ lat: c.lat.toFixed(3), lng: c.lng.toFixed(3) });
            const response = await fetchWithRetry(`${API_BASE}/api/place?${params}`, { signal: controller.signal }, { timeoutMs: 5000, retries: 1 });
            if (!response.ok) return;
            const { name } = await response.json();
            const a = this.state.shelfAnchor;
            // Another area may have been searched, or the shelf sent back to the person, meanwhile.
            if (!name || controller.signal.aborted || !a || a.kind !== 'area' || a.lat !== c.lat || a.lng !== c.lng) return;
            this.setState({ shelfAnchor: { ...a, place: name } }, () => this.publishPinSummary(this.state.pins));
        } catch (e) {
            /* the distance stays */
        }
    };

    backToNearMe = () => {
        const a = this._personAnchor;
        if (!a) { // opened offline where you last were: locate-me can still find you
            window.dispatchEvent(new CustomEvent('ffa:locate-me'));
            return;
        }
        this.setState({ shelfAnchor: a, shelfMark: null }, () => this.publishPinSummary(this.state.pins));
        if (this._leafletMap) this._leafletMap.flyTo([a.lat, a.lng], Math.max(this._leafletMap.getZoom(), 14), { duration: 0.8 });
    };

    // A shelf entry was chosen: bring its find into the visible map (above the shelf)
    // and number its pin. No popup: the pin is one tap away.
    handleShelfSelect = (event) => {
        const c = event?.detail;
        if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return;
        this.handleShowSpot(event);
        this.setState({ shelfMark: { lat: c.lat, lng: c.lng } });
    };

    // Brings a spot into the visible map, above the phone's bar or shelf. Also the fruit
    // filter's way to a kind with none in view.
    handleShowSpot = (event) => {
        const c = event?.detail;
        const map = this._leafletMap;
        if (!map || !c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return;
        const zoom = Math.max(map.getZoom(), 15); // clusters break up at 14
        const size = map.getSize();
        const visibleH = Math.max(size.y - getBottomChromePx(), size.y * 0.4);
        const pt = map.project([c.lat, c.lng], zoom);
        // Put the pin in the middle of the strip of map above the shelf.
        const centre = map.unproject(pt.add([0, size.y / 2 - visibleH / 2]), zoom);
        map.setView(centre, zoom, { animate: true, duration: 0.5 });
    };

    publishShelf = (center) => {
        if (typeof window === 'undefined') return;
        const anchor = this.state.shelfAnchor;
        const { pins, fruitFilter } = this.state;
        const month = new Date().getMonth() + 1;
        // With the fruit filter on, the shelf is that kind's nearest finds: the map hides the rest.
        const shelf = fruitFilter === ALL_KINDS
            ? buildShelf(pins, anchor, month)
            : buildKindShelf(pins, anchor, month, fruitFilter);
        // The stamp appears once the map is beyond the shelf's reach from its anchor.
        let showSearchArea = false;
        if (anchor && center && !isAuthenticated()) {
            const reach = shelf.entries.reduce((m, e) => (e.distanceMi < 50 ? Math.max(m, e.distanceMi) : m), 0);
            showSearchArea = distanceMiles(anchor, center) > Math.max(SEARCH_AREA_MI, reach + 0.5);
        }
        if (showSearchArea !== this.state.showSearchArea) this.setState({ showSearchArea });
        window.dispatchEvent(new CustomEvent('ffa:shelf', {
            detail: {
                anchor: anchor ? {
                    kind: anchor.kind,
                    city: anchor.city || null,
                    place: anchor.place || null,
                    fromYou: anchor.kind === 'area' ? areaFromYou(this._personAnchor, anchor) : '',
                } : { kind: 'none', city: null },
                shelf,
                loading: this.state.loading,
                // The lookup is over and nothing says where this person is: the shelf asks them.
                lost: this._ipDone && !anchor,
            },
        }));
    };

    // Bar entries ("in season", "nearest") pan to a find and open its popup.
    handleFlyTo = (event) => {
        const c = event?.detail;
        if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return;
        // Clusters break up at zoom 14; get close enough for the pin's own marker.
        const map = this._leafletMap;
        if (map && map.getZoom() < 15) map.setZoom(15, { animate: false });
        this.setState(prev => ({
            pinFlyTarget: { lat: c.lat, lng: c.lng },
            pinFlySeq: prev.pinFlySeq + 1,
            spotlightPin: { lat: c.lat, lng: c.lng },
            spotlightSeq: prev.spotlightSeq + 1,
        }));
    };

    // Squared approximate distance — good enough for city-scale comparisons
    _dist2 = (a, b) => {
        const dlat = a.lat - b.lat;
        const dlng = (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180);
        return dlat * dlat + dlng * dlng;
    };

    // Returns candidate pins sorted nearest-first from current map center.
    _sortedGoodBets = () => {
        const { pins, userLocation } = this.state;
        const month = new Date().getMonth() + 1;
        const exclude = ['test', 'tests', 'demo', 'testing', 'user'];

        const lc = this._leafletMap ? this._leafletMap.getCenter() : null;
        const ref = lc ? { lat: lc.lat, lng: lc.lng } : userLocation;

        const candidates = pins.filter(pin => {
            if (pin.cluster || !pin.fruitType) return false;
            const lowerType = pin.fruitType.toLowerCase();
            if (exclude.some(w => lowerType.includes(w))) return false;
            // In season where the find is (its saved zone, else estimated from its location).
            return ripenessOf(pin, month) === 'ripe';
        });

        const pool = candidates.length > 0 ? candidates : pins.filter(pin =>
            !pin.cluster && pin.fruitType &&
            !exclude.some(w => pin.fruitType.toLowerCase().includes(w))
        );

        if (pool.length === 0) return [];
        if (!ref) return pool;

        return [...pool].sort((a, b) =>
            this._dist2(ref, a.coordinates) - this._dist2(ref, b.coordinates)
        );
    };

    handleNearestGoodBet = () => {
        const sorted = this._sortedGoodBets();
        if (sorted.length === 0) return;

        // Skip pins already visited in this cycle; when all visited, restart.
        const pinKey = p => `${p.coordinates.lat},${p.coordinates.lng}`;
        let unvisited = sorted.filter(p => !this._betVisited.has(pinKey(p)));
        if (unvisited.length === 0) {
            this._betVisited.clear();
            unvisited = sorted;
        }

        const pin = unvisited[0];
        this._betVisited.add(pinKey(pin));

        this.setState(prev => ({
            pinFlyTarget: pin.coordinates,
            pinFlySeq: prev.pinFlySeq + 1,
            spotlightPin: pin.coordinates,
            spotlightSeq: prev.spotlightSeq + 1,
        }));
    };

    cancelRequest = (requestKey) => {
        const controller = this._requestControllers[requestKey];
        if (controller) {
            controller.abort();
            this._requestControllers[requestKey] = null;
        }
    };

    createRequestController = (requestKey) => {
        this.cancelRequest(requestKey);
        const controller = new AbortController();
        this._requestControllers[requestKey] = controller;
        if (!this._slowTimer) {
            this._slowTimer = setTimeout(() => {
                this.setState({ slow: true });
                this.showSavedFinds();
            }, SLOW_AFTER_MS);
        }
        return controller;
    };

    finishRequest = (requestKey, controller) => {
        if (this._requestControllers[requestKey] === controller) this._requestControllers[requestKey] = null;
        // One load often starts the next (your location, then its finds): only the end of
        // the last one stops the clock.
        setTimeout(() => {
            if (Object.values(this._requestControllers).some(Boolean)) return;
            clearTimeout(this._slowTimer);
            this._slowTimer = null;
            if (this.state.slow) this.setState({ slow: false });
        }, 0);
    };

    // ── Offline, slow, or finds that don't load ───────────────────────────────

    handleOffline = () => {
        this.setState({ online: false });
        this.showSavedFinds();
    };

    // Finds from earlier loads (utils/savedFinds.js), wherever the map has none of its own.
    // They carry `savedAt`; the note and the popup say so, and a load that works replaces them.
    showSavedFinds = () => {
        const saved = loadSavedFinds(signedInName());
        if (!saved.length) return;
        const pins = mergePins(this.state.pins, saved);
        if (pins !== this.state.pins) this.updatePinsState(pins);
        // Nobody has moved the map and nothing said where you are: open where you last were.
        const view = this._savedView;
        if (!view || this._viewRestored || this._viewBounds || this.state.userLocation || this.linkHoldsView()) return;
        this._viewRestored = true;
        this.whenMapReady((map) => {
            if (!this._personAnchor) {
                this.setState({ shelfAnchor: { lat: view.lat, lng: view.lng, kind: 'area', city: null, restored: true } });
            }
            // After MapEvents has registered, so the zoom and what's in view follow.
            setTimeout(() => map.setView([view.lat, view.lng], view.zoom, { animate: false }), 60);
        });
    };

    handleOnline = () => {
        const wasOffline = !this.state.online;
        this.setState({ online: true });
        if (wasOffline) window.dispatchEvent(new CustomEvent('ffa:notice', { detail: { text: 'back online.' } }));
        this.retryLoad();
    };

    // The sidebar must not say "nothing here" when the truth is "couldn't look".
    publishLoadState = () => {
        const { pins, loading, failure, online } = this.state;
        window.dispatchEvent(new CustomEvent('ffa:load-state', {
            detail: { loading, trouble: !!failure || (!online && pins.length === 0) },
        }));
    };

    // A load worked. The finds around you may still be missing from an earlier failure:
    // get them too.
    loadWorked = (what) => {
        if (what === 'area') this._retryArea = false;
        else this._retryView = false;
        this.setState({ failure: null, retrying: false, online: isOnline() }, () => {
            if (what === 'view' && this._retryArea) this.retryLoad();
        });
    };

    loadFailed = (what, error) => {
        console.warn('[PINS] could not load finds:', error);
        if (what === 'area') this._retryArea = true;
        else this._retryView = true;
        // Keep the finds already on the map.
        this.setState(prev => ({
            failure: failureKind(error),
            online: isOnline(),
            retrying: false,
            loading: what === 'area' ? false : prev.loading,
        }), () => {
            this.publishPinSummary(this.state.pins);
            this.showSavedFinds();
        });
    };

    retryLoad = () => {
        // A shared link that couldn't open, if they haven't gone elsewhere since.
        if (this._linkState === 'failed' && pinIdFromPath(window.location.pathname) === this._linkId) {
            this._linkState = 'pending';
            this.openLinkedFind(this._linkId);
        }
        if (this._retryArea) {
            const loc = this.state.userLocation;
            this._retryArea = false;
            if (this.linkHoldsView()) {
                // Around the shared find (one that's still opening loads its own area).
                const t = this._linkTarget;
                if (t) this.fetchPins(true, this.getLocationBounds(t.lat, t.lng));
                else if (!loc) this.requestIpLocation(); // in case the find turns out to be gone
            } else if (loc) this.fetchPins(true, this.getLocationBounds(loc.lat, loc.lng));
            // Showing your last visit's area: load that, don't fly off to a guess.
            else if (this._viewRestored) this.fetchPins(true, this.getFallbackBounds());
            else {
                this.setState({ loading: true });
                this.requestIpLocation(); // then loads the finds around it
            }
        }
        if (this._retryView && this._viewBounds) {
            this._retryView = false;
            this._blockViewportFetchUntil = 0;
            this.handleViewportChange(this._viewBounds, { fresh: true });
        }
    };

    // "try again" always tries something, even when nothing is known to be missing.
    handleRetry = () => {
        if (!this._retryArea && !this._retryView) this._retryView = true;
        this.setState({ retrying: true });
        this.retryLoad();
    };

    // Publishes what is *in the current viewport* (not every pin loaded this session)
    // for the "in this view" ticker and the fruit filter.
    publishPinSummary = (pins) => {
        if (typeof window === 'undefined') return;
        const excludeWords = ['test', 'tests', 'demo', 'testing', 'user'];
        const b = this._viewBounds;
        const real = (pins || []).filter(p => !(p.fruitType && excludeWords.some(w => p.fruitType.toLowerCase().includes(w))));
        const visible = b
            ? real.filter(p => p.coordinates
                && p.coordinates.lat >= b.minLat && p.coordinates.lat <= b.maxLat
                && p.coordinates.lng >= b.minLng && p.coordinates.lng <= b.maxLng)
            : real;
        const lc = this._leafletMap ? this._leafletMap.getCenter() : null;
        const center = lc ? { lat: lc.lat, lng: lc.lng }
            : b ? { lat: (b.minLat + b.maxLat) / 2, lng: (b.minLng + b.maxLng) / 2 } : this.state.userLocation;
        // Count only what the map actually draws: the fruit filter and "my pins" hide
        // markers, so the bar must not offer finds the user can't see.
        const { fruitFilter, showMyPinsOnly } = this.state;
        const me = showMyPinsOnly ? (getUser() || {}).userName : null;
        const month = new Date().getMonth() + 1;
        const isMine = p => !me || p.submittedBy === me;
        const mine = visible.filter(isMine);
        const kinds = kindsAmong(mine, month); // what the fruit filter offers
        const drawn = mine.filter(p => passesFilter(p, fruitFilter));
        const summary = buildViewSummary(drawn, center, month);
        this.publishShelf(center);
        window.dispatchEvent(new CustomEvent('ffa:pins-summary', {
            detail: {
                pinCount: drawn.length,
                kinds,
                kindsFurther: kindsFurther(real.filter(isMine), kinds, center, month),
                authenticated: isAuthenticated(),
                summary,
                // The almanac: near the person (or searched area), whatever the map is showing
                nearby: nearbyFinds(real.filter(isMine), this.state.shelfAnchor || center),
            },
        }));
    };

    updatePinsState = (nextPins, extraState = {}) => {
        const linked = this._linkedPin;
        if (linked && !nextPins.some(p => p.pinId === linked.pinId)) nextPins = [...nextPins, linked];
        this.setState({
            pins: nextPins,
            ...extraState,
        }, () => this.publishPinSummary(nextPins));
    };

    // On startup, get approximate location from the server-side IP lookup (no browser
    // permission prompt). Uses the precise location only when the user explicitly clicks
    // the locate-me button.
    requestIpLocation = async () => {
        const controller = this.createRequestController('ipLocate');
        try {
            const response = await fetchWithRetry(`${API_BASE}/api/locate`, {
                signal: controller.signal,
            }, {
                timeoutMs: 7000,
                retries: 1,
            });
            if (response.ok) {
                const data = await response.json();
                if (data.lat && data.lng) {
                    const userLocation = { lat: data.lat, lng: data.lng };
                    this._blockViewportFetchUntil = Date.now() + 4000;
                    if (this._personAnchor && this._personAnchor.kind === 'precise') {
                        // A precise location arrived first; don't fly back to the guess.
                        // (A shared link loads around its find: this would cancel that.)
                        if (this.linkHoldsView()) return;
                        this.fetchPins(false, this.getLocationBounds(data.lat, data.lng));
                        return;
                    }
                    if (this._viewRestored) {
                        // Too late to move the map: they're looking at their last visit's area.
                        this.setPersonAnchor({ ...userLocation, kind: 'approx', city: data.city || null });
                        this.fetchPins(false, this.getFallbackBounds());
                        return;
                    }
                    this.setState({ userLocation });
                    this.setPersonAnchor({ ...userLocation, kind: 'approx', city: data.city || null });
                    // A shared link: the map stays on its find and loads around it instead.
                    if (this.linkHoldsView()) return;
                    this.fetchPins(false, this.getLocationBounds(data.lat, data.lng));
                    return;
                }
            }
        } catch (e) {
            if (controller.signal.aborted) return;
            /* network error — fall through */
        } finally {
            this._ipDone = true;
            this.finishRequest('ipLocate', controller);
        }
        this.publishPinSummary(this.state.pins); // the shelf stops "looking"
        if (this.linkHoldsView()) return;
        // No IP location: load the area around where the map is (the default centre on
        // first load), not an unbounded list from anywhere in the world.
        this.fetchPins(false, this.getFallbackBounds());
    };

    // ~100 miles around the map's current centre, or the default centre before the
    // map has mounted.
    getFallbackBounds = () => {
        const c = this._leafletMap ? this._leafletMap.getCenter() : null;
        const [lat, lng] = c ? [c.lat, c.lng] : DEFAULT_CENTER;
        return this.getLocationBounds(lat, lng);
    };

    // Returns a bounding box approximately 100 miles around (lat, lng)
    getLocationBounds = (lat, lng) => {
        const latDelta = 1.45; // 1° lat ≈ 69 miles; 1.45° ≈ 100 miles
        const lngDelta = latDelta / Math.cos((lat * Math.PI) / 180);
        return {
            minLat: lat - latDelta,
            maxLat: lat + latDelta,
            minLng: lng - lngDelta,
            maxLng: lng + lngDelta,
        };
    };

    // The finds for an area arrived: they replace what's on the map, except saved finds
    // outside it (still marked as saved).
    areaLoaded = (result, bounds, extraState) => {
        const answer = { bounds, complete: !!bounds && !result.hasMore };
        rememberFinds(result.pins, { userName: signedInName(), ...answer });
        const saved = dropReplaced(this.state.pins.filter(p => p.savedAt), result.pins, answer);
        this.updatePinsState(saved.length ? [...result.pins, ...saved] : result.pins, extraState);
    };

    fetchPins = async (forceRefresh = false, bounds = null) => {
        const controller = this.createRequestController('initialPins');
        const cacheKey = buildPinsCacheKey(bounds);

        // Fetch public pins for unauthenticated visitors (bounds + cursor match authed /api/pins, no usernames)
        if (!isAuthenticated()) {
            this.setState({ loading: true });
            try {
                const params = new URLSearchParams();
                if (bounds) {
                    params.set('minLat', bounds.minLat.toFixed(6));
                    params.set('maxLat', bounds.maxLat.toFixed(6));
                    params.set('minLng', bounds.minLng.toFixed(6));
                    params.set('maxLng', bounds.maxLng.toFixed(6));
                    params.set('limit', '500');
                } else {
                    params.set('limit', '200');
                }
                const response = await fetchWithRetry(`${API_BASE}/api/pins/public?${params.toString()}`, {
                    signal: controller.signal,
                    cache: this.pinsCacheMode(),
                }, {
                    timeoutMs: 9000,
                    retries: 2,
                });
                if (!response.ok) throw new LoadError(response.status);
                const data = await response.json();
                if (!data.success) throw new LoadError(response.status);
                if (bounds) setCache(cacheKey, data.pins);
                this.areaLoaded(data, bounds, { loading: false });
                this.loadWorked('area');
            } catch (err) {
                if (!controller.signal.aborted) this.loadFailed('area', err);
            } finally {
                this.finishRequest('initialPins', controller);
            }
            return;
        }

        this.setState({ loading: true });

        // Check cache first (unless force refresh)
        if (!forceRefresh) {
            const cachedPins = getCache(cacheKey);
            if (cachedPins) {
                this._retryArea = false;
                this.updatePinsState(cachedPins, { loading: false, failure: null, retrying: false });
                return;
            }
        }

        try {
            const headers = {
                ...getAuthHeader(),
            };

            // Add If-None-Match header if we have an ETag
            const etagForKey = this._etagByCacheKey.get(cacheKey);
            if (etagForKey) {
                headers['If-None-Match'] = etagForKey;
            }

            // Build URL with bounds query params if provided
            let url = `${API_BASE}/api/pins`;
            if (bounds) {
                const params = new URLSearchParams({
                    minLat: bounds.minLat.toFixed(6),
                    maxLat: bounds.maxLat.toFixed(6),
                    minLng: bounds.minLng.toFixed(6),
                    maxLng: bounds.maxLng.toFixed(6)
                });
                url += `?${params.toString()}`;
            }

            const response = await fetchWithRetry(url, {
                headers,
                signal: controller.signal,
                cache: this.pinsCacheMode(),
            }, {
                timeoutMs: 12000,
                retries: 2,
            });

            // Handle 304 Not Modified - use cached data
            if (response.status === 304) {
                const cachedPins = getCache(cacheKey);
                if (cachedPins) {
                    this.updatePinsState(cachedPins, { loading: false });
                    this.loadWorked('area');
                    return;
                }
            }

            // Expired or invalid token: sign out (the sidebar reloads public pins)
            if (handleUnauthorized(response)) {
                this.setState({ loading: false });
                return;
            }

            if (!response.ok) throw new LoadError(response.status);

            const result = await response.json();
            if (!result.success) throw new LoadError(response.status);

            // Store ETag from response
            const newEtag = response.headers.get('ETag');
            if (newEtag) this._etagByCacheKey.set(cacheKey, newEtag);
            
            // Cache the pins data with bounds-based key
            setCache(cacheKey, result.pins);
            
            this.areaLoaded(result, bounds, {
                loading: false,
                etag: newEtag || null,
            });
            this.loadWorked('area');
        } catch (error) {
            if (controller.signal.aborted) return;
            this.loadFailed('area', error);
        } finally {
            this.finishRequest('initialPins', controller);
        }
    };

    // Method to refresh pins (called from parent when new pin is submitted)
    // Forget every cached pin list (localStorage, ETags, and the browser HTTP cache
    // for the next few minutes). Call after creating, editing or deleting a pin.
    invalidatePinCaches = () => {
        clearCache('allPins');
        clearCachesByPrefix('pins_');
        this._etagByCacheKey.clear();
        this._skipHttpCacheUntil = Date.now() + 5 * 60 * 1000;
    };

    // fetch() cache mode for pin lists: revalidate with the server while a recent
    // change could still be hidden by a cached response.
    pinsCacheMode = () => (Date.now() < this._skipHttpCacheUntil ? 'no-cache' : 'default');

    refreshPins = () => {
        this.invalidatePinCaches();
        this.cancelRequest('viewportPins');
        this.setState({ loading: true });
        const { userLocation } = this.state;
        if (userLocation) {
            this.fetchPins(true, this.getLocationBounds(userLocation.lat, userLocation.lng));
        } else {
            this.fetchPins(true, this.getFallbackBounds());
        }
    };

    // After sign-out: clear user-specific state and reload public pins (no usernames)
    resetAfterLogout = () => {
        forgetAllFinds();
        // The reload may fail (offline), so the names go now.
        const nameless = ({ submittedBy, ...pin }) => pin;
        if (this._linkedPin) this._linkedPin = nameless(this._linkedPin);
        this.setState(prev => ({ showMyPinsOnly: false, placing: null, newSpot: null, pins: prev.pins.map(nameless) }));
        this.refreshPins();
    };

    // Toggle filtering to show only the current user's pins
    toggleMyPins = () => {
        this.setState(prevState => ({
            showMyPinsOnly: !prevState.showMyPinsOnly
        }));
    };

    // Handle viewport changes with debouncing — merges new pins into existing set
    handleViewportChange = (bounds, { fresh = false } = {}) => {
        this._viewBounds = bounds;
        const map = this._leafletMap;
        if (map) rememberView({ ...map.getCenter(), zoom: map.getZoom() });
        this.publishPinSummary(this.state.pins);
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(async () => {
            if (Date.now() < this._blockViewportFetchUntil) return;

            const cacheKey = buildPinsCacheKey(bounds);
            const cached = fresh ? null : getCache(cacheKey);
            if (cached) {
                this.setState(prev => ({
                    pins: mergePins(dropReplaced(prev.pins, cached), cached)
                }), () => this.publishPinSummary(this.state.pins));
                return;
            }

            const authed = isAuthenticated();
            const controller = this.createRequestController('viewportPins');
            try {
                const params = new URLSearchParams({
                    minLat: bounds.minLat.toFixed(6),
                    maxLat: bounds.maxLat.toFixed(6),
                    minLng: bounds.minLng.toFixed(6),
                    maxLng: bounds.maxLng.toFixed(6),
                    limit: '500'
                });
                const path = authed ? '/api/pins' : '/api/pins/public';
                const response = await fetchWithRetry(`${API_BASE}${path}?${params}`, {
                    ...(authed ? { headers: getAuthHeader() } : {}),
                    signal: controller.signal,
                    cache: this.pinsCacheMode(),
                }, {
                    timeoutMs: 10000,
                    retries: 2,
                });
                if (handleUnauthorized(response)) return;
                if (!response.ok) throw new LoadError(response.status);
                const result = await response.json();
                if (!result.success) throw new LoadError(response.status);
                setCache(cacheKey, result.pins);
                const answer = { bounds, complete: !result.hasMore };
                rememberFinds(result.pins, { userName: signedInName(), ...answer });
                this.setState(prev => ({ pins: mergePins(dropReplaced(prev.pins, result.pins, answer), result.pins) }), () => this.publishPinSummary(this.state.pins));
                this.loadWorked('view');
            } catch (e) {
                if (!controller.signal.aborted) this.loadFailed('view', e);
            } finally {
                this.finishRequest('viewportPins', controller);
            }
        }, 600);
    };

    // Handle zoom changes
    handleZoomChange = (zoom) => {
        this.setState({ zoom });
    };

    // Delete a find (the popup asks first and shows any error). Resolves { ok, message }.
    deletePin = async (pinId) => {
        try {
            const response = await fetch(`${API_BASE}/api/pins/${encodeURIComponent(pinId)}`, {
                method: 'DELETE',
                headers: getAuthHeader()
            });
            if (handleUnauthorized(response)) return { ok: false, message: 'your session expired. sign in again.' };
            const result = await response.json().catch(() => ({}));
            if (response.ok && result.success) {
                if (this._linkedPin && this._linkedPin.pinId === pinId) this._linkedPin = null;
                forgetFind(pinId, signedInName());
                const updatedPins = this.state.pins.filter(pin => pin.pinId !== pinId);
                this.invalidatePinCaches();
                this.updatePinsState(updatedPins);
                window.dispatchEvent(new CustomEvent('ffa:notice', { detail: { text: 'deleted.' } }));
                return { ok: true };
            }
            if (response.status === 403) return { ok: false, message: 'only the person who added this find can delete it.' };
            if (response.status === 404) {
                forgetFind(pinId, signedInName());
                return { ok: false, message: 'this find was already deleted.' };
            }
            return { ok: false, message: 'couldn’t delete it. try again in a moment.' };
        } catch (error) {
            console.error('Error deleting pin:', error);
            return { ok: false, message: 'couldn’t reach fruit for all. check your connection and try again.' };
        }
    };

    // "edit" in a popup: AddFind (in the sidebar) takes over.
    editPin = (pin) => {
        this.closePopups();
        window.dispatchEvent(new CustomEvent('ffa:edit-find', { detail: { pin } }));
    };

    render() {
        const { pins, loading, failure, online, slow, retrying, showMyPinsOnly, zoom, fruitFilter, placing, newSpot } = this.state;
        const adding = !!(placing || newSpot);
        // While a find is being edited, its old marker steps aside for the new spot.
        const hiddenPinId = (placing && placing.pinId) || (newSpot && newSpot.pinId) || null;
        const currentUser = getUser();
        const currentUsername = currentUser ? currentUser.userName : null;
        
        // Filter out test/demo pins from display
        const excludeWords = ['test', 'tests', 'demo', 'testing', 'user'];
        let filteredPins = pins.filter(pin => {
            if (!pin.fruitType) return false;
            const lowerType = pin.fruitType.toLowerCase();
            return !excludeWords.some(word => lowerType.includes(word));
        });
        
        // Filter by selected fruit type if filter is active
        filteredPins = filteredPins.filter(pin => passesFilter(pin, fruitFilter));
        
        // Filter to only current user's pins if active
        if (showMyPinsOnly && currentUsername) {
            filteredPins = filteredPins.filter(pin => pin.submittedBy === currentUsername);
        }
        if (hiddenPinId) filteredPins = filteredPins.filter(pin => pin.pinId !== hiddenPinId);
        
        // Apply clustering based on zoom level
        const bounds = { minLat: -90, maxLat: 90, minLng: -180, maxLng: 180 };
        const displayPins = clusterPins(filteredPins, bounds, zoom);
        const month = new Date().getMonth() + 1;
        const vb = this._viewBounds;
        const inView = vb ? filteredPins.filter(p => p.coordinates
            && p.coordinates.lat >= vb.minLat && p.coordinates.lat <= vb.maxLat
            && p.coordinates.lng >= vb.minLng && p.coordinates.lng <= vb.maxLng) : filteredPins;
        const inViewCount = inView.length;
        // The shelf only exists on phones and the Jelly; desktop keeps its empty-area card.
        const shelfMode = !currentUsername
            && (typeof window === 'undefined' || window.innerWidth <= MOBILE_MAX);
        // Only while something is being loaded for the map (not a slow location guess behind it).
        const note = connectionNote({
            online, failure, savedAgo: timeAgo(savedSince(inView)), hasFinds: filteredPins.length > 0 || (fruitFilter !== ALL_KINDS && pins.length > 0),
            slow: slow && (loading || !!this._requestControllers.viewportPins),
        });
        const showEmpty = !adding && !shelfMode && !loading && !note && !showMyPinsOnly && vb && inViewCount === 0 && fruitFilter === ALL_KINDS;
        let emptyHints = [];
        if (showEmpty) {
            const c = this._leafletMap ? this._leafletMap.getCenter() : null;
            if (c) emptyHints = lookForHints(detectZoneFallback(c.lat, c.lng), month);
        }

        return (
            <div className={`map-area${adding ? ' is-adding' : ''}${placing ? ' is-placing' : ''}`}>
                    <MapContainer center={DEFAULT_CENTER} zoom={13} scrollWheelZoom={true} zoomControl={false}>
                        <ZoomControl position="topright" />
                        <MapRefCapture onMap={(map) => {
                            this._leafletMap = map;
                            if (this._onMapReady) { const fn = this._onMapReady; this._onMapReady = null; fn(map); }
                        }} />
                        <MapFlyTo target={this.state.userLocation} hold={this.linkHoldsView()} />
                        <PanToPin target={this.state.pinFlyTarget} seq={this.state.pinFlySeq} />
                        <OpenPopupOnPin target={this.state.spotlightPin} seq={this.state.spotlightSeq} />
                        <ClosePopupsOnCommand signal={this.state.closePopupsSignal} />
                        <LocateMeButton
                            onLocate={() => {
                                this._blockViewportFetchUntil = Date.now() + 4000;
                                // You asked to go to where you are: a shared link stops holding the view.
                                if (this.linkHoldsView()) this._linkState = 'released';
                            }}
                            onPreciseLocation={(loc, precise) => {
                                this.setState({ userLocation: loc });
                                if (precise) this.setPersonAnchor({ ...loc, kind: 'precise', city: null });
                            }}
                            fallbackLocation={this.state.userLocation}
                        />
                        <MapEvents 
                            onViewportChange={this.handleViewportChange} 
                            onZoomChange={this.handleZoomChange}
                        />
                        {placing && <PlacementEvents onMove={this.reportPlacement} />}
                        {placing && placing.origin && placing.limitM && (
                            <Circle center={[placing.origin.lat, placing.origin.lng]} radius={placing.limitM}
                                interactive={false} className="place-range" />
                        )}
                        {placing && placing.origin && (
                            <Marker position={[placing.origin.lat, placing.origin.lng]}
                                icon={placing.from === 'pin' ? PLACE_WAS_ICON : PLACE_YOU_ICON}
                                interactive={false} keyboard={false} />
                        )}
                        {newSpot && (
                            <Marker position={[newSpot.lat, newSpot.lng]} icon={newFindIcon(newSpot.family)}
                                interactive={false} keyboard={false} zIndexOffset={2000} />
                        )}
                        <TileLayer
                            attribution='&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://stamen.com">Stamen Design</a> &copy; <a href="https://openstreetmap.org">OpenStreetMap</a> contributors'
                            url='https://tiles.stadiamaps.com/tiles/stamen_terrain/{z}/{x}/{y}.png'
                            detectRetina={false}
                        />
                        {!adding && (loading || filteredPins.length > 0 || fruitFilter !== ALL_KINDS) && (
                            <div className={`pin-count-badge${loading ? ' pin-count-badge--loading' : ''}`}>
                                {loading ? 'loading…' : `${fruitFilter === ALL_KINDS ? '' : `only ${fruitFilter} · `}${filteredPins.length} pin${filteredPins.length !== 1 ? 's' : ''}`}
                            </div>
                        )}
                        {showEmpty && (
                            <div className="map-empty-card" role="status">
                                {/* seed mark */}
                                <span className="map-empty-card__mark" aria-hidden="true"
                                    dangerouslySetInnerHTML={{ __html: markSvg('seed', { size: 28, color: 'var(--red)', strokeWidth: 1.5, block: true }) }} />
                                <p className="map-empty-card__title">nothing logged here yet.</p>
                                {emptyHints.length > 0 && (
                                    <p className="map-empty-card__hint">
                                        in {MONTH_NAMES[month - 1]}, look up at parkway trees and alley fences: {emptyHints.join(' and ')} {emptyHints.length > 1 ? 'are' : 'is'} in season around here.
                                    </p>
                                )}
                                <button type="button" className="btn map-empty-card__primary"
                                    onClick={() => window.dispatchEvent(new CustomEvent('ffa:add-find'))}>
                                    add the first find
                                </button>
                                <button type="button" className="map-empty-card__link"
                                    onClick={() => this._leafletMap && this._leafletMap.zoomOut(2)}>
                                    zoom out to look nearby →
                                </button>
                            </div>
                        )}
                        {!adding && shelfMode && this.state.showSearchArea && (
                            <SearchAreaStamp onClick={this.searchThisArea} />
                        )}
                        {!adding && shelfMode && this.state.shelfMark && (
                            <Marker
                                position={[this.state.shelfMark.lat, this.state.shelfMark.lng]}
                                icon={SHELF_MARK_ICON}
                                interactive={false}
                                keyboard={false}
                                zIndexOffset={1000}
                            />
                        )}
                        {!adding && showMyPinsOnly && !loading && !note && filteredPins.length === 0 && (
                            <div className="my-pins-empty">
                                <strong>no pins yet</strong>
                                add your first fruit pin using the menu
                            </div>
                        )}
                        {
                            displayPins.map((pin) => {
                                // Handle cluster markers
                                if (pin.cluster) {
                                    return (
                                        <Marker
                                            position={[pin.coordinates.lat, pin.coordinates.lng]}
                                            key={pin.pinId}
                                            icon={clusterIcon(pin.count)}
                                            title={`${pin.count} finds here: tap to zoom in`}
                                            keyboard={true}
                                            eventHandlers={{ click: () => this.zoomToCluster(pin) }}
                                        />
                                    );
                                }
                                
                                // Regular pin markers
                                const isMyPin = currentUsername && pin.submittedBy === currentUsername;
                                // Stale = no sign of life in 6 months (created or last "still good").
                                const lastSeen = (pin.confirmations || []).reduce(
                                    (t, c) => (c.timestamp && c.timestamp > t ? c.timestamp : t), pin.createdAt || '');
                                const isStale = isOlderThanMonths(lastSeen, 6);
                                const ripeness = ripenessOf(pin, month);
                                const state = isMyPin ? 'mine' : (ripeness === 'ripe' ? 'ripe' : 'quiet'); // no known season = quiet
                                const markerIcon = pinIcon(familyOf(pin.fruitType), state, isStale);
                                return (
                                    <Marker 
                                        position={[pin.coordinates.lat, pin.coordinates.lng]} 
                                        key={pin.pinId}
                                        icon={markerIcon}
                                    >
                                        <Popup autoPan={false} eventHandlers={{ remove: () => this.handlePopupClosed(pin), add: () => { this.syncFindUrl(pin); this.setState(prev => ({ pinFlyTarget: { lat: pin.coordinates.lat, lng: pin.coordinates.lng }, pinFlySeq: prev.pinFlySeq + 1 })); this.props.onPinOpen && this.props.onPinOpen(); clearTimeout(this._popupFitTimer); this._popupFitTimer = setTimeout(this.keepPopupOnScreen, 700); } }}>
                                            <PinPopup
                                                pin={pin}
                                                isMyPin={isMyPin}
                                                isAdmin={isAdmin()}
                                                onEdit={this.editPin}
                                                deletePin={this.deletePin}
                                            />
                                        </Popup>
                                    </Marker>
                                );
                            })
                        }
                    </MapContainer>
                    {!adding && <ConnectionNote note={note} busy={loading || retrying}
                        onRetry={this.handleRetry} />}
                    {placing && (
                        <div className="place-crosshair" aria-hidden="true"
                            dangerouslySetInnerHTML={{ __html: newFindPinHtml(placing.family) }} />
                    )}
            </div>
        );
    }

}

export default Map;
