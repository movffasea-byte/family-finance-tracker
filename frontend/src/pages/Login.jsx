import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { PasswordField } from '../components.jsx';
import { hasPasskeyHere, passkeysSupported } from '../passkeys.js';

const KEY = 'fft-email';
const savedEmail = () => {
  try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
};

export default function Login() {
  const { user, login, loginPasskey, idleOut } = useAuth();
  const [form, setForm] = useState(() => ({ email: savedEmail(), password: '' }));
  const [remembered, setRemembered] = useState(() => Boolean(savedEmail()));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(form.email, form.password);
      try { localStorage.setItem(KEY, form.email.trim().toLowerCase()); } catch { /* private mode: just ask next time */ }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const unlock = async () => {
    setBusy(true);
    setError('');
    try {
      await loginPasskey();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <img className="auth-logo" src="/logo.png" alt="Family Finance Tracker" width="200" height="218" />
      <h1>Log in</h1>
      {idleOut && <p className="status" role="status">You were signed out after 10 minutes of inactivity. Log in again to continue.</p>}
      {passkeysSupported() && hasPasskeyHere() && (
        <button type="button" className="btn" disabled={busy} onClick={unlock}>Unlock with fingerprint or face</button>
      )}
      <form onSubmit={submit}>
        {remembered ? (
          <>
            <p className="sub">
              Logging in as <strong>{form.email}</strong>{' '}
              <button type="button" className="btn-quiet" onClick={() => {
                try { localStorage.removeItem(KEY); } catch { /* ignore */ }
                setForm({ email: '', password: '' });
                setRemembered(false);
              }}>Not you?</button>
            </p>
            <input type="email" autoComplete="username" value={form.email} readOnly hidden />
          </>
        ) : (
          <label>
            Email
            <input type="email" autoComplete="email" required value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
        )}
        <PasswordField label="Password" autoComplete="current-password" value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <p className="forgot"><Link to="/forgot-password">Forgot password?</Link></p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <p className="auth-alt">New here? <Link to="/register">Create a household</Link></p>
    </div>
  );
}
