import { query } from '../db.js';
import { uuid } from '../plugins/membership.js';

const subscription = {
  type: 'object',
  required: ['endpoint', 'keys'],
  additionalProperties: false,
  properties: {
    endpoint: { type: 'string', format: 'uri', maxLength: 1000 },
    keys: {
      type: 'object',
      required: ['p256dh', 'auth'],
      additionalProperties: false,
      properties: { p256dh: { type: 'string', maxLength: 200 }, auth: { type: 'string', maxLength: 100 } },
    },
  },
};

// Alerts belong to a user, not a household, so these routes are not under /households.
// Only the real browser push services: the server will POST to this address, so never an arbitrary URL.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export function isPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
    return PUSH_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}

export default async function notificationRoutes(app) {
  app.addHook('onRequest', app.authenticate);

  app.get('/', async (request) => {
    const userId = request.user.sub;
    const [list, unread] = await Promise.all([
      query(
        `select id, type, title, body, url, read_at is not null as read, created_at as "createdAt"
           from public.notifications where user_id = $1 order by created_at desc limit 50`,
        [userId],
      ),
      query('select count(*)::int as n from public.notifications where user_id = $1 and read_at is null', [userId]),
    ]);
    return { notifications: list.rows, unreadCount: unread.rows[0].n };
  });

  app.post('/read-all', async (request) => {
    await query('update public.notifications set read_at = now() where user_id = $1 and read_at is null', [request.user.sub]);
    return { ok: true };
  });

  app.post('/:id/read', { schema: { params: { type: 'object', required: ['id'], properties: { id: uuid } } } }, async (request) => {
    await query(
      'update public.notifications set read_at = coalesce(read_at, now()) where id = $1 and user_id = $2',
      [request.params.id, request.user.sub],
    );
    return { ok: true };
  });

  // The public key the browser needs to subscribe. Null when push is not set up on the server.
  app.get('/push-key', async () => ({ publicKey: process.env.VAPID_PUBLIC_KEY || null }));

  app.post('/push-subscription', { schema: { body: subscription } }, async (request, reply) => {
    const { endpoint, keys } = request.body;
    if (!isPushEndpoint(endpoint)) return reply.code(400).send({ error: 'That is not a supported push service.' });
    await query(
      `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)
       on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      [request.user.sub, endpoint, keys.p256dh, keys.auth],
    );
    return { ok: true };
  });

  app.delete(
    '/push-subscription',
    { schema: { body: { type: 'object', required: ['endpoint'], additionalProperties: false, properties: { endpoint: { type: 'string', maxLength: 1000 } } } } },
    async (request) => {
      await query('delete from public.push_subscriptions where endpoint = $1 and user_id = $2', [request.body.endpoint, request.user.sub]);
      return { ok: true };
    },
  );
}
