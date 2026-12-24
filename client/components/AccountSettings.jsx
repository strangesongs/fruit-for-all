import React from 'react';
import { clearAuth, getAuthHeader, getToken, getUser, handleUnauthorized, isAdmin, saveAuth } from '../utils/auth.js';
import { API_BASE } from '../utils/config.js';
import { fetchWithRetry } from '../utils/network.js';
import { accountFormError } from '../utils/accountForm.js';

import '../stylesheets/addFind.css'; // the printed card, its head and buttons
import '../stylesheets/account.css';

// Account settings: change password, change email, delete the account. One card for
// every layout (Sidebar.renderAddFruitPopup), printed like add-a-find; while it's open
// the layout's own chrome steps aside (body.ffa-adding).
//
//   onClose(notice)    close, with a short line to show ("password changed")
//   onDeleted()        the account is gone and this browser is signed out
//
// Every change asks for the current password. The server answers 400 for a wrong one;
// a 401 means the session itself is over (handleUnauthorized signs out and says so).

const TITLES = {
    menu: 'your account',
    password: 'change password',
    email: 'change email',
    delete: 'delete your account',
};

const EMPTY = { current: '', next: '', again: '', email: '', error: '' };

export default class AccountSettings extends React.Component {
    constructor(props) {
        super(props);
        const user = getUser() || {};
        this.state = { view: 'menu', saving: false, myEmail: user.email || '', ...EMPTY };
        this.userName = user.userName || '';
        this.headRef = React.createRef();
        this._controllers = new Set();
    }

    componentDidMount() {
        document.body.classList.add('ffa-adding');
        document.addEventListener('keydown', this.handleKeyDown);
        if (this.headRef.current) this.headRef.current.focus({ preventScroll: true });
        this.loadEmail();
    }

    componentWillUnmount() {
        document.body.classList.remove('ffa-adding');
        document.removeEventListener('keydown', this.handleKeyDown);
        this._controllers.forEach((c) => c.abort());
    }

    componentDidUpdate(prevProps, prevState) {
        if (this.state.view !== prevState.view && this.headRef.current) {
            this.headRef.current.focus({ preventScroll: true });
        }
    }

    // The email saved at sign-in can be old (changed on another device): ask.
    loadEmail = async () => {
        const controller = new AbortController();
        this._controllers.add(controller);
        try {
            const res = await fetchWithRetry(`${API_BASE}/api/auth/me`, {
                headers: getAuthHeader(), cache: 'no-store', signal: controller.signal,
            });
            if (handleUnauthorized(res) || !res.ok) return;
            const result = await res.json();
            if (result.success && result.user.email) this.setState({ myEmail: result.user.email });
        } catch {
            // offline or closed: the one from sign-in will do
        } finally {
            this._controllers.delete(controller);
        }
    };

    handleKeyDown = (e) => {
        if (e.key !== 'Escape' || this.state.saving) return;
        e.preventDefault();
        if (this.state.view === 'menu') this.props.onClose();
        else this.show('menu');
    };

    show = (view) => this.setState({ view, ...EMPTY });

