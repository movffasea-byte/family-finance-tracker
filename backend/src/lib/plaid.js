// Minimal read-only Plaid client over plain HTTPS. Only the Transactions product is ever requested:
// nothing here can move money. Secrets come from env and are never logged.
const HOSTS = { sandbox: 'https://sandbox.plaid.com', production: 'https://production.plaid.com' };

export const plaidReady = () => Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET && HOSTS[process.env.PLAID_ENV]);

// Test hook: replaces the HTTP call (null restores fetch).
let caller = null;
export const setPlaidCaller = (fn) => {
  caller = fn;
};

async function call(path, body) {
  if (caller) return caller(path, body);
  const res = await fetch(HOSTS[process.env.PLAID_ENV] + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: process.env.PLAID_CLIENT_ID, secret: process.env.PLAID_SECRET, ...body }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Keep only Plaid's error code; never the request (it holds the secret) or the access token.
    throw Object.assign(new Error(`Plaid error ${data.error_code ?? res.status}`), { plaidCode: data.error_code ?? null });
  }
  return data;
}

export const createLinkToken = (userId) =>
  call('/link/token/create', {
    client_name: 'Family Finance Tracker',
    language: 'en',
    country_codes: ['US'],
    user: { client_user_id: userId },
    products: ['transactions'],
    account_filters: { depository: { account_subtypes: ['checking', 'savings'] } },
  });

export const exchangePublicToken = (publicToken) => call('/item/public_token/exchange', { public_token: publicToken });
export const syncTransactions = (accessToken, cursor) =>
  call('/transactions/sync', { access_token: accessToken, ...(cursor ? { cursor } : {}), count: 100 });
export const removeItem = (accessToken) => call('/item/remove', { access_token: accessToken });
