// Reads a bank statement PDF in the browser and returns the money-in rows as CSV text for the upload route.
// Works for statements laid out as a table (TRANS DATE, NARRATION, DEBIT, CREDIT, BALANCE), found by the column headings' positions.
// Only the date, description and credit amount of money-in rows are kept; nothing else leaves the phone.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAY = /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?$/;

// pages: [[{ str, x, y }]] text pieces with their positions. Pure, so it can be tested without a PDF.
export function creditsFromPages(pages) {
  const rows = [];
  let cols = null; // [{ name, x }] sorted by x
  let current = null;
  for (const items of pages) {
    const head = items.filter((t) => /^TRANS\.?\s*DATE$/i.test(t.str.trim()));
    let headerY = null;
    if (head.length) {
      headerY = head[0].y;
      const found = items.filter((t) => Math.abs(t.y - headerY) < 3);
      const named = (re) => found.find((t) => re.test(t.str.trim()));
      const date = named(/^TRANS\.?\s*DATE$/i);
      const narration = named(/narration|description|details|particulars/i);
      const debit = named(/^debit/i);
      const credit = named(/^credit/i);
      const next = (after) => found.filter((t) => t.x > after.x).sort((a, b) => a.x - b.x)[0];
      if (date && narration && credit) {
        const all = [
          { name: 'date', x: date.x },
          { name: 'narration', x: narration.x },
          ...(debit ? [{ name: 'debit', x: debit.x }] : []),
          { name: 'credit', x: credit.x },
        ];
        const after = next(credit);
        if (after) all.push({ name: 'other', x: after.x });
        cols = all.sort((a, b) => a.x - b.x);
      }
    }
    if (!cols) continue;
    const colOf = (x) => {
      let hit = cols[0];
      for (const c of cols) if (x >= c.x - 8) hit = c;
      return hit.name;
    };
    const body = items
      .filter((t) => t.str.trim() && t.y > 60 && (headerY === null || Math.abs(t.y - headerY) >= 3))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    for (const t of body) {
      const name = colOf(t.x);
      const text = t.str.trim();
      if (name === 'date' && DAY.test(text)) {
        current = { day: text, year: '', narration: [], credit: [] };
        rows.push(current);
      } else if (!current) continue;
      else if (name === 'date' && /^\d{4}$/.test(text)) current.year = text;
      else if (name === 'narration') current.narration.push(text);
      else if (name === 'credit') current.credit.push(text);
    }
  }
  const out = [];
  for (const r of rows) {
    const m = r.day.match(DAY);
    const month = MONTHS.findIndex((n) => n.startsWith(m[1].toLowerCase().slice(0, 3)));
    const amount = Number(r.credit.join('').replace(/[^\d.]/g, ''));
    if (month < 0 || !r.year || !amount) continue;
    const date = `${r.year}-${String(month + 1).padStart(2, '0')}-${String(Number(m[2])).padStart(2, '0')}`;
    out.push({ date, description: r.narration.join(' ').replace(/\s+/g, ' ').trim().slice(0, 300), amount: Math.round(amount * 100) / 100 });
  }
  return out;
}

const csvCell = (v) => `"${String(v).replace(/"/g, '""')}"`;
export const toCsv = (rows) => ['Date,Description,Credit', ...rows.map((r) => [r.date, csvCell(r.description), r.amount.toFixed(2)].join(','))].join('\n');

// Loads the PDF reader only when a PDF is chosen, so the rest of the app stays light.
export async function pdfToCreditsCsv(file) {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.map((t) => ({ str: t.str, x: t.transform[4], y: t.transform[5] })));
  }
  const rows = creditsFromPages(pages);
  return { csv: toCsv(rows), count: rows.length };
}
