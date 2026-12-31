import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorNote, Loading, MonthNav } from '../components.jsx';
import { currentPeriod, useLoad } from '../hooks.js';
import { money, shortDate } from '../format.js';
import { newYearSeason } from '../season.js';

export default function Dashboard() {
  const { household, user } = useAuth();
  const [period, setPeriod] = useState(currentPeriod);
  const { data, error, loading, reload } = useLoad(
    () => api(`/households/${household.id}/summary?month=${period.month}&year=${period.year}`),
    [household.id, period.month, period.year],
  );

  const waiting = useLoad(
    () => (household.role === 'admin' ? api(`/households/${household.id}/allocations?status=proposed`) : Promise.resolve(null)),
    [household.id],
  );
  const bills = useLoad(() => api(`/households/${household.id}/bills/upcoming?days=14`), [household.id]);
  const isAdmin = household.role === 'admin';
  const base = `/households/${household.id}`;
  const deposits = useLoad(() => (isAdmin ? api(`${base}/bank/deposits`) : Promise.resolve(null)), [household.id]);
  const pockets = useLoad(() => api(`${base}/pockets`), [household.id]);
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositError, setDepositError] = useState('');
  const newDeposits = deposits.data?.deposits ?? [];
  const approveDeposit = async (id) => {
    setDepositBusy(true);
    setDepositError('');
    try {
      await api(`${base}/bank/deposits/${id}/approve`, { method: 'POST' });
      reload();
    } catch (err) {
      setDepositError(err.message);
    } finally {
      setDepositBusy(false);
      deposits.reload();
    }
  };
  const pending = waiting.data?.allocations.length ?? 0;
  const hour = new Date().getHours();
  const season = newYearSeason();
  const greeting = season.active ? 'Happy New Year' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const dueBills = bills.data?.bills ?? [];
  const uncovered = dueBills.filter((b) => !b.funded).length;

  const budgeted = data?.categories.filter((c) => c.budget != null) ?? [];
  const unbudgeted = data?.categories.filter((c) => c.budget == null && c.spent > 0) ?? [];

  return (
    <>
      <h1 className="greeting">{greeting}, {user.name.split(' ')[0]}</h1>
      {newDeposits.length > 0 && (
        <section className="deposit-card" aria-label="New deposit">
          <p className="deposit-label">New deposit</p>
          <p className="deposit-amount">+{money(newDeposits[0].amount)}</p>
          <p className="deposit-sub">
            {newDeposits[0].description ?? 'Deposit'} · {shortDate(newDeposits[0].occurredOn)}
            {newDeposits.length > 1 && <> · <Link to="/approvals">{newDeposits.length - 1} more</Link></>}
          </p>
          <button type="button" className="deposit-btn" disabled={depositBusy} onClick={() => approveDeposit(newDeposits[0].id)}>
            {depositBusy ? 'Adding…' : 'Approve as income'}
          </button>
          {depositError && <p className="deposit-error" role="alert">{depositError}</p>}
        </section>
      )}
      {season.active && (
        <Link to="/goals" className="ny-card">
          <span className="ny-title">New year, new plan</span>
          <span className="ny-sub">Set a goal for {season.year}</span>
        </Link>
      )}
      <MonthNav period={period} onChange={setPeriod} />
      {loading && <Loading />}
      {error && <ErrorNote message={error} onRetry={reload} />}
      {data && (
        <>
          <section className="balance" aria-label="Month balance">
            <p className="balance-label">Left this month</p>
            <p className={`balance-figure ${data.balance < 0 ? 'neg' : ''}`}>{money(data.balance)}</p>
            <dl className="balance-split">
              <div>
                <dt>Came in</dt>
                <dd>{money(data.income)}</dd>
              </div>
              <div>
                <dt>Went out</dt>
                <dd>{money(data.expense)}</dd>
              </div>
            </dl>
          </section>

          <section className="stats" aria-label="At a glance">
            <div className="stat">
              <p className="stat-label">Ready to assign</p>
              <p className="stat-value">{money(data.readyToAssign)}</p>
              <p className="stat-note">
                {data.readyToAssign > 0 ? <Link to="/pockets">Give it a job →</Link> : 'All of it has a job'}
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">Safe to spend</p>
              <p className={`stat-value ${data.safeToSpend < 0 ? 'neg' : ''}`}>{money(data.safeToSpend)}</p>
              <p className="stat-note">
                About {money(data.safePerDay)} a day, {data.daysLeft} {data.daysLeft === 1 ? 'day' : 'days'} left
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">Bills in 14 days</p>
              <p className="stat-value">{dueBills.length}</p>
              <p className={`stat-note ${uncovered > 0 ? 'neg' : ''}`}>
                {dueBills.length === 0 ? 'Nothing due' : uncovered > 0 ? `${uncovered} not covered yet` : 'All covered'}
              </p>
            </div>
          </section>

          {pockets.data?.pockets.length > 0 && (
            <section aria-label="Your pockets">
              <div className="section-head">
                <h2>Pockets</h2>
                <Link to="/pockets">See all</Link>
              </div>
              <ul className="pcards">
                {pockets.data.pockets.map((p) => {
                  const pct = p.targetAmount ? Math.max(0, Math.min(100, (p.balance / p.targetAmount) * 100)) : null;
                  return (
                    <li key={p.id}>
                      <Link to={`/pockets/${p.id}`} className={`pcard pcard-${p.kind}`}>
                        <span className="pcard-name">{p.name}</span>
                        <span className="pcard-sub">{pct !== null ? `${Math.round(pct)}% of ${money(p.targetAmount)}` : p.kind === 'bill' ? 'Bill' : 'Spending'}</span>
                        <span className="pcard-amount">{money(p.balance)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {data.overspent.length > 0 && (
            <section aria-label="Overspent pockets">
              <h2>Overspent</h2>
              <ul className="rows">
                {data.overspent.map((p) => (
                  <li key={p.id} className="row row-main">
                    <span><Link to="/pockets">{p.name}</Link></span>
                    <span className="neg">{money(p.balance)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {bills.data?.bills.length > 0 && (
            <section aria-label="Upcoming bills">
              <h2>Upcoming bills</h2>
              <ul className="rows">
                {bills.data.bills.map((b) => (
                  <li key={b.id} className="row row-main">
                    <span>
                      {b.name}
                      <span className={`sub ${b.funded ? '' : 'neg'}`}>
                        {shortDate(b.dueDate)}{b.funded ? ' · covered' : ' · not covered yet'}
                      </span>
                    </span>
                    <span>{money(b.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {pending > 0 && (
            <p>
              <Link to="/approvals">{pending} {pending === 1 ? 'split is' : 'splits are'} waiting for approval →</Link>
            </p>
          )}

          <section>
            <h2>Budgets</h2>
            {budgeted.length === 0 ? (
              <Empty>
                No budgets set for this month. <Link to="/budgets">Set a budget</Link>
              </Empty>
            ) : (
              <ul className="rows">
                {budgeted.map((c) => {
                  const pct = Math.min(100, (c.spent / c.budget) * 100);
                  const over = c.spent > c.budget;
                  return (
                    <li key={c.categoryId} className="row">
                      <div className="row-main">
                        <span>{c.name}</span>
                        <span className={`pair ${over ? 'neg' : ''}`}>
                          {money(c.spent)} of {money(c.budget)}
                        </span>
                      </div>
                      <div className="bar" role="img"
                        aria-label={`${Math.round(pct)}% of ${c.name} budget used`}>
                        <span className={over ? 'over' : ''} style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {unbudgeted.length > 0 && (
            <section>
              <h2>Spent without a budget</h2>
              <ul className="rows">
                {unbudgeted.map((c) => (
                  <li key={c.categoryId} className="row row-main">
                    <span>{c.name}</span>
                    <span>{money(c.spent)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
