import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, resetDb, buildTestApp, signupAndLogin, addMember, call, pool } from './helpers.js';

let app, admin, member, h, api, memberApi;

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
  h = `/households/${admin.householdId}`;
  member = await addMember(app, admin.householdId, 'member');
  api = call(app, admin.cookie);
  memberApi = call(app, member.cookie);
});

const tx = (who, body) => who('POST', `${h}/transactions`, body);

test('members can only change or delete their own transactions; admins can change any', async () => {
  const mine = (await tx(memberApi, { type: 'expense', amount: 500 })).json().transaction;
  const adminsTx = (await tx(api, { type: 'expense', amount: 700 })).json().transaction;

  assert.equal((await memberApi('PATCH', `${h}/transactions/${adminsTx.id}`, { amount: 1 })).statusCode, 403);
  assert.equal((await memberApi('DELETE', `${h}/transactions/${adminsTx.id}`)).statusCode, 403);
  assert.equal((await memberApi('PATCH', `${h}/transactions/${mine.id}`, { amount: 600 })).statusCode, 200);
  assert.equal((await api('PATCH', `${h}/transactions/${mine.id}`, { amount: 650 })).statusCode, 200);
  assert.equal((await memberApi('DELETE', `${h}/transactions/${mine.id}`)).statusCode, 204);
});

test('members cannot charge expenses to a locked pocket; admins can', async () => {
  const locked = (await api('POST', `${h}/pockets`, { name: 'Savings', kind: 'savings' })).json().pocket;
  assert.equal(locked.locked, true);

  assert.equal((await tx(memberApi, { type: 'expense', amount: 100, pocketId: locked.id })).statusCode, 403);
  const own = (await tx(memberApi, { type: 'expense', amount: 100 })).json().transaction;
  assert.equal((await memberApi('PATCH', `${h}/transactions/${own.id}`, { pocketId: locked.id })).statusCode, 403);
  assert.equal((await tx(api, { type: 'expense', amount: 100, pocketId: locked.id })).statusCode, 201);
});

test('deleting or shrinking income cannot push Ready to assign below zero', async () => {
  const pocket = (await api('POST', `${h}/pockets`, { name: 'Rent', kind: 'bill' })).json().pocket;
  const inc = (await tx(api, { type: 'income', amount: 1000 })).json().transaction;
  const move = await api('POST', `${h}/pocket-moves`, { toPocketId: pocket.id, amount: 800 });
  assert.equal(move.statusCode, 201);

  assert.equal((await api('DELETE', `${h}/transactions/${inc.id}`)).statusCode, 400);
  assert.equal((await api('PATCH', `${h}/transactions/${inc.id}`, { amount: 500 })).statusCode, 400);
  assert.equal((await api('PATCH', `${h}/transactions/${inc.id}`, { amount: 900 })).statusCode, 200);
  const list = (await api('GET', `${h}/transactions`)).json().transactions;
  assert.equal(list.find((t) => t.id === inc.id).amount, 900);
});

test('login locks an email after 10 failed attempts, and a reset email has only a 60 second cooldown', async () => {
  const email = 'lockout@example.com';
  await app.inject({
    method: 'POST', url: '/auth/register',
    payload: { email, password: 'correct-horse-1', name: 'Lock', householdName: 'Lock House' },
  });
  const login = (password) =>
    app.inject({ method: 'POST', url: '/auth/login', payload: { email, password } });

  for (let i = 0; i < 10; i += 1) assert.equal((await login('wrong-password-1')).statusCode, 401);
  assert.equal((await login('wrong-password-1')).statusCode, 429);
  assert.equal((await login('correct-horse-1')).statusCode, 429);

  const reset = () => app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email } });
  // The reply is immediate; the lookup and email run after it, so give them a moment to finish.
  const settle = () => new Promise((r) => setTimeout(r, 400));
  assert.equal((await reset()).statusCode, 200);
  await settle();
  assert.equal((await reset()).statusCode, 200);
  await settle();
  const { rows } = await pool.query(
    "select count(*)::int as n from public.password_resets r join public.users u on u.id = r.user_id where u.email = $1",
    [email],
  );
  assert.equal(rows[0].n, 1);
});

