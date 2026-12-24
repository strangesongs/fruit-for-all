// What's wrong with an account-settings form before it's sent, in the page's words
// ('' when it's fine). The rules are the server's own.
import { validateEmail, validatePassword } from '../../server/schemas/validation.js';

export function accountFormError(view, { current = '', next = '', again = '', email = '' }) {
    if (view === 'email') {
        const check = validateEmail(email.trim());
        if (!check.valid) return check.message.toLowerCase();
    }
    if (!current) return view === 'password' ? 'please enter your current password' : 'please enter your password';
    if (view === 'password') {
        const check = validatePassword(next);
        if (!check.valid) return `new ${check.message.toLowerCase()}`;
        if (next !== again) return "the new passwords don't match";
    }
    return '';
}
