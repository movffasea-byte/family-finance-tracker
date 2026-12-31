import { query, withTransaction } from '../db.js';
import { lockHousehold } from '../lib/ledger.js';
import { requireMember, requireAdmin } from '../plugins/membership.js';
import { CURRENCIES } from '../lib/currency.js';
import { COUNTRIES } from '../lib/countries.js';

const MAX_HOUSEHOLDS = 5;

export default async function householdRoutes(app) {
  app.addHook('onRequest', app.authenticate);

  // Households the current user belongs to, with their role.
  app.get('/', async (request) => {
    const { rows } = await query(
      `select h.id, h.name, h.currency, h.country, h.banks, m.role
         from public.memberships m
         join public.households h on h.id = m.household_id
        where m.user_id = $1
        order by h.created_at`,
      [request.user.sub],
    );
    return { households: rows };
  });

  // Starts another household (for example a personal one in another currency). The caller becomes its admin.
  app.post(
    '/',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: {
        body: {
          type: 'object',
          required: ['name', 'currency'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 80 },
            currency: { type: 'string', enum: CURRENCIES },
            country: { type: 'string', enum: COUNTRIES },
          },
        },
      },
    },
    async (request, reply) => {
      const { name, currency, country } = request.body;
      const out = await withTransaction(async (client) => {
        // One creation per user at a time, so two quick requests can't both pass the limit.
        await client.query('select pg_advisory_xact_lock(hashtext($1))', [request.user.sub]);
        const { rows: mine } = await client.query('select count(*)::int as n from public.memberships where user_id = $1', [request.user.sub]);
        if (mine[0].n >= MAX_HOUSEHOLDS) return { code: 400, body: { error: `You can be in up to ${MAX_HOUSEHOLDS} households.` } };
        const { rows } = await client.query(
          'insert into public.households (name, currency, country) values ($1, $2, $3) returning id, name, currency, country, banks',
          [name.trim(), currency, country ?? null],
        );
        await client.query("insert into public.memberships (user_id, household_id, role) values ($1, $2, 'admin')", [request.user.sub, rows[0].id]);
        return { code: 201, body: { household: { ...rows[0], role: 'admin' } } };
      });
      return reply.code(out.code).send(out.body);
    },
  );

  // Admin sets where the household lives, its banks and its currency. A currency change only relabels
  // the existing amounts; nothing is converted.
  app.patch(
    '/:householdId/settings',
    {
      preHandler: [requireMember, requireAdmin],
      schema: {
        params: { type: 'object', required: ['householdId'], properties: { householdId: { type: 'string', format: 'uuid' } } },
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            country: { type: 'string', enum: COUNTRIES },
            currency: { type: 'string', enum: CURRENCIES },
            banks: { type: 'string', maxLength: 200 },
          },
        },
      },
    },
    async (request) => {
      const b = request.body;
      const { rows } = await query(
        `update public.households set
           country = coalesce($2, country),
           currency = coalesce($3, currency),
           banks = case when $4::text is null then banks else nullif($4, '') end
         where id = $1
         returning id, name, currency, country, banks`,
        [request.params.householdId, b.country ?? null, b.currency ?? null, b.banks?.trim() ?? null],
      );
      return { household: rows[0] };
    },
  );

  // Members of a household the caller belongs to.
  app.get(
    '/:id/members',
    { schema: { params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } } } },
    async (request, reply) => {
      const { id } = request.params;
      const mine = await query(
        'select 1 from public.memberships where user_id = $1 and household_id = $2',
        [request.user.sub, id],
      );
      if (!mine.rowCount) return reply.code(404).send({ error: 'Household not found' });
      const { rows } = await query(
        `select u.id, u.name, u.email, u.avatar, m.role, m.joined_at
           from public.memberships m
           join public.users u on u.id = m.user_id
          where m.household_id = $1
          order by m.joined_at`,
        [id],
      );
      return { members: rows };
    },
  );

  const roleOf = async (userId, householdId) => {
    const { rows } = await query(
      'select role from public.memberships where user_id = $1 and household_id = $2',
      [userId, householdId],
    );
    return rows[0]?.role ?? null;
  };

  // Admin adds an already-registered user to the household by email.
  app.post(
    '/:id/members',
    {
      config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
      schema: {
        params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } },
        body: {
          type: 'object',
          required: ['email'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', format: 'email', maxLength: 254 },
            role: { type: 'string', enum: ['admin', 'member'], default: 'member' },
          },
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const mine = await roleOf(request.user.sub, id);
      if (!mine) return reply.code(404).send({ error: 'Household not found' });
      if (mine !== 'admin') return reply.code(403).send({ error: 'Only admins can add members' });

      const found = await query('select id, name, email, email_verified_at from public.users where email = lower($1)', [
        request.body.email,
      ]);
      if (!found.rowCount)
        return reply.code(404).send({ error: 'No account with that email. Ask them to register first.' });

      if (!found.rows[0].email_verified_at)
        return reply.code(409).send({ error: 'They need to confirm their email before you can add them.' });
      delete found.rows[0].email_verified_at;

      const added = await query(
        `insert into public.memberships (user_id, household_id, role) values ($1, $2, $3)
         on conflict (user_id, household_id) do nothing returning role, joined_at`,
        [found.rows[0].id, id, request.body.role],
      );
      if (!added.rowCount) return reply.code(409).send({ error: 'They are already in this household' });
      return reply.code(201).send({ member: { ...found.rows[0], ...added.rows[0] } });
    },
  );

  // Admin removes a member, or any member removes themselves (leaves). The last admin can't be removed.
  app.delete(
    '/:id/members/:userId',
    {
      schema: {
        params: {
          type: 'object',
          properties: { id: { type: 'string', format: 'uuid' }, userId: { type: 'string', format: 'uuid' } },
        },
      },
    },
    async (request, reply) => {
      const { id, userId } = request.params;
      const mine = await roleOf(request.user.sub, id);
      if (!mine) return reply.code(404).send({ error: 'Household not found' });
      if (mine !== 'admin' && userId !== request.user.sub) return reply.code(403).send({ error: 'Only admins can remove members' });

      // Lock the household so two admins removing each other can't both pass the last-admin check.
      const out = await withTransaction(async (client) => {
        await lockHousehold(client, id);
        const target = await client.query(
          'select role from public.memberships where user_id = $1 and household_id = $2',
          [userId, id],
        );
        if (!target.rowCount) return { code: 404, body: { error: 'Member not found' } };
        if (target.rows[0].role === 'admin') {
          const admins = await client.query(
            "select count(*)::int as n from public.memberships where household_id = $1 and role = 'admin'",
            [id],
          );
          if (admins.rows[0].n <= 1)
            return { code: 400, body: { error: 'A household needs at least one admin' } };
        }
        await client.query('delete from public.memberships where user_id = $1 and household_id = $2', [userId, id]);
        return { code: 204 };
      });
      return reply.code(out.code).send(out.body);
    },
  );
}
