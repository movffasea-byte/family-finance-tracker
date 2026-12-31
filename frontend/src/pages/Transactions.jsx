import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorNote, Loading } from '../components.jsx';
import { useLoad } from '../hooks.js';
import { money, shortDate, currencySymbol } from '../format.js';
import SplitSheet from '../SplitSheet.jsx';

const today = () => new Date().toISOString().slice(0, 10);
const blank = () => ({ type: 'expense', amount: '', categoryId: '', pocketId: '', description: '', occurredOn: today() });

export default function Transactions() {
  const { household, user } = useAuth();
  const canChange = (t) => household.role === 'admin' || t.createdBy === user?.id;
  const base = `/households/${household.id}`;
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState(blank);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [splitFor, setSplitFor] = useState(null);
  const [params] = useSearchParams();
  const [adding, setAdding] = useState(params.has('add'));
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('');

  const cats = useLoad(() => api(`${base}/categories`), [household.id]);
  const txs = useLoad(
    () => api(`${base}/transactions?limit=100${filter ? `&type=${filter}` : ''}`),
    [household.id, filter],
  );
  const pockets = useLoad(() => api(`${base}/pockets`), [household.id]);
  const catName = (id) => cats.data?.categories.find((c) => c.id === id)?.name;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const created = await api(`${base}/transactions`, {
        method: 'POST',
        body: {
          type: form.type,
          amount: Number(form.amount),
          occurredOn: form.occurredOn,
          ...(form.categoryId && { categoryId: form.categoryId }),
          ...(form.type === 'expense' && form.pocketId && { pocketId: form.pocketId }),
          ...(form.description.trim() && { description: form.description.trim() }),
        },
      });
      setForm({ ...blank(), type: form.type });
      setAdding(false);
      if (form.type === 'income') setSplitFor({ id: created.transaction.id, amount: created.transaction.amount });
      txs.reload();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this transaction?')) return;
    try {
      await api(`${base}/transactions/${id}`, { method: 'DELETE' });
      txs.reload();
    } catch (err) {
      setFormError(err.message);
    }
  };

  return (
    <>
      <h1>Transactions</h1>

      {!adding && (
        <button type="button" className="btn" onClick={() => setAdding(true)}>Add a transaction</button>
      )}
      {adding && <form className="entry" onSubmit={submit}>
        <div className="seg" role="group" aria-label="Type">
          {['expense', 'income'].map((t) => (
            <button key={t} type="button" aria-pressed={form.type === t}
              onClick={() => setForm({ ...form, type: t })}>
              {t === 'expense' ? 'Expense' : 'Income'}
            </button>
          ))}
        </div>
        <label>
          Amount ({currencySymbol()})
          <input type="number" inputMode="decimal" min="0.01" step="0.01" required value={form.amount}
            onChange={set('amount')} />
        </label>
        <label>
          Category
          <select value={form.categoryId} onChange={set('categoryId')}>
            <option value="">No category</option>
            {cats.data?.categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {cats.data?.categories.length === 0 && (
            <span className="hint">No categories yet. <Link to="/budgets">Add one under Budgets</Link>.</span>
          )}
        </label>
        {form.type === 'expense' && (
          <label>
            Paid from
            <select value={form.pocketId} onChange={set('pocketId')}>
              <option value="">Ready to assign (no pocket)</option>
              {pockets.data?.pockets.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Note
          <input maxLength={300} value={form.description} onChange={set('description')} />
        </label>
        <label>
          Date
          <input type="date" required value={form.occurredOn} onChange={set('occurredOn')} />
        </label>
        {formError && <p className="field-error" role="alert">{formError}</p>}
        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'Saving…' : `Add ${form.type}`}
        </button>
        <button type="button" className="btn-quiet" onClick={() => { setAdding(false); setFormError(''); }}>Cancel</button>
      </form>}

      {splitFor && <SplitSheet income={splitFor} onDone={() => setSplitFor(null)} />}

      <div className="seg seg-filter" role="group" aria-label="Filter">
        {[['', 'All'], ['expense', 'Expenses'], ['income', 'Income']].map(([v, label]) => (
          <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(v)}>
            {label}
          </button>
        ))}
      </div>

      <div className="tools">
        <input type="search" placeholder="Search notes, categories, pockets" aria-label="Search transactions"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <input type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} />
        {(search || month) && <button type="button" className="btn-quiet" onClick={() => { setSearch(''); setMonth(''); }}>Clear</button>}
      </div>

      {txs.loading && <Loading />}
      {txs.error && <ErrorNote message={txs.error} onRetry={txs.reload} />}
      {txs.data && txs.data.transactions.length === 0 && <Empty>Nothing recorded yet. Add your first transaction above.</Empty>}
      {txs.data && txs.data.transactions.length > 0 && (() => {
        const q = search.trim().toLowerCase();
        const shown = txs.data.transactions.filter((t) => {
          if (month && !t.occurredOn.startsWith(month)) return false;
          if (!q) return true;
          return [t.description, catName(t.categoryId), t.pocketName, t.createdByName].some((v) => v && v.toLowerCase().includes(q));
        });
        if (!shown.length) return <Empty>Nothing matches. Clear the search or pick another month.</Empty>;
        return (
          <>
            <ul className="rows">
              {shown.map((t) => (
                <li key={t.id} className="row tx">
                  <span className={`avatar ${t.type === 'income' ? 'avatar-in' : ''}`} aria-hidden="true">
                    {(t.description || catName(t.categoryId) || (t.type === 'income' ? 'I' : 'E')).charAt(0).toUpperCase()}
                  </span>
                  <div className="tx-body">
                    <div className="tx-top">
                      <span className="tx-title">{t.description || catName(t.categoryId) || (t.type === 'income' ? 'Income' : 'Expense')}</span>
                      <span className={`tx-amt ${t.type === 'income' ? 'pos' : 'neg'}`}>
                        {t.type === 'income' ? '+' : '−'}{money(t.amount)}
                      </span>
                    </div>
                    <div className="tx-meta">
                      <span className="sub">
                        {shortDate(t.occurredOn)}
                        {catName(t.categoryId) && t.description ? ` · ${catName(t.categoryId)}` : ''}
                        {t.pocketName ? ` · from ${t.pocketName}` : ''}
                        {t.createdByName ? ` · ${t.createdByName}` : ''}
                      </span>
                      {canChange(t) && (
                        <button type="button" className="tx-del" onClick={() => remove(t.id)}
                          aria-label={`Delete transaction of ${money(t.amount)}`}>
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {txs.data.transactions.length >= 100 && <p className="hint">Showing the latest 100.</p>}
          </>
        );
      })()}
    </>
  );
}
