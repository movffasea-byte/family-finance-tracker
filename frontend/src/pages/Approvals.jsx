import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorNote, Loading } from '../components.jsx';
import { useLoad } from '../hooks.js';
import { money } from '../format.js';

export default function Approvals() {
  const { household, user } = useAuth();
  const isAdmin = household.role === 'admin';
  const base = `/households/${household.id}`;
  const { data, error, loading, reload } = useLoad(() => api(`${base}/allocations?status=proposed`), [household.id]);
  const done = useLoad(() => api(`${base}/allocations?status=approved&limit=10`), [household.id]);
  const deposits = useLoad(() => (isAdmin ? api(`${base}/bank/deposits`) : Promise.resolve(null)), [household.id]);
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [copied, setCopied] = useState('');

  const toMove = (done.data?.allocations ?? []).filter((a) => a.lines.some((l) => !l.movedAt));

  const mark = async (a, l, undo) => {
    const key = `${a.id}:${l.pocketId}`;
    setBusyId(key);
    setActionError('');
    try {
      await api(`${base}/allocations/${a.id}/lines/${l.pocketId}/moved`, { method: undo ? 'DELETE' : 'POST' });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
      done.reload();
    }
  };

  const copy = async (a, l) => {
    try {
      await navigator.clipboard.writeText(String(l.amount));
      setCopied(`${a.id}:${l.pocketId}`);
    } catch {
      setActionError('Could not copy. Select the amount and copy it by hand.');
    }
  };

  const decide = async (id, action) => {
    setBusyId(id);
    setActionError('');
    try {
      await api(`${base}/allocations/${id}/${action}`, { method: 'POST' });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
      reload();
    }
  };

  // A deposit that names you (two parts of your name) is probably money moved between your own accounts.
  const nameParts = (user?.name ?? '').toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
  const looksOwn = (d) => {
    const text = (d.description ?? '').toLowerCase();
    return nameParts.length >= 2 && nameParts.filter((w) => text.includes(w)).length >= 2;
  };
  const dismissOwn = async () => {
    const mine = deposits.data.deposits.filter(looksOwn);
    if (!window.confirm(`Dismiss ${mine.length} deposit(s) that look like transfers from your own accounts? They will not count as income.`)) return;
    setActionError('');
    try {
      for (const d of mine) await api(`${base}/bank/deposits/${d.id}/dismiss`, { method: 'POST' });
    } catch (err) {
      setActionError(err.message);
    } finally {
      deposits.reload();
    }
  };

  const decideDeposit = async (id, action) => {
    setBusyId(id);
    setActionError('');
    try {
      await api(`${base}/bank/deposits/${id}/${action}`, { method: 'POST' });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
      deposits.reload();
    }
  };

  return (
    <>
      <h1>Approvals</h1>
      {deposits.data && deposits.data.deposits.length > 0 && (
        <section>
          <h2>New deposits</h2>
          <p className="sub">Read from the bank. Approve to add it as income, then split it.</p>
          {deposits.data.deposits.some(looksOwn) && (
            <button type="button" className="btn-quiet" onClick={dismissOwn}>
              Dismiss {deposits.data.deposits.filter(looksOwn).length} that look like your own transfers
            </button>
          )}
          <ul className="rows">
            {deposits.data.deposits.map((d) => (
              <li key={d.id} className="row">
                <div className="row-main">
                  <span>{d.description ?? 'Deposit'}<span className="sub">{d.occurredOn}{looksOwn(d) ? ' · Looks like your own account' : ''}</span></span>
                  <span>{money(d.amount)}</span>
                </div>
                <div className="budget-form">
                  <button type="button" className="btn-small" disabled={busyId === d.id} onClick={() => decideDeposit(d.id, 'approve')}>Approve as income</button>
                  <button type="button" className="btn-quiet" disabled={busyId === d.id} onClick={() => decideDeposit(d.id, 'dismiss')}>Dismiss</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {loading && <Loading />}
      {error && <ErrorNote message={error} onRetry={reload} />}
      {actionError && <p className="field-error" role="alert">{actionError}</p>}
      {data && data.allocations.length === 0 && <Empty>No splits are waiting for approval.</Empty>}
      {data && data.allocations.length > 0 && (
        <ul className="rows">
          {data.allocations.map((a) => (
            <li key={a.id} className="row">
              <div className="row-main">
                <span>
                  {a.incomeAmount != null ? `Split of ${money(a.incomeAmount)} income` : 'Split'}
                  <span className="sub">
                    Proposed by {a.createdByName}
                    {a.incomeDescription ? ` · ${a.incomeDescription}` : ''}
                  </span>
                </span>
                <span>{money(a.lines.reduce((s, l) => s + l.amount, 0))}</span>
              </div>
              <ul className="rows">
                {a.lines.map((l) => (
                  <li key={l.pocketId} className="row row-main">
                    <span>{l.pocketName}</span>
                    <span>{money(l.amount)}</span>
                  </li>
                ))}
              </ul>
              {isAdmin && (
                <div className="budget-form">
                  <button type="button" className="btn-small" disabled={busyId === a.id}
                    onClick={() => decide(a.id, 'approve')}>Approve</button>
                  <button type="button" className="btn-quiet" disabled={busyId === a.id}
                    onClick={() => decide(a.id, 'discard')}>Discard</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <h2>Move it in your bank</h2>
      {done.loading && <Loading />}
      {done.error && <ErrorNote message={done.error} onRetry={done.reload} />}
      {done.data && toMove.length === 0 && <Empty>Nothing to move. Approved splits show up here until you tick each transfer.</Empty>}
      {toMove.map((a) => (
        <section key={a.id}>
          <p className="sub">
            {a.incomeAmount != null ? `Split of ${money(a.incomeAmount)}` : 'Split'}
            {a.incomeDescription ? ` · ${a.incomeDescription}` : ''}
            {' · approved'}
          </p>
          <ul className="rows">
            {a.lines.map((l) => {
              const key = `${a.id}:${l.pocketId}`;
              return (
                <li key={l.pocketId} className="row">
                  <div className="row-main">
                    <span>
                      {l.pocketName}
                      <span className="sub">
                        {l.heldAt ? `Keep in ${l.heldAt}` : 'No bank or app set for this pocket'}
                        {l.movedAt ? ` · Done by ${l.movedByName ?? 'a member'}` : ''}
                      </span>
                    </span>
                    <span>{money(l.amount)}</span>
                  </div>
                  <div className="budget-form">
                    <button type="button" className="btn-quiet" onClick={() => copy(a, l)}
                      aria-label={`Copy amount for ${l.pocketName}`}>
                      {copied === key ? 'Copied' : 'Copy amount'}
                    </button>
                    {!l.movedAt && (
                      <button type="button" className="btn-small" disabled={busyId === key} onClick={() => mark(a, l, false)}>
                        Mark as done
                      </button>
                    )}
                    {l.movedAt && isAdmin && (
                      <button type="button" className="btn-quiet" disabled={busyId === key} onClick={() => mark(a, l, true)}>
                        Undo
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
