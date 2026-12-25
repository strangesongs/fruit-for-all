import React from 'react';
import '../stylesheets/installLink.css';
import { isAuthenticated } from '../utils/auth.js';
import { hasInstallOffer, installWay, isRunningAsApp, onInstallOffer, takeInstallOffer } from '../utils/install.js';

// The share button as iPhones draw it: a box with an arrow out of the top.
const ShareIcon = () => (
    <svg className="install-steps__icon" viewBox="0 0 24 24" width="20" height="20" role="img" aria-label="(a box with an arrow pointing up)"
        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8.5 9.5H6v11h12v-11h-2.5M12 14.5V3M8.5 6.2 12 2.8l3.5 3.4" />
    </svg>
);

// "add to your home screen": a plain link in the phone and Jelly menus, never on the map.
// It opens the browser's own question where there is one; elsewhere the steps unfold below
// it. Nothing shows where it can't be done, or when this is already the installed app.
export default class InstallLink extends React.Component {
    constructor(props) {
        super(props);
        this.state = { open: false };
        this.stepsRef = React.createRef();
    }

    componentDidMount() {
        this.stopListening = onInstallOffer(() => this.forceUpdate());
    }

    componentDidUpdate(prevProps, prevState) {
        // The menus scroll: bring the whole list into view.
        if (this.state.open && !prevState.open && this.stepsRef.current) {
            this.stepsRef.current.scrollIntoView({ block: 'nearest' });
        }
    }

    componentWillUnmount() {
        this.stopListening();
    }

    render() {
        if (isRunningAsApp(window)) return null;
        const { open } = this.state;
        const way = installWay({
            userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, hasPrompt: hasInstallOffer(),
        });
        if (!way) return null;
        if (way === 'prompt') {
            return (
                <div className="install">
                    <button type="button" className="install-link" onClick={takeInstallOffer}>add to your home screen</button>
                </div>
            );
        }
        return (
            <div className="install">
                <button type="button" className="install-link" aria-expanded={open}
                    onClick={() => this.setState({ open: !open })}>add to your home screen</button>
                {open && (
                    <div className="install-steps" ref={this.stepsRef}>
                        <ol>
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
                            <p>you’ll sign in once more the first time you open it.</p>
                        )}
                    </div>
                )}
            </div>
        );
    }
}
