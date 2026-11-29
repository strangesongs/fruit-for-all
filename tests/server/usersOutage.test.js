import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import {
  getUser,
  getUserByEmail,
  saveUser,
  verifyUser,
  createUser,
  requestPasswordReset,
} from '../../server/schemas/pg/users.js';
import { UserError, UsersQueryError, publicMessage } from '../../server/schemas/errors.js';
import { installFakePool, removeFakePool, outage } from './fakePool.js';

// A stand-in pool: `db.answer(text)` returns rows or throws. Nothing leaves the process.
const realError = console.error;
let db;
beforeEach(() => {
  db = installFakePool();
  db.answer = outage;
  console.error = () => {}; // the schema layer logs each failure; expected here
});
afterEach(() => {
  removeFakePool();
  console.error = realError;
});

describe('users table outage', () => {
  test('getUser, getUserByEmail and saveUser throw UsersQueryError', async () => {
    await assert.rejects(getUser('someone'), UsersQueryError);
    await assert.rejects(getUserByEmail('a@example.com'), UsersQueryError);
    await assert.rejects(saveUser({ userName: 'someone' }), UsersQueryError);
  });

  test('a missing user is still null, not an error', async () => {
    db.answer = () => ({ rows: [] });
    assert.equal(await getUser('nobody'), null);
    assert.equal(await getUserByEmail('nobody@example.com'), null);
  });

  test('login during an outage is not reported as a wrong password', async () => {
    const err = await verifyUser('someone', 'Longenough1!').catch((e) => e);
    assert.ok(err instanceof UsersQueryError);
    assert.ok(!(err instanceof UserError));
    assert.equal(publicMessage(err, 'Could not sign you in.'), 'Could not sign you in.');
  });

  test('login still succeeds when only the last-login save fails', async () => {
    const passwordHash = await bcrypt.hash('Longenough1!', 4);
    db.answer = (text) =>
      text.startsWith('select') ? { rows: [{ user_name: 'someone', password_hash: passwordHash }] } : outage();
    const user = await verifyUser('someone', 'Longenough1!');
    assert.equal(user.userName, 'someone');
    assert.equal(user.passwordHash, undefined);
  });

  test('registration during an outage is an error, not an account', async () => {
    await assert.rejects(
      createUser({ userName: 'newperson', email: 'new@example.com', password: 'Longenough1!' }),
      UsersQueryError,
    );
  });

  test('a reset token that cannot be saved is an error, not a sent link', async () => {
    db.answer = (text) =>
      text.startsWith('select') ? { rows: [{ user_name: 'someone', email: 'a@example.com' }] } : outage();
    await assert.rejects(requestPasswordReset('a@example.com'), UsersQueryError);
  });
});
