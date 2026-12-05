// Currencies a household can use. All have 2 minor-unit decimals, which is what split.js and
// bills.js assume. A currency with 0 or 3 decimals (JPY, KWD) needs those two files changed first.
export const CURRENCIES = ['NGN', 'GHS', 'KES', 'ZAR', 'USD', 'GBP', 'EUR'];
export const DEFAULT_CURRENCY = 'NGN';
