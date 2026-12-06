// Suggestions for where a family can keep savings, by country. Examples only: no partnerships and no
// rates, because rates change often. Names, not links, until each official site has been confirmed.
export const COUNTRY_OPTIONS = [
  { code: 'US', label: 'United States' },
  { code: 'NG', label: 'Nigeria' },
  { code: 'GH', label: 'Ghana' },
  { code: 'KE', label: 'Kenya' },
  { code: 'ZA', label: 'South Africa' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'ZZ', label: 'Somewhere else' },
];

const OWN_BANK = {
  name: 'A separate savings account at your own bank',
  note: 'Open one just for this goal, so it is easy to see and hard to spend by accident.',
};

export const SAVINGS_APPS = {
  US: [
    { name: 'Ally', note: 'Savings buckets: split one account into up to 10 goals, and move spare checking money in on a schedule.' },
    { name: 'SoFi', note: 'Vaults: up to 20 goal buckets inside one savings account.' },
    { name: 'Marcus', note: 'A simple high-yield savings account with no buckets. Good for one goal, such as an emergency fund.' },
    { name: 'Capital One 360 and Discover', note: 'Both appear on 2026 high-yield lists. Ask what goal features they have.' },
    OWN_BANK,
  ],
  NG: [
    { name: 'Cowrywise', note: 'Goal savings with automatic transfers from a linked bank account. Goal plans can have a minimum lock-in.' },
    { name: 'PiggyVest', note: 'Automatic daily, weekly or monthly saving, target savings for goals, and SafeLock for time-locked savings.' },
    { name: 'Kuda', note: 'A piggybank that stays locked until you break it, plus automatic savings.' },
    { name: 'Carbon', note: 'Safelock to lock money for a set period, and Goals savings on a schedule.' },
    OWN_BANK,
  ],
};

// Anything else gets the plain bank suggestion.
export const suggestionsFor = (country) => SAVINGS_APPS[country] ?? [OWN_BANK];
