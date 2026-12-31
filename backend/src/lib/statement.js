// Reads a bank statement saved as CSV and returns the money-in rows. Pure: no database, no network.
// Banks name their columns differently, so columns are found by header words, and the caller can override them.

const MAX_ROWS = 5000;

export function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const first = clean.split(/\r?\n/).slice(0, 20).join('\n');
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of first) if (ch in counts) counts[ch] += 1;
  const delim = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];

  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      if (rows.length > MAX_ROWS + 50) break;
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// Returns YYYY-MM-DD or null. Day first (dd/mm/yyyy) unless the numbers say otherwise.
export function parseDate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let y; let m; let d;
  let r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (r) [y, m, d] = [r[1], r[2], r[3]];
  else if ((r = s.match(/^(\d{1,2})[-/. ]([A-Za-z]{3})[a-z]*[-/. ,]*(\d{2,4})/))) {
    d = r[1]; m = MONTHS[r[2].toLowerCase()]; y = r[3];
  } else if ((r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    [d, m, y] = [r[1], r[2], r[3]];
    if (Number(m) > 12 && Number(d) <= 12) [d, m] = [m, d];
  } else return null;
  y = Number(y); m = Number(m); d = Number(d);
  if (y < 100) y += 2000;
  if (!m || m > 12 || !d || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}

// Returns a number (two decimals) or null. Handles 1,234.50  ₦1 234,50?  (500.00)  NGN 2,000
export function parseMoney(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (/,\d{2}$/.test(s) && !/\./.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,50
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n) || n > 1e12) return null;
  return Math.round(n * 100) / 100 * (neg ? -1 : 1);
}

const HEADS = {
  date: /date/i,
  description: /narration|description|details|remark|particular|reference|memo/i,
  credit: /credit|money in|paid in|deposit|\bcr\b/i,
  debit: /debit|money out|paid out|withdraw|\bdr\b/i,
  amount: /^(transaction )?amount$/i,
  type: /^(type|dr\/cr|cr\/dr|txn type|transaction type)$/i,
};

function findColumns(header) {
  const find = (re, skip = []) => header.findIndex((h, i) => !skip.includes(i) && re.test(h));
  const date = (() => {
    const i = header.findIndex((h) => /(transaction|trans|post)[a-z ]*date/i.test(h));
    return i >= 0 ? i : find(HEADS.date);
  })();
  const credit = find(HEADS.credit, [date]);
  const debit = find(HEADS.debit, [date, credit]);
  const amount = find(HEADS.amount, [date]);
  const type = find(HEADS.type, [date]);
  const description = find(HEADS.description, [date, credit, debit]);
  return { date, description, credit, debit, amount, type };
}

// Finds the header row (statements often have a few lines of account details above it).
function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 25); i += 1) {
    const cols = findColumns(rows[i]);
    if (cols.date >= 0 && (cols.credit >= 0 || cols.amount >= 0)) return { index: i, cols };
  }
  return null;
}

// options: { mapping?: { headerRow, date, description, credit }, since?: 'YYYY-MM-DD' }
// Returns { deposits: [{ amount, date, description }], headers, headerRow, total, old } or { needsMapping, headers, headerRow }.
export function readStatement(text, options = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { error: 'That file looks empty.' };
  if (rows.length > MAX_ROWS) return { error: `That statement has more than ${MAX_ROWS} rows. Upload a shorter period.` };

  let headerRow; let cols;
  const map = options.mapping;
  if (map) {
    headerRow = map.headerRow ?? 0;
    cols = { date: map.date, description: map.description ?? -1, credit: map.credit, debit: -1, amount: -1, type: -1 };
  } else {
    const found = findHeader(rows);
    if (!found) {
      const guess = rows.findIndex((r) => r.filter(Boolean).length >= 3);
      const idx = guess < 0 ? 0 : guess;
      return { needsMapping: true, headers: rows[idx], headerRow: idx };
    }
    headerRow = found.index;
    cols = found.cols;
  }
  const headers = rows[headerRow];

  const deposits = [];
  let old = 0;
  for (const r of rows.slice(headerRow + 1)) {
    const date = parseDate(r[cols.date]);
    if (!date) continue;
    let amount = null;
    if (cols.credit >= 0 && cols.credit !== cols.amount) {
      const v = parseMoney(r[cols.credit]);
      amount = v && v > 0 ? v : null;
    } else if (cols.amount >= 0) {
      const v = parseMoney(r[cols.amount]);
      if (cols.type >= 0) amount = /^(cr|credit)/i.test(String(r[cols.type]).trim()) && v ? Math.abs(v) : null;
      else amount = v && v > 0 ? v : null;
    }
    if (!amount) continue;
    if (options.since && date < options.since) { old += 1; continue; }
    const description = (cols.description >= 0 ? r[cols.description] : '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
    deposits.push({ amount, date, description });
  }
  return { deposits, headers, headerRow, old };
}
