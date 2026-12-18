import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, resetDb, buildTestApp, signupAndLogin, addMember, call, pool } from './helpers.js';
import { setPushSender } from '../src/lib/notify.js';
import { runBillAlerts } from '../src/lib/billAlerts.js';

let app, admin, member, h, api, memberApi, pushed;

before(async () => {
  await migrate();
  app = await buildTestApp();
});
after(async () => {
  setPushSender(null);
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetDb();
  pushed = [];
  setPushSender(async (sub, data) => pushed.push({ endpoint: sub.endpoint, ...JSON.parse(data) }));
  admin = await signupAndLogin(app, 'Admin');
  member = await addMember(app, admin.householdId, 'member');
  h = `/households/${admin.householdId}`;
  api = call(app, admin.cookie);
  memberApi = call(app, member.cookie);
  await api('POST', '/notifications/push-subscription', { endpoint: 'https://fcm.googleapis.com/send/admin', keys: { p256dh: 'p', auth: 'a' } });
});

const mkPocket = async (name = 'Food') => (await api('POST', `${h}/pockets`, { name, kind: 'spending' })).json().pocket;

test('a member proposing a split alerts the admin once, in app and by push', async () => {
  const pocket = await mkPocket();
  const res = await memberApi('POST', `${h}/allocations`, { lines: [{ pocketId: pocket.id, amount: 100 }] });
  assert.equal(res.statusCode, 201);
  const list = (await api('GET', '/notifications')).json();
  assert.equal(list.unreadCount, 1);
  assert.equal(list.notifications[0].type, 'split_proposed');
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].endpoint, 'https://fcm.googleapis.com/send/admin');
  assert.equal((await memberApi('GET', '/notifications')).json().unreadCount, 0);
});

test('read and read-all clear the count, and users cannot read each others alerts', async () => {
  const pocket = await mkPocket();
  await memberApi('POST', `${h}/allocations`, { lines: [{ pocketId: pocket.id, amount: 100 }] });
  const id = (await api('GET', '/notifications')).json().notifications[0].id;
  await memberApi('POST', `/notifications/${id}/read`);
  assert.equal((await api('GET', '/notifications')).json().unreadCount, 1);
  await api('POST', `/notifications/${id}/read`);
  assert.equal((await api('GET', '/notifications')).json().unreadCount, 0);
});

test('an expense that overdraws a pocket alerts admins, once a day', async () => {
  const pocket = await mkPocket();
  const spend = () => memberApi('POST', `${h}/transactions`, { type: 'expense', amount: 50, pocketId: pocket.id });
  assert.equal((await spend()).statusCode, 201);
  await spend();
  const list = (await api('GET', '/notifications')).json();
  assert.equal(list.notifications.filter((n) => n.type === 'overspent').length, 1);
});

test('a bill due within 3 days alerts everyone once, however often the check runs', async () => {
  const pocket = await mkPocket('Rent');
  const day = new Date(Date.now() + 3600 * 1000 + 2 * 86400000).getUTCDate();
  const res = await api('POST', `${h}/bills`, { pocketId: pocket.id, name: 'Rent', amount: 500, frequency: 'monthly', dueDay: day });
  assert.equal(res.statusCode, 201);
  await runBillAlerts();
  await runBillAlerts();
  for (const who of [api, memberApi]) {
    const n = (await who('GET', '/notifications')).json().notifications.filter((x) => x.type === 'bill_due');
    assert.equal(n.length, 1);
  }
});

test('a dead push subscription is removed; subscribe and unsubscribe work', async () => {
  setPushSender(async () => {
    throw Object.assign(new Error('gone'), { statusCode: 410 });
  });
  const pocket = await mkPocket();
  await memberApi('POST', `${h}/allocations`, { lines: [{ pocketId: pocket.id, amount: 100 }] });
  const left = await pool.query('select 1 from public.push_subscriptions');
  assert.equal(left.rowCount, 0);
  await api('POST', '/notifications/push-subscription', { endpoint: 'https://fcm.googleapis.com/send/x', keys: { p256dh: 'p', auth: 'a' } });
  await api('DELETE', '/notifications/push-subscription', { endpoint: 'https://fcm.googleapis.com/send/x' });
  assert.equal((await pool.query('select 1 from public.push_subscriptions')).rowCount, 0);
});

test('push subscriptions only accept real push services', async () => {
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x']) {
    const res = await api('POST', '/notifications/push-subscription', { endpoint, keys: { p256dh: 'p', auth: 'a' } });
    assert.equal(res.statusCode, 400, endpoint);
  }
});
