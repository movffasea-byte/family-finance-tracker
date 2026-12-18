import * as webpush from 'web-push';
import { query } from '../db.js';

let configured = null;
function pushReady() {
  if (configured === null) {
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
    configured = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
    if (configured) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  }
  return configured;
}

// Test hook: replaces the function that delivers a push (null restores web-push).
let sender = null;
export const setPushSender = (fn) => {
  sender = fn;
};

async function pushTo(userId, payload) {
  const send = sender ?? (pushReady() ? (sub, data) => webpush.sendNotification(sub, data) : null);
  if (!send) return;
  const { rows } = await query('select id, endpoint, p256dh, auth from public.push_subscriptions where user_id = $1', [userId]);
  for (const s of rows) {
    try {
      await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload));
    } catch (err) {
      // 404 or 410 means the device unsubscribed: forget it.
      if (err.statusCode === 404 || err.statusCode === 410) {
        await query('delete from public.push_subscriptions where id = $1', [s.id]);
      }
    }
  }
}

// Writes one alert per user (skipped if that dedupe key already exists) and pushes the new ones.
// Never throws: a failed alert must not fail the request that caused it.
export async function notifyUsers(userIds, { householdId, type, title, body, url = '/', key }, log) {
  try {
    for (const userId of userIds) {
      const { rowCount } = await query(
        `insert into public.notifications (user_id, household_id, type, title, body, url, dedupe_key)
         values ($1, $2, $3, $4, $5, $6, $7) on conflict (user_id, dedupe_key) do nothing`,
        [userId, householdId, type, title, body, url, key],
      );
      if (rowCount) await pushTo(userId, { title, body, url });
    }
  } catch (err) {
    log?.error(err, 'notification failed');
  }
}

export async function householdUserIds(householdId, { adminsOnly = false, except = null } = {}) {
  const { rows } = await query(
    `select user_id from public.memberships
      where household_id = $1 and ($2::boolean = false or role = 'admin') and user_id is distinct from $3::uuid`,
    [householdId, adminsOnly, except],
  );
  return rows.map((r) => r.user_id);
}

export const notifyHousehold = async (householdId, opts, { adminsOnly = false, except = null, log } = {}) =>
  notifyUsers(await householdUserIds(householdId, { adminsOnly, except }), { householdId, ...opts }, log);
