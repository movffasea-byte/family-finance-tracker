import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote, Loading } from '../components.jsx';
import { useLoad } from '../hooks.js';

const LINK_SRC = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';

function loadPlaid() {
  if (window.Plaid) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = LINK_SRC;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the bank connection tool. Check your connection.'));
    document.head.appendChild(s);
  });
}

// Admin-only, read-only bank link: the app only reads deposits and never moves money.
export default function BankConnect() {
  const { household } = useAuth();
  const base = `/households/${household.id}/bank`;
  const { data, error, loading, reload } = useLoad(() => api(base), [household.id]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [actionError, setActionError] = useState('');

  const run = async (fn) => {
    setBusy(true);
    setNote('');
    setActionError('');
    try {
      await fn();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy(false);
      reload();
    }
  };

  const connect = () =>
    run(async () => {
      const [{ linkToken }] = await Promise.all([api(`${base}/link-token`, { method: 'POST' }), loadPlaid()]);
      await new Promise((resolve, reject) => {
        const handler = window.Plaid.create({
          token: linkToken,
          onSuccess: async (publicToken, metadata) => {
            try {
              const res = await api(`${base}/connections`, {
                method: 'POST',
                body: { publicToken, institutionName: metadata?.institution?.name?.slice(0, 120) },
              });
              setNote(res.proposed ? `Connected. ${res.proposed} deposit(s) to review in Approvals.` : 'Connected. New deposits will show up in Approvals.');
              resolve();
            } catch (err) {
              reject(err);
            }
          },
          onExit: () => resolve(),
        });
        handler.open();
      });
    });

  const sync = () =>
    run(async () => {
      const res = await api(`${base}/sync`, { method: 'POST' });
      setNote(res.proposed ? `${res.proposed} new deposit(s) to review in Approvals.` : 'No new deposits.');
    });

  const disconnect = (c) => {
    if (!window.confirm(`Disconnect ${c.institutionName ?? 'this bank'}? The app will stop reading deposits.`)) return;
    return run(() => api(`${base}/connections/${c.id}`, { method: 'DELETE' }));
  };

  return (
    <section className="panel">
      <h2>Bank deposits</h2>
      <p className="sub">Read-only. The app sees incoming deposits so you can approve them as income. It can never move money.</p>
      {loading && <Loading />}
      {error && <ErrorNote message={error} onRetry={reload} />}
      {actionError && <p className="field-error" role="alert">{actionError}</p>}
      {note && <p className="status" role="status">{note}</p>}
      {data && !data.configured && <p className="status">The bank link is not set up on the server yet.</p>}
      {data && data.connections.length > 0 && (
        <ul className="rows">
          {data.connections.map((c) => (
            <li key={c.id} className="row">
              <div className="row-main">
                <span>
                  {c.institutionName ?? 'Bank'}
                  <span className="sub">
                    {c.status === 'needs_relink'
                      ? 'Needs to be reconnected'
                      : c.lastSyncedAt ? `Checked ${new Date(c.lastSyncedAt).toLocaleString()}` : 'Not checked yet'}
                  </span>
                </span>
              </div>
              <div className="budget-form">
                <button type="button" className="btn-small" disabled={busy || c.status !== 'active'} onClick={sync}>Check now</button>
                <button type="button" className="btn-quiet" disabled={busy} onClick={() => disconnect(c)}>Disconnect</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data?.configured && (
        <button type="button" className="btn" disabled={busy} onClick={connect}>
          {busy ? 'Working…' : data.connections.length ? 'Connect another bank' : 'Connect your bank'}
        </button>
      )}
    </section>
  );
}
