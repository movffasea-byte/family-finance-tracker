import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorNote, Loading } from '../components.jsx';
import { useLoad } from '../hooks.js';
import { money, currencySymbol } from '../format.js';
import { suggestionsFor } from '../savingsApps.js';

export const KINDS = [
  ['bill', 'Bill'],
  ['savings', 'Savings'],
  ['goal', 'Goal'],
  ['emergency', 'Emergency'],
  ['spending', 'Spending'],
];
const kindLabel = (k) => KINDS.find(([v]) => v === k)?.[1] ?? k;

export default function Pockets() {
  const { household } = useAuth();
  const isAdmin = household.role === 'admin';
  const base = `/households/${household.id}`;
  const { data, error, loading, reload: reloadPockets } = useLoad(() => api(`${base}/pockets`), [household.id]);
  const pendingLoad = useLoad(() => api(`${base}/pocket-moves?status=pending`), [household.id]);
  const reload = () => {
    reloadPockets();
    pendingLoad.reload();
  };
  const [note, setNote] = useState('');
  const [cover, setCover] = useState(null); // { id, from, amount }

  const [newForm, setNewForm] = useState({ name: '', kind: 'bill', targetAmount: '', deadline: '', heldAt: '' });
  const [moveForm, setMoveForm] = useState({ from: '', to: '', amount: '', note: '' });
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setFormError('');
    setNote('');
    try {
      const result = await fn();
      if (result?.message) setNote(result.message);
      reload();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const create = (e) => {
    e.preventDefault();
    run(async () => {
      await api(`${base}/pockets`, {
        method: 'POST',
        body: {
          name: newForm.name.trim(),
          kind: newForm.kind,
          ...(newForm.targetAmount && { targetAmount: Number(newForm.targetAmount) }),
          ...(newForm.kind === 'goal' && newForm.deadline && { deadline: newForm.deadline }),
          ...(newForm.heldAt.trim() && { heldAt: newForm.heldAt.trim() }),
        },
      });
      setNewForm({ name: '', kind: newForm.kind, targetAmount: '', deadline: '', heldAt: '' });
    });
  };

  const move = (e) => {
    e.preventDefault();
    run(async () => {
      const result = await api(`${base}/pocket-moves`, {
        method: 'POST',
        body: {
          fromPocketId: moveForm.from || null,
          toPocketId: moveForm.to || null,
          amount: Number(moveForm.amount),
          ...(moveForm.note.trim() && { note: moveForm.note.trim() }),
        },
      });
      setMoveForm({ from: '', to: '', amount: '', note: '' });
      return result;
    });
  };

  const coverUp = (e) => {
    e.preventDefault();
    run(async () => {
      const result = await api(`${base}/pocket-moves`, {
        method: 'POST',
        body: { fromPocketId: cover.from || null, toPocketId: cover.id, amount: Number(cover.amount), kind: 'cover' },
      });
      setCover(null);
      return result;
    });
  };

  const setHeldAt = (p) => {
    const value = window.prompt(`Where is the money for ${p.name} kept? Leave empty to clear.`, p.heldAt ?? '');
    if (value === null) return;
    run(() => api(`${base}/pockets/${p.id}`, { method: 'PATCH', body: { heldAt: value.trim() } }));
  };
  const toggleLock = (p) => run(() => api(`${base}/pockets/${p.id}`, { method: 'PATCH', body: { locked: !p.locked } }));
  const decide = (id, action) => run(() => api(`${base}/pocket-moves/${id}/${action}`, { method: 'POST' }));
  const readyAt = (iso) =>
    new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  const archive = (p) => {
    if (!window.confirm(`Archive the pocket "${p.name}"?`)) return;
    run(() => api(`${base}/pockets/${p.id}`, { method: 'DELETE' }));
  };

  const pocketOptions = (
    <>
      <option value="">Ready to assign</option>
      {data?.pockets.map((p) => (
        <option key={p.id} value={p.id}>{p.name}</option>
      ))}
    </>
  );

  return (
    <>
      <h1>Pockets</h1>
      {loading && <Loading />}
      {error && <ErrorNote message={error} onRetry={reload} />}
      {data && (
        <>
          <section aria-label="Ready to assign" className="ready-card">
            <p className="ready-label">Ready to assign</p>
            <p className={`ready-amount ${data.readyToAssign < 0 ? 'neg' : ''}`}>{money(data.readyToAssign)}</p>
            <p className="sub">Money that has come in but has no job yet</p>
          </section>
          <nav className="chips" aria-label="Pocket tools">
            <Link to="/split-rules">Split rules</Link>
            <Link to="/approvals">Approvals</Link>
            <Link to="/bills">Bills</Link>
          </nav>

          {formError && <p className="field-error" role="alert">{formError}</p>}

          {note && <p role="status">{note}</p>}

          {data.pockets.some((p) => p.balance < 0) && (
            <section aria-label="Overspent pockets">
              <h2>Overspent</h2>
              <p className="hint">These pockets are below zero. Cover each one from another pocket or Ready to assign.</p>
              <ul className="rows">
                {data.pockets.filter((p) => p.balance < 0).map((p) => (
                  <li key={p.id} className="row">
                    <div className="row-main">
                      <span>{p.name}</span>
                      <span className="neg">{money(p.balance)}</span>
                    </div>
                    {isAdmin && cover?.id !== p.id && (
                      <button type="button" className="btn-small"
                        onClick={() => setCover({ id: p.id, from: '', amount: String(-p.balance) })}>
                        Cover {money(-p.balance)}
                      </button>
                    )}
                    {isAdmin && cover?.id === p.id && (
                      <form className="budget-form" onSubmit={coverUp}>
                        <label>
                          Cover from
                          <select value={cover.from} onChange={(e) => setCover({ ...cover, from: e.target.value })}>
                            <option value="">Ready to assign</option>
                            {data.pockets.filter((o) => o.id !== p.id).map((o) => (
                              <option key={o.id} value={o.id}>{o.name}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Amount ({currencySymbol()})
                          <input type="number" inputMode="decimal" min="0.01" step="0.01" required value={cover.amount}
                            onChange={(e) => setCover({ ...cover, amount: e.target.value })} />
                        </label>
                        <button type="submit" className="btn-small" disabled={busy}>Cover</button>
                        <button type="button" className="btn-quiet" onClick={() => setCover(null)}>Cancel</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {pendingLoad.data?.moves.length > 0 && (
            <section aria-label="Waiting withdrawals">
              <h2>Waiting withdrawals</h2>
              <ul className="rows">
                {pendingLoad.data.moves.map((m) => {
                  const ready = new Date(m.availableAt) <= new Date();
                  return (
                    <li key={m.id} className="row">
                      <div className="row-main">
                        <span>
                          {m.fromName} → {m.toName}
                          <span className="sub">
                            {ready ? 'Ready to confirm now' : `Ready to confirm ${readyAt(m.availableAt)}`}
                          </span>
                        </span>
                        <span>{money(m.amount)}</span>
                      </div>
                      <div className="budget-form">
                        {isAdmin && (
                          <button type="button" className="btn-small" disabled={busy || !ready} onClick={() => decide(m.id, 'confirm')}>
                            Confirm
                          </button>
                        )}
                        <button type="button" className="btn-quiet" disabled={busy} onClick={() => decide(m.id, 'cancel')}>
                          Cancel
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section>
            <h2>Your pockets</h2>
            {data.pockets.length === 0 ? (
              <Empty>
                No pockets yet.{' '}
                {isAdmin ? 'Add one below, such as Rent or Savings.' : 'An admin can add them.'}
              </Empty>
            ) : (
              <ul className="pgrid">
                {data.pockets.map((p) => {
                  const pct = p.targetAmount ? Math.max(0, Math.min(100, (p.balance / p.targetAmount) * 100)) : null;
                  return (
                    <li key={p.id} className={`pcard pcard-${p.kind}`}>
                      <div className="pcard-head">
                        <span>
                          <Link to={`/pockets/${p.id}`}>{p.name}</Link>
                          <span className="sub">
                            {kindLabel(p.kind)}
                            {p.locked ? ' · Locked' : ''}
                            {p.heldAt ? ` · In ${p.heldAt}` : ''}
                            {p.targetAmount ? ` · target ${money(p.targetAmount)}` : ''}
                          </span>
                        </span>
                        <span className={`pcard-amount ${p.balance < 0 ? 'neg' : ''}`}>{money(p.balance)}</span>
                      </div>
                      {pct !== null && (
                        <div className="bar" role="img" aria-label={`${Math.round(pct)}% of target for ${p.name}`}>
                          <span style={{ width: `${pct}%` }} />
                        </div>
                      )}
                      {isAdmin && (
                        <div className="pcard-actions">
                          <button type="button" className="btn-quiet" disabled={busy} onClick={() => toggleLock(p)}
                            aria-label={`${p.locked ? 'Unlock' : 'Lock'} ${p.name}`}>
                            {p.locked ? 'Unlock' : 'Lock'}
                          </button>
                          <button type="button" className="btn-quiet" disabled={busy} onClick={() => setHeldAt(p)}
                            aria-label={`Set where ${p.name} is kept`}>
                            Where
                          </button>
                          <button type="button" className="btn-quiet" disabled={busy} onClick={() => archive(p)}
                            aria-label={`Archive ${p.name}`}>
                            Archive
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section>
            <h2>Where to keep savings</h2>
            <p className="sub">
              Examples only. The app has no partnership with any of them and shows no rates, so check current rates
              and that the provider is licensed where you live.
              {household.banks ? ` You told us you use ${household.banks}: ask if it offers a savings or locked account.` : ''}
            </p>
            <ul className="rows">
              {suggestionsFor(household.country).map((s) => (
                <li key={s.name} className="row">
                  <span>
                    {s.name}
                    <span className="sub">{s.note}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="sub">When you pick one, type its name in "Where it lives" on the pocket.</p>
          </section>

          {isAdmin && (
            <>
              <form className="entry" onSubmit={move}>
                <h2>Move money</h2>
                <label>
                  From
                  <select value={moveForm.from} onChange={(e) => setMoveForm({ ...moveForm, from: e.target.value })}>
                    {pocketOptions}
                  </select>
                </label>
                {data.pockets.find((p) => p.id === moveForm.from)?.locked && (
                  <p className="hint">
                    This pocket is locked. Money moved out waits 24 hours before you can confirm it.
                  </p>
                )}
                <label>
                  To
                  <select value={moveForm.to} onChange={(e) => setMoveForm({ ...moveForm, to: e.target.value })}>
                    {pocketOptions}
                  </select>
                </label>
                <label>
                  Amount ({currencySymbol()})
                  <input type="number" inputMode="decimal" min="0.01" step="0.01" required value={moveForm.amount}
                    onChange={(e) => setMoveForm({ ...moveForm, amount: e.target.value })} />
                </label>
                <label>
                  Note
                  <input maxLength={200} value={moveForm.note}
                    onChange={(e) => setMoveForm({ ...moveForm, note: e.target.value })} />
                </label>
                <button type="submit" className="btn" disabled={busy}>{busy ? 'Moving…' : 'Move money'}</button>
              </form>

              <form className="entry" onSubmit={create}>
                <h2>New pocket</h2>
                <label>
                  Name
                  <input required maxLength={60} value={newForm.name}
                    onChange={(e) => setNewForm({ ...newForm, name: e.target.value })} />
                </label>
                <label>
                  Kind
                  <select value={newForm.kind} onChange={(e) => setNewForm({ ...newForm, kind: e.target.value })}>
                    {KINDS.map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                </label>
                {newForm.kind === 'goal' && (
                  <label>
                    Deadline (optional)
                    <input type="date" value={newForm.deadline}
                      onChange={(e) => setNewForm({ ...newForm, deadline: e.target.value })} />
                  </label>
                )}
                <label>
                  Target ({currencySymbol()}, optional)
                  <input type="number" inputMode="decimal" min="0.01" step="0.01" value={newForm.targetAmount}
                    onChange={(e) => setNewForm({ ...newForm, targetAmount: e.target.value })} />
                </label>
                <label>
                  Where it lives (optional)
                  <input maxLength={80} placeholder="e.g. GTBank savings" value={newForm.heldAt}
                    onChange={(e) => setNewForm({ ...newForm, heldAt: e.target.value })} />
                </label>
                <button type="submit" className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add pocket'}</button>
              </form>
            </>
          )}
        </>
      )}
    </>
  );
}