test('the last admin cannot be removed, even when removals race', async () => {
  const second = await addMember(app, admin.householdId, 'admin');
  const secondApi = call(app, second.cookie);
  const results = await Promise.all([
    api('DELETE', `${h}/members/${second.userId}`),
    secondApi('DELETE', `${h}/members/${admin.userId}`),
  ]);
  const codes = results.map((r) => r.statusCode).sort();
  // One removal wins. The other is refused: 400 if it passed the membership check, 404 if its actor was already removed.
  assert.equal(codes.filter((c) => c === 204).length, 1, `got ${codes}`);
  assert.ok(codes.includes(400) || codes.includes(404), `got ${codes}`);
  const { rows } = await pool.query(
    "select count(*)::int as n from public.memberships where household_id = $1 and role = 'admin'",
    [admin.householdId],
  );
  assert.equal(rows[0].n, 1);
});

test('money amounts are capped and limited to two decimals', async () => {
  const base = { type: 'income', date: '2026-12-31' };
  const huge = await api('POST', `${h}/transactions`, { ...base, amount: 1e308 });
  assert.equal(huge.statusCode, 400);
  const fine = await api('POST', `${h}/transactions`, { ...base, amount: 12.345 });
  assert.equal(fine.statusCode, 400);
});

test('a member can leave a household, and logging out revokes the session', async () => {
  const m = await addMember(app, admin.householdId, 'member');
  const mApi = call(app, m.cookie);
  assert.equal((await mApi('DELETE', `${h}/members/${m.userId}`)).statusCode, 204);
  assert.equal((await mApi('GET', `${h}/transactions`)).statusCode, 404);

  const out = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: m.cookie } });
  assert.equal(out.statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/auth/me', headers: { cookie: m.cookie } })).statusCode, 401);
});

test('passkey routes: setup needs a session, login challenges are single use, bad assertions are refused, sign-out-everywhere removes passkeys', async () => {
  assert.equal((await app.inject({ method: 'POST', url: '/auth/passkeys/register/options' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/auth/passkeys' })).statusCode, 401);

  const reg = await api('POST', '/auth/passkeys/register/options');
  assert.equal(reg.statusCode, 200);
  const regBody = JSON.parse(reg.body);
  assert.equal(regBody.authenticatorSelection.userVerification, 'required');
  assert.equal(regBody.authenticatorSelection.authenticatorAttachment, 'platform');

  const opt = JSON.parse((await app.inject({ method: 'POST', url: '/auth/passkeys/login/options' })).body);
  const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: opt.challenge, origin: 'http://localhost' })).toString('base64url');
  const bogus = { response: { id: 'nope', response: { clientDataJSON, authenticatorData: 'AA', signature: 'AA' } } };
  const send = () => app.inject({ method: 'POST', url: '/auth/passkeys/login/verify', payload: bogus });
  assert.equal((await send()).statusCode, 401);
  assert.equal((await send()).statusCode, 401); // the challenge was used up by the first try
  const left = await pool.query('select count(*)::int as n from public.webauthn_challenges where purpose = $1 and challenge = $2', ['login', opt.challenge]);
  assert.equal(left.rows[0].n, 0);

  await pool.query(
    "insert into public.passkeys (user_id, credential_id, public_key) values ($1, 'cred-1', 'AAAA')",
    [admin.userId],
  );
  assert.equal(JSON.parse((await api('GET', '/auth/passkeys')).body).passkeys.length, 1);
  assert.equal((await api('POST', '/auth/logout-all')).statusCode, 200);
  const n = await pool.query('select count(*)::int as n from public.passkeys where user_id = $1', [admin.userId]);
  assert.equal(n.rows[0].n, 0);
});
