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

test('statement upload proposes only money in, skips repeats on re-upload, and is admin only', async () => {
  const csv = [
    'Account Name,Ada Obi',
    'Account Number,0123456789',
    '',
    'Transaction Date,Value Date,Narration,Debit,Credit,Balance',
    '05-Jan-2026,05-Jan-2026,SALARY JAN,,"350,000.00","400,000.00"',
    '06/01/2026,06/01/2026,POS PURCHASE,"12,500.00",,"387,500.00"',
    '07/01/2026,07/01/2026,TRANSFER FROM CHIDI,,"20,000.50","407,500.50"',
    '07/01/2026,07/01/2026,TRANSFER FROM CHIDI,,"20,000.50","427,501.00"',
  ].join('\n');
  const send = (who = api, extra = {}) => who('POST', `${h}/statement`, { csv, since: '2026-01-01', ...extra });

  assert.equal((await send(memberApi)).statusCode, 403);

  const first = await send();
  assert.equal(first.statusCode, 200);
  const body = JSON.parse(first.body);
  assert.equal(body.found, 3);
  assert.equal(body.added, 3);

  const again = JSON.parse((await send()).body);
  assert.equal(again.added, 0);
  assert.equal(again.skippedAsRepeats, 3);

  const { rows } = await pool.query(
    "select amount::float8 as amount, occurred_on::text as d, source from public.proposed_deposits where household_id = $1 order by amount desc, occurred_on",
    [admin.householdId],
  );
  assert.deepEqual(rows.map((r) => r.amount), [350000, 20000.5, 20000.5]);
  assert.equal(rows[0].d, '2026-01-05');
  assert.equal(rows[0].source, 'statement');

  const old = JSON.parse((await send(api, { since: '2026-01-06' })).body);
  assert.equal(old.skippedAsOld, 1);
});

test('a statement with unknown columns asks for a mapping, and the mapping works', async () => {
  const csv = ['When,Who,In,Out', '2026-02-01,Mum,5000,', '2026-02-02,Shop,,300'].join('\n');
  const first = await api('POST', `${h}/statement`, { csv, since: '2026-01-01' });
  assert.equal(first.statusCode, 422);
  const info = JSON.parse(first.body);
  assert.deepEqual(info.headers, ['When', 'Who', 'In', 'Out']);
  const ok = await api('POST', `${h}/statement`, {
    csv, since: '2026-01-01', mapping: { headerRow: info.headerRow, date: 0, credit: 2, description: 1 },
  });
  assert.equal(JSON.parse(ok.body).added, 1);
});
