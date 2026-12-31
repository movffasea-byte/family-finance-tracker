import { query, withTransaction } from '../db.js';
import { requireMember, householdParams, itemParams, uuid } from '../plugins/membership.js';
import { lockHousehold, readyToAssign, pocketBalances } from '../lib/ledger.js';
import { notifyHousehold } from '../lib/notify.js';

const fields = {
  type: { type: 'string', enum: ['income', 'expense'] },
  amount: { type: 'number', exclusiveMinimum: 0, maximum: 1e12 },
  categoryId: uuid,
  pocketId: { type: ['string', 'null'], format: 'uuid' },
  description: { type: 'string', maxLength: 300 },
  occurredOn: { type: 'string', format: 'date' },
};

const cols = `id, category_id as "categoryId", created_by as "createdBy",
  (select name from public.users u where u.id = created_by) as "createdByName", type,
  pocket_id as "pocketId", (select name from public.pockets p where p.id = pocket_id) as "pocketName",
  amount::float8 as amount, description, occurred_on::text as "occurredOn"`;

export default async function transactionRoutes(app) {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requireMember);

  // The category, if given, must belong to the same household.
  const categoryOk = async (householdId, categoryId) => {
    if (!categoryId) return true;
    const { rowCount } = await query(
      'select 1 from public.categories where id = $1 and household_id = $2',
      [categoryId, householdId],
    );
    return rowCount > 0;
  };

  // The pocket, if given, must be an active pocket in the same household.
  const pocketOk = async (householdId, pocketId) => {
    if (!pocketId) return true;
    const { rowCount } = await query(
      'select 1 from public.pockets where id = $1 and household_id = $2 and archived_at is null',
      [pocketId, householdId],
    );
    return rowCount > 0;
  };
  // Spending from a locked pocket is an admin decision; members can't use it to dodge the lock.
  const lockedForMember = async (request, householdId, pocketId) => {
    if (!pocketId || request.role === 'admin') return false;
    const { rows } = await query('select locked from public.pockets where id = $1 and household_id = $2', [
      pocketId,
      householdId,
    ]);
    return Boolean(rows[0]?.locked);
  };
  const lockedMsg = { error: 'That pocket is locked. Ask an admin to record this expense.' };
  const notYours = { error: 'You can only change transactions you added. Ask an admin.' };
  // Thrown inside a transaction so it rolls back; the error handler sends the message as a 400.
  const stopsReady = () =>
    Object.assign(new Error('That would take Ready to assign below zero. Undo the split that used this money first.'), {
      statusCode: 400,
    });
  const badPocket = { error: 'That pocket was not found or is archived. Pick another pocket.' };
  const incomeNoPocket = { error: 'Income goes to Ready to assign first. Remove the pocket, then give the money a job on the Pockets page.' };

  app.get(
    '/',
    {
      schema: {
        params: householdParams,
        querystring: {
          type: 'object',
          properties: {
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date' },
            type: fields.type,
            categoryId: uuid,
            limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
            offset: { type: 'integer', minimum: 0, default: 0 },
          },
        },
      },
    },
    async (request) => {
      const { from, to, type, categoryId, limit, offset } = request.query;
      const { rows } = await query(
        `select ${cols} from public.transactions
          where household_id = $1
            and ($2::date is null or occurred_on >= $2)
            and ($3::date is null or occurred_on <= $3)
            and ($4::public.transaction_type is null or type = $4)
            and ($5::uuid is null or category_id = $5)
          order by occurred_on desc, created_at desc
          limit $6 offset $7`,
        [request.params.householdId, from ?? null, to ?? null, type ?? null, categoryId ?? null, limit, offset],
      );
      return { transactions: rows };
    },
  );

  app.post(
    '/',
    {
      schema: {
        params: householdParams,
        body: {
          type: 'object',
          required: ['type', 'amount'],
          additionalProperties: false,
          properties: fields,
        },
      },
    },
    async (request, reply) => {
      const { householdId } = request.params;
      const b = request.body;
      if (!(await categoryOk(householdId, b.categoryId)))
        return reply.code(400).send({ error: 'Unknown category' });
      if (b.type === 'income' && b.pocketId) return reply.code(400).send(incomeNoPocket);
      if (!(await pocketOk(householdId, b.pocketId))) return reply.code(400).send(badPocket);
      if (await lockedForMember(request, householdId, b.pocketId)) return reply.code(403).send(lockedMsg);
      const { rows } = await query(
        `insert into public.transactions
           (household_id, category_id, created_by, type, amount, description, occurred_on, pocket_id)
         values ($1, $2, $3, $4, $5, $6, coalesce($7::date, current_date), $8)
         returning ${cols}`,
        [householdId, b.categoryId ?? null, request.user.sub, b.type, b.amount, b.description ?? null, b.occurredOn ?? null, b.pocketId ?? null],
      );
      if (b.type === 'expense' && b.pocketId) {
        const pocket = (await pocketBalances({ query }, householdId)).find((p) => p.id === b.pocketId);
        if (pocket && pocket.balance < 0) {
          await notifyHousehold(
            householdId,
            { type: 'overspent', title: `${pocket.name} is overspent`, body: 'Cover it from another pocket or Ready to assign.', url: `/pockets/${pocket.id}`, key: `overspent:${pocket.id}:${new Date().toISOString().slice(0, 10)}` },
            { adminsOnly: true, log: request.log },
          );
        }
      }
      return reply.code(201).send({ transaction: rows[0] });
    },
  );

  app.patch(
    '/:id',
    {
      schema: {
        params: itemParams,
        body: { type: 'object', additionalProperties: false, minProperties: 1, properties: fields },
      },
    },
    async (request, reply) => {
      const { householdId, id } = request.params;
      const b = request.body;
      if (!(await categoryOk(householdId, b.categoryId)))
        return reply.code(400).send({ error: 'Unknown category' });
      const existing = await query(
        'select type, pocket_id, created_by from public.transactions where id = $2 and household_id = $1',
        [householdId, id],
      );
      if (!existing.rowCount) return reply.code(404).send({ error: 'Transaction not found' });
      if (request.role !== 'admin' && existing.rows[0].created_by !== request.user.sub)
        return reply.code(403).send(notYours);
      const setPocket = 'pocketId' in b;
      const newType = b.type ?? existing.rows[0].type;
      const newPocket = setPocket ? b.pocketId : existing.rows[0].pocket_id;
      if (newType === 'income' && newPocket) return reply.code(400).send(incomeNoPocket);
      if (setPocket && !(await pocketOk(householdId, b.pocketId))) return reply.code(400).send(badPocket);
      if (setPocket && (await lockedForMember(request, householdId, b.pocketId)))
        return reply.code(403).send(lockedMsg);
      const rows = await withTransaction(async (client) => {
        await lockHousehold(client, householdId);
        const before = await readyToAssign(client, householdId);
        const res = await client.query(
        `update public.transactions set
           type = coalesce($3, type),
           amount = coalesce($4, amount),
           category_id = coalesce($5, category_id),
           description = coalesce($6, description),
           occurred_on = coalesce($7::date, occurred_on),
           pocket_id = case when $8::boolean then $9::uuid else pocket_id end
         where id = $2 and household_id = $1
         returning ${cols}`,
        [householdId, id, b.type ?? null, b.amount ?? null, b.categoryId ?? null, b.description ?? null, b.occurredOn ?? null, setPocket, b.pocketId ?? null],
      );
        if (res.rows.length && existing.rows[0].type === 'income') {
          const after = await readyToAssign(client, householdId);
          if (after < 0 && after < before) throw stopsReady();
        }
        return res.rows;
      });
      if (!rows.length) return reply.code(404).send({ error: 'Transaction not found' });
      return { transaction: rows[0] };
    },
  );

  app.delete('/:id', { schema: { params: itemParams } }, async (request, reply) => {
    const { householdId, id } = request.params;
    const found = await query('select created_by from public.transactions where id = $2 and household_id = $1', [
      householdId,
      id,
    ]);
    if (!found.rowCount) return reply.code(404).send({ error: 'Transaction not found' });
    if (request.role !== 'admin' && found.rows[0].created_by !== request.user.sub)
      return reply.code(403).send(notYours);
    await withTransaction(async (client) => {
      await lockHousehold(client, householdId);
      const before = await readyToAssign(client, householdId);
      await client.query('delete from public.transactions where id = $2 and household_id = $1', [householdId, id]);
      const after = await readyToAssign(client, householdId);
      if (after < 0 && after < before) throw stopsReady();
    });
    return reply.code(204).send();
  });
}
