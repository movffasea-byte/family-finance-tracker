import { query, withTransaction } from '../db.js';
import { requireMember, requireAdmin, householdParams, itemParams } from '../plugins/membership.js';
import { lockHousehold } from '../lib/ledger.js';
import { encrypt, decrypt, secretBoxReady } from '../lib/secretBox.js';
import { plaidReady, createLinkToken, exchangePublicToken, removeItem } from '../lib/plaid.js';
import { syncConnection } from '../lib/bankSync.js';
import { readStatement } from '../lib/statement.js';
import crypto from 'node:crypto';

const notSetUp = { error: 'The bank link is not set up on the server yet.' };
const depositCols = `id, amount::float8 as amount, occurred_on::text as "occurredOn", description, status`;

// Read-only bank link. Admin only, and it never touches the bank beyond reading deposits.
export default async function bankRoutes(app) {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requireMember);
  app.addHook('preHandler', requireAdmin);
  const ready = () => plaidReady() && secretBoxReady();

  app.get('/', { schema: { params: householdParams } }, async (request) => {
    const { rows } = await query(
      `select id, institution_name as "institutionName", status, last_synced_at as "lastSyncedAt"
         from public.bank_connections where household_id = $1 order by created_at`,
      [request.params.householdId],
    );
    return { configured: ready(), connections: rows };
  });

  app.post('/link-token', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { params: householdParams } }, async (request, reply) => {
    if (!ready()) return reply.code(503).send(notSetUp);
    const { link_token: linkToken } = await createLinkToken(request.user.sub);
    return { linkToken };
  });

  app.post(
    '/connections',
    {
      schema: {
        params: householdParams,
        body: {
          type: 'object',
          required: ['publicToken'],
          additionalProperties: false,
          properties: {
            publicToken: { type: 'string', maxLength: 300 },
            institutionName: { type: 'string', maxLength: 120 },
          },
        },
      },
    },
    async (request, reply) => {
      if (!ready()) return reply.code(503).send(notSetUp);
      const { householdId } = request.params;
      const { access_token: accessToken, item_id: itemId } = await exchangePublicToken(request.body.publicToken);
      const { rows } = await query(
        `insert into public.bank_connections (household_id, created_by, plaid_item_id, access_token_enc, institution_name)
         values ($1, $2, $3, $4, $5)
         on conflict (plaid_item_id) do update set access_token_enc = excluded.access_token_enc, status = 'active'
           where public.bank_connections.household_id = excluded.household_id
         returning id`,
        [householdId, request.user.sub, itemId, encrypt(accessToken), request.body.institutionName ?? null],
      );
      if (!rows.length) return reply.code(409).send({ error: 'That bank link belongs to another household.' });
      const proposed = await syncConnection(rows[0].id, request.log).catch((err) => {
        request.log.error({ msg: err.message, code: err.plaidCode }, 'first bank sync failed');
        return 0;
      });
      return reply.code(201).send({ connectionId: rows[0].id, proposed });
    },
  );

  app.post('/sync', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } }, schema: { params: householdParams } }, async (request, reply) => {
    if (!ready()) return reply.code(503).send(notSetUp);
    const { rows } = await query("select id from public.bank_connections where household_id = $1 and status = 'active'", [request.params.householdId]);
    let proposed = 0;
    for (const r of rows) proposed += await syncConnection(r.id, request.log);
    return { proposed };
  });

  app.delete('/connections/:id', { schema: { params: itemParams } }, async (request, reply) => {
    const { rows } = await query(
      'select id, access_token_enc as token from public.bank_connections where id = $1 and household_id = $2',
      [request.params.id, request.params.householdId],
    );
    if (!rows.length) return reply.code(404).send({ error: 'Connection not found' });
    // Tell Plaid first so the bank access is really revoked; if that fails the link stays so they can retry.
    if (ready()) {
      try {
        await removeItem(decrypt(rows[0].token));
      } catch (err) {
        if (err.plaidCode !== 'ITEM_NOT_FOUND') return reply.code(502).send({ error: 'Could not disconnect at the bank service. Try again.' });
      }
    }
    await query('delete from public.bank_connections where id = $1', [rows[0].id]);
    return reply.code(204).send();
  });

  app.get(
    '/deposits',
    { schema: { params: householdParams, querystring: { type: 'object', properties: { status: { type: 'string', enum: ['pending', 'approved', 'dismissed'], default: 'pending' } } } } },
    async (request) => {
      const { rows } = await query(
        `select ${depositCols} from public.proposed_deposits where household_id = $1 and status = $2
          order by occurred_on desc, created_at desc limit 50`,
        [request.params.householdId, request.query.status],
      );
      return { deposits: rows };
    },
  );

  app.post('/deposits/:id/approve', { schema: { params: itemParams } }, async (request, reply) => {
    const { householdId, id } = request.params;
    const out = await withTransaction(async (client) => {
      await lockHousehold(client, householdId);
      const { rows } = await client.query(
        "select id, amount::float8 as amount, occurred_on::text as d, description from public.proposed_deposits where id = $1 and household_id = $2 and status = 'pending' for update",
        [id, householdId],
      );
      if (!rows.length) return { code: 404, body: { error: 'That deposit is not waiting for approval.' } };
      const dep = rows[0];
      const tx = await client.query(
        `insert into public.transactions (household_id, created_by, type, amount, description, occurred_on)
         values ($1, $2, 'income', $3, $4, $5) returning id`,
        [householdId, request.user.sub, dep.amount, dep.description, dep.d],
      );
      await client.query(
        "update public.proposed_deposits set status = 'approved', decided_by = $2, decided_at = now(), transaction_id = $3 where id = $1",
        [id, request.user.sub, tx.rows[0].id],
      );
      return { code: 200, body: { ok: true, transactionId: tx.rows[0].id } };
    });
    return reply.code(out.code).send(out.body);
  });

  app.post('/deposits/:id/dismiss', { schema: { params: itemParams } }, async (request, reply) => {
    const { rowCount } = await query(
      "update public.proposed_deposits set status = 'dismissed', decided_by = $3, decided_at = now() where id = $1 and household_id = $2 and status = 'pending'",
      [request.params.id, request.params.householdId, request.user.sub],
    );
    if (!rowCount) return reply.code(404).send({ error: 'That deposit is not waiting for approval.' });
    return { ok: true };
  });

  // Statement upload: the browser sends the CSV text; the server keeps only the money-in rows as pending proposals.
  // Re-uploading the same or an overlapping statement is safe: each row has a fingerprint and repeats are skipped.
  app.post(
    '/statement',
    {
      bodyLimit: 1024 * 1024,
      config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
      schema: {
        params: householdParams,
        body: {
          type: 'object',
          required: ['csv'],
          additionalProperties: false,
          properties: {
            csv: { type: 'string', minLength: 1, maxLength: 1000000 },
            since: { type: 'string', format: 'date' },
            mapping: {
              type: 'object',
              required: ['headerRow', 'date', 'credit'],
              additionalProperties: false,
              properties: {
                headerRow: { type: 'integer', minimum: 0, maximum: 100 },
                date: { type: 'integer', minimum: 0, maximum: 100 },
                credit: { type: 'integer', minimum: 0, maximum: 100 },
                description: { type: 'integer', minimum: -1, maximum: 100 },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { householdId } = request.params;
      const result = readStatement(request.body.csv, { mapping: request.body.mapping, since: request.body.since });
      if (result.error) return reply.code(400).send({ error: result.error });
      if (result.needsMapping)
        return reply.code(422).send({ error: 'We could not tell which columns are the date and the money in.', headers: result.headers, headerRow: result.headerRow });

      // Same date, amount and description inside one file are kept apart by a repeat counter.
      const seen = new Map();
      const rows = result.deposits.map((d) => {
        const base = `${d.date}|${d.amount.toFixed(2)}|${(d.description ?? '').toLowerCase()}`;
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        return { ...d, key: crypto.createHash('sha256').update(`${householdId}|${base}|${n}`).digest('hex') };
      });

      const added = await withTransaction(async (client) => {
        let count = 0;
        for (const d of rows) {
          const { rowCount } = await client.query(
            `insert into public.proposed_deposits (household_id, amount, occurred_on, description, source, import_key)
             values ($1, $2, $3, $4, 'statement', $5) on conflict do nothing`,
            [householdId, d.amount, d.date, d.description, d.key],
          );
          count += rowCount;
        }
        return count;
      });
      return { found: rows.length, added, skippedAsRepeats: rows.length - added, skippedAsOld: result.old };
    },
  );
}
