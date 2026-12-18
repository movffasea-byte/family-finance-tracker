import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Loading } from '../components.jsx';

// Opened from the link in the confirmation email. Works whether or not the person is logged in.
export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const { refresh } = useAuth();
  const [state, setState] = useState(token ? 'working' : 'bad');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api('/auth/verify-email', { method: 'POST', body: { token } })
      .then(async () => {
        await refresh();
        if (!cancelled) setState('done');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setState('bad');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (state === 'working') return <Loading label="Confirming your email…" />;
  if (state === 'done') {
    return (
      <div className="auth">
        <h1>Email confirmed</h1>
        <p role="status">Thanks. Your account is ready.</p>
        <p className="auth-alt"><Link to="/">Open the app</Link></p>
      </div>
    );
  }
  return (
    <div className="auth">
      <h1>Link not valid</h1>
      <p role="alert">{error || 'This confirmation link is missing its code.'}</p>
      <p className="auth-alt"><Link to="/">Log in to get a new link</Link></p>
    </div>
  );
}

// Shown instead of the app while the signed-in user has not confirmed their email.
export function VerifyPending({ user, onRefresh, onLogout }) {
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const resend = async () => {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      await api('/auth/resend-verification', { method: 'POST' });
      setMsg('Sent. Check your inbox and spam folder.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <h1>Confirm your email</h1>
      <p>We sent a link to <strong>{user.email}</strong>. Open it to start using the app.</p>
      {msg && <p role="status">{msg}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <button type="button" className="btn" onClick={resend} disabled={busy}>{busy ? 'Sending…' : 'Send the email again'}</button>
      <p className="auth-alt">
        <button type="button" className="btn-quiet" onClick={onRefresh}>I have confirmed it</button>
        {' · '}
        <button type="button" className="btn-quiet" onClick={onLogout}>Log out</button>
      </p>
    </div>
  );
}
