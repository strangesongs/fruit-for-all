import React from 'react';
import '../stylesheets/installHint.css';
import { MOBILE_QUERY } from '../utils/breakpoints.js';
import { isAuthenticated } from '../utils/auth.js';
import { QUIET_MS, installWay, isHintDone, isRunningAsApp, markHintDone, mayShowAgain, noteShown, noteVisit } from '../utils/installHint.js';

// The share button as iPhones draw it: a box with an arrow out of the top.
const ShareIcon = () => (
    <svg className="install-hint__icon" viewBox="0 0 24 24" width="20" height="20" role="img" aria-label="(a box with an arrow pointing up)"
        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8.5 9.5H6v11h12v-11h-2.5M12 14.5V3M8.5 6.2 12 2.8l3.5 3.4" />
    </svg>
);

// For people coming back, on phones and the Jelly: fruit for all can go on the home screen.
// The rules (who sees it, and how each browser does it) are in utils/installHint.js.
export default class InstallHint extends React.Component {
    constructor(props) {
        super(props);
        // Read here, before Sidebar mounts and marks this browser as seen (ffa_guest_bar_seen).
        let seenBefore = false;
        try { seenBefore = !!localStorage.getItem('ffa_guest_bar_seen'); } catch (e) { /* private mode */ }
        const storage = this.storage();
        const asApp = isRunningAsApp(window);
        if (asApp) markHintDone(storage);
        const back = noteVisit(storage, new Date(), seenBefore);
        this.state = {
            wanted: back && !asApp && !isHintDone(storage) && mayShowAgain(storage),
            quiet: false,   // nobody has touched the screen for a moment
            hasPrompt: false,
            showSteps: false,
        };
        this.promptEvent = null;
        this.noted = false;
        this.stepsRef = React.createRef();
    }

    // Reading window.localStorage can itself throw; null then reads as "forgets everything".
    storage() {
        try { return window.localStorage; } catch (e) { return null; }
    }

    componentDidMount() {
        window.addEventListener('beforeinstallprompt', this.handleCanInstall);
        window.addEventListener('appinstalled', this.finish);
        if (this.state.wanted) {
            window.addEventListener('pointerdown', this.handleTouch, true);
            this.waitForQuiet();
        }
    }

    componentDidUpdate(prevProps, prevState) {
        // "show me how" is gone once tapped: move focus to what replaced it.
        if (this.state.showSteps && !prevState.showSteps && this.stepsRef.current) this.stepsRef.current.focus();
        if (!this.noted && this.isOnScreen()) {
            this.noted = true;
            noteShown(this.storage());
        }
    }

    componentWillUnmount() {
        window.removeEventListener('beforeinstallprompt', this.handleCanInstall);
        window.removeEventListener('appinstalled', this.finish);
        window.removeEventListener('pointerdown', this.handleTouch, true);
        clearTimeout(this.quietTimer);
    }

    // False while it waits, and while installHint.css hides it for something more urgent.
    isOnScreen() {
        const el = this.stepsRef.current;
        return !!el && el.getClientRects().length > 0;
    }

    waitForQuiet() {
        clearTimeout(this.quietTimer);
        this.quietTimer = setTimeout(() => this.setState({ quiet: true }), QUIET_MS);
    }

    // Before it shows: they're busy, wait again. Once it's up, touching the map means
    // "not now": it leaves until another day (but not while they're following the steps).
    handleTouch = (event) => {
        if (!this.state.quiet) { this.waitForQuiet(); return; }
        if (this.state.showSteps || !this.isOnScreen()) return;
        if (event.target.closest && event.target.closest('.leaflet-container')) this.setState({ wanted: false });
    };

    handleCanInstall = (event) => {
        // Desktop has no hint, so the browser keeps its own offer there.
        if (!window.matchMedia(MOBILE_QUERY).matches) return;
        event.preventDefault();
        this.promptEvent = event;
        this.setState({ hasPrompt: true });
    };

    finish = () => {
        markHintDone(this.storage());
        this.setState({ wanted: false });
    };

    // The browser's own "add to home screen" question. Whatever they answer, don't ask again.
    install = () => {
        const event = this.promptEvent;
        this.finish();
        if (event) Promise.resolve(event.prompt()).catch(() => { /* the browser changed its mind */ });
    };

    renderSteps(way) {
        return (
            <>
                <p className="install-hint__title">add to home screen</p>
                <ol className="install-hint__steps">
                    {way === 'iphone' ? (
                        <>
                            <li>tap share <ShareIcon /> (it may be under •••).</li>
                            <li>scroll down to “add to home screen”.</li>
                            <li>tap “add”.</li>
                        </>
                    ) : (
                        <>
                            <li>open the browser’s menu (⋮).</li>
                            <li>tap “add to home screen” or “install”.</li>
                        </>
                    )}
                </ol>
                {way === 'iphone' && isAuthenticated() && (
                    <p className="install-hint__body">you’ll sign in once more the first time you open it.</p>
                )}
                <button type="button" className="install-hint__link" onClick={this.finish}>got it</button>
            </>
        );
    }

    render() {
        const { wanted, quiet, hasPrompt, showSteps } = this.state;
        if (!wanted || !quiet) return null;
        const way = installWay({
            userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, hasPrompt,
        });
        if (!way) return null;
        return (
            <aside className={`install-hint${showSteps ? ' install-hint--steps' : ''}`} aria-label="add to your home screen"
                ref={this.stepsRef} tabIndex={-1}>
                {showSteps && way !== 'prompt' ? this.renderSteps(way) : (
                    <>
                        <p className="install-hint__ask">keep this on your home screen?</p>
                        <div className="install-hint__actions">
                            {way === 'prompt'
                                ? <button type="button" className="install-hint__link" onClick={this.install}>add it</button>
                                : <button type="button" className="install-hint__link" onClick={() => this.setState({ showSteps: true })}>show me how</button>}
                            <button type="button" className="install-hint__link install-hint__link--quiet" onClick={this.finish}>no thanks</button>
                        </div>
                    </>
                )}
            </aside>
        );
    }
}
