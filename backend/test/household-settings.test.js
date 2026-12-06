import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, resetDb, buildTestApp, signupAndLogin, addMember, call, pool } from './helpers.js';

let app, admin, member, outsider, h, api, memberApi, outsiderApi;

before(async () => {
  await migrate();
  app = await buildTestApp();
});
after(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetDb();
  admin = await signupAndLogin(app, 'Admin');
  h = `/households/${admin.householdId}/settings`;
  member = await addMember(app, admin.householdId, 'member');
  outsider = await signupAndLogin(app, 'Outsider');
  api = call(app, admin.cookie);
  memberApi = call(app, member.cookie);
  outsiderApi = call(app, outsider.cookie);
});

test('admin sets country, banks and currency; the list returns them', async () => {
  const res = await api('PATCH', h, { country: 'US', currency: 'USD', banks: ' Chase, Ally ' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    [res.json().household.country, res.json().household.currency, res.json().household.banks],
    ['US', 'USD', 'Chase, Ally'],
  );
  const mine = (await memberApi('GET', '/households')).json().households[0];
  assert.deepEqual([mine.country, mine.currency, mine.banks], ['US', 'USD', 'Chase, Ally']);
  const cleared = await api('PATCH', h, { banks: '' });
  assert.equal(cleared.json().household.banks, null);
  assert.equal(cleared.json().household.country, 'US');
});

test('members get 403, outsiders 404, bad values 400', async () => {
  assert.equal((await memberApi('PATCH', h, { country: 'US' })).statusCode, 403);
  assert.equal((await outsiderApi('PATCH', h, { country: 'US' })).statusCode, 404);
  assert.equal((await api('PATCH', h, { country: 'XX' })).statusCode, 400);
  assert.equal((await api('PATCH', h, { currency: 'JPY' })).statusCode, 400);
  assert.equal((await api('PATCH', h, {})).statusCode, 400);
});
