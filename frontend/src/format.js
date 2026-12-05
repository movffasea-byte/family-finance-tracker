// The active household's currency. AuthProvider sets it whenever the household changes.
let currency = 'NGN';
let formatter = null;

export const CURRENCY_OPTIONS = [
  { code: 'NGN', label: 'Nigerian naira (NGN)' },
  { code: 'GHS', label: 'Ghanaian cedi (GHS)' },
  { code: 'KES', label: 'Kenyan shilling (KES)' },
  { code: 'ZAR', label: 'South African rand (ZAR)' },
  { code: 'USD', label: 'US dollar (USD)' },
  { code: 'GBP', label: 'British pound (GBP)' },
  { code: 'EUR', label: 'Euro (EUR)' },
];

export const setCurrency = (code) => {
  if (!code || code === currency) return;
  currency = code;
  formatter = null;
};

const getFormatter = () => {
  formatter ??= new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 });
  return formatter;
};

export const money = (n) => getFormatter().format(n ?? 0);

// Just the symbol, for form labels such as "Amount (₦)" or "Amount ($)".
export const currencySymbol = () =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
    .formatToParts(0)
    .find((p) => p.type === 'currency')?.value ?? currency;

export const monthName = (month, year) =>
  new Date(year, month - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });

export const shortDate = (iso) =>
  new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
