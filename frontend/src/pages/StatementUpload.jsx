import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { pdfToCreditsCsv } from '../pdfStatement.js';

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

// Admin-only: read money-in rows from a bank statement saved as CSV. Nothing is stored except the proposed deposits.
export default function StatementUpload() {
  const { household } = useAuth();
  const [file, setFile] = useState(null);
  const [since, setSince] = useState(daysAgo(31));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [mapping, setMapping] = useState(null); // { headers, headerRow, date, credit, description }

  const send = async (map) => {
    setBusy(true);
    setNote('');
    setError('');
    try {
      let csv;
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
        const read = await pdfToCreditsCsv(file);
        if (!read.count) throw new Error('No money-in rows were found in that PDF. If it is a different layout, send a CSV or tell me the bank.');
        csv = read.csv;
      } else csv = await file.text();
      const body = { csv, since };
      if (map) body.mapping = { headerRow: map.headerRow, date: map.date, credit: map.credit, description: map.description };
      const res = await api(`/households/${household.id}/bank/statement`, { method: 'POST', body });
      setMapping(null);
      const parts = [`${res.added} new deposit(s) to review in Approvals.`];
      if (res.skippedAsRepeats) parts.push(`${res.skippedAsRepeats} already seen.`);
      if (res.skippedAsOld) parts.push(`${res.skippedAsOld} older than ${since}.`);
      if (!res.found && !res.skippedAsOld) parts.push('No money-in rows were found.');
      setNote(parts.join(' '));
    } catch (err) {
      if (err.status === 422 && err.data?.headers) {
        setMapping({ headers: err.data.headers, headerRow: err.data.headerRow, date: 0, credit: 0, description: -1 });
        setError(err.message);
      } else setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (!file) return setError('Choose a statement file first.');
    send(mapping);
  };

  const pick = (key) => (e) => setMapping((m) => ({ ...m, [key]: Number(e.target.value) }));

  return (
    <section className="panel">
      <h2>Upload a statement</h2>
      <p className="sub">
        For banks without a live link. Download a statement (PDF or CSV) from your bank, choose it here, and the money coming in shows up
        in Approvals. Uploading again later is safe: deposits already seen are skipped. Amounts are read as {household.currency}.
      </p>
      <form onSubmit={submit} className="stack">
        <label>
          Statement file (PDF or CSV)
          <input type="file" accept=".pdf,.csv,.txt,application/pdf,text/csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setMapping(null); setNote(''); setError(''); }} />
        </label>
        <label>
          Only deposits from
          <input type="date" value={since} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setSince(e.target.value)} required />
        </label>
        {mapping && (
          <>
            <label>
              Date column
              <select value={mapping.date} onChange={pick('date')}>
                {mapping.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
              </select>
            </label>
            <label>
              Money in column
              <select value={mapping.credit} onChange={pick('credit')}>
                {mapping.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
              </select>
            </label>
            <label>
              Description column
              <select value={mapping.description} onChange={pick('description')}>
                <option value={-1}>None</option>
                {mapping.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
              </select>
            </label>
          </>
        )}
        {error && <p className="field-error" role="alert">{error}</p>}
        {note && <p className="status" role="status">{note}</p>}
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Reading…' : 'Read statement'}</button>
      </form>
    </section>
  );
}
