// Currencies a household can use. All have 2 minor-unit decimals, which is what split.js and
// bills.js assume. A currency with 0 or 3 decimals (JPY, KWD) needs those two files changed first.
export const CURRENCIES = ['NGN', 'GHS', 'KES', 'ZAR', 'USD', 'GBP', 'EUR'];
export const DEFAULT_CURRENCY = 'USD';

// Formats money in a household's own currency for error messages. `db` is the pool or a transaction client.
export async function householdMoney(db, householdId) {
  const { rows } = await db.query('select currency from public.households where id = $1', [householdId]);
  const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: rows[0]?.currency ?? DEFAULT_CURRENCY });
  return (n) => fmt.format(Number(n));
}
