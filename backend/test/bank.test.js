import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, resetDb, buildTestApp, signupAndLogin, addMember, call, pool } from './helpers.js';
import { setPlaidCaller } from '../src/lib/plaid.js';
import { readyToAssign } from '../src/lib/ledger.js';

process.env.PLAID_CLIENT_ID = 'test-client';
process.env.PLAID_SECRET = 'test-secret';
process.env.PLAID_ENV = 'sandbox';
process.env.BANK_TOKEN_KEY = 'ab'.repeat(32);

let app, admin, member, h, api, memberApi, calls, feed;
const today = new Date().toISOString().slice(0, 10);

before(async () => {
  await migrate();
  app = await buildTestApp();
});
after(async () => {
  setPlaidCaller(null);
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetDb();
  calls = [];
  feed = {
    added: [
      { transaction_id: 't1', amount: -2500.5, date: today, name: 'ACME PAYROLL', pending: false, iso_currency_code: 'USD' },
      { transaction_id: 't2', amount: 40, date: today, name: 'Coffee', pending: false, iso_currency_code: 'USD' },
      { transaction_id: 't3', amount: -90, date: today, name: 'Pending thing', pending: true, iso_currency_code: 'USD' },
      { transaction_id: 't4', amount: -500, date: '2020-01-01', name: 'Very old', pending: false, iso_currency_code: 'USD' },
    ],
    removed: [],
  };
  setPlaidCaller(async (path, body) => {
    calls.push({ path, body });
    if (path === '/item/public_token/exchange') return { access_token: 'access-secret-token', item_id: 'item-1' };
    if (path === '/transactions/sync') return { ...feed, has_more: false, next_cursor: 'cur-1' };
    if (path === '/link/token/create') return { link_token: 'link-abc' };
    return {};
  });
  admin = await signupAndLogin(app, 'Admin');
  member = await addMember(app, admin.householdId, 'member');
  h = `/households/${admin.householdId}/bank`;
  api = call(app, admin.cookie);
  memberApi = call(app, member.cookie);
});

const connect = () => api('POST', `${h}/connections`, { publicToken: 'public-xyz', institutionName: 'Wellington State Bank' });
const pending = async () => (await api('GET', `${h}/deposits`)).json().deposits;

test('only admins can use the bank routes', async () => {
  assert.equal((await memberApi('GET', h)).statusCode, 403);
  assert.equal((await memberApi('POST', `${h}/link-token`)).statusCode, 403);
  const stranger = await signupAndLogin(app, 'Other');
  assert.equal((await call(app, stranger.cookie)('GET', h)).statusCode, 404);
});

test('link token is only asked for products transactions, nothing that moves money', async () => {
  const res = await api('POST', `${h}/link-token`);
  assert.equal(res.json().linkToken, 'link-abc');
  assert.deepEqual(calls[0].body.products, ['transactions']);
});

test('connecting proposes only settled incoming deposits, stores the token encrypted and alerts admins', async () => {
  const res = await connect();
  assert.equal(res.statusCode, 201);
  assert.equal(res.json().proposed, 1);
  const deps = await pending();
  assert.equal(deps.length, 1);
  assert.equal(deps[0].amount, 2500.5);
  assert.equal(deps[0].description, 'ACME PAYROLL');
  const { rows } = await pool.query('select access_token_enc from public.bank_connections');
  assert.ok(!rows[0].access_token_enc.includes('access-secret-token'));
  const list = (await api('GET', h)).json();
  assert.equal(list.configured, true);
  assert.equal(JSON.stringify(list).includes('access-secret'), false);
  const alerts = await pool.query("select user_id from public.notifications where type = 'deposit'");
  assert.deepEqual(alerts.rows.map((r) => r.user_id), [admin.userId]);
});

test('syncing again does not duplicate a deposit', async () => {
  await connect();
  const res = await api('POST', `${h}/sync`);
  assert.equal(res.json().proposed, 0);
  assert.equal((await pending()).length, 1);
});

test('approving adds income to Ready to assign once; dismissing adds nothing', async () => {
  await connect();
  const [dep] = await pending();
  const ok = await api('POST', `${h}/deposits/${dep.id}/approve`);
  assert.equal(ok.statusCode, 200);
  assert.equal((await readyToAssign(pool, admin.householdId)), 2500.5);
  assert.equal((await api('POST', `${h}/deposits/${dep.id}/approve`)).statusCode, 404);
  assert.equal((await pending()).length, 0);

  feed = { added: [{ transaction_id: 't9', amount: -10, date: today, name: 'Refund', pending: false, iso_currency_code: 'USD' }], removed: [] };
  await api('POST', `${h}/sync`);
  const [second] = await pending();
  assert.equal((await api('POST', `${h}/deposits/${second.id}/dismiss`)).statusCode, 200);
  assert.equal((await readyToAssign(pool, admin.householdId)), 2500.5);
});

test('a deposit the bank later removes is dismissed', async () => {
  await connect();
  feed = { added: [], removed: [{ transaction_id: 't1' }] };
  await api('POST', `${h}/sync`);
  assert.equal((await pending()).length, 0);
});

test('disconnecting revokes at Plaid and removes the link', async () => {
  const { connectionId } = (await connect()).json();
  const res = await api('DELETE', `${h}/connections/${connectionId}`);
  assert.equal(res.statusCode, 204);
  assert.ok(calls.some((c) => c.path === '/item/remove' && c.body.access_token === 'access-secret-token'));
  assert.equal((await api('GET', h)).json().connections.length, 0);
});

test('without server setup the routes say so', async () => {
  const key = process.env.BANK_TOKEN_KEY;
  delete process.env.BANK_TOKEN_KEY;
  try {
    assert.equal((await api('POST', `${h}/link-token`)).statusCode, 503);
    assert.equal((await api('GET', h)).json().configured, false);
  } finally {
    process.env.BANK_TOKEN_KEY = key;
  }
});
