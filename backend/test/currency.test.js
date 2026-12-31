import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, resetDb, buildTestApp, pool, signupAndLogin, call } from './helpers.js';

let app;
before(async () => {
  await migrate();
  app = await buildTestApp();
});
after(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetDb);

const register = (extra = {}) =>
  app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email: 'cur@example.com', password: 'correct-horse-1', name: 'Cur', householdName: 'Cur House', ...extra },
  });

test('a household defaults to USD and can be created in another listed currency', async () => {
  const res = await register();
  assert.equal(res.statusCode, 201);
  assert.equal(res.json().household.currency, 'USD');

  await resetDb();
  const usd = await register({ currency: 'NGN' });
  assert.equal(usd.statusCode, 201);
  assert.equal(usd.json().household.currency, 'NGN');

  await pool.query('update public.users set email_verified_at = now()');
  const list = await app.inject({
    method: 'GET',
    url: '/households',
    headers: { cookie: usd.headers['set-cookie'].split(';')[0] },
  });
  assert.equal(list.json().households[0].currency, 'NGN');
});

test('a currency outside the short list is refused', async () => {
  assert.equal((await register({ currency: 'JPY' })).statusCode, 400);
  assert.equal((await register({ currency: 'usd' })).statusCode, 400);
});

test('a user can start a second household in another currency and is its admin', async () => {
  const user = await signupAndLogin(app, 'Two');
  const api = call(app, user.cookie);
  const res = await api('POST', '/households', { name: 'Personal', currency: 'NGN', country: 'NG' });
  assert.equal(res.statusCode, 201);
  assert.equal(res.json().household.role, 'admin');
  const list = (await api('GET', '/households')).json().households;
  assert.equal(list.length, 2);
  assert.equal(list.find((h) => h.name === 'Personal').currency, 'NGN');
  assert.equal((await api('POST', '/households', { name: 'X', currency: 'JPY' })).statusCode, 400);
});
