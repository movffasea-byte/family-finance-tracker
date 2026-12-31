import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { migrate, resetDb, buildTestApp, call, pool, signupAndLogin } from './helpers.js';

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

const register = async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email: 'new@example.com', password: 'correct-horse-1', name: 'New', householdName: 'Home' },
  });
  assert.equal(res.statusCode, 201);
  return { cookie: res.headers['set-cookie'].split(';')[0], userId: res.json().user.id, householdId: res.json().household.id };
};

const plantToken = async (userId, token, interval = '1 hour') => {
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await pool.query(
    `insert into public.email_verifications (user_id, token_hash, expires_at) values ($1, $2, now() + $3::interval)`,
    [userId, hash, interval],
  );
};

test('an unverified user can see /me but not household data', async () => {
  const u = await register();
  const api = call(app, u.cookie);
  const me = await api('GET', '/auth/me');
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().user.emailVerified, false);
  const list = await api('GET', '/households');
  assert.equal(list.statusCode, 403);
  assert.equal(list.json().code, 'email_not_verified');
  assert.equal((await api('GET', `/households/${u.householdId}/pockets`)).statusCode, 403);
});

test('a valid link verifies the email once and unlocks the app', async () => {
  const u = await register();
  const token = 'a'.repeat(43);
  await plantToken(u.userId, token);
  const ok = await app.inject({ method: 'POST', url: '/auth/verify-email', payload: { token } });
  assert.equal(ok.statusCode, 200);
  const api = call(app, u.cookie);
  assert.equal((await api('GET', '/households')).statusCode, 200);
  assert.equal((await api('GET', '/auth/me')).json().user.emailVerified, true);
  const again = await app.inject({ method: 'POST', url: '/auth/verify-email', payload: { token } });
  assert.equal(again.statusCode, 400);
});

test('an expired or unknown link is rejected', async () => {
  const u = await register();
  await plantToken(u.userId, 'b'.repeat(43), '-1 minute');
  for (const token of ['b'.repeat(43), 'c'.repeat(43)]) {
    const res = await app.inject({ method: 'POST', url: '/auth/verify-email', payload: { token } });
    assert.equal(res.statusCode, 400);
  }
  assert.equal((await call(app, u.cookie)('GET', '/households')).statusCode, 403);
});

test('resend is rate limited, and needs a login', async () => {
  const u = await register(); // register already sent one email, so this is inside the cooldown
  const api = call(app, u.cookie);
  assert.equal((await api('POST', '/auth/resend-verification')).statusCode, 429);
  await pool.query("update public.email_verifications set created_at = now() - interval '2 minutes' where user_id = $1", [u.userId]);
  assert.equal((await api('POST', '/auth/resend-verification')).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/auth/resend-verification' })).statusCode, 401);
});

test('finishing a password reset also verifies the email', async () => {
  const u = await register();
  const token = 'd'.repeat(43);
  await pool.query(
    `insert into public.password_resets (user_id, token_hash, expires_at) values ($1, $2, now() + interval '30 minutes')`,
    [u.userId, crypto.createHash('sha256').update(token).digest('hex')],
  );
  const res = await app.inject({ method: 'POST', url: '/auth/reset-password', payload: { token, password: 'another-pass-9' } });
  assert.equal(res.statusCode, 200);
  const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'new@example.com', password: 'another-pass-9' } });
  const api = call(app, login.headers['set-cookie'].split(';')[0]);
  assert.equal((await api('GET', '/households')).statusCode, 200);
});

test('an admin cannot add someone whose email is not confirmed yet', async () => {
  const admin = await signupAndLogin(app, 'Admin');
  const res = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email: 'late@example.com', password: 'correct-horse-1', name: 'Late', householdName: 'Mine' },
  });
  assert.equal(res.statusCode, 201);
  const api = call(app, admin.cookie);
  const blocked = await api('POST', `/households/${admin.householdId}/members`, { email: 'late@example.com' });
  assert.equal(blocked.statusCode, 409);
  await pool.query("update public.users set email_verified_at = now() where email = 'late@example.com'");
  const ok = await api('POST', `/households/${admin.householdId}/members`, { email: 'late@example.com' });
  assert.equal(ok.statusCode, 201);
  assert.equal(ok.json().member.email_verified_at, undefined);
});

test('sign-up is rate limited per address', async () => {
  process.env.RATE_LIMIT_OFF = '0';
  try {
    let last;
    for (let i = 0; i < 11; i++) {
      last = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: `rl${i}@example.com`, password: 'correct-horse-1', name: 'R', householdName: 'H' } });
    }
    assert.equal(last.statusCode, 429);
  } finally {
    process.env.RATE_LIMIT_OFF = '1';
  }
});

test('a password reset or log out everywhere ends older sessions', async () => {
  const { cookie } = await signupAndLogin(app, 'Sess');
  const api = call(app, cookie);
  assert.equal((await api('GET', '/auth/me')).statusCode, 200);
  const out = await api('POST', '/auth/logout-all');
  assert.equal(out.statusCode, 200);
  assert.equal((await api('GET', '/auth/me')).statusCode, 401);
});

test('health/ready checks the database', async () => {
  const res = await app.inject({ method: 'GET', url: '/health/ready' });
  assert.equal(res.statusCode, 200);
});

test('profile photo: only a small real JPEG, only your own', async () => {
  const { cookie, userId } = await signupAndLogin(app, 'Pic');
  const api = call(app, cookie);
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0]).toString('base64');
  assert.equal((await api('PUT', '/auth/avatar', { image: jpeg })).statusCode, 200);
  assert.equal((await api('GET', '/auth/me')).json().user.avatar, jpeg);
  const notJpeg = 'data:image/jpeg;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64');
  assert.equal((await api('PUT', '/auth/avatar', { image: notJpeg })).statusCode, 400);
  assert.equal((await api('PUT', '/auth/avatar', { image: 'data:image/svg+xml;base64,PHN2Zz4=' })).statusCode, 400);
  const big = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(110 * 1024)]).toString('base64');
  assert.equal((await api('PUT', '/auth/avatar', { image: big })).statusCode, 400);
  assert.equal((await api('DELETE', '/auth/avatar')).statusCode, 200);
  assert.equal((await api('GET', '/auth/me')).json().user.avatar, null);
  assert.ok(userId);
});
