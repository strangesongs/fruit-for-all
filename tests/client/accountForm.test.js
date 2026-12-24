import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { accountFormError } from '../../client/utils/accountForm.js';

const NEW = 'Newpassword1!';

describe('account settings forms', () => {
  test('password: the current one, the rules, and both new ones the same', () => {
    assert.match(accountFormError('password', { next: NEW, again: NEW }), /current password/);
    assert.match(accountFormError('password', { current: 'x', next: 'short', again: 'short' }), /^new password must be at least 10/);
    assert.match(accountFormError('password', { current: 'x', next: NEW, again: `${NEW}2` }), /don't match/);
    assert.equal(accountFormError('password', { current: 'x', next: NEW, again: NEW }), '');
  });

  test('email: a real address and the password', () => {
    assert.match(accountFormError('email', { current: 'x', email: 'nope' }), /valid email/);
    assert.match(accountFormError('email', { email: 'a@example.com' }), /your password/);
    assert.equal(accountFormError('email', { current: 'x', email: ' a@example.com ' }), '');
  });

  test('delete: the password', () => {
    assert.match(accountFormError('delete', {}), /your password/);
    assert.equal(accountFormError('delete', { current: 'x' }), '');
  });
});