    submit = async (e) => {
        e.preventDefault();
        const { view, saving, current, next, email } = this.state;
        if (saving) return;
        const error = accountFormError(view, this.state);
        if (error) {
            this.setState({ error });
            return;
        }
        const [path, body] = {
            password: ['change-password', { currentPassword: current, newPassword: next }],
            email: ['change-email', { password: current, email: email.trim() }],
            delete: ['delete-account', { password: current }],
        }[view];
        this.setState({ saving: true, error: '' });
        const controller = new AbortController();
        this._controllers.add(controller);
        try {
            const res = await fetchWithRetry(`${API_BASE}/api/auth/${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
                signal: controller.signal,
                body: JSON.stringify(body),
            }, { timeoutMs: 12000, retries: 0 }); // never auto-retry a POST
            if (handleUnauthorized(res)) return;
            const result = await res.json();
            if (!result.success) {
                this.setState({ saving: false, error: String(result.message || 'that did not work. please try again.').toLowerCase() });
                return;
            }
            if (view === 'delete') {
                clearAuth();
                this.props.onDeleted();
                return;
            }
            if (view === 'email') saveAuth(result.token || getToken(), { ...getUser(), ...result.user });
            this.props.onClose(view === 'email' ? 'email changed' : 'password changed');
        } catch {
            if (controller.signal.aborted) return;
            this.setState({ saving: false, error: 'connection error. please try again.' });
        } finally {
            this._controllers.delete(controller);
        }
    };

    // ── render ─────────────────────────────────────────────────────────────

    renderField(field, label, type, autoComplete, hint) {
        const id = `account-${field}`;
        return (
            <div className="add-find-field">
                <label className="add-find-label" htmlFor={id}>{label}</label>
                <input
                    id={id}
                    className="account-input"
                    type={type}
                    value={this.state[field]}
                    onChange={(e) => this.setState({ [field]: e.target.value })}
                    autoComplete={autoComplete}
                    disabled={this.state.saving}
                />
                {hint && <p className="account-hint">{hint}</p>}
            </div>
        );
    }

    renderMenu() {
        const { myEmail } = this.state;
        return (
            <>
                <div className="add-find-body">
                    <p className="account-who">{this.userName}</p>
                    {myEmail && <p className="account-email">{myEmail}</p>}
                    <ul className="account-list">
                        {['password', 'email', ...(isAdmin() ? [] : ['delete'])].map((view) => (
                            <li key={view}>
                                <button type="button" className="account-row" onClick={() => this.show(view)}>
                                    <span>{TITLES[view]}</span>
                                    <span className="account-row__chev" aria-hidden="true">›</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="add-find-actions">
                    <button type="button" className="add-find-outline" onClick={() => this.props.onClose()}>close</button>
                </div>
            </>
        );
    }

    renderForm() {
        const { view, saving, error, myEmail } = this.state;
        return (
            <form className="account-form" onSubmit={this.submit} noValidate>
                <div className="add-find-body">
                    {/* So a password manager knows whose password this is. */}
                    <input type="text" name="username" autoComplete="username" value={this.userName} readOnly hidden />
                    {view === 'password' && (
                        <>
                            {this.renderField('current', 'current password', 'password', 'current-password')}
                            {this.renderField('next', 'new password', 'password', 'new-password', 'min 10 chars, 1 number, 1 symbol')}
                            {this.renderField('again', 'new password again', 'password', 'new-password')}
                        </>
                    )}
                    {view === 'email' && (
                        <>
                            {myEmail && <p className="account-email">now {myEmail}</p>}
                            {this.renderField('email', 'new email', 'email', 'email', 'password resets go here, so check the spelling')}
                            {this.renderField('current', 'your password', 'password', 'current-password')}
                        </>
                    )}
                    {view === 'delete' && (
                        <>
                            <p className="add-find-aside">
                                this can't be undone. finds you added stay on the map, without your name.
                                to take one down, delete it first (find it with “my pins”).
                            </p>
                            {this.renderField('current', 'your password', 'password', 'current-password')}
                        </>
                    )}
                </div>
                {/* Outside the scrolling part, so it's never below the fold on a small screen. */}
                {error && <p className="add-find-error" role="alert">{error}</p>}
                <div className="add-find-actions add-find-actions--sheet">
                    <button type="button" className="add-find-outline" disabled={saving} onClick={() => this.show('menu')}>
                        {view === 'delete' ? 'keep it' : 'back'}
                    </button>
                    <button type="submit" disabled={saving}
                        className={view === 'delete' ? 'add-find-outline account-delete' : 'btn add-find-primary'}>
                        {saving ? 'please wait…' : (view === 'delete' ? 'delete my account' : 'save')}
                    </button>
                </div>
            </form>
        );
    }

    render() {
        const { view } = this.state;
        return (
            <div className="add-find">
                <div className="add-find-card add-find-card--sheet account-card" role="dialog" aria-modal="false" aria-label={TITLES[view]}>
                    <div className="add-find-head">
                        <h2 className="add-find-title" tabIndex={-1} ref={this.headRef}>{TITLES[view]}</h2>
                        <div className="add-find-rules" aria-hidden="true"><span /><span /></div>
                    </div>
                    {view === 'menu' ? this.renderMenu() : this.renderForm()}
                </div>
            </div>
        );
    }
}
