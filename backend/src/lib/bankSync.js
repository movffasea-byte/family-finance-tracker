import { query, withTransaction } from '../db.js';
import { decrypt, secretBoxReady } from './secretBox.js';
import { plaidReady, syncTransactions } from './plaid.js';
import { notifyHousehold } from './notify.js';

const LOOKBACK_DAYS = 14;
const MAX_PAGES = 50;
const running = new Set(); // connections being synced right now (one process), so a manual and the hourly sync don't overlap

// Pulls new activity for one connection and saves each incoming deposit as a pending proposal.
// Money in Plaid's feed is negative. Pending items are skipped until they post. Returns how many deposits were proposed.
export async function syncConnection(connectionId, log) {
  if (running.has(connectionId)) return 0;
  running.add(connectionId);
  try {
    return await syncOne(connectionId, log);
  } finally {
    running.delete(connectionId);
  }
}

async function syncOne(connectionId, log) {
  const { rows } = await query(
    `select c.id, c.household_id as "householdId", c.access_token_enc as token, c.sync_cursor as cursor,
            c.created_at as "createdAt", h.currency
       from public.bank_connections c join public.households h on h.id = c.household_id
      where c.id = $1 and c.status = 'active'`,
    [connectionId],
  );
  const c = rows[0];
  if (!c) return 0;
  const accessToken = decrypt(c.token);
  const earliest = new Date(c.createdAt.getTime() - LOOKBACK_DAYS * 86400000).toISOString().slice(0, 10);

  let cursor = c.cursor;
  let proposed = 0;
  try {
    for (let pages = 0; pages < MAX_PAGES; pages++) {
      const page = await syncTransactions(accessToken, cursor);
      const deposits = page.added.filter(
        (t) => !t.pending && Number.isFinite(t.amount) && t.amount < 0 && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && typeof t.transaction_id === 'string' && t.date >= earliest && (!t.iso_currency_code || t.iso_currency_code === c.currency),
      );
      const gone = page.removed.map((t) => t.transaction_id);
      await withTransaction(async (client) => {
        for (const t of deposits) {
          const { rowCount } = await client.query(
            `insert into public.proposed_deposits (household_id, connection_id, plaid_txn_id, amount, occurred_on, description)
             select $1, $2, $3, $4, $5, $6
              where not exists (
                select 1 from public.proposed_deposits d
                 where d.household_id = $1 and d.connection_id <> $2 and d.amount = $4 and d.occurred_on = $5
                   and d.description is not distinct from $6)
             on conflict (plaid_txn_id) do nothing`,
            [c.householdId, c.id, t.transaction_id, Math.round(-t.amount * 100) / 100, t.date, (t.merchant_name || t.name || '').slice(0, 300) || null],
          );
          proposed += rowCount;
        }
        if (gone.length)
          await client.query("update public.proposed_deposits set status = 'dismissed' where connection_id = $2 and plaid_txn_id = any($1) and status = 'pending'", [gone, c.id]);
        await client.query('update public.bank_connections set sync_cursor = $2, last_synced_at = now() where id = $1', [c.id, page.next_cursor]);
      });
      cursor = page.next_cursor;
      if (!page.has_more) break;
    }
  } catch (err) {
    if (err.plaidCode === 'ITEM_LOGIN_REQUIRED') {
      await query("update public.bank_connections set status = 'needs_relink' where id = $1", [c.id]);
      await notifyHousehold(
        c.householdId,
        { type: 'bank_relink', title: 'Reconnect your bank', body: 'The bank link needs to be set up again in Settings.', url: '/settings', key: `bank-relink:${c.id}` },
        { adminsOnly: true, log },
      );
      return proposed;
    }
    throw err;
  }
  if (proposed) {
    await notifyHousehold(
      c.householdId,
      {
        type: 'deposit',
        title: proposed === 1 ? 'New deposit to review' : `${proposed} new deposits to review`,
        body: 'Approve it to add it as income.',
        url: '/approvals',
        key: `deposits:${c.id}:${cursor}`,
      },
      { adminsOnly: true, log },
    );
  }
  return proposed;
}

export async function syncAll(log) {
  const { rows } = await query("select id from public.bank_connections where status = 'active'");
  for (const r of rows) {
    await syncConnection(r.id, log).catch((err) => log.error({ msg: err.message, code: err.plaidCode }, 'bank sync failed'));
  }
}

// Hourly, only when Plaid and the encryption key are configured.
export function startBankSync(log) {
  if (!plaidReady() || !secretBoxReady()) return null;
  const run = () => syncAll(log).catch((err) => log.error(err.message, 'bank sync run failed'));
  run();
  return setInterval(run, 60 * 60 * 1000);
}
