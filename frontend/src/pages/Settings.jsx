import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { CURRENCY_OPTIONS } from '../format.js';
import { COUNTRY_OPTIONS } from '../savingsApps.js';
import { PushToggle } from './Alerts.jsx';
import BankConnect from './BankConnect.jsx';

function SignOutEverywhere() {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!window.confirm('Log out on every device, including this one?')) return;
    setBusy(true);
    await api('/auth/logout-all', { method: 'POST' }).catch(() => {});
    await logout();
  };
  return (
    <section>
      <h2>Sessions</h2>
      <p className="sub">Lost a phone or used a shared computer? End every session, then log in again here.</p>
      <button type="button" className="btn-quiet" disabled={busy} onClick={go}>Log out of all devices</button>
    </section>
  );
}

export default function Settings() {
  const { household, refresh } = useAuth();
  const navigate = useNavigate();
  const isAdmin = household.role === 'admin';
  const firstTime = !household.country;
  const [form, setForm] = useState({
    country: household.country ?? 'US',
    currency: household.currency,
    banks: household.banks ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (body) => {
    setBusy(true);
    setError('');
    try {
      await api(`/households/${household.id}/settings`, { method: 'PATCH', body });
      await refresh();
      navigate('/');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    save({ country: form.country, currency: form.currency, banks: form.banks.trim() });
  };

  const countryLabel = COUNTRY_OPTIONS.find((c) => c.code === household.country)?.label ?? 'Not set';

  if (!isAdmin) {
    return (
      <>
        <h1>Household settings</h1>
        <p>Country: {countryLabel}</p>
        <p>Currency: {household.currency}</p>
        <p>Banks: {household.banks || 'Not set'}</p>
        <p className="status">Only an admin can change these.</p>
        <PushToggle />
        <SignOutEverywhere />
      </>
    );
  }

  return (
    <>
      <h1>{firstTime ? 'Set up your household' : 'Household settings'}</h1>
      {firstTime && (
        <p>Two quick answers let the app suggest places to keep your savings. You can change them later.</p>
      )}
      <form onSubmit={submit}>
        <label>
          Country
          <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
            {COUNTRY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>{c.label}</option>
            ))}
          </select>
        </label>
        <label>
          Currency
          <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
            {CURRENCY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>{c.label}</option>
            ))}
          </select>
        </label>
        {form.currency !== household.currency && (
          <p className="field-error" role="alert">
            This only changes the symbol. Amounts you already entered stay the same and are not converted.
          </p>
        )}
        <label>
          Banks your family uses (optional)
          <input maxLength={200} placeholder="e.g. Chase, Ally" value={form.banks}
            onChange={(e) => setForm({ ...form, banks: e.target.value })} />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        {firstTime && (
          <button type="button" className="btn-quiet" disabled={busy} onClick={() => save({ country: 'ZZ' })}>
            Skip for now
          </button>
        )}
      </form>
      <BankConnect />
      <PushToggle />
      <SignOutEverywhere />
    </>
  );
}
